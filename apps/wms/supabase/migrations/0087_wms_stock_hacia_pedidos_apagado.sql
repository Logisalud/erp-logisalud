-- 0087 · WMS · Stock del almacén hacia Pedidos (14-dic-2026, Sebas). APAGADO hasta el go-live (1-ene-2027, con el stock inicial cargado).
--
-- Pedidos pregunta (GET firmado, ruta del WMS `/api/integracion/stock-pedidos`) y el WMS responde, por producto y lote, la cantidad EXACTA que se
-- puede vender: solo stock APROBADO en áreas de Aprobados y de Logisalud (el dueño del almacén), menos lo comprometido (reservas y movimientos sin
-- verificar). Los lotes que vencen en menos de 90 días se informan MARCADOS (`vence_pronto`); los vencidos no cuentan. Además informa:
--   · `sin_reservar`: lo que piden las órdenes de salida abiertas de Logisalud y todavía no tiene stock asignado (se resta en Pedidos).
--   · `pedidos_considerados`: los pedidos que el WMS ya tomó como orden de salida (su stock ya está reservado o ya salió). Pedidos resta SOLO
--     sus pedidos pendientes que NO están en esta lista, para no restar dos veces.
-- La función la llama la ruta sin sesión (rol `anon`) con un token cuyo hash vive en `stock_pedidos_token_hash`; además la ruta exige la firma HMAC
-- de Pedidos. Interruptor `stock_pedidos_habilitado` (apagado de fábrica; la aplicación no puede encenderlo: lo protege el disparador de 0067/0068).
-- Aditiva y re-ejecutable. Se aplica a mano.

insert into wms.parametros (clave, valor, nota) values
  ('stock_pedidos_habilitado', 'false', 'Stock del almacén hacia Pedidos: apagado hasta el go-live (1-ene-2027, con el stock inicial). Solo lo enciende un administrador de la base, con aprobación de Sebas.'),
  ('stock_pedidos_token_hash', '', 'SHA-256 (hex) del token con que la ruta del WMS lee el stock para Pedidos (variable WMS_STOCK_PEDIDOS_TOKEN). Vacío = nadie lo lee.'),
  ('stock_pedidos_dias_vence_pronto', '90', 'Stock hacia Pedidos: un lote que vence en menos de estos días se muestra marcado.')
on conflict (clave) do nothing;

-- El interruptor y el hash del token tampoco los toca la aplicación.
do $$ begin
  perform wms._parchar_funcion('trg_proteger_acceso_clientes',
    $q$'stock_cliente_habilitado', 'seguimiento_deuda_habilitado')$q$,
    $q$'stock_cliente_habilitado', 'seguimiento_deuda_habilitado', 'stock_pedidos_habilitado', 'stock_pedidos_token_hash')$q$);
end $$;

create or replace function wms.stock_para_pedidos(p_token text) returns jsonb
language plpgsql stable security definer set search_path = wms, pg_temp as $$
declare
  v_hash text := coalesce((select valor from wms.parametros where clave = 'stock_pedidos_token_hash'), '');
  v_hoy date := wms._hoy_lima();
  v_dias integer := coalesce(nullif(btrim((select valor from wms.parametros where clave = 'stock_pedidos_dias_vence_pronto')), '')::integer, 90);
  v_lotes jsonb; v_sin jsonb; v_ped jsonb;
begin
  if coalesce((select valor from wms.parametros where clave = 'stock_pedidos_habilitado'), 'false') <> 'true' then return jsonb_build_object('estado', 'APAGADO'); end if;
  if v_hash !~ '^[0-9a-f]{64}$' or wms._seguimiento_hash(btrim(coalesce(p_token, ''))) <> v_hash then return jsonb_build_object('estado', 'NO_AUTORIZADO'); end if;

  select coalesce(jsonb_agg(jsonb_build_object('codigo', pr.codigo, 'lote', x.lote, 'vence', x.vence, 'cantidad', x.disponible,
           'vence_pronto', x.vence is not null and (x.vence - v_hoy) < v_dias) order by pr.codigo, x.vence nulls last, x.lote), '[]'::jsonb)
    into v_lotes
    from (
      select sa.producto_id, lo.codigo as lote, lo.vence,
             sum(greatest(sa.cantidad - wms._comprometido(sa.posicion_id, sa.lote_id, sa.estado, sa.procedencia_id), 0))::integer as disponible
        from wms.saldos sa
        join wms.lotes lo on lo.id = sa.lote_id
        join wms.posiciones ps on ps.id = sa.posicion_id
        join wms.propietarios o on o.id = sa.propietario_id
       where o.es_dueno_almacen and sa.estado = 'APROBADO' and ps.tipo_area = 'APROBADOS' and sa.cantidad > 0 and (lo.vence is null or lo.vence >= v_hoy)
       group by sa.producto_id, lo.codigo, lo.vence
      having sum(greatest(sa.cantidad - wms._comprometido(sa.posicion_id, sa.lote_id, sa.estado, sa.procedencia_id), 0)) > 0
    ) x join catalogo.productos pr on pr.id = x.producto_id;

  select coalesce(jsonb_agg(jsonb_build_object('codigo', pr.codigo, 'cantidad', y.cantidad) order by pr.codigo), '[]'::jsonb)
    into v_sin
    from (
      select sl.producto_id, sum(greatest(sl.cantidad - coalesce((select sum(r.cantidad) from wms.reservas r where r.linea_id = sl.id and r.estado <> 'LIBERADA'), 0), 0))::integer as cantidad
        from wms.salida_lineas sl
        join wms.salidas s on s.id = sl.salida_id
        join wms.propietarios o on o.id = s.propietario_id
       where o.es_dueno_almacen and s.estado = 'ABIERTA' and sl.estado in ('PENDIENTE', 'SIN_STOCK')
       group by sl.producto_id
    ) y join catalogo.productos pr on pr.id = y.producto_id
   where y.cantidad > 0;

  -- Los últimos 180 días alcanzan: un pedido pendiente más viejo ya no se despacha.
  select coalesce(jsonb_agg(distinct pd.pedido_id), '[]'::jsonb) into v_ped
    from wms.pedidos_despacho pd join wms.salidas s on s.id = pd.salida_id
   where pd.salida_id is not null and s.estado <> 'CANCELADA' and s.creada_en > now() - interval '180 days';

  return jsonb_build_object('estado', 'OK', 'hoy', v_hoy, 'actualizado_en', now(), 'dias_vence_pronto', v_dias,
                            'lotes', v_lotes, 'sin_reservar', v_sin, 'pedidos_considerados', v_ped);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
revoke execute on all functions in schema wms from public;
grant execute on function wms.stock_para_pedidos(text) to anon, authenticated;
