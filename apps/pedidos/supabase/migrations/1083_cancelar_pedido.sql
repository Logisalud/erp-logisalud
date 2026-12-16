-- Cancelar un pedido.
--
-- Hoy no se puede. El contrato con el WMS lo define desde hace meses
-- (docs/wms/salidas/contrato-pedidos-wms.md, SA-3, D-128 y D-129), la ruta
-- `pedidos-listos` YA sabe entregarlo —`ESTADOS_PARA_WMS` incluye
-- 'CANCELLED' y el motivo sale del historial— pero **Pedidos no tiene ese
-- estado**: `orders_estado_check` no lo admite y ninguna transición lleva
-- ahí. Como dice el plan de reversa de esa ruta: «mientras Pedidos no lo
-- cancele no saldrá ninguno».
--
-- La consecuencia en producción: un vendedor cuyo cliente ya no quiere el
-- pedido no tiene qué hacer, así que el pedido se queda en
-- READY_FOR_OPERATIONS para siempre. Buena parte de los 287 pedidos
-- parados hoy son eso.
--
-- Lo que pasa del otro lado cuando se cancela (lo hace el WMS, no esto):
-- si el pedido tenía una Orden de Salida se cancela y libera todo; si el
-- picking ya había empezado, primero se devuelve lo picado con un
-- movimiento verificado por otra persona. Una orden que YA SALIÓ no se
-- toca. Por eso acá no se puede cancelar un pedido despachado: para eso
-- está la devolución, que es otra cosa.

alter table pedidos.orders drop constraint if exists orders_estado_check;
alter table pedidos.orders add constraint orders_estado_check
  check (estado = any (array[
    'DRAFT','SUBMITTED','NEW_CUSTOMER_VALIDATION','ADMINISTRATIVE_EXCEPTION',
    'COMMERCIAL_EXCEPTION','READY_FOR_OPERATIONS','DISPATCHED','CANCELLED'
  ]));

-- La transición. Se suma a la autoridad única, igual que el despacho del
-- WMS: un pedido no cancelado todavía puede cancelarse desde cualquier
-- estado vivo, nunca desde DISPATCHED (ya salió) ni desde CANCELLED.
create or replace function pedidos.apply_order_transition(p_order_id uuid, p_estado_nuevo text, p_motivo text)
returns void language plpgsql security definer set search_path to 'pedidos', 'public'
as $$
declare
  v_order record;
begin
  select * into v_order from pedidos.orders where id = p_order_id for update;
  if v_order is null then
    raise exception 'Pedido % no existe', p_order_id;
  end if;

  if not (
    (v_order.estado = 'DRAFT' and p_estado_nuevo = 'SUBMITTED'
      and (pedidos.is_admin() or (pedidos.has_role('vendedor') and v_order.seller_id = pedidos.current_seller_id())))
    or (v_order.estado = 'SUBMITTED'
      and p_estado_nuevo in ('NEW_CUSTOMER_VALIDATION', 'ADMINISTRATIVE_EXCEPTION', 'COMMERCIAL_EXCEPTION', 'READY_FOR_OPERATIONS')
      and (pedidos.is_admin() or (pedidos.has_role('vendedor') and v_order.seller_id = pedidos.current_seller_id())))
    or (v_order.estado = 'NEW_CUSTOMER_VALIDATION'
      and p_estado_nuevo in ('DRAFT', 'NEW_CUSTOMER_VALIDATION', 'ADMINISTRATIVE_EXCEPTION', 'COMMERCIAL_EXCEPTION', 'READY_FOR_OPERATIONS')
      and (pedidos.is_admin() or pedidos.has_role('control_pedidos')))
    or (v_order.estado = 'ADMINISTRATIVE_EXCEPTION'
      and p_estado_nuevo in ('DRAFT', 'NEW_CUSTOMER_VALIDATION', 'ADMINISTRATIVE_EXCEPTION', 'COMMERCIAL_EXCEPTION', 'READY_FOR_OPERATIONS')
      and (pedidos.is_admin() or pedidos.has_role('control_pedidos')))
    or (v_order.estado = 'COMMERCIAL_EXCEPTION'
      and p_estado_nuevo in ('DRAFT', 'NEW_CUSTOMER_VALIDATION', 'ADMINISTRATIVE_EXCEPTION', 'COMMERCIAL_EXCEPTION', 'READY_FOR_OPERATIONS')
      and (pedidos.is_admin() or pedidos.has_role('aprobador_comercial')))
    -- Operaciones despacha. `auth.uid() is null` = el WMS, por la ruta
    -- firmada (migración 1081).
    or (v_order.estado = 'READY_FOR_OPERATIONS' and p_estado_nuevo = 'DISPATCHED'
      and (pedidos.is_admin() or pedidos.has_role('operaciones') or auth.uid() is null))
    -- Cancelar: el dueño del pedido o quien lo controla. Desde cualquier
    -- estado vivo; nunca desde DISPATCHED (ya salió: eso es una devolución)
    -- ni desde CANCELLED (ya está).
    or (v_order.estado in ('DRAFT','SUBMITTED','NEW_CUSTOMER_VALIDATION','ADMINISTRATIVE_EXCEPTION','COMMERCIAL_EXCEPTION','READY_FOR_OPERATIONS')
      and p_estado_nuevo = 'CANCELLED'
      and (pedidos.is_admin()
           or pedidos.has_role('control_pedidos')
           or (pedidos.has_role('vendedor') and v_order.seller_id = pedidos.current_seller_id())))
  ) then
    raise exception 'Transición % -> % no permitida para este usuario/estado', v_order.estado, p_estado_nuevo;
  end if;

  update pedidos.orders set
    estado = p_estado_nuevo,
    updated_at = now(),
    fecha_envio = case when fecha_envio is null and p_estado_nuevo <> 'DRAFT' then now() else fecha_envio end
  where id = p_order_id;

  insert into pedidos.order_status_history (order_id, estado_anterior, estado_nuevo, usuario, motivo)
  values (p_order_id, v_order.estado, p_estado_nuevo, auth.uid(), p_motivo);
