-- 0072 · WMS · Maestro de transportistas de proveedores (lo llena el Jefe de Transporte) y su uso en el acta de recepción
--
-- Hasta ahora la firma del transportista del acta de recepción pedía nombre, DNI y placa escritos a mano cada vez. Ahora:
--   1. Maestro: empresa de transporte (razón social, RUC de 11 dígitos, contacto), sus vehículos (placa, marca), sus conductores (nombre, DNI de 8 dígitos,
--      licencia) y los proveedores de Compras a los que suele atender (por RUC; el nombre se guarda como referencia). Nada se borra: se desactiva.
--      Lo editan el Jefe de Transporte y el Administrador (`wms.tiene_rol('jefe_transporte')`, que cuenta al Administrador: D-194); lo lee todo el personal.
--   2. En el acta: quien registra la firma del transportista (permiso `ejecutar`, igual que hoy) elige del maestro y se autocompletan nombre, DNI y placa.
--      Si el vehículo o el conductor no existe, lo agrega AHÍ MISMO (`agregar_transportista_desde_acta`: solo agrega, no edita ni desactiva; si la empresa es nueva
--      la crea, y la asocia al proveedor de la solicitud). La firma se sigue dibujando cada vez.
--   3. `firmar_acta_transportista` llama a la firma de siempre (`wms.firmar_acta_recepcion`, SIN cambios: mismo orden, mismas reglas) y, en la misma transacción,
--      deja anotado de qué empresa, vehículo y conductor del maestro salió (`wms.acta_transportista`, inmutable). Si el DNI o la placa escritos no son los del
--      conductor o vehículo elegido, se niega: lo anotado siempre coincide con lo firmado.
-- Aditiva y re-ejecutable. Se aplica a mano (nunca al mergear). Requiere 0004, 0034 y 0039. Termina con el `revoke execute … from public`.

-- ─────────────────────────────────────────────────────────────────────────────
-- Tablas del maestro
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists wms.transportistas (
  id uuid primary key default gen_random_uuid(),
  razon_social text not null check (btrim(razon_social) <> ''),
  ruc text not null check (ruc ~ '^[0-9]{11}$'),
  contacto text,
  activo boolean not null default true,
  creado_por uuid,
  creado_en timestamptz not null default now(),
  actualizado_por uuid,
  actualizado_en timestamptz not null default now()
);
create unique index if not exists transportistas_ruc_uk on wms.transportistas (ruc);

create table if not exists wms.transportista_vehiculos (
  id uuid primary key default gen_random_uuid(),
  transportista_id uuid not null references wms.transportistas(id),
  placa text not null,
  -- La placa se compara sin guiones ni espacios y en mayúsculas («abc 123» = «ABC-123»).
  placa_norm text generated always as (upper(regexp_replace(placa, '[^A-Za-z0-9]', '', 'g'))) stored,
  marca text,
  activo boolean not null default true,
  creado_por uuid,
  creado_en timestamptz not null default now(),
  actualizado_por uuid,
  actualizado_en timestamptz not null default now(),
  constraint transportista_vehiculos_placa_ok check (upper(regexp_replace(placa, '[^A-Za-z0-9]', '', 'g')) ~ '^[A-Z0-9]{5,8}$')
);
create unique index if not exists transportista_vehiculos_placa_uk on wms.transportista_vehiculos (transportista_id, placa_norm);

create table if not exists wms.transportista_conductores (
  id uuid primary key default gen_random_uuid(),
  transportista_id uuid not null references wms.transportistas(id),
  nombre text not null check (btrim(nombre) <> ''),
  dni text not null check (dni ~ '^[0-9]{8}$'),
  licencia text check (licencia is null or licencia ~ '^[A-Z0-9-]{4,20}$'),
  activo boolean not null default true,
  creado_por uuid,
  creado_en timestamptz not null default now(),
  actualizado_por uuid,
  actualizado_en timestamptz not null default now()
);
create unique index if not exists transportista_conductores_dni_uk on wms.transportista_conductores (transportista_id, dni);

