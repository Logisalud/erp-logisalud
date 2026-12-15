-- Cerrar el pedido con la guía del WMS.
--
-- Decisión de negocio (Andrés, 2026-12-15): el despacho lo hace el WMS. La
-- pantalla de despacho de Pedidos se retira — nunca se usó de verdad (0
-- filas en `fulfillments` contra 332 pedidos movidos a DISPATCHED de una
-- sola vez el 27/10, con el motivo «se despacharon fuera del sistema»).
--
-- Esta función es el camino nuevo: escribe LAS MISMAS TABLAS que
-- `confirm_dispatch` (fulfillments, fulfillment_items, la transición a
-- DISPATCHED) pero entrando por el aviso del WMS en vez de por una persona.
--
-- `confirm_dispatch` NO se toca ni se borra: tiene historia y se queda. Lo
-- que se va es la pantalla que la llamaba.
--
-- Por qué una función aparte y no reusar aquella:
--   1. Aquella exige rol ('operaciones' o admin) y `auth.uid()`. Acá no hay
--      persona: entra el service role desde una ruta firmada con HMAC.
--   2. Aquella recibe las líneas por id de línea del pedido. El WMS no
--      conoce esos ids: manda códigos de producto.
--   3. Aquella exige dirección de entrega activa. Acá la mercadería YA
--      SALIÓ: bloquear no la devuelve al almacén, sólo pierde el aviso.

-- El número de guía en el pedido, para verlo sin salir a buscarlo.
alter table pedidos.orders add column if not exists guia_remision text;
comment on column pedidos.orders.guia_remision is
  'Número de la guía de remisión con la que el WMS despachó este pedido (ej. TTT1-00000002). Lo escribe pedidos.despachar_desde_wms; nadie lo digita.';

create or replace function pedidos.despachar_desde_wms(
  p_order_id uuid,
  p_guia text,
  p_lineas jsonb
) returns jsonb
language plpgsql
security definer
set search_path to 'pedidos', 'public'
as $$
declare
  v_order record;
  v_fuente smallint;
  v_almacen smallint;
  v_transportista smallint;
  v_fulfillment_id uuid;
  v_linea jsonb;
  v_item record;
  v_cantidad numeric;
  v_lote text;
  v_vence date;
  v_codigos text[];
  v_sobran text[];
  v_sin_salir integer := 0;
  v_diferencias jsonb := '[]'::jsonb;
