-- 0089 · «Rechazado por el cliente» en Mis rutas: aviso a Natalia y «deshacer rechazo» del conductor (Sebas, 15-dic-2026)
--
-- 1. Cuando el conductor marca «Rechazado por el cliente», a Natalia (aprobador_devoluciones) le llega un aviso en su bandeja de
--    devoluciones en ese momento, aunque el caso después se apruebe solo. El aviso todavía no tiene caso: `devolucion_avisos.caso_id`
--    pasa a ser opcional y el aviso guarda la parada (`parada_id`). Tipos nuevos: RECHAZO_EN_RUTA y RECHAZO_DESHECHO.
-- 2. El conductor puede deshacer el rechazo con un motivo corto (p. ej. «Natalia habló con el cliente y lo acepta»):
--    · solo mientras la ruta no esté cerrada (EN_RUTA o PENDIENTE_CIERRE; si estaba pendiente de cierre, vuelve a EN_RUTA);
--    · no se puede si ya se abrió un caso de devolución de esa orden después del rechazo.
--    Nada se borra: se agrega el evento RECHAZO_DESHECHO, enlazado al rechazo que deshace (`deshace_evento`), y la parada vuelve a
--    «Llegué» para marcar «Entregado». El aviso al Jefe de Transporte («origina el retorno») queda atendido con el motivo.
-- 3. Un rechazo deshecho deja de contar como resultado de la parada (Mis rutas, cierre de la ruta y seguimiento del cliente).
-- Requiere 0080 y 0088. Re-ejecutable. Se aplica a mano (nunca al mergear).

-- 1a. Avisos sin caso todavía (los de la ruta), con la parada de donde salen.
alter table wms.devolucion_avisos alter column caso_id drop not null;
alter table wms.devolucion_avisos add column if not exists parada_id uuid references wms.ruta_paradas(id);
do $$ begin
  -- solo si la lista actual no trae RECHAZO_DESHECHO: re-ejecutada después de la 0092 (que la amplía) no la vuelve a achicar
  if not exists (select 1 from pg_constraint where conname = 'devolucion_avisos_tipo_check' and conrelid = 'wms.devolucion_avisos'::regclass
                 and pg_get_constraintdef(oid) like '%RECHAZO_DESHECHO%') then
    if exists (select 1 from pg_constraint where conname = 'devolucion_avisos_tipo_check' and conrelid = 'wms.devolucion_avisos'::regclass) then
      alter table wms.devolucion_avisos drop constraint devolucion_avisos_tipo_check;
    end if;
    alter table wms.devolucion_avisos add constraint devolucion_avisos_tipo_check check (tipo in ('CASO_NUEVO', 'POR_APROBAR', 'APROBADO', 'EXCEPCION_EN_RUTA', 'CONTEO_VERIFICADO',
      'NOTA_DEMORADA', 'CLIENTE_ENVIO', 'RECHAZO_EN_RUTA', 'RECHAZO_DESHECHO'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'devolucion_avisos_caso_o_parada' and conrelid = 'wms.devolucion_avisos'::regclass) then
    alter table wms.devolucion_avisos add constraint devolucion_avisos_caso_o_parada check (caso_id is not null or parada_id is not null);
  end if;
end $$;

-- 2a. El evento que deshace un rechazo (solo se agregan filas: el rechazo queda en el historial).
alter table wms.ruta_paradas_eventos add column if not exists deshace_evento uuid references wms.ruta_paradas_eventos(id);
create unique index if not exists ruta_paradas_eventos_deshace_uidx on wms.ruta_paradas_eventos (deshace_evento) where deshace_evento is not null;
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'ruta_paradas_eventos_evento_check' and conrelid = 'wms.ruta_paradas_eventos'::regclass) then
    alter table wms.ruta_paradas_eventos drop constraint ruta_paradas_eventos_evento_check;
  end if;
  alter table wms.ruta_paradas_eventos add constraint ruta_paradas_eventos_evento_check
    check (evento in ('LLEGUE', 'ENTREGADO', 'NO_ENTREGADO', 'RECHAZADO', 'INCIDENCIA', 'FOTO_PEDIDO', 'RECHAZO_DESHECHO'));
  if not exists (select 1 from pg_constraint where conname = 'ruta_paradas_eventos_deshace_check' and conrelid = 'wms.ruta_paradas_eventos'::regclass) then
    alter table wms.ruta_paradas_eventos add constraint ruta_paradas_eventos_deshace_check
      check ((evento = 'RECHAZO_DESHECHO') = (deshace_evento is not null) and (evento <> 'RECHAZO_DESHECHO' or nullif(btrim(coalesce(motivo, '')), '') is not null));
  end if;