-- Proveedores (de Compras, por RUC) que suele atender cada empresa: ordenan la lista del acta (primero las del proveedor de la solicitud).
create table if not exists wms.transportista_proveedores (
  transportista_id uuid not null references wms.transportistas(id),
  ruc text not null check (ruc ~ '^[0-9]{11}$'),
  nombre text,
  activo boolean not null default true,
  actualizado_por uuid,
  actualizado_en timestamptz not null default now(),
  primary key (transportista_id, ruc)
);

-- De qué empresa, vehículo y conductor del maestro salió la firma del transportista de un acta (una por acta; inmutable como la firma).
create table if not exists wms.acta_transportista (
  acta_id uuid primary key references wms.actas_recepcion(id),
  transportista_id uuid references wms.transportistas(id),
  vehiculo_id uuid references wms.transportista_vehiculos(id),
  conductor_id uuid references wms.transportista_conductores(id),
  registrado_por uuid,
  registrado_en timestamptz not null default now(),
  constraint acta_transportista_algo check (coalesce(transportista_id, vehiculo_id, conductor_id) is not null)
);
do $$ begin if exists (select 1 from pg_trigger where tgname = 'acta_transportista_inmutable' and tgrelid = to_regclass('wms.acta_transportista') and not tgisinternal) then
  drop trigger acta_transportista_inmutable on wms.acta_transportista; end if; end $$;
create trigger acta_transportista_inmutable before update or delete on wms.acta_transportista
  for each row execute function wms.trg_inmutable();

-- Auditoría de respaldo del maestro (quién, qué, antes, después), como el resto de la configuración.
do $$ declare t text; begin
  foreach t in array array['transportistas', 'transportista_vehiculos', 'transportista_conductores', 'transportista_proveedores'] loop
    if exists (select 1 from pg_trigger where tgname = 'audit_maestro' and tgrelid = to_regclass('wms.' || t) and not tgisinternal) then
      execute format('drop trigger audit_maestro on wms.%I', t);
    end if;
    execute format('create trigger audit_maestro after insert or update on wms.%I for each row execute function wms.trg_audit()', t);
  end loop;
end $$;

-- RLS: lee el personal; escriben el Jefe de Transporte y el Administrador. El acta_transportista solo la escribe la función de firma.
-- Las políticas se recrean solo si existen (se mira pg_policies: nunca `drop … if exists`, ver tests/db/migraciones.test.ts).
do $$ declare t text; p text; begin
  foreach t in array array['transportistas', 'transportista_vehiculos', 'transportista_conductores', 'transportista_proveedores', 'acta_transportista'] loop
    execute format('alter table wms.%I enable row level security', t);
    for p in select policyname from pg_policies where schemaname = 'wms' and tablename = t and policyname in ('lectura', 'escritura_alta', 'escritura_cambio') loop
      execute format('drop policy %I on wms.%I', p, t);
    end loop;
    execute format('create policy lectura on wms.%I for select to authenticated using (wms.es_usuario())', t);
    execute format('revoke all on wms.%I from anon, public', t);
    execute format('grant select on wms.%I to authenticated', t);
  end loop;
  foreach t in array array['transportistas', 'transportista_vehiculos', 'transportista_conductores', 'transportista_proveedores'] loop
    execute format('create policy escritura_alta on wms.%I for insert to authenticated with check (wms.tiene_rol(''jefe_transporte''))', t);
    execute format('create policy escritura_cambio on wms.%I for update to authenticated using (wms.tiene_rol(''jefe_transporte'')) with check (wms.tiene_rol(''jefe_transporte''))', t);
    execute format('grant insert, update on wms.%I to authenticated', t);
  end loop;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Funciones
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function wms._exigir_jefe_transporte() returns void
language plpgsql stable security definer set search_path = wms, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Sesión requerida' using errcode = '42501'; end if;
  if not wms.tiene_rol('jefe_transporte') then
    raise exception 'Solo el Jefe de Transporte (o el Administrador) edita el maestro de transportistas' using errcode = '42501';
  end if;