begin
  if p_guia is null or btrim(p_guia) = '' then
    raise exception 'El aviso no trae número de guía';
  end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'El aviso no trae líneas';
  end if;

  select * into v_order from pedidos.orders where id = p_order_id for update;
  if v_order is null then
    raise exception 'Pedido % no existe', p_order_id;
  end if;

  -- Un reintento del WMS sobre un pedido ya cerrado no es un error: se dice
  -- que ya estaba y se corta, sin tocar nada.
  if v_order.estado = 'DISPATCHED' then
    return jsonb_build_object('resultado', 'YA_DESPACHADO', 'guia', v_order.guia_remision);
  end if;
  if v_order.estado <> 'READY_FOR_OPERATIONS' then
    raise exception 'El pedido está en % y no en READY_FOR_OPERATIONS', v_order.estado;
  end if;

  -- Fuente de stock: la única activa (confirmado con Andrés el 2026-12-15 —
  -- «el stock sólo está en el almacén Lima, ese es el único que hay»). Si
  -- algún día hay dos, esto se detiene en vez de elegir por su cuenta.
  select id into v_fuente from pedidos.inventory_sources where estado = 'activo';
  if not found then
    raise exception 'No hay ninguna fuente de stock activa';
  end if;
  if (select count(*) from pedidos.inventory_sources where estado = 'activo') > 1 then
    raise exception 'Hay más de una fuente de stock activa: no se puede elegir sola';
  end if;

  select w.id into v_almacen
  from pedidos.warehouses w
  join pedidos.inventory_sources s on s.id = v_fuente and s.nombre = w.nombre
  where w.estado = 'activo';
  if not found then
    raise exception 'No hay un almacén activo que corresponda a la fuente de stock';
  end if;

  -- Toda línea de la guía tiene que existir en el pedido. Si el WMS despachó
  -- algo que el pedido no pide, no se cierra nada: alguien lo tiene que
  -- mirar. Cerrar el pedido a medias sería peor que dejar el aviso esperando.
  -- `fulfillments_transporte_check` exige decir quién transportó: vehículo
  -- y chofer, o un transportista. El aviso del WMS no lo trae —el detalle de
  -- la ruta, el conductor y la unidad vive allá, en «Mis rutas»— así que se
  -- registra como flota propia, que es con la que el WMS opera hoy (sus
  -- migraciones 0031 y el seed de transporte crearon conductores y vehículo
  -- propios). Si algún día el WMS manda el transportista real en el aviso,
  -- este es el punto donde se usa en vez de esto.
  select id into v_transportista from pedidos.transporters
  where nombre = 'Transporte propio' and estado = 'activo';
  if not found then
    raise exception 'No existe el transportista «Transporte propio» activo';
  end if;

  select array_agg(x) into v_codigos from (
    select distinct upper(btrim(l->>'producto_codigo')) x
    from jsonb_array_elements(p_lineas) l
  ) t;

  select array_agg(c) into v_sobran from unnest(v_codigos) c
  where not exists (
    select 1 from pedidos.order_items oi
    join pedidos.products p on p.id = oi.product_id
    where oi.order_id = p_order_id and upper(p.codigo_interno) = c
  );
  if v_sobran is not null then
    raise exception 'La guía trae productos que no están en el pedido: %', array_to_string(v_sobran, ', ');
  end if;

  -- `usuario_confirmo` queda en NULL a propósito: no hubo una persona. Es
  -- lo que distingue un despacho hecho por el WMS de uno cargado a mano.
  insert into pedidos.fulfillments (
    order_id, inventory_source_id, warehouse_id, transporter_id,
    estado, fecha_despacho, usuario_confirmo
  ) values (
    p_order_id, v_fuente, v_almacen, v_transportista,
    'DESPACHADO', now(), null
  ) returning id into v_fulfillment_id;

  -- Una línea por cada línea DEL PEDIDO, exactamente una vez: es la regla
  -- que ya tenía `confirm_dispatch` y se respeta igual. La guía dice cuánto
  -- salió de cada una; la que no salió entra en 0 con su motivo.
  for v_item in
    select oi.id, oi.cantidad, p.codigo_interno, p.controla_lote, p.controla_vencimiento
    from pedidos.order_items oi
    join pedidos.products p on p.id = oi.product_id
    where oi.order_id = p_order_id
  loop
    select l into v_linea
    from jsonb_array_elements(p_lineas) l
    where upper(btrim(l->>'producto_codigo')) = upper(v_item.codigo_interno)
    limit 1;

    if v_linea is null then
      v_cantidad := 0;
      v_lote := null;
      v_vence := null;
      v_sin_salir := v_sin_salir + 1;
    else
      v_cantidad := coalesce((v_linea->>'cantidad')::numeric, 0);
      v_lote := nullif(btrim(coalesce(v_linea->>'lote', '')), '');
      v_vence := nullif(btrim(coalesce(v_linea->>'vence', '')), '')::date;

      -- Un producto que controla lote y llega sin lote es un dato malo, no
      -- un caso de negocio: se detiene para que alguien lo mire.
      if v_item.controla_lote and v_lote is null then
        raise exception '% salió en la guía sin lote, y el producto controla lote', v_item.codigo_interno;
      end if;
      if v_item.controla_vencimiento and v_vence is null then
        raise exception '% salió en la guía sin vencimiento, y el producto controla vencimiento', v_item.codigo_interno;
      end if;
    end if;

    if v_cantidad <> v_item.cantidad then
      v_diferencias := v_diferencias || jsonb_build_object(
        'codigo', v_item.codigo_interno,
        'cantidadPedida', v_item.cantidad,
        'cantidadDespachada', v_cantidad
      );
    end if;

    insert into pedidos.fulfillment_items (
      fulfillment_id, order_item_id, cantidad_preparada, lote, fecha_vencimiento,
      motivo_diferencia, pendiente_de_stock
    ) values (
      v_fulfillment_id, v_item.id, v_cantidad, v_lote, v_vence,
      case when v_cantidad <> v_item.cantidad
           then 'Según la guía ' || p_guia || ': salieron ' || v_cantidad || ' de ' || v_item.cantidad
           else null end,
      false
    );
  end loop;

  update pedidos.orders set guia_remision = btrim(p_guia) where id = p_order_id;

  perform pedidos.apply_order_transition(
    p_order_id, 'DISPATCHED', 'Despachado por el WMS con la guía ' || btrim(p_guia)
  );

  return jsonb_build_object(
    'resultado', 'DESPACHADO',
    'fulfillmentId', v_fulfillment_id,
    'guia', btrim(p_guia),
    'lineasSinSalir', v_sin_salir,
    'diferencias', v_diferencias
  );
