-- 0086 «Pendiente anular esta guía» (14-dic-2026, Sebas): cuando en la carga un pedido se deja fuera de la
-- salida (FUERA, ANULADO o REPROGRAMADO) y ya tenía su guía (o pre-guía), esa guía se tiene que anular.
-- No se cambia la guía (es inmutable): el pendiente se DERIVA de la exclusión registrada después de la guía,
-- y desaparece solo cuando la guía se anula (o la pre-guía se cancela). Re-ejecutable y aditiva.

-- Las guías (o pre-guías) vivas de un pedido que se dejó fuera de la salida después de hacerlas, con el motivo.
create or replace function wms.guias_pendientes_de_anular()
returns table (salida_id uuid, salida_numero text, guia text, es_pre_guia boolean, motivo text, tipo text, desde timestamptz)
language sql stable security definer set search_path = wms, pg_temp as $$
  with guia as (
    select g.salida_id, g.numero as guia, false as pre, g.registrada_en as creada from wms.guias_remision g where g.estado = 'VIGENTE'
    union all
    select n.salida_id, n.serie || '-' || n.numero, true, n.reservado_en from wms.guia_numeros n
     where n.pre_guia and n.estado = 'RESERVADO' and not n.archivado and n.salida_id is not null
       and not exists (select 1 from wms.guias_remision g where g.salida_id = n.salida_id and g.estado = 'VIGENTE')
  )
  select gu.salida_id, s.numero, gu.guia, gu.pre, x.motivo, x.tipo, x.en
    from guia gu
    join wms.salidas s on s.id = gu.salida_id and s.estado <> 'CANCELADA'
    join lateral (select e.motivo, e.tipo, e.en from wms.carga_exclusiones e where e.salida_id = gu.salida_id and e.en >= gu.creada order by e.en desc limit 1) x on true
   where wms.es_usuario()
   order by x.en desc
$$;

-- No se factura una guía pendiente de anular: el pedido no salió con ella.
do $$ begin
  perform wms._parchar_funcion('crear_factura',
    $q$  if v_guia is null then raise exception 'La orden todavía no tiene pre-guía' using errcode = 'P0001'; end if;$q$,
    $q$  if v_guia is null then raise exception 'La orden todavía no tiene pre-guía' using errcode = 'P0001'; end if;
  if exists (select 1 from wms.guias_pendientes_de_anular() pa where pa.salida_id = p_salida) then
    raise exception 'Esta guía está pendiente de anular: el pedido se dejó fuera de la salida. Anúlala; no se factura' using errcode = 'P0001';
  end if;$q$);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
revoke execute on all functions in schema wms from public;
grant execute on function wms.guias_pendientes_de_anular() to authenticated;
