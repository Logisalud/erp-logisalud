-- Guía anulada, y la guía de reemplazo.
--
-- El WMS avisa `GUIA_ANULADA` cuando da de baja una guía. Hasta ahora
-- Pedidos no hacía nada con ese aviso, y eso deja un agujero concreto:
--
--   1. Llega GUIA_EMITIDA → el pedido se cierra con la guía TTT1-07.
--   2. Se anula esa guía → Pedidos no se entera.
--   3. Llega la guía de reemplazo (el contrato lo dice explícito: «después
--      de un caso 2 llegará un nuevo GUIA_EMITIDA para el mismo pedido con
--      otro número») → `despachar_desde_wms` ve el pedido en DISPATCHED,
--      devuelve YA_DESPACHADO y **tira el número nuevo**.
--
--   Resultado: el pedido apunta para siempre a una guía dada de baja.
--
-- Esto cierra ese circuito: anular limpia la guía del pedido, y la guía de
-- reemplazo la vuelve a llenar.
--
-- Lo que NO hace, a propósito: **no reabre el pedido**. Volver de
-- DISPATCHED a READY_FOR_OPERATIONS es «anulación de despacho», que
-- `workflows.md` deja explícitamente fuera de alcance y que necesita su
-- propio permiso y su propio registro. Además, en el caso 3 del contrato la
-- mercadería YA SALIÓ y el stock no se toca: reabrir sería mentir. Si el
-- negocio decide que un caso 1 o 2 tiene que reabrir, es una pieza aparte.

alter table pedidos.orders add column if not exists guia_anulada_motivo text;
comment on column pedidos.orders.guia_anulada_motivo is
  'Por qué se dio de baja la guía con la que se despachó este pedido. Mientras esté lleno y guia_remision vacío, el pedido espera la guía de reemplazo que el WMS va a emitir.';

/*
  Anular la guía de un pedido.

  Sólo limpia la guía si es LA MISMA que el pedido tiene. Si el WMS anula
  una guía vieja que ya fue reemplazada, el aviso llega igual (la bandeja
  reintenta) y no tiene que borrar la buena.
*/
create or replace function pedidos.anular_guia_del_pedido(
  p_order_id uuid,
  p_guia text,
  p_caso text,
  p_motivo text
) returns jsonb
language plpgsql security definer set search_path to 'pedidos', 'public'
as $$
declare
  v_order record;
  v_nota text;
begin
  select * into v_order from pedidos.orders where id = p_order_id for update;
  if v_order is null then
    raise exception 'Pedido % no existe', p_order_id;
  end if;

  if v_order.guia_remision is distinct from btrim(p_guia) then
    -- No es la guía vigente: se deja constancia y no se toca nada.
    return jsonb_build_object('resultado', 'NO_ERA_LA_VIGENTE', 'guia_vigente', v_order.guia_remision);
  end if;

  v_nota := 'Guía ' || btrim(p_guia) || ' dada de baja'
         || case when coalesce(btrim(p_caso), '') <> '' then ' (caso ' || btrim(p_caso) || ')' else '' end
         || case when coalesce(btrim(p_motivo), '') <> '' then ': ' || btrim(p_motivo) else '' end;

  update pedidos.orders
  set guia_remision = null,
      guia_anulada_motivo = v_nota,
      updated_at = now()
  where id = p_order_id;

  -- El historial no cambia de estado, pero sí registra el hecho: es lo
  -- primero que uno busca cuando una factura y una guía no cuadran.
  insert into pedidos.order_status_history (order_id, estado_anterior, estado_nuevo, usuario, motivo)
  values (p_order_id, v_order.estado, v_order.estado, null, v_nota);

  return jsonb_build_object('resultado', 'GUIA_ANULADA', 'guia', btrim(p_guia));
end;
$$;

revoke all on function pedidos.anular_guia_del_pedido(uuid, text, text, text) from public, anon, authenticated;

/*
  La guía de reemplazo.

  `despachar_desde_wms` respondía YA_DESPACHADO a cualquier aviso sobre un
  pedido cerrado, y así tiraba el número de la guía nueva. Ahora distingue:

    - el pedido tiene guía vigente  → YA_DESPACHADO, no se toca nada
    - el pedido NO tiene guía       → se la pone y se registra

  No se crea un segundo despacho: la mercadería es la misma, lo que cambió
  es el documento.
*/
create or replace function pedidos.despachar_desde_wms(p_order_id uuid, p_guia text, p_lineas jsonb)
returns jsonb language plpgsql security definer set search_path to 'pedidos','public' as $$
declare
  v_order record; v_fuente smallint; v_almacen smallint; v_transportista smallint;
  v_fulfillment_id uuid; v_linea jsonb; v_item record;
  v_cantidad numeric; v_lote text; v_vence date;
  v_codigos text[]; v_sobran text[]; v_sin_salir integer := 0; v_diferencias jsonb := '[]'::jsonb;
