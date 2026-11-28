-- 0071 · WMS · Acta organoléptica de Sandra a la firma de Katia, ficha del producto sin trámites y nombre del producto (reglas 8 a 11 de Gerencia, 27-nov-2026)
--
--   8. Sandra (asistente_dt) guarda el acta como «Borrador» y la deja «Lista para firma de DT» (estado PENDIENTE_DT: solo cambia la etiqueta en pantalla), sin firmar. Sandra PROPONE el
--      destino (`destino_sugerido`); Katia (direccion_tecnica) lo DECIDE al firmar y lo puede cambiar: `wms.firmar_acta_organoleptica(acta, destino, observación)` guarda el destino final
--      (`destino_final`) y llama a `wms.decidir_acta_organoleptica` SIN reescribirla. El único toque a `decidir_acta_organoleptica` es un parche por texto, aislado, que agrega
--      `destino_final` y `guia_dam` al contenido congelado (la huella del acta firmada los cubre). Solo Dirección Técnica firma (igual que antes).
--   9. «N.° de guía/DAM»: el acta muestra la guía del proveedor que trae la solicitud; si falta (por ejemplo, una importación con DAM), Sandra o Katia lo escriben en el acta (`guia_dam`,
--      lo guarda `guardar_acta_organoleptica`). La OC va en su propio campo (fila 9 del formato LS-FR.55.02); eso es de la aplicación, no de la base.
--  10. Excepción EXPRESA a PIL-8 aprobada por Gerencia (Sebas, 27-nov-2026): `wms.renombrar_producto(producto, nombre, motivo)` es la ÚNICA función del WMS que escribe en el catálogo de
--      Compras en modo piloto, y solo `catalogo.productos.descripcion` (nunca el código ni otra columna). Solo Katia y Sandra (no el Administrador). Motivo obligatorio. Historial en
--      `wms.producto_nombre_cambios` (nombre anterior, nuevo, usuario, fecha, motivo), inmutable. Revertir = volver a llamarla con el nombre anterior (la pantalla lo ofrece en el historial).
--      Presentación y principio activo siguen en solo lectura.
--  11. Ficha del producto: Katia y Sandra editan sin firma ni validación adicional (ya era así; el Administrador sigue dejando el producto «por validar»). Completar un dato VACÍO no pide
--      motivo; corregir uno que YA tenía valor pide un motivo corto (parche por texto de `editar_regulatorio`). Aprobar un lote exige solo el registro sanitario vigente y su vencimiento:
--      los campos que bloquean salen del parámetro `ficha_campos_obligatorios` (por defecto «registro_sanitario,rs_vence»), que cambian Dirección Técnica o el Administrador con
--      `wms.cambiar_campos_ficha_obligatorios`; `wms.producto_completo` lo lee (y con él `validar_movimiento`). Dar de baja o rechazar no exige la ficha (sin cambios: solo bloquea Aprobado).
--
-- Aditiva y re-ejecutable. Se aplica a mano (nunca al mergear). Requiere 0035 (`_parchar_funcion`), 0040 y 0041.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Parámetro: qué datos de la ficha bloquean aprobar un lote
-- ─────────────────────────────────────────────────────────────────────────────

insert into wms.parametros (clave, valor, nota) values
  ('ficha_campos_obligatorios', 'registro_sanitario,rs_vence',
   'Datos de la ficha que bloquean aprobar un lote (separados por comas). Siempre incluye registro_sanitario y rs_vence. Opciones: fabricante, forma_presentacion, concentracion, condicion_almacenamiento. Lo cambian Dirección Técnica o el Administrador (Gerencia, 27-nov-2026).')
on conflict (clave) do nothing;

-- Los campos vigentes, en orden fijo. Registro sanitario y su vencimiento van siempre; un nombre desconocido se ignora.
create or replace function wms._campos_ficha_obligatorios() returns text[]
language sql stable security definer set search_path = wms, pg_temp as $$
  select array(
    select t.c from unnest(array['registro_sanitario', 'rs_vence', 'fabricante', 'forma_presentacion', 'concentracion', 'condicion_almacenamiento']) with ordinality as t(c, n)
     where t.c in ('registro_sanitario', 'rs_vence')
        or t.c = any (string_to_array(replace(lower(coalesce((select valor from wms.parametros where clave = 'ficha_campos_obligatorios'), '')), ' ', ''), ','))
     order by t.n)