end $$;

create or replace function wms._placa_ok(p text) returns text
language sql immutable set search_path = pg_catalog as $$
  select case when upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')) ~ '^[A-Z0-9]{5,8}$' then upper(btrim(regexp_replace(p, '\s+', '', 'g'))) end
$$;

-- Empresa: alta (p_id null) o cambio. El RUC no se repite.
create or replace function wms.guardar_transportista(p_id uuid, p_razon_social text, p_ruc text, p_contacto text, p_activo boolean default true) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare v_id uuid; v_razon text := btrim(coalesce(p_razon_social, '')); v_ruc text := btrim(coalesce(p_ruc, ''));
begin
  perform wms._exigir_jefe_transporte();
  if v_razon = '' then raise exception 'Escribe la razón social de la empresa de transporte' using errcode = 'P0001'; end if;
  if v_ruc !~ '^[0-9]{11}$' then raise exception 'El RUC tiene 11 dígitos' using errcode = 'P0001'; end if;
  if exists (select 1 from wms.transportistas t where t.ruc = v_ruc and t.id is distinct from p_id) then
    raise exception 'Ya existe una empresa de transporte con el RUC %', v_ruc using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into wms.transportistas (razon_social, ruc, contacto, activo, creado_por, actualizado_por)
    values (v_razon, v_ruc, nullif(btrim(coalesce(p_contacto, '')), ''), coalesce(p_activo, true), auth.uid(), auth.uid()) returning id into v_id;
  else
    update wms.transportistas set razon_social = v_razon, ruc = v_ruc, contacto = nullif(btrim(coalesce(p_contacto, '')), ''), activo = coalesce(p_activo, true),
           actualizado_por = auth.uid(), actualizado_en = now()
     where id = p_id returning id into v_id;
    if v_id is null then raise exception 'No encontramos esa empresa de transporte' using errcode = 'P0001'; end if;
  end if;
  return v_id;
end $$;

create or replace function wms.guardar_vehiculo_transportista(p_id uuid, p_transportista uuid, p_placa text, p_marca text, p_activo boolean default true) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare v_id uuid; v_placa text := wms._placa_ok(p_placa);
begin
  perform wms._exigir_jefe_transporte();
  if not exists (select 1 from wms.transportistas where id = p_transportista) then raise exception 'No encontramos esa empresa de transporte' using errcode = 'P0001'; end if;
  if v_placa is null then raise exception 'La placa tiene entre 5 y 8 letras o números (por ejemplo ABC-123)' using errcode = 'P0001'; end if;
  if exists (select 1 from wms.transportista_vehiculos v where v.transportista_id = p_transportista and v.placa_norm = upper(regexp_replace(v_placa, '[^A-Za-z0-9]', '', 'g')) and v.id is distinct from p_id) then
    raise exception 'Esa empresa ya tiene un vehículo con la placa %', v_placa using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into wms.transportista_vehiculos (transportista_id, placa, marca, activo, creado_por, actualizado_por)
    values (p_transportista, v_placa, nullif(btrim(coalesce(p_marca, '')), ''), coalesce(p_activo, true), auth.uid(), auth.uid()) returning id into v_id;
  else
    update wms.transportista_vehiculos set placa = v_placa, marca = nullif(btrim(coalesce(p_marca, '')), ''), activo = coalesce(p_activo, true), actualizado_por = auth.uid(), actualizado_en = now()
     where id = p_id and transportista_id = p_transportista returning id into v_id;
    if v_id is null then raise exception 'No encontramos ese vehículo en esa empresa' using errcode = 'P0001'; end if;
  end if;
  return v_id;
end $$;