end $$;

-- ¿Este evento es un resultado que sigue en pie? (un rechazo deshecho ya no lo es)
create or replace function wms._resultado_vigente(p_evento uuid) returns boolean
language sql stable security definer set search_path = wms, pg_temp as $$
  select exists (select 1 from wms.ruta_paradas_eventos e where e.id = p_evento and e.evento in ('ENTREGADO', 'NO_ENTREGADO', 'RECHAZADO')
                   and not exists (select 1 from wms.ruta_paradas_eventos d where d.deshace_evento = e.id))
$$;

-- 1b y 3. Registrar lo que pasó en la parada (0080) + aviso a Natalia en el rechazo + el rechazo deshecho no cuenta como resultado.
create or replace function wms.registrar_evento_parada(p_parada uuid, p_evento text, p_datos jsonb default '{}'::jsonb) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  p wms.ruta_paradas; r wms.rutas; v_id uuid := gen_random_uuid(); v_ev text := upper(btrim(coalesce(p_evento, '')));
  v_motivo text := nullif(btrim(coalesce(p_datos->>'motivo', '')), ''); v_nombre text := nullif(btrim(coalesce(p_datos->>'recibio_nombre', '')), '');
  v_doc text := nullif(btrim(coalesce(p_datos->>'recibio_documento', '')), ''); v_conforme boolean; v_tipo text := nullif(upper(btrim(coalesce(p_datos->>'tipo_diferencia', ''))), '');
  v_detalle text := nullif(btrim(coalesce(p_datos->>'detalle_diferencia', '')), ''); v_terminal boolean; v_llego boolean; v_cliente text; v_pedido text; v_pendientes integer;
