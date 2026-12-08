-- 0080 piloto · «Mis rutas»: estados claros y una sola foto, la de la unidad antes de salir (Sebas, 8-dic-2026)
--
-- 1. Ya no se toma foto por pedido: la entrega se registra con quién recibió (nombre y DNI) y la conformidad, sin foto, y la «foto del pedido con la caja abierta»
--    (FOTO_PEDIDO, 0056) deja de aceptarse. Las filas viejas se quedan como están (nada se borra).
-- 2. Una foto general de la unidad (vehículo cargado) antes de salir de ruta: `wms.ruta_fotos_unidad` (solo se agregan filas) y `wms.registrar_foto_unidad`,
--    que la toma quien conduce o ayuda en esa ruta mientras está LIBERADA o EN_RUTA. No bloquea nada. `mis_rutas_del_dia` la devuelve.
-- 3. Los avisos al Jefe de Transporte usan los nombres nuevos: «Rechazado por el cliente» (vio el pedido y no lo aceptó) y «No se pudo entregar» (no llegó a sus manos).
-- Re-ejecutable. Se aplica a mano (nunca al mergear).

-- 1a. La entrega ya no exige foto (el resto de la regla sigue: nombre y DNI de quien recibió).
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'ruta_paradas_eventos_check' and conrelid = 'wms.ruta_paradas_eventos'::regclass) then
    alter table wms.ruta_paradas_eventos drop constraint ruta_paradas_eventos_check;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ruta_paradas_eventos_entrega_check' and conrelid = 'wms.ruta_paradas_eventos'::regclass) then
    alter table wms.ruta_paradas_eventos add constraint ruta_paradas_eventos_entrega_check
      check (evento <> 'ENTREGADO' or (nullif(btrim(coalesce(recibio_nombre, '')), '') is not null and recibio_documento ~ '^[0-9]{8}$'));
  end if;
end $$;

-- 1b y 3. Registrar lo que pasó en la parada: sin foto y sin FOTO_PEDIDO.
create or replace function wms.registrar_evento_parada(p_parada uuid, p_evento text, p_datos jsonb default '{}'::jsonb) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  p wms.ruta_paradas; r wms.rutas; v_id uuid := gen_random_uuid(); v_ev text := upper(btrim(coalesce(p_evento, '')));
  v_motivo text := nullif(btrim(coalesce(p_datos->>'motivo', '')), ''); v_nombre text := nullif(btrim(coalesce(p_datos->>'recibio_nombre', '')), '');
  v_doc text := nullif(btrim(coalesce(p_datos->>'recibio_documento', '')), ''); v_conforme boolean; v_tipo text := nullif(upper(btrim(coalesce(p_datos->>'tipo_diferencia', ''))), '');
  v_detalle text := nullif(btrim(coalesce(p_datos->>'detalle_diferencia', '')), ''); v_terminal boolean; v_llego boolean; v_cliente text; v_pendientes integer;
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
  select exists (select 1 from wms.ruta_paradas_eventos where parada_id = p.id and evento in ('ENTREGADO', 'NO_ENTREGADO', 'RECHAZADO')),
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
    select coalesce(pd.cliente_nombre, sa.cliente_manual->>'razon_social', 'el cliente') into v_cliente
      from wms.ruta_paradas pp left join wms.pedidos_despacho pd on pd.id = pp.pedido_despacho_id left join wms.salidas sa on sa.id = pp.salida_id where pp.id = p.id;
    perform wms._alertar('RETORNO_POR_ORIGINAR', 'jefe_transporte', null, null, 'retorno-parada:' || p.id,
      format('%s en la ruta %s (%s): %s. Origina el retorno desde su Orden de Salida (Devoluciones).', case v_ev when 'RECHAZADO' then 'Rechazado por el cliente' else 'No se pudo entregar' end, r.numero, v_cliente, v_motivo));
  end if;
  -- todas las paradas con resultado: la ruta queda pendiente de cierre (el Jefe de Transporte la cierra como siempre)
  if v_ev in ('ENTREGADO', 'NO_ENTREGADO', 'RECHAZADO') and r.estado = 'EN_RUTA' then
    select count(*) into v_pendientes from wms.ruta_paradas pp where pp.ruta_id = r.id and pp.activa
      and not exists (select 1 from wms.ruta_paradas_eventos e where e.parada_id = pp.id and e.evento in ('ENTREGADO', 'NO_ENTREGADO', 'RECHAZADO'));
    if v_pendientes = 0 then update wms.rutas set estado = 'PENDIENTE_CIERRE' where id = r.id; end if;
  end if;
  perform wms.registrar_audit('parada_evento', 'ruta_paradas', p.id::text, null, jsonb_build_object('evento', v_ev, 'ruta', r.numero, 'conforme', case when v_ev = 'ENTREGADO' then v_conforme end, 'tipo_diferencia', case when v_ev = 'ENTREGADO' and not v_conforme then v_tipo end), v_motivo);
  return v_id;