create or replace function wms.guardar_conductor_transportista(p_id uuid, p_transportista uuid, p_nombre text, p_dni text, p_licencia text, p_activo boolean default true) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare v_id uuid; v_nombre text := btrim(coalesce(p_nombre, '')); v_dni text := btrim(coalesce(p_dni, '')); v_lic text := nullif(upper(btrim(coalesce(p_licencia, ''))), '');
begin
  perform wms._exigir_jefe_transporte();
  if not exists (select 1 from wms.transportistas where id = p_transportista) then raise exception 'No encontramos esa empresa de transporte' using errcode = 'P0001'; end if;
  if v_nombre = '' then raise exception 'Escribe el nombre del conductor' using errcode = 'P0001'; end if;
  if v_dni !~ '^[0-9]{8}$' then raise exception 'El DNI tiene 8 dígitos' using errcode = 'P0001'; end if;
  if v_lic is not null and v_lic !~ '^[A-Z0-9-]{4,20}$' then raise exception 'La licencia tiene entre 4 y 20 letras o números' using errcode = 'P0001'; end if;
  if exists (select 1 from wms.transportista_conductores c where c.transportista_id = p_transportista and c.dni = v_dni and c.id is distinct from p_id) then
    raise exception 'Esa empresa ya tiene un conductor con el DNI %', v_dni using errcode = 'P0001';
  end if;
  if p_id is null then
    insert into wms.transportista_conductores (transportista_id, nombre, dni, licencia, activo, creado_por, actualizado_por)
    values (p_transportista, v_nombre, v_dni, v_lic, coalesce(p_activo, true), auth.uid(), auth.uid()) returning id into v_id;
  else
    update wms.transportista_conductores set nombre = v_nombre, dni = v_dni, licencia = v_lic, activo = coalesce(p_activo, true), actualizado_por = auth.uid(), actualizado_en = now()
     where id = p_id and transportista_id = p_transportista returning id into v_id;
    if v_id is null then raise exception 'No encontramos ese conductor en esa empresa' using errcode = 'P0001'; end if;
  end if;
  return v_id;
end $$;

-- Asocia (o deja de asociar, sin borrar) un proveedor de Compras a la empresa de transporte.
create or replace function wms.asociar_proveedor_transportista(p_transportista uuid, p_ruc text, p_nombre text, p_activo boolean default true) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare v_ruc text := btrim(coalesce(p_ruc, ''));
begin
  perform wms._exigir_jefe_transporte();
  if not exists (select 1 from wms.transportistas where id = p_transportista) then raise exception 'No encontramos esa empresa de transporte' using errcode = 'P0001'; end if;
  if v_ruc !~ '^[0-9]{11}$' then raise exception 'El RUC del proveedor tiene 11 dígitos' using errcode = 'P0001'; end if;
  insert into wms.transportista_proveedores (transportista_id, ruc, nombre, activo, actualizado_por)
  values (p_transportista, v_ruc, nullif(btrim(coalesce(p_nombre, '')), ''), coalesce(p_activo, true), auth.uid())
  on conflict (transportista_id, ruc) do update set nombre = coalesce(excluded.nombre, wms.transportista_proveedores.nombre), activo = excluded.activo,
     actualizado_por = auth.uid(), actualizado_en = now();
end $$;

-- Desde el acta: quien registra la firma del transportista agrega lo que falta (empresa, vehículo, conductor). Solo AGREGA (si ya existe, lo reutiliza; no lo edita).
-- Solo con el acta en borrador y sin la firma del transportista todavía. La empresa queda asociada al proveedor de la solicitud.
create or replace function wms.agregar_transportista_desde_acta(
  p_acta uuid, p_transportista uuid, p_razon_social text, p_ruc text,
  p_placa text, p_marca text, p_nombre text, p_dni text, p_licencia text) returns jsonb
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  a record; v_emp uuid := p_transportista; v_veh uuid; v_con uuid; v_placa text; v_dni text := btrim(coalesce(p_dni, '')); v_nombre text := btrim(coalesce(p_nombre, ''));
  v_lic text := nullif(upper(btrim(coalesce(p_licencia, ''))), ''); v_ruc text := btrim(coalesce(p_ruc, ''));
