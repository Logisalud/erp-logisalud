-- 0073 · WMS · Traslado a Aprobados como tarea, firma guardada en el perfil e Inicio con «Faltan tus firmas» (reglas 3, 6 y 7 de Gerencia, 28-nov-2026)
--
--   3. Traslado a Aprobados: cuando Dirección Técnica firma el acta organoléptica y el lote queda Aprobado, nace UNA tarea por lote
--      («Mover a su ubicación definitiva») en `wms.tareas_traslado`, con su hora de creación, y un aviso inmediato al Jefe de Almacén
--      (alerta TRASLADO_POR_HACER). El recordatorio a las 24 h es el de siempre (D-28b: `revisar_por_trasladar`, parámetro
--      `plazo_por_trasladar_horas`). La tarea la ejecuta cualquier auxiliar o jefe con el movimiento de siempre (`ejecutar_movimiento`) y la
--      verifica OTRA persona (`revisar_movimiento`, sin cambiar sus reglas). Se cierra sola cuando lo movido se verifica y no queda nada del lote
--      Aprobado fuera del área de Aprobados (parche aislado al final de `revisar_movimiento`); su aviso queda atendido. Mientras tanto no se puede
--      reservar ni picar (ya era así: `_candidatos` y `disponibilidad_por_lote` solo leen el área APROBADOS; la prueba lo fija).
--      ADR-lite: la tarea se PERSISTE (y no solo se deriva) porque necesita su hora de creación, su cierre y su orden de movimiento para
--      auditarla; lo que falta mover y el destino sugerido se calculan en la aplicación desde los saldos (`domain/traslado.ts`).
--   6. Firma guardada: `wms.firmas_usuario` (una vigente por persona, historial de reemplazos). La primera vez la persona la dibuja y se guarda
--      (`wms.guardar_mi_firma`, que toma SIEMPRE auth.uid(); nunca un id del cliente). Después, al firmar el acta de recepción como responsable de
--      conteo, Jefe de Almacén o Dirección Técnica, y el acta organoléptica como Dirección Técnica, la base copia en `acta_firmas` la referencia y
--      la huella de la firma vigente de QUIEN TIENE LA SESIÓN (parches aislados a `firmar_acta_recepcion` y `decidir_acta_organoleptica`).
--      RLS: cada persona lee solo su fila. El transportista sigue dibujando cada vez (sin cambios).
--   7. «Faltan tus firmas» en Inicio: no necesita base (se arma con las actas y sus firmas que la aplicación ya lee).
--
-- Aditiva y re-ejecutable. Se aplica a mano (nunca al mergear). Requiere 0004, 0005, 0007, 0039, 0040 (`_ampliar_check_in`), 0041 (`_parchar_funcion`) y 0071.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Tareas de traslado a Aprobados
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists wms.tareas_traslado (
  id uuid primary key default gen_random_uuid(),
  acta_organoleptica_id uuid not null unique references wms.actas_organolepticas(id),
  procedencia_id uuid not null references wms.ingreso_lotes(id),
  producto_id uuid not null,
  lote_id uuid not null references wms.lotes(id),
  propietario_id uuid not null references wms.propietarios(id),
  cantidad integer not null check (cantidad > 0),     -- lo aprobado por trasladar al nacer la tarea
  creada_en timestamptz not null default now(),
  cerrada_en timestamptz,
  orden_movimiento_id uuid references wms.ordenes_movimiento(id)   -- la verificación que la cerró
);
alter table wms.tareas_traslado enable row level security;
create index if not exists tareas_traslado_abiertas on wms.tareas_traslado (creada_en) where cerrada_en is null;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'wms' and tablename = 'tareas_traslado' and policyname = 'lectura') then
    create policy lectura on wms.tareas_traslado for select to authenticated using (wms.es_usuario());
  end if;
end $$;
revoke all on wms.tareas_traslado from authenticated;
grant select on wms.tareas_traslado to authenticated;