end;
$$;

-- Default-deny: la llama el service role desde la ruta firmada, nadie más.
revoke all on function pedidos.despachar_desde_wms(uuid, text, jsonb) from public, anon, authenticated;

-- El historial tiene que poder registrar una transición SIN PERSONA.
--
-- `order_status_history.usuario` era NOT NULL porque hasta ahora todo
-- cambio de estado lo hacía alguien con sesión. El despacho del WMS no:
-- lo dispara un aviso firmado, no un usuario. Se afloja el NOT NULL en vez
-- de inventar un uuid de «usuario sistema», que sería una persona que no
-- existe apareciendo en el historial de 805 pedidos.
--
-- NULL en `usuario` pasa a significar «lo hizo el sistema», igual que
-- `fulfillments.usuario_confirmo`. Aflojar un NOT NULL no puede romper
-- ninguna fila existente, y ninguna consulta de la app lee esa columna
-- (`services/orders.ts` y `services/wms-pedidos-listos.ts` seleccionan
-- estado, motivo y fecha, nunca el usuario).
alter table pedidos.order_status_history alter column usuario drop not null;
comment on column pedidos.order_status_history.usuario is
  'Quién hizo la transición. NULL = la hizo el sistema (hoy: el despacho que llega del WMS); el motivo dice cuál.';

-- La máquina de estados tiene que conocer este camino. Duplicar el UPDATE a
-- DISPATCHED dentro de `despachar_desde_wms` habría creado un SEGUNDO lugar
-- donde un pedido cambia de estado, que es justo lo que `workflows.md`
-- advierte que no se haga: «La autoridad real de estas reglas vive en las
-- funciones SECURITY DEFINER; si alguna vez divergen, gana SQL».
--
-- Así que se extiende la autoridad, no se la esquiva: la MISMA transición
-- READY_FOR_OPERATIONS -> DISPATCHED se permite también sin usuario.
--
-- Por qué `auth.uid() is null` alcanza como control: la función está
-- concedida a `authenticated`, y un usuario autenticado SIEMPRE tiene uid,
-- así que esta rama no se la abre a nadie que ya pudiera entrar. `anon` no
-- tiene EXECUTE. Sin uid sólo queda el service role, y a ese sólo lo usa la
-- ruta POST /api/integracion/wms/eventos, que está firmada con HMAC.
--
-- En el historial queda `usuario` en NULL y el motivo nombrando la guía:
-- se distingue de un despacho hecho por una persona.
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
    -- Operaciones despacha. Estado terminal por ahora — de DISPATCHED no
    -- sale ninguna transición hasta que exista anulación de despacho.
    -- `auth.uid() is null` = el WMS, por la ruta firmada (ver arriba).
    or (v_order.estado = 'READY_FOR_OPERATIONS' and p_estado_nuevo = 'DISPATCHED'
      and (pedidos.is_admin() or pedidos.has_role('operaciones') or auth.uid() is null))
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