$$;

-- PIL-8 (0041) pedía los seis datos; ahora solo los del parámetro.
create or replace function wms.producto_completo(p_producto uuid) returns boolean
language sql stable security definer set search_path = wms, pg_temp as $$
  select coalesce((select bool_and(nullif(btrim(to_jsonb(pr) ->> c), '') is not null)
                     from wms.producto_regulatorio pr, unnest(wms._campos_ficha_obligatorios()) as c
                    where pr.producto_id = p_producto), false)
$$;

create or replace function wms.cambiar_campos_ficha_obligatorios(p_campos text) returns text
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  v_validos text[] := array['registro_sanitario', 'rs_vence', 'fabricante', 'forma_presentacion', 'concentracion', 'condicion_almacenamiento'];
  v_pedidos text[] := string_to_array(replace(lower(coalesce(p_campos, '')), ' ', ''), ',');
  v_antes text;
  v_valor text;
  k text;
begin
  if auth.uid() is null or not wms.tiene_rol('direccion_tecnica', 'admin_wms') then
    raise exception 'Solo Dirección Técnica o el Administrador cambian qué datos de la ficha bloquean aprobar un lote' using errcode = '42501';
  end if;
  foreach k in array coalesce(v_pedidos, '{}') loop
    if k <> '' and not (k = any (v_validos)) then
      raise exception 'Ese dato no es de la ficha: %', k using errcode = 'P0001';
    end if;
  end loop;
  select array_to_string(array(select c from unnest(v_validos) with ordinality as t(c, n)
                                 where c in ('registro_sanitario', 'rs_vence') or c = any (v_pedidos) order by n), ',') into v_valor;
  select valor into v_antes from wms.parametros where clave = 'ficha_campos_obligatorios' for update;
  insert into wms.parametros (clave, valor, nota) values ('ficha_campos_obligatorios', v_valor, 'Datos de la ficha que bloquean aprobar un lote')
  on conflict (clave) do update set valor = excluded.valor;
  if v_antes is distinct from v_valor then
    perform wms.registrar_audit('ficha_campos_obligatorios_cambiados', 'parametros', 'ficha_campos_obligatorios',
                                jsonb_build_object('valor', v_antes), jsonb_build_object('valor', v_valor), null);
  end if;
  return v_valor;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Ficha: completar un dato vacío no pide motivo; corregir uno con valor pide un motivo corto
-- ─────────────────────────────────────────────────────────────────────────────
-- Sin motivo, el historial guarda «Dato completado (estaba vacío)» (la columna `motivo` del historial sigue siendo obligatoria). Compatible con la 0008 (go-live): sus parches
-- usan otros textos de la función y su escritura en el historial recibe el mismo motivo por defecto.