select wms._ampliar_check_in('wms.alertas', 'alertas_tipo_check', 'tipo', array['TRASLADO_POR_HACER']);

-- Nace al aprobarse el lote (la llama `decidir_acta_organoleptica`, que corre como Dirección Técnica). Interna.
create or replace function wms._crear_tarea_traslado(p_acta uuid) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  o wms.actas_organolepticas;
  v_id uuid;
  v_cant integer;
  v_lote wms.lotes;
  v_prod text;
begin
  select * into o from wms.actas_organolepticas where id = p_acta;
  if not found or o.decision is distinct from 'APROBADO' then return null; end if;
  select coalesce(sum(s.cantidad), 0)::integer into v_cant
    from wms.saldos s join wms.posiciones ps on ps.id = s.posicion_id and ps.tipo_area <> 'APROBADOS'
   where s.procedencia_id = o.ingreso_lote_id and s.estado = 'APROBADO' and s.cantidad > 0;
  if v_cant <= 0 then return null; end if;
  select lt.* into v_lote from wms.lotes lt join wms.ingreso_lotes il on il.lote_id = lt.id where il.id = o.ingreso_lote_id;
  insert into wms.tareas_traslado (acta_organoleptica_id, procedencia_id, producto_id, lote_id, propietario_id, cantidad)
  values (p_acta, o.ingreso_lote_id, v_lote.producto_id, v_lote.id, v_lote.propietario_id, v_cant)
  on conflict (acta_organoleptica_id) do nothing
  returning id into v_id;
  if v_id is null then return null; end if;
  select descripcion into v_prod from catalogo.productos where id = v_lote.producto_id;
  perform wms._alertar('TRASLADO_POR_HACER', 'jefe_almacen', o.ingreso_id, v_lote.producto_id, 'traslado-tarea:' || v_id,
    format('%s (lote %s, %s unidades) ya está Aprobado: muévelo a su ubicación definitiva en Aprobados. Lo mueve un auxiliar o un jefe y lo verifica otra persona.',
           coalesce(v_prod, 'Producto'), v_lote.codigo, v_cant), v_lote.codigo);
  perform wms.registrar_audit('tarea_traslado_creada', 'tareas_traslado', v_id::text, null,
    jsonb_build_object('acta', o.numero, 'lote', v_lote.codigo, 'cantidad', v_cant), null);
  return v_id;
end $$;

-- Cierra las tareas que ya no tienen nada del lote Aprobado fuera de Aprobados (lo movido ya se verificó). Interna.
create or replace function wms._cerrar_tareas_traslado(p_orden uuid default null) returns integer
language plpgsql security definer set search_path = wms, pg_temp as $$
declare v_n integer := 0; t record;
begin
  for t in
    update wms.tareas_traslado tt set cerrada_en = now(), orden_movimiento_id = p_orden
     where tt.cerrada_en is null
       and not exists (select 1 from wms.saldos s join wms.posiciones ps on ps.id = s.posicion_id and ps.tipo_area <> 'APROBADOS'
                        where s.procedencia_id = tt.procedencia_id and s.lote_id = tt.lote_id and s.estado = 'APROBADO' and s.cantidad > 0)
    returning tt.id
  loop
    update wms.alertas set estado = 'ATENDIDA', atendida_por = auth.uid(), atendida_en = now(), nota_atencion = 'Trasladado a Aprobados y verificado'
     where clave = 'traslado-tarea:' || t.id and estado = 'ABIERTA';
    perform wms.registrar_audit('tarea_traslado_cerrada', 'tareas_traslado', t.id::text, null, jsonb_build_object('orden', p_orden), null);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