begin
  v_conforme := coalesce(nullif(p_datos->>'conforme', '')::boolean, true);
  if auth.uid() is null or not wms.tiene_permiso('mis_rutas') then raise exception 'No tienes permiso para registrar entregas' using errcode = '42501'; end if;
  select * into p from wms.ruta_paradas where id = p_parada;
  if not found or not p.activa then raise exception 'No encontramos esa parada' using errcode = 'P0001'; end if;
  select * into r from wms.rutas where id = p.ruta_id for update;
  if not wms._es_de_la_ruta(r.id) then raise exception 'Esa parada no es de una ruta tuya' using errcode = '42501'; end if;
  if v_ev = 'FOTO_PEDIDO' then raise exception 'Ya no se toma foto por pedido: toma una sola foto de la unidad antes de salir' using errcode = 'P0001'; end if;
  if v_ev not in ('LLEGUE', 'ENTREGADO', 'NO_ENTREGADO', 'RECHAZADO', 'INCIDENCIA') then raise exception 'Evento no válido' using errcode = 'P0001'; end if;
  if r.estado not in ('EN_RUTA', 'PENDIENTE_CIERRE') then raise exception 'La ruta todavía no salió: las entregas se registran cuando está en ruta' using errcode = 'P0001'; end if;
  select exists (select 1 from wms.ruta_paradas_eventos e where e.parada_id = p.id and wms._resultado_vigente(e.id)),
         exists (select 1 from wms.ruta_paradas_eventos where parada_id = p.id and evento = 'LLEGUE')
    into v_terminal, v_llego;
  if v_ev <> 'INCIDENCIA' and v_terminal then raise exception 'Esta parada ya tiene su resultado: no se cambia (si hubo un error, avisa al Jefe de Transporte)' using errcode = 'P0001'; end if;
  if v_ev = 'LLEGUE' and v_llego then raise exception 'Ya marcaste que llegaste a esta parada' using errcode = 'P0001'; end if;
  if v_ev in ('ENTREGADO', 'RECHAZADO') and not v_llego then raise exception 'Primero marca «Llegué» en esta parada' using errcode = 'P0001'; end if;
  if v_ev = 'ENTREGADO' then
    if v_nombre is null or length(v_nombre) < 3 then raise exception 'Escribe el nombre de quien recibió' using errcode = 'P0001'; end if;
    if v_doc is null or v_doc !~ '^[0-9]{8}$' then raise exception 'El DNI de quien recibió tiene 8 números' using errcode = 'P0001'; end if;
    if not v_conforme and (v_tipo is null or v_tipo not in ('CANTIDAD', 'DESCRIPCION', 'LOTE', 'DOCUMENTO')) then raise exception 'Elige qué no coincidió: cantidad, descripción, lote o documento' using errcode = 'P0001'; end if;
  elsif v_ev in ('NO_ENTREGADO', 'RECHAZADO', 'INCIDENCIA') and (v_motivo is null or length(v_motivo) < 5) then
    raise exception 'Cuéntanos el motivo (al menos 5 letras)' using errcode = 'P0001';
  end if;
  insert into wms.ruta_paradas_eventos (id, parada_id, ruta_id, evento, motivo, recibio_nombre, recibio_documento, por, conforme, tipo_diferencia, detalle_diferencia)
  values (v_id, p.id, r.id, v_ev, v_motivo, case when v_ev = 'ENTREGADO' then v_nombre end, case when v_ev = 'ENTREGADO' then v_doc end, auth.uid(),
          case when v_ev = 'ENTREGADO' then v_conforme end, case when v_ev = 'ENTREGADO' and not v_conforme then v_tipo end, case when v_ev = 'ENTREGADO' and not v_conforme then v_detalle end);
  if v_ev in ('NO_ENTREGADO', 'RECHAZADO') then
    select coalesce(pd.cliente_nombre, sa.cliente_manual->>'razon_social', 'el cliente'), coalesce(pd.numero, sa.cliente_manual->>'pedido_numero', sa.numero) into v_cliente, v_pedido
      from wms.ruta_paradas pp left join wms.pedidos_despacho pd on pd.id = pp.pedido_despacho_id left join wms.salidas sa on sa.id = pp.salida_id where pp.id = p.id;
    perform wms._alertar('RETORNO_POR_ORIGINAR', 'jefe_transporte', null, null, 'retorno-parada:' || p.id,
      format('%s en la ruta %s (%s): %s. Origina el retorno desde su Orden de Salida (Devoluciones).', case v_ev when 'RECHAZADO' then 'Rechazado por el cliente' else 'No se pudo entregar' end, r.numero, v_cliente, v_motivo));
    -- A Natalia le llega en el momento, aunque después el caso se apruebe solo (Sebas, 15-dic-2026).
    if v_ev = 'RECHAZADO' then
      insert into wms.devolucion_avisos (caso_id, parada_id, tipo, destino, mensaje)
      values (null, p.id, 'RECHAZO_EN_RUTA', 'aprobador_devoluciones',
        format('Rechazado por el cliente en la ruta %s: %s%s. Motivo: %s. Si hablas con el cliente y lo acepta, el conductor puede deshacer el rechazo mientras la ruta no esté cerrada.',
               r.numero, v_cliente, case when v_pedido is not null then format(' (pedido %s)', v_pedido) else '' end, v_motivo));
    end if;
  end if;
  -- todas las paradas con resultado: la ruta queda pendiente de cierre (el Jefe de Transporte la cierra como siempre)
  if v_ev in ('ENTREGADO', 'NO_ENTREGADO', 'RECHAZADO') and r.estado = 'EN_RUTA' then
    select count(*) into v_pendientes from wms.ruta_paradas pp where pp.ruta_id = r.id and pp.activa
      and not exists (select 1 from wms.ruta_paradas_eventos e where e.parada_id = pp.id and wms._resultado_vigente(e.id));
    if v_pendientes = 0 then update wms.rutas set estado = 'PENDIENTE_CIERRE' where id = r.id; end if;
  end if;
  perform wms.registrar_audit('parada_evento', 'ruta_paradas', p.id::text, null, jsonb_build_object('evento', v_ev, 'ruta', r.numero, 'conforme', case when v_ev = 'ENTREGADO' then v_conforme end, 'tipo_diferencia', case when v_ev = 'ENTREGADO' and not v_conforme then v_tipo end), v_motivo);
  return v_id;