begin
  if p_guia is null or btrim(p_guia) = '' then raise exception 'El aviso no trae número de guía'; end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'El aviso no trae líneas'; end if;

  select * into v_order from pedidos.orders where id = p_order_id for update;
  if v_order is null then raise exception 'Pedido % no existe', p_order_id; end if;

  if v_order.estado = 'DISPATCHED' then
    -- Guía de reemplazo: el pedido se despachó y su guía se dio de baja.
    if v_order.guia_remision is null then
      update pedidos.orders
      set guia_remision = btrim(p_guia), guia_anulada_motivo = null, updated_at = now()
      where id = p_order_id;
      insert into pedidos.order_status_history (order_id, estado_anterior, estado_nuevo, usuario, motivo)
      values (p_order_id, v_order.estado, v_order.estado, null,
              'Guía de reemplazo ' || btrim(p_guia) || ' para un despacho cuya guía se había dado de baja');
      return jsonb_build_object('resultado','GUIA_REEMPLAZADA','guia',btrim(p_guia));
    end if;
    return jsonb_build_object('resultado','YA_DESPACHADO','guia',v_order.guia_remision);
  end if;
  if v_order.estado <> 'READY_FOR_OPERATIONS' then
    raise exception 'El pedido está en % y no en READY_FOR_OPERATIONS', v_order.estado; end if;

  select id into v_fuente from pedidos.inventory_sources where estado = 'activo';
  if not found then raise exception 'No hay ninguna fuente de stock activa'; end if;
  if (select count(*) from pedidos.inventory_sources where estado='activo') > 1 then
    raise exception 'Hay más de una fuente de stock activa: no se puede elegir sola'; end if;

  select w.id into v_almacen from pedidos.warehouses w
  join pedidos.inventory_sources s on s.id = v_fuente and s.nombre = w.nombre
  where w.estado = 'activo';
  if not found then raise exception 'No hay un almacén activo que corresponda a la fuente de stock'; end if;

  select id into v_transportista from pedidos.transporters
  where nombre = 'Transporte propio' and estado = 'activo';
  if not found then raise exception 'No existe el transportista «Transporte propio» activo'; end if;

  select array_agg(x) into v_codigos from (
    select distinct upper(btrim(l->>'producto_codigo')) x from jsonb_array_elements(p_lineas) l) t;
  select array_agg(c) into v_sobran from unnest(v_codigos) c
  where not exists (select 1 from pedidos.order_items oi join pedidos.products p on p.id = oi.product_id
                    where oi.order_id = p_order_id and upper(p.codigo_interno) = c);
  if v_sobran is not null then
    raise exception 'La guía trae productos que no están en el pedido: %', array_to_string(v_sobran, ', '); end if;

  insert into pedidos.fulfillments (order_id, inventory_source_id, warehouse_id, transporter_id, estado, fecha_despacho, usuario_confirmo)
  values (p_order_id, v_fuente, v_almacen, v_transportista, 'DESPACHADO', now(), null)
  returning id into v_fulfillment_id;

  for v_item in
    select oi.id, oi.cantidad, p.codigo_interno, p.controla_lote, p.controla_vencimiento
    from pedidos.order_items oi join pedidos.products p on p.id = oi.product_id
    where oi.order_id = p_order_id
  loop
    select l into v_linea from jsonb_array_elements(p_lineas) l
    where upper(btrim(l->>'producto_codigo')) = upper(v_item.codigo_interno) limit 1;

    if v_linea is null then
      v_cantidad := 0; v_lote := null; v_vence := null; v_sin_salir := v_sin_salir + 1;
    else
      v_cantidad := coalesce((v_linea->>'cantidad')::numeric, 0);
      v_lote := nullif(btrim(coalesce(v_linea->>'lote','')), '');
      v_vence := nullif(btrim(coalesce(v_linea->>'vence','')), '')::date;
      if v_item.controla_lote and v_lote is null then
        raise exception '% salió en la guía sin lote, y el producto controla lote', v_item.codigo_interno; end if;
      if v_item.controla_vencimiento and v_vence is null then
        raise exception '% salió en la guía sin vencimiento, y el producto controla vencimiento', v_item.codigo_interno; end if;
    end if;

    if v_cantidad <> v_item.cantidad then
      v_diferencias := v_diferencias || jsonb_build_object('codigo', v_item.codigo_interno,
        'cantidadPedida', v_item.cantidad, 'cantidadDespachada', v_cantidad); end if;

    insert into pedidos.fulfillment_items (fulfillment_id, order_item_id, cantidad_preparada, lote, fecha_vencimiento, motivo_diferencia, pendiente_de_stock)
    values (v_fulfillment_id, v_item.id, v_cantidad, v_lote, v_vence,
      case when v_cantidad <> v_item.cantidad
           then 'Según la guía ' || p_guia || ': salieron ' || v_cantidad || ' de ' || v_item.cantidad else null end,
      false);
  end loop;

  update pedidos.orders set guia_remision = btrim(p_guia) where id = p_order_id;
  perform pedidos.apply_order_transition(p_order_id, 'DISPATCHED', 'Despachado por el WMS con la guía ' || btrim(p_guia));

  return jsonb_build_object('resultado','DESPACHADO','fulfillmentId',v_fulfillment_id,'guia',btrim(p_guia),
    'lineasSinSalir',v_sin_salir,'diferencias',v_diferencias);
end; $$;

revoke all on function pedidos.despachar_desde_wms(uuid, text, jsonb) from public, anon, authenticated;