begin
  if auth.uid() is null then raise exception 'Sesión requerida' using errcode = '42501'; end if;
  if not wms.tiene_permiso('ejecutar') then
    raise exception 'Solo el personal de almacén registra al transportista del acta' using errcode = '42501';
  end if;
  select ar.id, ar.estado, coalesce(s.contraparte_ruc, i.contraparte_ruc) as prov_ruc, coalesce(s.contraparte_nombre, i.contraparte_nombre) as prov_nombre
    into a from wms.actas_recepcion ar join wms.ingresos i on i.id = ar.ingreso_id left join wms.solicitudes_ingreso s on s.id = i.solicitud_id
   where ar.id = p_acta;
  if not found then raise exception 'Acta inexistente' using errcode = 'P0001'; end if;
  if a.estado <> 'BORRADOR' or exists (select 1 from wms.acta_firmas f where f.acta_tipo = 'RECEPCION' and f.acta_id = p_acta and f.rol_firma = 'TRANSPORTISTA') then
    raise exception 'Esta acta ya tiene la firma del transportista: el maestro se completa desde Transportistas' using errcode = 'P0001';
  end if;

  if v_emp is null then
    if btrim(coalesce(p_razon_social, '')) = '' then raise exception 'Escribe la razón social de la empresa de transporte' using errcode = 'P0001'; end if;
    if v_ruc !~ '^[0-9]{11}$' then raise exception 'El RUC tiene 11 dígitos' using errcode = 'P0001'; end if;
    select id into v_emp from wms.transportistas where ruc = v_ruc;
    if v_emp is null then
      insert into wms.transportistas (razon_social, ruc, creado_por, actualizado_por) values (btrim(p_razon_social), v_ruc, auth.uid(), auth.uid()) returning id into v_emp;
    end if;
  elsif not exists (select 1 from wms.transportistas where id = v_emp and activo) then
    raise exception 'Esa empresa de transporte no existe o está desactivada' using errcode = 'P0001';
  end if;

  if nullif(btrim(coalesce(p_placa, '')), '') is not null then
    v_placa := wms._placa_ok(p_placa);
    if v_placa is null then raise exception 'La placa tiene entre 5 y 8 letras o números (por ejemplo ABC-123)' using errcode = 'P0001'; end if;
    select id into v_veh from wms.transportista_vehiculos where transportista_id = v_emp and placa_norm = upper(regexp_replace(v_placa, '[^A-Za-z0-9]', '', 'g'));
    if v_veh is null then
      insert into wms.transportista_vehiculos (transportista_id, placa, marca, creado_por, actualizado_por)
      values (v_emp, v_placa, nullif(btrim(coalesce(p_marca, '')), ''), auth.uid(), auth.uid()) returning id into v_veh;
    end if;
  end if;

  if v_dni <> '' or v_nombre <> '' then
    if v_dni !~ '^[0-9]{8}$' then raise exception 'El DNI tiene 8 dígitos' using errcode = 'P0001'; end if;
    if v_lic is not null and v_lic !~ '^[A-Z0-9-]{4,20}$' then raise exception 'La licencia tiene entre 4 y 20 letras o números' using errcode = 'P0001'; end if;
    select id into v_con from wms.transportista_conductores where transportista_id = v_emp and dni = v_dni;
    if v_con is null then
      if v_nombre = '' then raise exception 'Escribe el nombre del conductor' using errcode = 'P0001'; end if;
      insert into wms.transportista_conductores (transportista_id, nombre, dni, licencia, creado_por, actualizado_por)
      values (v_emp, v_nombre, v_dni, v_lic, auth.uid(), auth.uid()) returning id into v_con;
    end if;
  end if;

  if a.prov_ruc is not null and a.prov_ruc ~ '^[0-9]{11}$' then
    insert into wms.transportista_proveedores (transportista_id, ruc, nombre, actualizado_por) values (v_emp, a.prov_ruc, a.prov_nombre, auth.uid())
    on conflict (transportista_id, ruc) do nothing;
  end if;
  perform wms.registrar_audit('transportista_agregado_desde_acta', 'transportistas', v_emp::text, null,
    jsonb_build_object('acta', p_acta, 'vehiculo', v_veh, 'conductor', v_con), null);
  return jsonb_build_object('transportista_id', v_emp, 'vehiculo_id', v_veh, 'conductor_id', v_con);
