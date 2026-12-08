-- 0081 piloto (Sebas, 8-dic-2026)
--
-- 1. Corregir la fecha y la hora en las actas ya firmadas, sin tocar lo firmado: cada corrección es una fila aparte (solo se agregan filas) con el valor anterior,
--    el nuevo, el motivo, quién y cuándo. El acta se muestra (pantalla, PDF y Excel) con la última corrección de cada dato.
--    · Acta de recepción: el Jefe de Almacén corrige la fecha del acta, la hora de inicio, la hora final y la hora de SU firma; Dirección Técnica, la de SU firma.
--    · Acta organoléptica: Dirección Técnica corrige la fecha y hora de su firma.
--    (El Administrador puede todas, como en el resto del piloto.) Un acta anulada no se corrige.
-- 2. Fotos de la conformidad de despacho: quien da la conformidad adjunta fotos de la mercadería (las que quiera; solo se agregan filas).
-- Re-ejecutable. Se aplica a mano (nunca al mergear).

-- 1. Correcciones de fecha y hora
create table if not exists wms.actas_ajustes_fecha (
  id uuid primary key default gen_random_uuid(),
  acta_tipo text not null check (acta_tipo in ('RECEPCION', 'ORGANOLEPTICA')),
  acta_id uuid not null,
  campo text not null check (campo in ('FECHA_ACTA', 'HORA_INICIO', 'HORA_FIN', 'FIRMA_JEFE_ALMACEN', 'FIRMA_DIRECCION_TECNICA')),
  valor timestamptz not null,
  anterior timestamptz,
  motivo text not null check (length(btrim(motivo)) >= 5),
  por uuid not null,
  creado_en timestamptz not null default now(),
  check (acta_tipo = 'RECEPCION' or campo = 'FIRMA_DIRECCION_TECNICA')
);
alter table wms.actas_ajustes_fecha enable row level security;
create index if not exists actas_ajustes_fecha_acta_idx on wms.actas_ajustes_fecha (acta_tipo, acta_id, creado_en);
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'wms' and tablename = 'actas_ajustes_fecha' and policyname = 'lectura') then
    create policy lectura on wms.actas_ajustes_fecha for select to authenticated using (wms.es_usuario());
  end if;
end $$;
grant select on wms.actas_ajustes_fecha to authenticated;
do $$ begin if exists (select 1 from pg_trigger where tgname = 'actas_ajustes_fecha_solo_agregar' and tgrelid = 'wms.actas_ajustes_fecha'::regclass and not tgisinternal) then drop trigger actas_ajustes_fecha_solo_agregar on wms.actas_ajustes_fecha; end if; end $$;
create trigger actas_ajustes_fecha_solo_agregar before update or delete on wms.actas_ajustes_fecha for each row execute function wms._solo_agregar();

create or replace function wms.ajustar_fecha_acta(p_tipo text, p_acta uuid, p_campo text, p_valor timestamptz, p_motivo text) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  v_tipo text := upper(btrim(coalesce(p_tipo, ''))); v_campo text := upper(btrim(coalesce(p_campo, ''))); v_motivo text := btrim(coalesce(p_motivo, ''));
  r wms.actas_recepcion; o wms.actas_organolepticas; v_anterior timestamptz; v_desde timestamptz := '-infinity'; v_id uuid := gen_random_uuid(); v_numero text;
