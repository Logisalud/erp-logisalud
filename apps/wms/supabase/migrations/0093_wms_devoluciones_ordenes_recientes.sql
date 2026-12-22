-- 0093 · WMS · Devoluciones: las últimas órdenes que salieron, para elegir sin escribir (Sebas, 21-dic-2026)
--
--   En «Registrar devolución», paso 2 («¿De qué orden?»), antes de buscar se ve la lista de las últimas órdenes con guía que todavía no tienen su
--   devolución. Mismo formato que `orden_para_devolucion` (salida, guía, pedido, cliente, RUC, entrega y líneas de la guía).
-- Requiere 0088 y 0092. Re-ejecutable. Se aplica a mano (nunca al mergear).

create or replace function wms.ordenes_recientes_para_devolucion() returns jsonb
language plpgsql stable security definer set search_path = wms, pg_temp as $$
declare v_out jsonb := '[]'::jsonb; r record;
begin
  if not wms.tiene_permiso('originar_retorno') then perform wms._exigir_accion('gestionar_devoluciones', 'No tienes permiso para gestionar devoluciones'); end if;
  for r in
    with guias as (
      select g.salida_id, g.numero from wms.guias_remision g where g.estado = 'VIGENTE'
      union all
      select n.salida_id, n.serie || '-' || n.numero from wms.guia_numeros n
       where n.pre_guia and n.estado in ('RESERVADO', 'USADO') and not n.archivado and n.salida_id is not null
         and not exists (select 1 from wms.guias_remision g where g.salida_id = n.salida_id and g.estado = 'VIGENTE')
    )
    select s.id, s.numero, gu.numero as guia, coalesce(p.numero, s.pedido_numero) as pedido, coalesce(p.cliente_nombre, s.cliente_manual ->> 'razon_social', '') as cliente,
           coalesce(p.cliente_ruc, s.cliente_manual ->> 'ruc') as ruc, wms._entrega_de_salida(s.id) as entrega
      from wms.salidas s
      join guias gu on gu.salida_id = s.id
      left join lateral (select pd.numero, pd.cliente_nombre, pd.cliente_ruc from wms.pedidos_despacho pd where pd.salida_id = s.id order by pd.vigente desc, pd.version desc limit 1) p on true
     where s.estado <> 'CANCELADA'
       and not exists (select 1 from wms.devolucion_casos dc where dc.salida_id = s.id and dc.estado <> 'RECHAZADO')
     order by s.numero desc
     limit 20
  loop
    v_out := v_out || jsonb_build_object('salida_id', r.id, 'salida_numero', r.numero, 'guia', r.guia, 'pedido_numero', r.pedido, 'cliente', r.cliente, 'ruc', r.ruc,
      'entrega', r.entrega, 'lineas', wms._lineas_de_guia(r.id));
  end loop;
  return v_out;
end $$;

revoke execute on all functions in schema wms from public;
grant execute on function wms.ordenes_recientes_para_devolucion() to authenticated;