end;
$$;

/*
  El motivo es obligatorio, y se exige ACÁ y no en el formulario.

  El contrato es explícito: «`motivoCancelacion` es obligatorio (sin él el
  pedido se descarta con su motivo)». Un pedido cancelado que llega al WMS
  sin motivo se descarta y queda en el limbo: el vendedor cree que lo
  canceló y el almacén sigue preparándolo.
*/
create or replace function pedidos.cancel_order(p_order_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path to 'pedidos', 'public'
as $$
declare
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  if v_motivo is null then
    raise exception 'Para cancelar un pedido hay que decir por qué: el WMS descarta una cancelación sin motivo';
  end if;
  if length(v_motivo) < 5 then
    raise exception 'El motivo de la cancelación es demasiado corto para que alguien lo entienda dentro de seis meses';
  end if;

  if exists (select 1 from pedidos.orders where id = p_order_id and estado = 'DISPATCHED') then
    raise exception 'Este pedido ya salió del almacén: no se cancela, se devuelve';
  end if;

  perform pedidos.apply_order_transition(p_order_id, 'CANCELLED', v_motivo);
end;
$$;

revoke all on function pedidos.cancel_order(uuid, text) from public, anon;
grant execute on function pedidos.cancel_order(uuid, text) to authenticated;

-- Cancelar es una versión nueva para el WMS: tiene que revisar su Orden de
-- Salida y liberar lo reservado. Sin esto, el pedido llegaría cancelado con
-- la misma versión y el WMS lo ignoraría por no ser mayor que la vigente.
create or replace function pedidos.trg_version_pedido()
returns trigger language plpgsql as $$
begin
  if new.version = old.version then
    if new.estado = 'READY_FOR_OPERATIONS' and old.estado is distinct from 'READY_FOR_OPERATIONS'
       and exists (select 1 from pedidos.order_status_history h
                   where h.order_id = new.id and h.estado_nuevo = 'READY_FOR_OPERATIONS') then
      new.version := old.version + 1;
    elsif new.estado = 'CANCELLED' and old.estado is distinct from 'CANCELLED' then
      new.version := old.version + 1;
    elsif new.estado = 'READY_FOR_OPERATIONS' and old.estado = 'READY_FOR_OPERATIONS'
       and (new.customer_address_id is distinct from old.customer_address_id
            or new.payment_terms_id is distinct from old.payment_terms_id) then
      new.version := old.version + 1;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function pedidos.trg_version_pedido() from public, anon, authenticated;