end $$;

-- 2b. El conductor deshace el rechazo (el cliente ya aceptó). La parada vuelve a «Llegué» para marcar «Entregado».
create or replace function wms.deshacer_rechazo_parada(p_parada uuid, p_motivo text) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  p wms.ruta_paradas; r wms.rutas; x wms.ruta_paradas_eventos; v_id uuid := gen_random_uuid(); v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_salida uuid; v_caso text; v_cliente text;
begin
  if auth.uid() is null or not wms.tiene_permiso('mis_rutas') then raise exception 'No tienes permiso para registrar entregas' using errcode = '42501'; end if;
  select * into p from wms.ruta_paradas where id = p_parada;
  if not found or not p.activa then raise exception 'No encontramos esa parada' using errcode = 'P0001'; end if;
  select * into r from wms.rutas where id = p.ruta_id for update;
  if not wms._es_de_la_ruta(r.id) then raise exception 'Esa parada no es de una ruta tuya' using errcode = '42501'; end if;
  if r.estado not in ('EN_RUTA', 'PENDIENTE_CIERRE') then raise exception 'La ruta ya se cerró: el rechazo ya no se puede deshacer' using errcode = 'P0001'; end if;
  select * into x from wms.ruta_paradas_eventos e where e.parada_id = p.id and e.evento = 'RECHAZADO' and wms._resultado_vigente(e.id) order by e.creado_en desc limit 1;
  if not found then raise exception 'Esta parada no tiene un rechazo para deshacer' using errcode = 'P0001'; end if;
  if v_motivo is null or length(v_motivo) < 5 then raise exception 'Cuéntanos por qué se deshace el rechazo (al menos 5 letras)' using errcode = 'P0001'; end if;
  select coalesce(p.salida_id, pd.salida_id), coalesce(pd.cliente_nombre, sa.cliente_manual->>'razon_social', 'el cliente') into v_salida, v_cliente
    from wms.ruta_paradas pp left join wms.pedidos_despacho pd on pd.id = pp.pedido_despacho_id left join wms.salidas sa on sa.id = pp.salida_id where pp.id = p.id;
  select c.numero into v_caso from wms.devolucion_casos c where v_salida is not null and c.salida_id = v_salida and c.creado_en >= x.creado_en order by c.creado_en limit 1;
  if v_caso is not null then
    raise exception 'Ya se abrió el caso de devolución % por este rechazo: ya no se deshace desde aquí (habla con Natalia o el gestor de devoluciones)', v_caso using errcode = 'P0001';
  end if;
  insert into wms.ruta_paradas_eventos (id, parada_id, ruta_id, evento, motivo, por, deshace_evento) values (v_id, p.id, r.id, 'RECHAZO_DESHECHO', v_motivo, auth.uid(), x.id);
  -- la parada vuelve a estar por resolver: si la ruta estaba pendiente de cierre, vuelve a estar en ruta
  if r.estado = 'PENDIENTE_CIERRE' then update wms.rutas set estado = 'EN_RUTA' where id = r.id; end if;
  -- el aviso al Jefe de Transporte («origina el retorno») ya no aplica
  update wms.alertas set estado = 'ATENDIDA', atendida_por = auth.uid(), atendida_en = now(), nota_atencion = 'Rechazo deshecho por el conductor: ' || v_motivo
   where clave = 'retorno-parada:' || p.id and estado = 'ABIERTA';
  insert into wms.devolucion_avisos (caso_id, parada_id, tipo, destino, mensaje)
  values (null, p.id, 'RECHAZO_DESHECHO', 'aprobador_devoluciones', format('Rechazo deshecho en la ruta %s (%s): %s. El conductor puede marcarlo como entregado.', r.numero, v_cliente, v_motivo));
  perform wms.registrar_audit('parada_rechazo_deshecho', 'ruta_paradas', p.id::text, jsonb_build_object('evento', 'RECHAZADO', 'evento_id', x.id, 'motivo', x.motivo),
    jsonb_build_object('evento', 'RECHAZO_DESHECHO', 'ruta', r.numero, 'ruta_reabierta', r.estado = 'PENDIENTE_CIERRE'), v_motivo);
  return v_id;