begin
  if auth.uid() is null then raise exception 'Inicia sesión' using errcode = '42501'; end if;
  if v_tipo not in ('RECEPCION', 'ORGANOLEPTICA') then raise exception 'Acta no válida' using errcode = 'P0001'; end if;
  if v_campo not in ('FECHA_ACTA', 'HORA_INICIO', 'HORA_FIN', 'FIRMA_JEFE_ALMACEN', 'FIRMA_DIRECCION_TECNICA') or (v_tipo = 'ORGANOLEPTICA' and v_campo <> 'FIRMA_DIRECCION_TECNICA') then
    raise exception 'Ese dato no se corrige en esta acta' using errcode = 'P0001';
  end if;
  -- quién corrige qué
  if v_campo = 'FIRMA_DIRECCION_TECNICA' then
    if not wms.tiene_rol('direccion_tecnica') then raise exception 'Solo Dirección Técnica corrige la fecha y hora de su firma' using errcode = '42501'; end if;
  elsif not wms.tiene_rol('jefe_almacen') then raise exception 'Solo el Jefe de Almacén corrige la fecha y las horas del acta y de su firma' using errcode = '42501';
  end if;
  if length(v_motivo) < 5 then raise exception 'Cuéntanos por qué se corrige (al menos 5 letras)' using errcode = 'P0001'; end if;
  if p_valor is null then raise exception 'Escribe la fecha y la hora correctas' using errcode = 'P0001'; end if;
  if p_valor > now() + interval '5 minutes' then raise exception 'La fecha y hora no pueden ser futuras' using errcode = 'P0001'; end if;
  if p_valor < now() - interval '1 year' then raise exception 'La fecha es de hace más de un año: revisa el año' using errcode = 'P0001'; end if;

  -- valor original
  if v_tipo = 'RECEPCION' then
    select * into r from wms.actas_recepcion where id = p_acta for update;
    if not found then raise exception 'No encontramos esa acta' using errcode = 'P0001'; end if;
    if r.estado = 'ANULADA' then raise exception 'El acta está anulada: no se corrige' using errcode = 'P0001'; end if;
    v_numero := r.numero;
    if v_campo like 'FIRMA_%' then
      -- la firma vigente (ronda actual); una corrección hecha antes de esa firma ya no cuenta
      select f.firmado_en into v_anterior from wms.acta_firmas f
       where f.acta_tipo = 'RECEPCION' and f.acta_id = p_acta and f.rol_firma = substring(v_campo from 7) and f.ronda = r.ronda
       order by f.firmado_en desc limit 1;
      if v_anterior is null then raise exception 'Esa firma todavía no está en el acta' using errcode = 'P0001'; end if;
      v_desde := v_anterior;
    else
      v_anterior := case v_campo when 'FECHA_ACTA' then coalesce(r.firmada_en, r.generada_en)
                                 when 'HORA_INICIO' then nullif(r.contenido->'ingreso'->>'hora_inicio', '')::timestamptz
                                 else nullif(r.contenido->'ingreso'->>'hora_fin', '')::timestamptz end;
    end if;
  else
    select * into o from wms.actas_organolepticas where id = p_acta for update;
    if not found then raise exception 'No encontramos esa acta' using errcode = 'P0001'; end if;
    if o.estado <> 'FIRMADA' or o.decidido_en is null then raise exception 'El acta todavía no está firmada por Dirección Técnica' using errcode = 'P0001'; end if;
    v_numero := o.numero;
    v_anterior := o.decidido_en;
  end if;
  -- el valor vigente: la última corrección (si hay)
  select coalesce((select a.valor from wms.actas_ajustes_fecha a
                    where a.acta_tipo = v_tipo and a.acta_id = p_acta and a.campo = v_campo and a.creado_en >= v_desde
                    order by a.creado_en desc limit 1), v_anterior) into v_anterior;

  insert into wms.actas_ajustes_fecha (id, acta_tipo, acta_id, campo, valor, anterior, motivo, por)
  values (v_id, v_tipo, p_acta, v_campo, p_valor, v_anterior, v_motivo, auth.uid());
  perform wms.registrar_audit('ajuste_fecha_acta', case v_tipo when 'RECEPCION' then 'actas_recepcion' else 'actas_organolepticas' end, p_acta::text,
    jsonb_build_object('campo', v_campo, 'valor', v_anterior), jsonb_build_object('campo', v_campo, 'valor', p_valor, 'acta', v_numero), v_motivo);
  return v_id;
end $$;

-- 2. Fotos de la conformidad de despacho
create table if not exists wms.conformidad_fotos (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references wms.ordenes_picking(id),
  foto_ref text not null,
  foto_nombre text,
  foto_hash text not null check (foto_hash ~ '^[0-9a-f]{64}$'),
  foto_bytes integer check (foto_bytes is null or foto_bytes > 0),
  foto_tipo text,
  por uuid not null,
  creado_en timestamptz not null default now()
);
alter table wms.conformidad_fotos enable row level security;
create index if not exists conformidad_fotos_orden_idx on wms.conformidad_fotos (orden_id, creado_en);
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'wms' and tablename = 'conformidad_fotos' and policyname = 'lectura') then
    create policy lectura on wms.conformidad_fotos for select to authenticated using (wms.es_usuario());
  end if;
end $$;
grant select on wms.conformidad_fotos to authenticated;
do $$ begin if exists (select 1 from pg_trigger where tgname = 'conformidad_fotos_solo_agregar' and tgrelid = 'wms.conformidad_fotos'::regclass and not tgisinternal) then drop trigger conformidad_fotos_solo_agregar on wms.conformidad_fotos; end if; end $$;
create trigger conformidad_fotos_solo_agregar before update or delete on wms.conformidad_fotos for each row execute function wms._solo_agregar();

create or replace function wms.registrar_foto_conformidad(p_orden uuid, p_datos jsonb) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare o wms.ordenes_picking; v_id uuid := gen_random_uuid();
begin
  perform wms._exigir_accion('dar_conformidad', 'No tienes permiso para dar la conformidad');
  select * into o from wms.ordenes_picking where id = p_orden;
  if not found then raise exception 'No encontramos esa Orden de Salida' using errcode = 'P0001'; end if;
  if o.estado = 'CANCELADA' then raise exception 'Esa orden está cancelada' using errcode = 'P0001'; end if;
  if o.picker_id = auth.uid() then raise exception 'La conformidad la da otra persona, no quien hizo el picking' using errcode = 'P0001'; end if;
  if nullif(p_datos->>'foto_ref', '') is null or coalesce(p_datos->>'foto_hash', '') !~ '^[0-9a-f]{64}$' then raise exception 'Falta la foto' using errcode = 'P0001'; end if;
  insert into wms.conformidad_fotos (id, orden_id, foto_ref, foto_nombre, foto_hash, foto_bytes, foto_tipo, por)
  values (v_id, o.id, p_datos->>'foto_ref', p_datos->>'foto_nombre', p_datos->>'foto_hash', nullif(p_datos->>'foto_bytes', '')::integer, p_datos->>'foto_tipo', auth.uid());
  perform wms.registrar_audit('foto_conformidad', 'ordenes_picking', o.id::text, null, jsonb_build_object('foto', p_datos->>'foto_nombre'), null);
  return v_id;
end $$;

revoke execute on all functions in schema wms from public;
grant execute on function wms.ajustar_fecha_acta(text, uuid, text, timestamptz, text), wms.registrar_foto_conformidad(uuid, jsonb) to authenticated;