end $$;

-- La firma del transportista elegido del maestro: la firma de siempre (`firmar_acta_recepcion`, que exige el orden y el permiso) y, en la misma transacción,
-- de qué empresa, vehículo y conductor salió. Lo anotado tiene que coincidir con lo firmado (DNI del conductor, placa del vehículo).
create or replace function wms.firmar_acta_transportista(
  p_acta uuid, p_transportista uuid, p_vehiculo uuid, p_conductor uuid,
  p_nombre text, p_dni text, p_placa text, p_imagen text) returns jsonb
language plpgsql security definer set search_path = wms, pg_temp as $$
declare v_emp uuid := p_transportista; v record; c record; r jsonb;
begin
  if auth.uid() is null then raise exception 'Sesión requerida' using errcode = '42501'; end if;
  if not wms.tiene_permiso('ejecutar') then
    raise exception 'Solo el personal de almacén registra la firma del transportista' using errcode = '42501';
  end if;
  if p_conductor is not null then
    select * into c from wms.transportista_conductores where id = p_conductor;
    if not found or not c.activo then raise exception 'Ese conductor no está en el maestro o está desactivado' using errcode = 'P0001'; end if;
    if c.dni <> btrim(coalesce(p_dni, '')) then raise exception 'El DNI no es el del conductor elegido del maestro' using errcode = 'P0001'; end if;
    if v_emp is not null and c.transportista_id <> v_emp then raise exception 'Ese conductor es de otra empresa de transporte' using errcode = 'P0001'; end if;
    v_emp := c.transportista_id;
  end if;
  if p_vehiculo is not null then
    select * into v from wms.transportista_vehiculos where id = p_vehiculo;
    if not found or not v.activo then raise exception 'Ese vehículo no está en el maestro o está desactivado' using errcode = 'P0001'; end if;
    if v.placa_norm <> upper(regexp_replace(coalesce(p_placa, ''), '[^A-Za-z0-9]', '', 'g')) then raise exception 'La placa no es la del vehículo elegido del maestro' using errcode = 'P0001'; end if;
    if v_emp is not null and v.transportista_id <> v_emp then raise exception 'Ese vehículo es de otra empresa de transporte' using errcode = 'P0001'; end if;
    v_emp := v.transportista_id;
  end if;
  if v_emp is not null and not exists (select 1 from wms.transportistas where id = v_emp and activo) then
    raise exception 'Esa empresa de transporte no existe o está desactivada' using errcode = 'P0001';
  end if;

  r := wms.firmar_acta_recepcion(p_acta, 'TRANSPORTISTA', p_nombre, p_dni, p_placa, p_imagen);

  if v_emp is not null then
    insert into wms.acta_transportista (acta_id, transportista_id, vehiculo_id, conductor_id, registrado_por)
    values (p_acta, v_emp, p_vehiculo, p_conductor, auth.uid());
    perform wms.registrar_audit('acta_transportista_del_maestro', 'actas_recepcion', p_acta::text, null,
      jsonb_build_object('transportista', v_emp, 'vehiculo', p_vehiculo, 'conductor', p_conductor), null);
  end if;
  return r;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Permisos de ejecución (default-deny)
-- ─────────────────────────────────────────────────────────────────────────────

grant execute on function
  wms.guardar_transportista(uuid, text, text, text, boolean),
  wms.guardar_vehiculo_transportista(uuid, uuid, text, text, boolean),
  wms.guardar_conductor_transportista(uuid, uuid, text, text, text, boolean),
  wms.asociar_proveedor_transportista(uuid, text, text, boolean),
  wms.agregar_transportista_desde_acta(uuid, uuid, text, text, text, text, text, text, text),
  wms.firmar_acta_transportista(uuid, uuid, uuid, uuid, text, text, text, text)
to authenticated;
revoke execute on all functions in schema wms from public;