do $$ begin
  -- Nace con la aprobación (la firma de Katia llega aquí por `firmar_acta_organoleptica`).
  if position('_crear_tarea_traslado' in pg_get_functiondef('wms.decidir_acta_organoleptica(uuid, text, text)'::regprocedure)) = 0 then
    perform wms._parchar_funcion('decidir_acta_organoleptica',
      $q$    jsonb_build_object('decision', p_decision, 'hash', wms._hash(v_cont), 'movimiento_id', v_mov), p_observacion);
  return v_mov;$q$,
      $q$    jsonb_build_object('decision', p_decision, 'hash', wms._hash(v_cont), 'movimiento_id', v_mov), p_observacion);
  if p_decision = 'APROBADO' then perform wms._crear_tarea_traslado(p_acta); end if;   -- 0073: tarea «Mover a su ubicación definitiva»
  return v_mov;$q$);
  end if;
  -- Se cierra cuando lo movido se verifica (las reglas de quién verifica no cambian).
  if position('_cerrar_tareas_traslado' in pg_get_functiondef('wms.revisar_movimiento(uuid, jsonb)'::regprocedure)) = 0 then
    perform wms._parchar_funcion('revisar_movimiento',
      $q$    update wms.ordenes_movimiento_lineas set verificacion = 'CONFIRMADA', verificador_id = auth.uid(), verificada_en = now(), movimiento_id = v_mov where id = any (v_ok);$q$,
      $q$    update wms.ordenes_movimiento_lineas set verificacion = 'CONFIRMADA', verificador_id = auth.uid(), verificada_en = now(), movimiento_id = v_mov where id = any (v_ok);
    perform wms._cerrar_tareas_traslado(p_orden);   -- 0073: la tarea de traslado se cierra con lo verificado$q$);
  end if;
  -- La revisión periódica (D-28b) también barre las tareas cuyo stock salió por otro camino (por ejemplo, una baja).
  if position('_cerrar_tareas_traslado' in pg_get_functiondef('wms.revisar_por_trasladar()'::regprocedure)) = 0 then
    perform wms._parchar_funcion('revisar_por_trasladar',
      $q$  if not wms.es_usuario() then raise exception 'Sin permiso' using errcode = '42501'; end if;$q$,
      $q$  if not wms.es_usuario() then raise exception 'Sin permiso' using errcode = '42501'; end if;
  perform wms._cerrar_tareas_traslado(null);   -- 0073$q$);
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Firma guardada en el perfil
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists wms.firmas_usuario (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  imagen_ref text not null,
  imagen_hash text not null,
  vigente boolean not null default true,
  creada_en timestamptz not null default now(),
  constraint firmas_usuario_ref_formato check (imagen_ref ~ '^firmas/[0-9a-f]{16}-[0-9a-f]{64}\.png$' and imagen_hash = substring(imagen_ref from '([0-9a-f]{64})\.png$'))
);
alter table wms.firmas_usuario enable row level security;
create unique index if not exists firmas_usuario_una_vigente on wms.firmas_usuario (user_id) where vigente;
-- Solo su dueño la ve y la cambia. La aplicación escribe SOLO por `guardar_mi_firma`; las políticas de escritura quedan como segunda barrera.
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'wms' and tablename = 'firmas_usuario' and policyname = 'solo_su_duenio_lee') then
    create policy solo_su_duenio_lee on wms.firmas_usuario for select to authenticated using (user_id = auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'wms' and tablename = 'firmas_usuario' and policyname = 'solo_su_duenio_crea') then
    create policy solo_su_duenio_crea on wms.firmas_usuario for insert to authenticated with check (user_id = auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'wms' and tablename = 'firmas_usuario' and policyname = 'solo_su_duenio_cambia') then
    create policy solo_su_duenio_cambia on wms.firmas_usuario for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
  end if;
end $$;
revoke all on wms.firmas_usuario from authenticated;
grant select on wms.firmas_usuario to authenticated;