-- Re-ejecutable: el texto viejo es prefijo del nuevo, así que cada parche va con su guarda.
do $$ begin
  if position('v_sin_motivo' in pg_get_functiondef('wms.editar_regulatorio(uuid, jsonb, text)'::regprocedure)) > 0 then return; end if;
  perform wms._parchar_funcion('editar_regulatorio', $q$  v_n integer := 0;$q$, $q$  v_n integer := 0;
  v_sin_motivo boolean := false;$q$);
  perform wms._parchar_funcion('editar_regulatorio', $q$  if nullif(trim(p_motivo), '') is null then
    raise exception 'Todo cambio de datos regulatorios necesita su motivo' using errcode = 'P0001';
  end if;$q$, $q$  v_sin_motivo := nullif(trim(p_motivo), '') is null;   -- 0071: completar un dato vacío no pide motivo
  if v_sin_motivo then p_motivo := 'Dato completado (estaba vacío)'; end if;$q$);
  perform wms._parchar_funcion('editar_regulatorio', $q$    if v_antes is not distinct from v_despues then continue; end if;$q$,
    $q$    if v_antes is not distinct from v_despues then continue; end if;
    if v_sin_motivo and v_antes is not null then
      raise exception 'Para corregir un dato que ya tenía valor escribe un motivo corto' using errcode = 'P0001';
    end if;$q$);
  -- Presentación y principio activo (solo con la 0008, en el go-live) se procesan antes del chequeo de arriba: la misma regla, sin tocar el texto que parcha la 0008.
  perform wms._parchar_funcion('editar_regulatorio', $q$    v_despues := nullif(trim(p_datos->>k), '');$q$,
    $q$    if v_sin_motivo and k in ('presentacion', 'principio_activo') and exists (
         select 1 from catalogo.productos cp where cp.id = p_producto
            and nullif(btrim(case k when 'presentacion' then cp.presentacion else cp.principio_activo end), '') is not null
            and nullif(btrim(case k when 'presentacion' then cp.presentacion else cp.principio_activo end), '') is distinct from nullif(trim(p_datos->>k), '')) then
      raise exception 'Para corregir un dato que ya tenía valor escribe un motivo corto' using errcode = 'P0001';
    end if;
    v_despues := nullif(trim(p_datos->>k), '');$q$);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Nombre del producto: la única escritura del WMS en el catálogo de Compras (excepción PIL-8, Gerencia 27-nov-2026)
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists wms.producto_nombre_cambios (
  id bigint generated always as identity primary key,
  producto_id uuid not null,
  nombre_anterior text not null,
  nombre_nuevo text not null check (nullif(btrim(nombre_nuevo), '') is not null),
  usuario uuid not null,
  ts timestamptz not null default now(),
  motivo text not null check (nullif(btrim(motivo), '') is not null)
);
alter table wms.producto_nombre_cambios enable row level security;
create index if not exists producto_nombre_cambios_idx on wms.producto_nombre_cambios (producto_id, id);
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'nombre_cambios_inmutable' and tgrelid = 'wms.producto_nombre_cambios'::regclass) then
    create trigger nombre_cambios_inmutable before update or delete on wms.producto_nombre_cambios for each row execute function wms.trg_inmutable();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'nombre_cambios_inmutable_tr' and tgrelid = 'wms.producto_nombre_cambios'::regclass) then
    create trigger nombre_cambios_inmutable_tr before truncate on wms.producto_nombre_cambios for each statement execute function wms.trg_inmutable();
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'wms' and tablename = 'producto_nombre_cambios' and policyname = 'lectura') then
    create policy lectura on wms.producto_nombre_cambios for select to authenticated using (wms.es_usuario());
  end if;
end $$;
revoke all on wms.producto_nombre_cambios from authenticated;
grant select on wms.producto_nombre_cambios to authenticated;

create or replace function wms.renombrar_producto(p_producto uuid, p_nombre text, p_motivo text) returns boolean
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  v_antes text;
  v_nuevo text := btrim(regexp_replace(coalesce(p_nombre, ''), '\s+', ' ', 'g'));
begin
  if auth.uid() is null or not wms.tiene_rol('direccion_tecnica', 'asistente_dt') then
    raise exception 'Solo Dirección Técnica (Katia) o su asistente (Sandra) cambian el nombre de un producto' using errcode = '42501';
  end if;
  if nullif(btrim(p_motivo), '') is null then
    raise exception 'Escribe el motivo del cambio de nombre' using errcode = 'P0001';
  end if;
  if v_nuevo = '' then raise exception 'Escribe el nombre nuevo del producto' using errcode = 'P0001'; end if;
  if length(v_nuevo) > 200 then raise exception 'El nombre tiene más de 200 caracteres' using errcode = 'P0001'; end if;
  select descripcion into v_antes from catalogo.productos where id = p_producto for update;
  if not found then raise exception 'El producto no existe en el catálogo' using errcode = 'P0001'; end if;
  if v_antes = v_nuevo then return false; end if;
  -- Solo la descripción: ni el código ni ninguna otra columna de Compras.
  update catalogo.productos set descripcion = v_nuevo where id = p_producto;
  insert into wms.producto_nombre_cambios (producto_id, nombre_anterior, nombre_nuevo, usuario, motivo)
  values (p_producto, v_antes, v_nuevo, auth.uid(), btrim(p_motivo));
  perform wms.registrar_audit('producto_renombrado', 'productos', p_producto::text,
                              jsonb_build_object('descripcion', v_antes), jsonb_build_object('descripcion', v_nuevo), btrim(p_motivo));
  return true;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Acta organoléptica: guía/DAM editable y destino final decidido por Dirección Técnica al firmar
-- ─────────────────────────────────────────────────────────────────────────────