end $$;

-- 2. La foto de la unidad antes de salir (solo se agregan filas).
create table if not exists wms.ruta_fotos_unidad (
  id uuid primary key default gen_random_uuid(),
  ruta_id uuid not null references wms.rutas(id),
  foto_ref text not null,
  foto_nombre text,
  foto_hash text not null check (foto_hash ~ '^[0-9a-f]{64}$'),
  foto_bytes integer check (foto_bytes is null or foto_bytes > 0),
  foto_tipo text,
  hora timestamptz not null default now(),
  por uuid not null,
  creado_en timestamptz not null default now()
);
alter table wms.ruta_fotos_unidad enable row level security;
create index if not exists ruta_fotos_unidad_ruta_idx on wms.ruta_fotos_unidad (ruta_id, creado_en);
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'wms' and tablename = 'ruta_fotos_unidad' and policyname = 'lectura') then
    create policy lectura on wms.ruta_fotos_unidad for select to authenticated using (wms.es_usuario());
  end if;
end $$;
grant select on wms.ruta_fotos_unidad to authenticated;
do $$ begin if exists (select 1 from pg_trigger where tgname = 'ruta_fotos_unidad_solo_agregar' and tgrelid = 'wms.ruta_fotos_unidad'::regclass and not tgisinternal) then drop trigger ruta_fotos_unidad_solo_agregar on wms.ruta_fotos_unidad; end if; end $$;
create trigger ruta_fotos_unidad_solo_agregar before update or delete on wms.ruta_fotos_unidad for each row execute function wms._solo_agregar();

create or replace function wms.registrar_foto_unidad(p_ruta uuid, p_datos jsonb) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare r wms.rutas; v_id uuid := gen_random_uuid();
begin
  if auth.uid() is null or not wms.tiene_permiso('mis_rutas') then raise exception 'No tienes permiso para registrar la foto de la unidad' using errcode = '42501'; end if;
  select * into r from wms.rutas where id = p_ruta;
  if not found then raise exception 'No encontramos esa ruta' using errcode = 'P0001'; end if;
  if not wms._es_de_la_ruta(r.id) then raise exception 'Esa ruta no es tuya' using errcode = '42501'; end if;
  if r.estado not in ('LIBERADA', 'EN_RUTA') then raise exception 'La foto de la unidad se toma antes de salir (ruta liberada o recién en ruta)' using errcode = 'P0001'; end if;
  if nullif(p_datos->>'foto_ref', '') is null or coalesce(p_datos->>'foto_hash', '') !~ '^[0-9a-f]{64}$' then raise exception 'Falta la foto de la unidad' using errcode = 'P0001'; end if;
  insert into wms.ruta_fotos_unidad (id, ruta_id, foto_ref, foto_nombre, foto_hash, foto_bytes, foto_tipo, por)
  values (v_id, r.id, p_datos->>'foto_ref', p_datos->>'foto_nombre', p_datos->>'foto_hash', nullif(p_datos->>'foto_bytes', '')::integer, p_datos->>'foto_tipo', auth.uid());
  perform wms.registrar_audit('foto_unidad', 'rutas', r.id::text, null, jsonb_build_object('ruta', r.numero, 'foto', p_datos->>'foto_nombre'), null);
  return v_id;
end $$;

-- `mis_rutas_del_dia` devuelve las fotos de la unidad de cada ruta (hora y nombre del archivo).
do $$ begin
  if exists (select 1 from pg_proc p where p.pronamespace = 'wms'::regnamespace and p.proname = 'mis_rutas_del_dia' and pg_get_functiondef(p.oid) like '%fotos_unidad%') then return; end if;
  perform wms._parchar_funcion('mis_rutas_del_dia',
    $v$'conductor', c.nombre, 'auxiliar', a.nombre,$v$,
    $n$'conductor', c.nombre, 'auxiliar', a.nombre,
      'fotos_unidad', coalesce((select jsonb_agg(jsonb_build_object('id', fu.id, 'hora', fu.hora, 'foto_nombre', fu.foto_nombre) order by fu.creado_en) from wms.ruta_fotos_unidad fu where fu.ruta_id = r.id), '[]'::jsonb),$n$);
end $$;

revoke execute on all functions in schema wms from public;
grant execute on function wms.registrar_evento_parada(uuid, text, jsonb), wms.registrar_foto_unidad(uuid, jsonb), wms.mis_rutas_del_dia(date) to authenticated;