-- Guarda (o reemplaza) la firma de QUIEN TIENE LA SESIÓN. La imagen ya está en el Storage; aquí llega su referencia con la huella dentro.
create or replace function wms.guardar_mi_firma(p_imagen text) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  v_user uuid := auth.uid();
  v_hash text := substring(coalesce(p_imagen, '') from '^firmas/[0-9a-f]{16}-([0-9a-f]{64})\.png$');
  v_antes wms.firmas_usuario;
  v_id uuid;
begin
  if v_user is null or not wms.es_usuario() then raise exception 'Sesión requerida' using errcode = '42501'; end if;
  if v_hash is null then raise exception 'Dibuja tu firma y pulsa «Listo» antes de guardarla' using errcode = 'P0001'; end if;
  select * into v_antes from wms.firmas_usuario where user_id = v_user and vigente for update;
  if found and v_antes.imagen_ref = p_imagen then return v_antes.id; end if;
  update wms.firmas_usuario set vigente = false where user_id = v_user and vigente;
  insert into wms.firmas_usuario (user_id, imagen_ref, imagen_hash) values (v_user, p_imagen, v_hash) returning id into v_id;
  perform wms.registrar_audit(case when v_antes.id is null then 'firma_guardada' else 'firma_reemplazada' end, 'firmas_usuario', v_id::text,
    case when v_antes.id is null then null else jsonb_build_object('huella', v_antes.imagen_hash) end, jsonb_build_object('huella', v_hash), null);
  return v_id;
end $$;

-- Al firmar con su usuario (responsable de conteo, Jefe de Almacén, Dirección Técnica), queda la firma vigente de quien tiene la sesión.
do $$ begin
  if position('firmas_usuario' in pg_get_functiondef('wms.firmar_acta_recepcion(uuid, text, text, text, text, text)'::regprocedure)) = 0 then
    perform wms._parchar_funcion('firmar_acta_recepcion',
      $q$          case when p_rol_firma = 'TRANSPORTISTA' then p_imagen end, v_hash, v_user, a.hash_contenido);$q$,
      $q$          case when p_rol_firma = 'TRANSPORTISTA' then p_imagen else (select fu.imagen_ref from wms.firmas_usuario fu where fu.user_id = v_user and fu.vigente) end,
          case when p_rol_firma = 'TRANSPORTISTA' then v_hash else (select fu.imagen_hash from wms.firmas_usuario fu where fu.user_id = v_user and fu.vigente) end,
          v_user, a.hash_contenido);   -- 0073: firma guardada de quien tiene la sesión$q$);
  end if;
  if position('firmas_usuario' in pg_get_functiondef('wms.decidir_acta_organoleptica(uuid, text, text)'::regprocedure)) = 0 then
    perform wms._parchar_funcion('decidir_acta_organoleptica',
      $q$  insert into wms.acta_firmas (acta_tipo, acta_id, rol_firma, user_id, nombre, registrado_por, hash_contenido)
  values ('ORGANOLEPTICA', p_acta, 'DIRECCION_TECNICA', auth.uid(), 'Dirección Técnica', auth.uid(), wms._hash(v_cont));$q$,
      $q$  insert into wms.acta_firmas (acta_tipo, acta_id, rol_firma, user_id, nombre, registrado_por, hash_contenido, imagen_ref, imagen_hash)
  values ('ORGANOLEPTICA', p_acta, 'DIRECCION_TECNICA', auth.uid(), 'Dirección Técnica', auth.uid(), wms._hash(v_cont),
          (select fu.imagen_ref from wms.firmas_usuario fu where fu.user_id = auth.uid() and fu.vigente),
          (select fu.imagen_hash from wms.firmas_usuario fu where fu.user_id = auth.uid() and fu.vigente));   -- 0073: firma guardada$q$);
  end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Permisos (default-deny): la aplicación llama a `guardar_mi_firma`. `_crear_tarea_traslado` y `_cerrar_tareas_traslado` son internas.
-- ─────────────────────────────────────────────────────────────────────────────
revoke execute on all functions in schema wms from public;
grant execute on function wms.guardar_mi_firma(text) to authenticated;