alter table wms.actas_organolepticas add column if not exists guia_dam text;
alter table wms.actas_organolepticas add column if not exists destino_final text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'actas_organolepticas_destino_final_check' and conrelid = 'wms.actas_organolepticas'::regclass) then
    alter table wms.actas_organolepticas add constraint actas_organolepticas_destino_final_check check (destino_final in ('APROBADO', 'DEVOLUCION', 'BAJA'));
  end if;
end $$;

do $$ begin
  if position('guia_dam' in pg_get_functiondef('wms.guardar_acta_organoleptica(uuid, jsonb, boolean)'::regprocedure)) = 0 then
  perform wms._parchar_funcion('guardar_acta_organoleptica',
    $q$    conclusion = case when p_datos ? 'conclusion' then nullif(p_datos->>'conclusion', '') else conclusion end,$q$,
    $q$    conclusion = case when p_datos ? 'conclusion' then nullif(p_datos->>'conclusion', '') else conclusion end,
    guia_dam = case when p_datos ? 'guia_dam' then nullif(btrim(p_datos->>'guia_dam'), '') else guia_dam end,$q$);
  perform wms._parchar_funcion('guardar_acta_organoleptica',
    $q$'Para enviarla a Dirección Técnica completa el checklist, el certificado de análisis, el destino y la conclusión'$q$,
    $q$'Para dejarla lista para la firma de DT completa el checklist, el certificado de análisis, el destino y la conclusión'$q$);
  end if;
  -- Único toque a decidir_acta_organoleptica (la 0073 la ampliará): el contenido congelado lleva el destino final y la guía/DAM.
  if position('destino_final' in pg_get_functiondef('wms.decidir_acta_organoleptica(uuid, text, text)'::regprocedure)) = 0 then
  perform wms._parchar_funcion('decidir_acta_organoleptica',
    $q$'destino_sugerido', o.destino_sugerido,$q$,
    $q$'destino_sugerido', o.destino_sugerido, 'destino_final', o.destino_final, 'guia_dam', o.guia_dam,$q$);
  end if;
end $$;

-- Katia firma eligiendo el destino (puede cambiar el que propuso Sandra). Aprobado → APROBADO; Devolución o Baja → BAJAS_RECHAZADOS. La decisión la aplica decidir_acta_organoleptica.
create or replace function wms.firmar_acta_organoleptica(p_acta uuid, p_destino text, p_observacion text default null) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  o wms.actas_organolepticas;
  v_destino text := upper(btrim(coalesce(p_destino, '')));
begin
  if not wms.tiene_rol('direccion_tecnica') then
    raise exception 'Solo Dirección Técnica firma el acta organoléptica' using errcode = '42501';
  end if;
  if v_destino not in ('APROBADO', 'DEVOLUCION', 'BAJA') then
    raise exception 'Elige el destino: Aprobado, Devolución o Baja' using errcode = 'P0001';
  end if;
  select * into o from wms.actas_organolepticas where id = p_acta for update;
  if not found then raise exception 'Acta inexistente' using errcode = 'P0001'; end if;
  if o.estado = 'FIRMADA' then raise exception 'El acta ya está firmada' using errcode = 'P0001'; end if;
  if o.estado <> 'PENDIENTE_DT' then
    raise exception 'El acta todavía no está lista para la firma de DT' using errcode = 'P0001';
  end if;
  update wms.actas_organolepticas set destino_final = v_destino where id = p_acta;
  if o.destino_sugerido is distinct from v_destino then
    perform wms.registrar_audit('acta_organoleptica_destino_cambiado', 'actas_organolepticas', p_acta::text,
                                jsonb_build_object('destino_sugerido', o.destino_sugerido), jsonb_build_object('destino_final', v_destino), p_observacion);
  end if;
  return wms.decidir_acta_organoleptica(p_acta, case when v_destino = 'APROBADO' then 'APROBADO' else 'BAJAS_RECHAZADOS' end, p_observacion);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Permisos (default-deny): la aplicación llama a renombrar_producto, firmar_acta_organoleptica y cambiar_campos_ficha_obligatorios.
-- `_campos_ficha_obligatorios` y `producto_completo` son internas.
-- ─────────────────────────────────────────────────────────────────────────────
revoke execute on all functions in schema wms from public;
grant execute on function wms.renombrar_producto(uuid, text, text), wms.firmar_acta_organoleptica(uuid, text, text),
  wms.cambiar_campos_ficha_obligatorios(text) to authenticated;