end $$;

-- 3. El seguimiento del cliente no muestra un rechazo deshecho (misma vista que 0069, con ese filtro).
create or replace view wms.v_seguimiento_pedido with (security_invoker = true) as
select pd.pedido_id, pd.numero,
  (select coalesce(jsonb_agg(jsonb_build_object('estado', h.estado, 'en', h.en) order by h.en, h.estado), '[]'::jsonb) from (
      select 'RECIBIDO'::text estado, s.creada_en en from wms.salidas s where s.id = pd.salida_id and s.estado <> 'CANCELADA'
      union all select 'PREPARANDO', least((select min(op.generada_en) from wms.ordenes_picking op where op.salida_id = pd.salida_id), s.conformada_en)
        from wms.salidas s where s.id = pd.salida_id and s.estado <> 'CANCELADA'
      union all select 'EN_CAMINO', coalesce((select min(m.creado_en) from wms.salida_movimientos m where m.salida_id = pd.salida_id and m.tipo = 'SALIDA'),
                                             (select min(r.salio_en) from wms.ruta_paradas p join wms.rutas r on r.id = p.ruta_id where p.pedido_id = pd.pedido_id and p.activa and r.salio_en is not null))
        from wms.salidas s where s.id = pd.salida_id and s.estado <> 'CANCELADA'
      union all select 'LLEGO', min(ev.creado_en) from wms.ruta_paradas p join wms.ruta_paradas_eventos ev on ev.parada_id = p.id and ev.evento = 'LLEGUE' where p.pedido_id = pd.pedido_id and p.activa having min(ev.creado_en) is not null
      union all select case ev.evento when 'ENTREGADO' then 'ENTREGADO' else 'NO_ENTREGADO' end, ev.creado_en
        from wms.ruta_paradas p join wms.ruta_paradas_eventos ev on ev.parada_id = p.id and ev.evento in ('ENTREGADO', 'NO_ENTREGADO', 'RECHAZADO') where p.pedido_id = pd.pedido_id and p.activa
          and not exists (select 1 from wms.ruta_paradas_eventos d where d.deshace_evento = ev.id)
      union all select 'CANCELADO', pd.importado_en where pd.snapshot->>'estado' = 'CANCELLED'
  ) h where h.en is not null) as hitos
from wms.pedidos_despacho pd where pd.vigente;
revoke all on wms.v_seguimiento_pedido from public, anon;
grant select on wms.v_seguimiento_pedido to authenticated;

do $$ begin
  perform wms._parchar_funcion('_seguimiento_datos',
    $v$ev.parada_id = p.id and ev.evento in ('ENTREGADO', 'NO_ENTREGADO', 'RECHAZADO')))$v$,
    $n$ev.parada_id = p.id and ev.evento in ('ENTREGADO', 'NO_ENTREGADO', 'RECHAZADO') and not exists (select 1 from wms.ruta_paradas_eventos d where d.deshace_evento = ev.id)))$n$);
end $$;

-- `mis_rutas_del_dia` y `ruta_como_la_ve_el_transportista` ya devuelven todos los eventos en orden (con RECHAZO_DESHECHO): la pantalla calcula el estado.

revoke execute on all functions in schema wms from public;
grant execute on function wms.registrar_evento_parada(uuid, text, jsonb), wms.deshacer_rechazo_parada(uuid, text) to authenticated;
