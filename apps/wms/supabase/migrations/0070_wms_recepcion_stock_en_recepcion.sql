-- 0070 · WMS · Recepción con stock desde la llegada, acta de 4 firmas que lo pasa a Cuarentena, líneas quitadas con motivo y lotes de relleno
-- (reglas de Gerencia, 2026-11-27).
--
-- 1. «Quitar de esta solicitud»: una línea que no llega (no facturada, pendiente de llegada u otro motivo) se pone en cero con su motivo
--    estructurado y una fecha estimada opcional (`solicitud_ingreso_lineas.retiro_*`). La OC de Compras no se toca. El saldo pendiente de la
--    línea de OC (`wms.v_oc_saldo_pendiente`) = pedido − máx(recibido en Compras, recibido en solicitudes cerradas del WMS) − comprometido en
--    solicitudes abiertas; una línea quitada (cantidad 0) no compromete nada. La línea con cantidad 0 de siempre («Ya no llega») sigue valiendo.
-- 2. Recepción tiene stock: al verificar cada línea (`verificar_linea`) nace su saldo en la posición de Recepción elegida (A-1..A-5, A-M1) con estado
--    Cuarentena (Recepción nunca es un estado: la zona RECEPCION admite solo CUARENTENA, transitorio). Ese movimiento INGRESO es la entrada del
--    Kardex (fecha de la recepción física). Volver a verificar o ajustar antes de las firmas corrige el saldo con una REVERSA vinculada.
--    Al registrar la llegada se indica la posición de Cuarentena prevista (por defecto la primera libre; editable hasta que el acta se emite).
--    Con la cuarta firma (Dirección Técnica) el acta se emite y, en la misma transacción, se hace todo lo que hacía «Confirmar el ingreso»
--    (lotes, expediente, actas organolépticas, alertas, solicitud cerrada) y el stock pasa solo de Recepción a la Cuarentena prevista
--    (MOVIMIENTO interno referido al acta: no es una entrada del Kardex). La devolución sigue como antes: su stock nace al emitirse el acta,
--    directo en el Área de Devoluciones. Si el acta se anula, el stock que sigue en Cuarentena (estado Cuarentena) vuelve a Recepción; si
--    Dirección Técnica ya decidió algún lote, la anulación se rechaza. El acta reemitida, al firmarse, lo vuelve a pasar a Cuarentena.
--    Alerta a DT y al Jefe de Almacén si un saldo pasa más de `plazo_en_recepcion_horas` (24) en Recepción (`revisar_stock_en_recepcion`).
-- 3. Lotes de relleno: en una línea activa no se acepta «0», «-», «N/A», «S/L», «SL», «NA» ni vacío (sin importar mayúsculas ni espacios).
--
-- Re-ejecutable. Se aplica a mano (nunca al mergear). Requiere 0005, 0039 y 0040.

-- ── 1. Columnas nuevas ────────────────────────────────────────────────────────────────────────────────────────────

alter table wms.ingresos add column if not exists posicion_cuarentena_id uuid references wms.posiciones(id);
alter table wms.ingreso_lotes add column if not exists movimiento_recepcion_id uuid references wms.movimientos(id);
alter table wms.solicitud_ingreso_lineas add column if not exists retiro_motivo text;
alter table wms.solicitud_ingreso_lineas add column if not exists retiro_detalle text;
alter table wms.solicitud_ingreso_lineas add column if not exists retiro_fecha_estimada date;

-- Una línea quitada («ya no llega») puede quedar sin lote ni vencimiento; una activa los necesita.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'solicitud_lineas_retiro_motivo' and conrelid = 'wms.solicitud_ingreso_lineas'::regclass) then
    alter table wms.solicitud_ingreso_lineas add constraint solicitud_lineas_retiro_motivo
      check (retiro_motivo is null or retiro_motivo in ('NO_FACTURADO', 'PENDIENTE_LLEGADA', 'OTRO'));
  end if;
  if exists (select 1 from pg_constraint where conname = 'solicitud_ingreso_lineas_lote_check' and conrelid = 'wms.solicitud_ingreso_lineas'::regclass) then
    alter table wms.solicitud_ingreso_lineas drop constraint solicitud_ingreso_lineas_lote_check;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'solicitud_lineas_lote_si_activa' and conrelid = 'wms.solicitud_ingreso_lineas'::regclass) then
    alter table wms.solicitud_ingreso_lineas add constraint solicitud_lineas_lote_si_activa check (cantidad = 0 or nullif(trim(lote), '') is not null);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'solicitud_lineas_vence_si_activa' and conrelid = 'wms.solicitud_ingreso_lineas'::regclass) then
    alter table wms.solicitud_ingreso_lineas add constraint solicitud_lineas_vence_si_activa check (cantidad = 0 or vence is not null);
  end if;
end $$;
alter table wms.solicitud_ingreso_lineas alter column vence drop not null;

-- ── 2. Matriz de zonas, parámetro y tipo de alerta ───────────────────────────────────────────────────────────────

insert into wms.area_estado_admitido (tipo_area, estado, origen_requerido) values ('RECEPCION', 'CUARENTENA', null)
on conflict (tipo_area, estado) do nothing;

insert into wms.parametros (clave, valor, nota) values
  ('plazo_en_recepcion_horas', '24', 'Horas que un saldo puede pasar en Recepción antes de avisar a Dirección Técnica y al Jefe de Almacén (falta firmar el acta)')
on conflict (clave) do nothing;

select wms._ampliar_check_in('wms.alertas', 'alertas_tipo_check', 'tipo', array['STOCK_EN_RECEPCION']);

-- ── 3. Lotes de relleno ──────────────────────────────────────────────────────────────────────────────────────────

create or replace function wms._lote_de_relleno(p text) returns boolean
language sql immutable set search_path = pg_catalog as $$
  select upper(regexp_replace(coalesce(p, ''), '\s', '', 'g')) in ('', '0', '-', 'N/A', 'S/L', 'SL', 'NA')
$$;

create or replace function wms.trg_solicitud_linea_lote() returns trigger
language plpgsql set search_path = wms, pg_temp as $$
begin
  if new.cantidad > 0 and (tg_op = 'INSERT' or new.lote is distinct from old.lote or old.cantidad = 0) then
    if wms._lote_de_relleno(new.lote) then
      raise exception 'Escribe el lote que figura en el producto; «N/A» o «-» no son lotes' using errcode = 'P0001';
    end if;
    if new.vence is null then
      raise exception 'El lote % necesita su fecha de vencimiento', new.lote using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'solicitud_linea_lote' and tgrelid = 'wms.solicitud_ingreso_lineas'::regclass and not tgisinternal) then
    create trigger solicitud_linea_lote before insert or update of lote, cantidad, vence on wms.solicitud_ingreso_lineas
      for each row execute function wms.trg_solicitud_linea_lote();
  end if;
end $$;

-- ── 4. Contexto del acta: quien emite o anula el acta mueve el stock de Recepción ──────────────────────────────

-- Lo fija `_emitir_acta_recepcion` / `_devolver_a_recepcion` / `confirmar_ingreso` dentro de su transacción y se vuelve a comprobar contra el acta.
create or replace function wms._acta_recepcion_en_curso() returns boolean
language plpgsql stable security definer set search_path = wms, pg_temp as $$
declare v text := nullif(current_setting('wms.acta_ctx', true), '');
begin
  if v is null or auth.uid() is null then return false; end if;
  return wms.tiene_rol('direccion_tecnica', 'jefe_almacen', 'reemplazo_jefe')
     and exists (select 1 from wms.actas_recepcion a where a.id::text = v and a.estado in ('FIRMADA', 'ANULADA'));
end $$;

select wms._parchar_funcion('postear_movimiento',
  $q$not wms.tiene_permiso('ejecutar') and not wms._carga_en_confirmacion() then$q$,
  $q$not wms.tiene_permiso('ejecutar') and not wms._carga_en_confirmacion() and not wms._acta_recepcion_en_curso() then$q$);

select wms._parchar_funcion('asegurar_lote',
  $q$if not wms.tiene_permiso('ejecutar') and not wms.tiene_permiso('configurar') then$q$,
  $q$if not wms.tiene_permiso('ejecutar') and not wms.tiene_permiso('configurar') and not wms._acta_recepcion_en_curso() then$q$);

-- Recepción: solo Cuarentena, y solo la alimentan la verificación (INGRESO y su REVERSA) y el acta (al emitirse o anularse).
create or replace function wms.trg_recepcion_por_ingreso() returns trigger
language plpgsql set search_path = wms, pg_temp as $$
declare v_area text; m wms.movimientos; v_orig text;
begin
  select tipo_area into v_area from wms.posiciones where id = new.posicion_id;
  if v_area is distinct from 'RECEPCION' then return new; end if;
  if new.estado <> 'CUARENTENA' then
    raise exception 'Recepción no es un estado: solo guarda unidades en Cuarentena hasta que el acta de recepción se emite. Firma el acta para pasarlas a Cuarentena'
      using errcode = 'P0001';
  end if;
  select * into m from wms.movimientos where id = new.movimiento_id;
  if m.tipo = 'INGRESO' then return new; end if;
  if m.tipo = 'REVERSA' then
    select tipo into v_orig from wms.movimientos where id = m.reversa_de;
    if v_orig = 'INGRESO' then return new; end if;
  end if;
  if m.tipo = 'MOVIMIENTO' and m.referencia_tipo in ('acta_recepcion', 'acta_recepcion_anulada')
     and m.referencia_id = nullif(current_setting('wms.acta_ctx', true), '') then
    return new;
  end if;
  raise exception 'El stock de Recepción lo mueve solo el acta de recepción: al emitirse (cuatro firmas) pasa a su posición de Cuarentena'
    using errcode = 'P0001';
end $$;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'recepcion_por_ingreso' and tgrelid = 'wms.partidas'::regclass and not tgisinternal) then
    create trigger recepcion_por_ingreso before insert on wms.partidas for each row execute function wms.trg_recepcion_por_ingreso();
  end if;
end $$;

-- ── 5. Cuarentena prevista ───────────────────────────────────────────────────────────────────────────────────────

-- La primera posición de Cuarentena libre (sin stock y sin otra recepción en curso que la tenga prevista); si no hay, la primera sin stock; si no, la primera.
create or replace function wms._cuarentena_por_defecto(p_excepto uuid default null) returns uuid
language sql stable security definer set search_path = wms, pg_temp as $$
  select p.id from wms.posiciones p
   where p.tipo_area = 'CUARENTENA' and p.activa
   order by (exists (select 1 from wms.saldos s where s.posicion_id = p.id and s.cantidad > 0)),
            (exists (select 1 from wms.ingresos i where i.posicion_cuarentena_id = p.id and i.estado = 'EN_RECEPCION'
                        and (p_excepto is null or i.id <> p_excepto))),
            length(p.codigo), p.codigo
   limit 1
$$;

-- La firma vieja (un solo parámetro) se reemplaza por la de dos: si quedaran las dos, una llamada con un argumento sería ambigua.
do $$
begin
  if to_regprocedure('wms.iniciar_recepcion(uuid)') is not null then drop function wms.iniciar_recepcion(uuid); end if;
end $$;
create or replace function wms.iniciar_recepcion(p_solicitud uuid, p_cuarentena uuid default null) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare s wms.solicitudes_ingreso; v_id uuid; v_cuar uuid;
begin
  perform wms._exigir_ejecutar();
  select * into s from wms.solicitudes_ingreso where id = p_solicitud for update;
  if not found then raise exception 'Solicitud inexistente' using errcode = 'P0001'; end if;
  if s.estado = 'EN_RECEPCION' then
    v_id := wms._ingreso_de_solicitud(p_solicitud);
    if p_cuarentena is not null then perform wms.elegir_cuarentena_prevista(v_id, p_cuarentena); end if;
    return v_id;
  end if;
  if s.estado <> 'PROGRAMADA' then
    raise exception 'La solicitud % está %: solo una solicitud programada ("por llegar") se empieza a recibir', s.numero, lower(s.estado)
      using errcode = 'P0001';
  end if;
  if s.tipo <> 'DEVOLUCION' then
    v_cuar := coalesce(p_cuarentena, wms._cuarentena_por_defecto());
    if (select tipo_area from wms.posiciones where id = v_cuar) is distinct from 'CUARENTENA' then
      raise exception 'La posición prevista tiene que ser de Cuarentena (A-6 a A-9)' using errcode = 'P0001';
    end if;
  end if;
  insert into wms.ingresos (tipo, propietario_id, estado, solicitud_id, oc_codigo, contraparte_nombre, contraparte_ruc, guia_numero,
                            doc_original_tipo, doc_original_numero, motivo, creado_por, hora_inicio, posicion_cuarentena_id)
  values (s.tipo, s.propietario_id, 'EN_RECEPCION', p_solicitud, s.oc_codigo, s.contraparte_nombre, s.contraparte_ruc, s.guia_numero,
          s.doc_original_tipo, s.doc_original_numero, s.motivo, auth.uid(), now(), v_cuar)
  returning id into v_id;
  update wms.solicitudes_ingreso set estado = 'EN_RECEPCION' where id = p_solicitud;
  perform wms._sincronizar_recepcion(p_solicitud);
  perform wms.registrar_audit('recepcion_iniciada', 'ingresos', v_id::text, null,
    jsonb_build_object('solicitud', s.numero, 'cuarentena_prevista', (select codigo from wms.posiciones where id = v_cuar)));
  return v_id;
end $$;

create or replace function wms.elegir_cuarentena_prevista(p_ingreso uuid, p_posicion uuid) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare i wms.ingresos; v_antes text; v_despues text;
begin
  perform wms._exigir_ejecutar();
  select * into i from wms.ingresos where id = p_ingreso for update;
  if not found then raise exception 'Ingreso inexistente' using errcode = 'P0001'; end if;
  if i.tipo = 'DEVOLUCION' then
    raise exception 'Una devolución no pasa por Cuarentena: se deja en el Área de Devoluciones' using errcode = 'P0001';
  end if;
  if i.estado <> 'EN_RECEPCION' or exists (select 1 from wms.actas_recepcion where ingreso_id = p_ingreso and estado = 'FIRMADA') then
    raise exception 'El acta ya se emitió: la posición de Cuarentena ya no se cambia aquí (se mueve con un movimiento interno)' using errcode = 'P0001';
  end if;
  select codigo into v_despues from wms.posiciones where id = p_posicion and tipo_area = 'CUARENTENA' and activa;
  if v_despues is null then raise exception 'Elige una posición de Cuarentena (A-6 a A-9)' using errcode = 'P0001'; end if;
  select codigo into v_antes from wms.posiciones where id = i.posicion_cuarentena_id;
  update wms.ingresos set posicion_cuarentena_id = p_posicion where id = p_ingreso;
  perform wms.registrar_audit('cuarentena_prevista_cambiada', 'ingresos', p_ingreso::text, jsonb_build_object('posicion', v_antes),
    jsonb_build_object('posicion', v_despues));
end $$;

-- Ingresos que ya estaban en recepción al aplicar esta migración: su Cuarentena prevista es la de siempre (o la primera libre).
update wms.ingresos i set posicion_cuarentena_id = coalesce(
    (select il.posicion_id from wms.ingreso_lotes il join wms.posiciones p on p.id = il.posicion_id and p.tipo_area = 'CUARENTENA'
      where il.ingreso_id = i.id limit 1), wms._cuarentena_por_defecto(i.id))
 where i.estado = 'EN_RECEPCION' and i.tipo <> 'DEVOLUCION' and i.posicion_cuarentena_id is null;

-- ── 6. Stock de Recepción por línea ──────────────────────────────────────────────────────────────────────────────

-- Reversa vinculada del saldo de Recepción de una línea (antes de corregirla, quitarla o anular la solicitud).
create or replace function wms._revertir_stock_linea(p_il uuid, p_motivo text) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare il wms.ingreso_lotes; v jsonb;
begin
  select * into il from wms.ingreso_lotes where id = p_il;
  if not found or il.movimiento_recepcion_id is null then return; end if;
  select jsonb_agg(jsonb_build_object('posicion_id', pa.posicion_id, 'producto_id', pa.producto_id, 'lote_id', pa.lote_id,
           'propietario_id', pa.propietario_id, 'estado', pa.estado, 'origen', pa.origen, 'procedencia_id', pa.procedencia_id, 'delta', -pa.delta))
    into v from wms.partidas pa where pa.movimiento_id = il.movimiento_recepcion_id;
  if v is not null then
    perform wms.postear_movimiento('REVERSA', coalesce(nullif(trim(p_motivo), ''), 'Corrección de la recepción'), v, 'ingreso', il.ingreso_id::text,
                                   null, null, il.movimiento_recepcion_id);
  end if;
  update wms.ingreso_lotes set movimiento_recepcion_id = null where id = p_il;
end $$;

-- El saldo de Recepción de una línea verificada (estado Cuarentena, origen = tipo de ingreso). Es la entrada del Kardex.
create or replace function wms._stock_recepcion_linea(p_il uuid) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare il wms.ingreso_lotes; i wms.ingresos; s wms.solicitudes_ingreso; v_lote uuid; v_mov uuid;
begin
  select * into il from wms.ingreso_lotes where id = p_il;
  if not found or il.verificacion = 'PENDIENTE' or il.posicion_id is null then return null; end if;
  select * into i from wms.ingresos where id = il.ingreso_id;
  if i.tipo = 'DEVOLUCION' or (select tipo_area from wms.posiciones where id = il.posicion_id) is distinct from 'RECEPCION' then return null; end if;
  if il.movimiento_recepcion_id is not null then
    -- Ya está en la misma posición, con el mismo lote y la misma cantidad: no se toca.
    if exists (select 1 from wms.partidas pa where pa.movimiento_id = il.movimiento_recepcion_id and pa.posicion_id = il.posicion_id
                  and pa.delta = il.cantidad and pa.lote_id = il.lote_id) then
      return il.movimiento_recepcion_id;
    end if;
    perform wms._revertir_stock_linea(p_il, 'Cambió la posición de Recepción');
  end if;
  select * into s from wms.solicitudes_ingreso where id = i.solicitud_id;
  v_lote := wms.asegurar_lote(il.producto_id, il.lote_codigo, il.vence, i.propietario_id, il.vence_texto_original);
  v_mov := wms.postear_movimiento('INGRESO', 'Recepción ' || s.numero,
    jsonb_build_array(jsonb_build_object('posicion_id', il.posicion_id, 'producto_id', il.producto_id, 'lote_id', v_lote,
      'propietario_id', i.propietario_id, 'estado', 'CUARENTENA', 'origen', i.tipo, 'procedencia_id', il.id, 'delta', il.cantidad)),
    'ingreso', i.id::text, null, null, null);
  update wms.ingreso_lotes set lote_id = v_lote, movimiento_recepcion_id = v_mov where id = p_il;
  return v_mov;
end $$;

-- Las filas de la recepción siguen a las líneas; una línea cambiada vuelve a «por verificar» y su saldo de Recepción se revierte.
create or replace function wms._sincronizar_recepcion(p_solicitud uuid) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare i wms.ingresos; l wms.solicitud_ingreso_lineas; x wms.ingreso_lotes;
begin
  select * into i from wms.ingresos where solicitud_id = p_solicitud and estado = 'EN_RECEPCION';
  if not found then return; end if;
  for l in select * from wms.solicitud_ingreso_lineas where solicitud_id = p_solicitud loop
    select * into x from wms.ingreso_lotes where solicitud_linea_id = l.id;
    if l.cantidad = 0 then
      if x.id is not null then
        perform wms._revertir_stock_linea(x.id, 'La línea ya no llega');
        delete from wms.ingreso_lotes where id = x.id;
      end if;
    else
      if x.id is not null and (x.cantidad, x.lote_codigo, x.vence) is distinct from (l.cantidad, l.lote, l.vence) then
        perform wms._revertir_stock_linea(x.id, 'La solicitud cambió: se vuelve a verificar');
      end if;
      insert into wms.ingreso_lotes (ingreso_id, solicitud_linea_id, producto_id, lote_codigo, cantidad, vence, vence_texto_original)
      values (i.id, l.id, l.producto_id, l.lote, l.cantidad, l.vence, l.vence_texto_original)
      on conflict (solicitud_linea_id) do update
        set producto_id = excluded.producto_id, lote_codigo = excluded.lote_codigo, cantidad = excluded.cantidad,
            vence = excluded.vence, vence_texto_original = excluded.vence_texto_original,
            verificacion = case when (wms.ingreso_lotes.cantidad, wms.ingreso_lotes.lote_codigo, wms.ingreso_lotes.vence)
                                  is distinct from (excluded.cantidad, excluded.lote_codigo, excluded.vence)
                                then 'PENDIENTE' else wms.ingreso_lotes.verificacion end;
    end if;
  end loop;
end $$;

create or replace function wms._revertir_recepcion_de_solicitud(p_solicitud uuid, p_motivo text) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare r record;
begin
  for r in select il.id from wms.ingreso_lotes il join wms.ingresos i on i.id = il.ingreso_id
            where i.solicitud_id = p_solicitud and i.estado = 'EN_RECEPCION' and il.movimiento_recepcion_id is not null loop
    perform wms._revertir_stock_linea(r.id, p_motivo);
  end loop;
end $$;

select wms._parchar_funcion('anular_solicitud',
  $q$  update wms.solicitudes_ingreso set estado = 'ANULADA' where id = p_solicitud;$q$,
  $q$  perform wms._revertir_recepcion_de_solicitud(p_solicitud, 'Solicitud anulada: ' || trim(p_motivo));
  update wms.solicitudes_ingreso set estado = 'ANULADA' where id = p_solicitud;$q$);

-- ── 7. Verificar una línea: el stock nace en Recepción ───────────────────────────────────────────────────────────

create or replace function wms.verificar_linea(p_linea uuid, p_coincide boolean, p_cantidad integer default null, p_lote text default null,
  p_vence date default null, p_vence_texto text default null, p_posicion uuid default null, p_motivo text default null) returns jsonb
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  l wms.solicitud_ingreso_lineas;
  s wms.solicitudes_ingreso;
  i wms.ingresos;
  v_ops jsonb := '[]'::jsonb;
  v_area text;
  v_acta wms.actas_recepcion;
  v_cont jsonb;
  v_total int; v_ok int;
  v_il uuid;
begin
  perform wms._exigir_ejecutar();
  select * into l from wms.solicitud_ingreso_lineas where id = p_linea;
  if not found then raise exception 'Línea inexistente' using errcode = 'P0001'; end if;
  select * into s from wms.solicitudes_ingreso where id = l.solicitud_id for update;
  if s.estado <> 'EN_RECEPCION' then
    raise exception 'La solicitud % no está en recepción: empieza la recepción primero', s.numero using errcode = 'P0001';
  end if;
  select * into i from wms.ingresos where solicitud_id = s.id;
  if wms._ingreso_con_firmas(i.id) then
    raise exception 'El acta ya tiene firmas: para corregir algo, anúlala con motivo y emite otra' using errcode = 'P0001';
  end if;

  if p_posicion is not null then
    v_area := case when i.tipo = 'DEVOLUCION' then 'DEVOLUCIONES' else 'RECEPCION' end;
    if (select tipo_area from wms.posiciones where id = p_posicion) is distinct from v_area then
      raise exception '%', case when i.tipo = 'DEVOLUCION' then 'Una devolución se deja en el Área de Devoluciones: nunca pasa por Cuarentena'
                           else 'Al recibir, el stock queda en Recepción: elige una posición de Recepción (A-1 a A-5 o A-M1). La de Cuarentena se indica al registrar la llegada' end
        using errcode = 'P0001';
    end if;
  end if;

  if not p_coincide then
    if nullif(trim(p_motivo), '') is null then
      raise exception 'Cuenta qué encontraste: el cambio de la solicitud necesita su motivo' using errcode = 'P0001';
    end if;
    if p_cantidad is not null and p_cantidad <> l.cantidad then
      v_ops := v_ops || jsonb_build_object('op', 'LINEA', 'linea_id', l.id, 'campo', 'cantidad', 'valor', p_cantidad::text);
    end if;
    if nullif(trim(p_lote), '') is not null and trim(p_lote) <> l.lote then
      v_ops := v_ops || jsonb_build_object('op', 'LINEA', 'linea_id', l.id, 'campo', 'lote', 'valor', trim(p_lote));
    end if;
    if p_vence is not null and p_vence is distinct from l.vence then
      v_ops := v_ops || jsonb_build_object('op', 'LINEA', 'linea_id', l.id, 'campo', 'vence', 'valor', p_vence::text, 'vence_texto', p_vence_texto);
    end if;
    if jsonb_array_length(v_ops) = 0 then
      raise exception 'Indica qué encontraste distinto (cantidad, lote o vencimiento)' using errcode = 'P0001';
    end if;
    perform wms._aplicar_cambios(s.id, v_ops, p_motivo);
    perform wms._sincronizar_recepcion(s.id);
  end if;

  update wms.ingreso_lotes set verificacion = case when p_coincide then 'COINCIDE' else 'AJUSTADA' end
   where solicitud_linea_id = p_linea returning id into v_il;
  if p_posicion is not null then
    update wms.ingreso_lotes set posicion_id = p_posicion where solicitud_linea_id = p_linea;
  end if;
  -- Compra local e ingreso de cliente: el saldo nace ya en Recepción (estado Cuarentena). La devolución nace al emitirse el acta.
  if v_il is not null then perform wms._stock_recepcion_linea(v_il); end if;

  -- Acta en borrador sin firmas: se regenera con lo verificado.
  select * into v_acta from wms.actas_recepcion where ingreso_id = i.id and estado = 'BORRADOR';
  if found and not wms._ingreso_con_firmas(i.id) then
    v_cont := wms._contenido_acta_recepcion(i.id, v_acta.numero);
    update wms.actas_recepcion set contenido = v_cont, hash_contenido = wms._hash(v_cont) where id = v_acta.id;
  end if;
  perform wms._avisos_vencimiento(p_linea);
  perform wms.registrar_audit('linea_verificada', 'solicitud_ingreso_lineas', p_linea::text, null,
    jsonb_build_object('coincide', p_coincide, 'cantidad', p_cantidad, 'lote', p_lote, 'vence', p_vence), p_motivo);

  select count(*), count(*) filter (where verificacion <> 'PENDIENTE') into v_total, v_ok from wms.ingreso_lotes where ingreso_id = i.id;
  return jsonb_build_object('verificadas', v_ok, 'total', v_total);
end $$;

-- ── 8. Quitar una línea de la solicitud (motivo estructurado) ────────────────────────────────────────────────────

select wms._parchar_funcion('_aplicar_cambios',
  $q$    elsif op->>'op' = 'AGREGAR_LINEA' then$q$,
  $q$    elsif op->>'op' = 'QUITAR' then
      select * into l from wms.solicitud_ingreso_lineas where id = (op->>'linea_id')::uuid and solicitud_id = p_solicitud;
      if not found then raise exception 'La línea no pertenece a esta solicitud' using errcode = 'P0001'; end if;
      if coalesce(op->>'motivo', '') not in ('NO_FACTURADO', 'PENDIENTE_LLEGADA', 'OTRO') then
        raise exception 'Elige por qué se quita: no facturado, pendiente de llegada u otro motivo' using errcode = 'P0001';
      end if;
      if op->>'motivo' = 'OTRO' and nullif(trim(op->>'detalle'), '') is null then
        raise exception 'Cuenta el motivo: con «Otro» hay que escribirlo' using errcode = 'P0001';
      end if;
      if l.cantidad = 0 and l.retiro_motivo is not null then raise exception 'Esa línea ya está quitada de la solicitud' using errcode = 'P0001'; end if;
      update wms.solicitud_ingreso_lineas set cantidad = 0, estado_linea = 'RETIRADA', retiro_motivo = op->>'motivo',
             retiro_detalle = nullif(trim(op->>'detalle'), ''), retiro_fecha_estimada = nullif(op->>'fecha_estimada', '')::date
       where id = l.id;
      insert into wms.solicitud_ingreso_cambios (solicitud_id, linea_id, version, campo, antes, despues, motivo, usuario)
      values (p_solicitud, l.id, v_ver, 'cantidad', l.cantidad::text, '0', nullif(trim(p_motivo), ''), auth.uid()),
             (p_solicitud, l.id, v_ver, 'línea quitada', null,
              case op->>'motivo' when 'NO_FACTURADO' then 'No facturado' when 'PENDIENTE_LLEGADA' then 'Pendiente de llegada' else 'Otro: ' || trim(op->>'detalle') end
              || coalesce(' · llegaría el ' || to_char(nullif(op->>'fecha_estimada', '')::date, 'DD/MM/YYYY'), ''),
              nullif(trim(p_motivo), ''), auth.uid());
      v_hubo := true;

    elsif op->>'op' = 'AGREGAR_LINEA' then$q$);

-- Volver a darle cantidad a una línea quitada borra su motivo de retiro (vuelve a esperarse).
select wms._parchar_funcion('_aplicar_cambios',
  $q$          update wms.solicitud_ingreso_lineas set cantidad = v_valor::int,$q$,
  $q$          update wms.solicitud_ingreso_lineas set cantidad = v_valor::int,
                 retiro_motivo = case when v_valor::int > 0 then null else retiro_motivo end,
                 retiro_detalle = case when v_valor::int > 0 then null else retiro_detalle end,
                 retiro_fecha_estimada = case when v_valor::int > 0 then null else retiro_fecha_estimada end,$q$);

-- ── 9. Crear la solicitud: líneas quitadas desde el principio ────────────────────────────────────────────────────

create or replace function wms.crear_solicitud(p_tipo text, p_propietario uuid, p_datos jsonb, p_lineas jsonb, p_autorizar boolean default false) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  v_id uuid := gen_random_uuid();
  v_prop wms.propietarios;
  v_oc uuid;
  x jsonb;
  v_item record;
  v_prod uuid;
  v_num text;
  v_anio text := to_char(now(), 'YYYY');
  v_n int := 0;
  v_activas int := 0;
  v_quitar boolean;
  r record;
begin
  perform wms._exigir_preparar();
  select * into v_prop from wms.propietarios where id = p_propietario and activo;
  if not found then raise exception 'Propietario inexistente o inactivo' using errcode = 'P0001'; end if;
  if p_tipo not in ('COMPRA_LOCAL', 'DEVOLUCION', 'INGRESO_CLIENTE') or
     not exists (select 1 from wms.origenes where codigo = p_tipo and habilitado) then
    raise exception 'Tipo de ingreso no habilitado: %', p_tipo using errcode = 'P0001';
  end if;
  if p_lineas is null or jsonb_array_length(p_lineas) = 0 then
    raise exception 'Agrega al menos un producto con su lote, su vencimiento y su cantidad' using errcode = 'P0001';
  end if;

  if p_tipo = 'COMPRA_LOCAL' then
    if not v_prop.es_dueno_almacen then
      raise exception 'Una compra local es stock propio: el propietario es Logissa' using errcode = 'P0001';
    end if;
    v_oc := nullif(p_datos->>'oc_id', '')::uuid;
    if v_oc is null then raise exception 'Elige la orden de compra' using errcode = 'P0001'; end if;
    if to_regclass('wms.v_oc_items') is null then
      raise exception 'Compras no está conectado a esta base: no se puede leer la orden de compra' using errcode = 'P0001';
    end if;
  elsif p_tipo = 'INGRESO_CLIENTE' then
    if v_prop.es_dueno_almacen then
      raise exception 'Un ingreso de cliente queda a nombre del cliente, no de Logissa' using errcode = 'P0001';
    end if;
    if nullif(trim(p_datos->>'guia_numero'), '') is null then
      raise exception 'El ingreso de cliente necesita la guía del cliente' using errcode = 'P0001';
    end if;
  elsif p_tipo = 'DEVOLUCION' then
    if nullif(trim(p_datos->>'doc_original_tipo'), '') is null or nullif(trim(p_datos->>'doc_original_numero'), '') is null then
      raise exception 'La devolución necesita la factura o boleta original: sin ella no se puede registrar' using errcode = 'P0001';
    end if;
  end if;

  v_num := 'SI-' || v_anio || '-' || lpad(wms.siguiente_correlativo('SI-' || v_anio)::text, 5, '0');
  insert into wms.solicitudes_ingreso (id, numero, tipo, propietario_id, estado, oc_id, contraparte_nombre, contraparte_ruc,
                                       guia_numero, doc_original_tipo, doc_original_numero, motivo, observaciones, fecha_prevista,
                                       origen_creacion, creado_por)
  values (v_id, v_num, p_tipo, p_propietario, 'BORRADOR', v_oc, nullif(trim(p_datos->>'contraparte_nombre'), ''),
          nullif(trim(p_datos->>'contraparte_ruc'), ''), nullif(trim(p_datos->>'guia_numero'), ''),
          nullif(trim(p_datos->>'doc_original_tipo'), ''), nullif(trim(p_datos->>'doc_original_numero'), ''),
          nullif(trim(p_datos->>'motivo'), ''), nullif(trim(p_datos->>'observaciones'), ''),
          nullif(p_datos->>'fecha_prevista', '')::date, 'INTERNO', auth.uid());

  for x in select * from jsonb_array_elements(p_lineas) loop
    v_quitar := jsonb_typeof(x->'quitar') = 'object';
    if v_quitar then
      if coalesce(x->'quitar'->>'motivo', '') not in ('NO_FACTURADO', 'PENDIENTE_LLEGADA', 'OTRO') then
        raise exception 'Elige por qué se quita: no facturado, pendiente de llegada u otro motivo' using errcode = 'P0001';
      end if;
      if x->'quitar'->>'motivo' = 'OTRO' and nullif(trim(x->'quitar'->>'detalle'), '') is null then
        raise exception 'Cuenta el motivo: con «Otro» hay que escribirlo' using errcode = 'P0001';
      end if;
    else
      if wms._lote_de_relleno(x->>'lote') then
        raise exception '%', case when nullif(trim(x->>'lote'), '') is null then 'Cada línea necesita su lote'
                                  else 'Escribe el lote que figura en el producto; «N/A» o «-» no son lotes' end using errcode = 'P0001';
      end if;
      if nullif(x->>'vence', '') is null then raise exception 'El lote % necesita su fecha de vencimiento', x->>'lote' using errcode = 'P0001'; end if;
      if (x->>'cantidad')::int is null or (x->>'cantidad')::int <= 0 then
        raise exception 'La cantidad del lote % debe ser un entero mayor que cero', x->>'lote' using errcode = 'P0001';
      end if;
      v_activas := v_activas + 1;
    end if;
    v_prod := nullif(x->>'producto_id', '')::uuid;
    select null::text as oc_codigo, null::text as proveedor_nombre, null::text as proveedor_ruc, null::uuid as producto_id,
           null::numeric as cantidad_pedida, null::numeric as cantidad_recibida, null::numeric as saldo into v_item;
    if p_tipo = 'COMPRA_LOCAL' then
      execute 'select oc_codigo, proveedor_nombre, proveedor_ruc, producto_id, cantidad_pedida, cantidad_recibida, saldo
                 from wms.v_oc_items where oc_item_id = $1 and oc_id = $2'
        into v_item using nullif(x->>'oc_item_id', '')::uuid, v_oc;
      if v_item.producto_id is null then
        raise exception 'Una línea no pertenece a esa orden de compra' using errcode = 'P0001';
      end if;
      v_prod := v_item.producto_id;
      -- El saldo que se guarda (y contra el que avisa EXCEDE_OC) es el pendiente: descuenta lo recibido en el WMS que Compras aún no copió y lo
      -- comprometido en otras solicitudes abiertas (las líneas de esta misma solicitud no cuentan).
      if to_regclass('wms.v_oc_saldo_pendiente') is not null then
        execute 'select v.saldo_pendiente + coalesce((select sum(l.cantidad) from wms.solicitud_ingreso_lineas l where l.solicitud_id = $2 and l.oc_item_id = $1), 0)
                   from wms.v_oc_saldo_pendiente v where v.oc_item_id = $1'
          into v_item.saldo using nullif(x->>'oc_item_id', '')::uuid, v_id;
      end if;
      update wms.solicitudes_ingreso set oc_codigo = v_item.oc_codigo,
             contraparte_nombre = coalesce(contraparte_nombre, v_item.proveedor_nombre),
             contraparte_ruc = coalesce(contraparte_ruc, v_item.proveedor_ruc) where id = v_id;
    end if;
    if v_prod is null then raise exception 'Cada línea necesita su producto' using errcode = 'P0001'; end if;
    insert into wms.solicitud_ingreso_lineas (solicitud_id, oc_item_id, producto_id, registro_sanitario, lote, vence,
                                              vence_texto_original, cantidad, cantidad_oc_pedida, cantidad_oc_saldo, compras_recibida_antes,
                                              estado_linea, retiro_motivo, retiro_detalle, retiro_fecha_estimada)
    values (v_id, nullif(x->>'oc_item_id', '')::uuid, v_prod,
            (select registro_sanitario from wms.producto_regulatorio where producto_id = v_prod),
            coalesce(trim(x->>'lote'), ''), nullif(x->>'vence', '')::date, nullif(x->>'vence_texto', ''),
            case when v_quitar then 0 else (x->>'cantidad')::int end,
            case when p_tipo = 'COMPRA_LOCAL' then v_item.cantidad_pedida end,
            case when p_tipo = 'COMPRA_LOCAL' then v_item.saldo end,
            case when p_tipo = 'COMPRA_LOCAL' then v_item.cantidad_recibida end,
            case when v_quitar then 'RETIRADA' else 'ESPERADA' end,
            case when v_quitar then x->'quitar'->>'motivo' end,
            case when v_quitar then nullif(trim(x->'quitar'->>'detalle'), '') end,
            case when v_quitar then nullif(x->'quitar'->>'fecha_estimada', '')::date end);
    v_n := v_n + 1;
  end loop;
  if v_activas = 0 then
    raise exception 'Agrega al menos un producto con su lote, su vencimiento y su cantidad' using errcode = 'P0001';
  end if;

  -- Registro sanitario vencido: alerta inmediata a Katia (bloquea la aprobación, no la recepción).
  for r in select distinct l.producto_id, p.descripcion, pr.rs_vence
             from wms.solicitud_ingreso_lineas l join catalogo.productos p on p.id = l.producto_id
             join wms.producto_regulatorio pr on pr.producto_id = l.producto_id
            where l.solicitud_id = v_id and l.cantidad > 0 and pr.rs_vence is not null and pr.rs_vence < current_date loop
    perform wms._alertar('RS_VENCIDO', 'direccion_tecnica', null, r.producto_id, 'rs:' || r.producto_id,
      format('El registro sanitario de %s venció el %s. Su lote no se puede aprobar hasta que lo resuelvas.',
             r.descripcion, to_char(r.rs_vence, 'DD/MM/YYYY')), null, v_id);
  end loop;
  perform wms._alertar_exceso_oc(v_id);

  perform wms._nueva_version_solicitud(v_id, 'Creada');
  perform wms.registrar_audit('solicitud_creada', 'solicitudes_ingreso', v_id::text, null,
    jsonb_build_object('numero', v_num, 'tipo', p_tipo, 'lineas', v_n));
  if p_autorizar then perform wms.autorizar_solicitud(v_id); end if;
  return v_id;
end $$;

-- ── 10. Acta emitida: Recepción → Cuarentena y todo lo que hacía «Confirmar el ingreso» ───────────────────────────

-- El stock de Recepción de un ingreso pasa a su Cuarentena prevista (movimiento interno referido al acta; no es una entrada del Kardex).
create or replace function wms._mover_recepcion_a_cuarentena(p_ingreso uuid, p_acta uuid) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare i wms.ingresos; v_dest uuid; v jsonb; a wms.actas_recepcion;
begin
  select * into i from wms.ingresos where id = p_ingreso;
  select * into a from wms.actas_recepcion where id = p_acta;
  v_dest := coalesce(i.posicion_cuarentena_id, wms._cuarentena_por_defecto(p_ingreso));
  if i.posicion_cuarentena_id is null then update wms.ingresos set posicion_cuarentena_id = v_dest where id = p_ingreso; end if;
  select jsonb_agg(x) into v from (
    select jsonb_build_object('posicion_id', s.posicion_id, 'producto_id', s.producto_id, 'lote_id', s.lote_id, 'propietario_id', s.propietario_id,
             'estado', s.estado, 'origen', i.tipo, 'procedencia_id', s.procedencia_id, 'delta', -s.cantidad) as x
      from wms.saldos s join wms.ingreso_lotes il on il.id = s.procedencia_id and il.ingreso_id = p_ingreso
      join wms.posiciones ps on ps.id = s.posicion_id and ps.tipo_area = 'RECEPCION'
     where s.cantidad > 0 and s.estado = 'CUARENTENA'
    union all
    select jsonb_build_object('posicion_id', v_dest, 'producto_id', s.producto_id, 'lote_id', s.lote_id, 'propietario_id', s.propietario_id,
             'estado', s.estado, 'origen', i.tipo, 'procedencia_id', s.procedencia_id, 'delta', s.cantidad)
      from wms.saldos s join wms.ingreso_lotes il on il.id = s.procedencia_id and il.ingreso_id = p_ingreso
      join wms.posiciones ps on ps.id = s.posicion_id and ps.tipo_area = 'RECEPCION'
     where s.cantidad > 0 and s.estado = 'CUARENTENA') t;
  if v is null then return null; end if;
  perform set_config('wms.acta_ctx', p_acta::text, true);
  return wms.postear_movimiento('MOVIMIENTO', 'Acta de recepción ' || a.numero || ' emitida: de Recepción a Cuarentena', v,
                                'acta_recepcion', p_acta::text, 'ACTA_RECEPCION', p_acta::text, null);
end $$;

create or replace function wms.confirmar_ingreso(p_ingreso uuid) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  v wms.ingresos;
  s wms.solicitudes_ingreso;
  a wms.actas_recepcion;
  v_mov uuid;
  v_mov_rec uuid;
  v_partidas jsonb;
  v_exp uuid;
  v_clave text;
  v_estado text;
  r record;
  v_num_org text;
begin
  if auth.uid() is null then raise exception 'Sesión requerida' using errcode = '42501'; end if;
  -- Lo llama solo la emisión del acta (cuarta firma). Queda llamable por quien registra entradas para un acta firmada antes de la 0070.
  if not (wms.tiene_permiso('ejecutar') or wms._acta_recepcion_en_curso()) then
    raise exception 'No tienes permiso para registrar entradas' using errcode = '42501';
  end if;
  select * into v from wms.ingresos where id = p_ingreso for update;
  if not found then raise exception 'Ingreso inexistente' using errcode = 'P0001'; end if;
  if v.estado = 'CONFIRMADO' then raise exception 'Este ingreso ya está confirmado' using errcode = 'P0001'; end if;
  select * into s from wms.solicitudes_ingreso where id = v.solicitud_id for update;
  perform wms._validar_para_acta(p_ingreso);
  select * into a from wms.actas_recepcion where ingreso_id = p_ingreso and estado = 'FIRMADA';
  if not found then
    raise exception 'Para confirmar el ingreso, el acta de recepción tiene que estar firmada por las cuatro partes' using errcode = 'P0001';
  end if;
  perform set_config('wms.acta_ctx', a.id::text, true);

  -- El lote se asegura con lo verificado en la recepción física (si la línea ya tiene saldo en Recepción, ya está asegurado).
  for r in select il.id, il.producto_id, il.lote_codigo, il.vence, il.vence_texto_original
             from wms.ingreso_lotes il where il.ingreso_id = p_ingreso loop
    update wms.ingreso_lotes set lote_id = wms.asegurar_lote(r.producto_id, r.lote_codigo, r.vence, v.propietario_id, r.vence_texto_original)
     where id = r.id;
  end loop;

  v_estado := case when v.tipo = 'DEVOLUCION' then 'DEVOLUCIONES' else 'CUARENTENA' end;
  -- Devolución (y líneas verificadas antes de la 0070): el stock nace ahora, en la posición elegida al verificar.
  select jsonb_agg(jsonb_build_object(
           'posicion_id', il.posicion_id, 'producto_id', il.producto_id, 'lote_id', il.lote_id,
           'propietario_id', v.propietario_id, 'estado', v_estado, 'origen', v.tipo,
           'procedencia_id', il.id, 'delta', il.cantidad))
    into v_partidas from wms.ingreso_lotes il where il.ingreso_id = p_ingreso and il.movimiento_recepcion_id is null;
  if v_partidas is not null then
    v_mov := wms.postear_movimiento('INGRESO', 'Ingreso ' || a.numero, v_partidas, 'ingreso', p_ingreso::text,
                                    'ACTA_RECEPCION', a.id::text, null);
  end if;
  -- Compra local e ingreso de cliente: lo que espera en Recepción pasa solo a la Cuarentena prevista.
  v_mov_rec := wms._mover_recepcion_a_cuarentena(p_ingreso, a.id);
  v_mov := coalesce(v_mov, v_mov_rec);

  -- Expediente: por OC, o por N° de acta si no hay compra (varias recepciones de una OC lo comparten).
  v_clave := coalesce(v.oc_codigo, a.numero);
  insert into wms.expedientes (clave, tipo) values (v_clave, case when v.oc_codigo is null then 'ACTA' else 'OC' end)
  on conflict (clave) do nothing;
  select id into v_exp from wms.expedientes where clave = v_clave;
  update wms.expedientes set estado = 'ABIERTO', cerrado_por = null, cerrado_en = null where id = v_exp and estado = 'CERRADO';

  update wms.ingresos set estado = 'CONFIRMADO', confirmado_en = now(), movimiento_id = v_mov, expediente_id = v_exp
   where id = p_ingreso;
  update wms.solicitudes_ingreso set estado = 'CERRADA', cerrada_en = now() where id = s.id;

  perform wms._agregar_doc(v_exp, 'ACTA_RECEPCION', 'Acta de Recepción ' || a.numero, 'acta_recepcion', a.id::text);
  perform wms._agregar_doc(v_exp, 'SOLICITUD_INGRESO', 'Solicitud de Ingreso ' || s.numero || ' (LS-FR.05.05)', 'solicitud_ingreso', s.id::text);

  if nullif(trim(s.guia_numero), '') is not null then
    perform wms._agregar_doc(v_exp, 'GUIA_REMISION', 'Guía ' || s.guia_numero, 'guia', p_ingreso::text || ':' || s.guia_numero);
  else
    insert into wms.expediente_faltantes (expediente_id, tipo, documento, responsable, creado_por)
    select v_exp, 'GUIA_REMISION', 'Guía de remisión (' || a.numero || ')', 'Jefe de Almacén', auth.uid()
     where not exists (select 1 from wms.expediente_faltantes f where f.expediente_id = v_exp and f.tipo = 'GUIA_REMISION'
                          and f.estado = 'ABIERTO' and f.documento like '%(' || a.numero || ')');
  end if;
  if v.tipo = 'COMPRA_LOCAL' then
    if nullif(trim(v.factura_numero), '') is not null then
      perform wms._agregar_doc(v_exp, 'FACTURA', 'Factura ' || v.factura_numero, 'factura', p_ingreso::text || ':' || v.factura_numero);
    else
      insert into wms.expediente_faltantes (expediente_id, tipo, documento, responsable, creado_por)
      values (v_exp, 'FACTURA', 'Factura del proveedor (' || a.numero || ')', 'Contabilidad', auth.uid());
    end if;
  elsif v.tipo = 'DEVOLUCION' then
    perform wms._agregar_doc(v_exp, 'FACTURA_BOLETA_ORIGINAL', s.doc_original_tipo || ' original ' || s.doc_original_numero,
                             'doc_original', p_ingreso::text || ':' || s.doc_original_numero);
    insert into wms.expediente_faltantes (expediente_id, tipo, documento, responsable, creado_por)
    values (v_exp, 'FORMULARIO_DEVOLUCION', 'Formulario de devolución del transportista (' || a.numero || ')', 'Jefe de Almacén', auth.uid());
  end if;

  -- Un acta organoléptica por producto y lote recibido (la llena Sandra; Katia decide).
  for r in select il.id as il_id, il.cantidad, lt.codigo as lote, p.descripcion as producto
             from wms.ingreso_lotes il join wms.lotes lt on lt.id = il.lote_id
             join catalogo.productos p on p.id = il.producto_id where il.ingreso_id = p_ingreso loop
    v_num_org := 'O-' || to_char(now(), 'YYYYMM') || '-' || lpad(wms.siguiente_correlativo('O-' || to_char(now(), 'YYYYMM'))::text, 4, '0');
    insert into wms.actas_organolepticas (ingreso_lote_id, ingreso_id, numero, cantidad_lote, cantidad_muestra)
    values (r.il_id, p_ingreso, v_num_org, r.cantidad, wms.muestra_de_lote(r.il_id));
    insert into wms.expediente_faltantes (expediente_id, tipo, documento, responsable, creado_por)
    values (v_exp, 'ACTA_ORGANOLEPTICA', 'Acta organoléptica ' || v_num_org || ' · ' || r.producto || ' · lote ' || r.lote,
            'Dirección Técnica', auth.uid());
  end loop;

  for r in select distinct il.producto_id, p.descripcion, pr.rs_vence
             from wms.ingreso_lotes il join catalogo.productos p on p.id = il.producto_id
             join wms.producto_regulatorio pr on pr.producto_id = il.producto_id
            where il.ingreso_id = p_ingreso and pr.rs_vence is not null and pr.rs_vence < current_date loop
    perform wms._alertar('RS_VENCIDO', 'direccion_tecnica', p_ingreso, r.producto_id, 'rs:' || r.producto_id,
      format('El registro sanitario de %s venció el %s. Su lote no se puede aprobar hasta que lo resuelvas.',
             r.descripcion, to_char(r.rs_vence, 'DD/MM/YYYY')));
  end loop;

  perform wms.registrar_audit('ingreso_confirmado', 'ingresos', p_ingreso::text, null,
    jsonb_build_object('acta', a.numero, 'solicitud', s.numero, 'movimiento_id', v_mov, 'estado_inicial', v_estado,
                       'automatico', wms._acta_recepcion_en_curso()));
  return v_mov;
end $$;

-- Con la cuarta firma el acta se emite: si el ingreso no estaba confirmado se confirma solo; si ya lo estaba (acta reemitida tras una
-- anulación), lo que volvió a Recepción pasa otra vez a Cuarentena.
create or replace function wms._emitir_acta_recepcion(p_acta uuid) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare a wms.actas_recepcion; i wms.ingresos;
begin
  select * into a from wms.actas_recepcion where id = p_acta;
  if a.estado <> 'FIRMADA' then return; end if;
  select * into i from wms.ingresos where id = a.ingreso_id;
  perform set_config('wms.acta_ctx', p_acta::text, true);
  if i.estado <> 'CONFIRMADO' then
    perform wms.confirmar_ingreso(i.id);
  else
    perform wms._mover_recepcion_a_cuarentena(i.id, p_acta);
  end if;
  perform set_config('wms.acta_ctx', '', true);
end $$;

select wms._parchar_funcion('firmar_acta_recepcion',
  $q$    update wms.actas_recepcion set estado = 'FIRMADA', firmada_en = now() where id = p_acta;$q$,
  $q$    update wms.actas_recepcion set estado = 'FIRMADA', firmada_en = now() where id = p_acta;
    perform wms._emitir_acta_recepcion(p_acta);$q$);

-- ── 11. Anular el acta: la reversa devuelve el stock a Recepción ─────────────────────────────────────────────────

create or replace function wms._devolver_a_recepcion(p_acta uuid) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare a wms.actas_recepcion; i wms.ingresos; v jsonb;
begin
  select * into a from wms.actas_recepcion where id = p_acta;
  select * into i from wms.ingresos where id = a.ingreso_id;
  -- La devolución y las actas de antes de la 0070 (el stock nació directo en Cuarentena) siguen como siempre: el stock no cambia.
  if i.tipo = 'DEVOLUCION' or not exists (select 1 from wms.movimientos m where m.referencia_tipo = 'acta_recepcion' and m.referencia_id = p_acta::text) then
    return null;
  end if;
  if exists (select 1 from wms.actas_organolepticas o where o.ingreso_id = i.id and o.decision is not null) then
    raise exception 'Dirección Técnica ya decidió un lote de este ingreso (Aprobado o Bajas/Rechazados): el acta de recepción ya no se puede anular'
      using errcode = 'P0001';
  end if;
  select jsonb_agg(x) into v from (
    select jsonb_build_object('posicion_id', s.posicion_id, 'producto_id', s.producto_id, 'lote_id', s.lote_id, 'propietario_id', s.propietario_id,
             'estado', s.estado, 'origen', i.tipo, 'procedencia_id', s.procedencia_id, 'delta', -s.cantidad) as x
      from wms.saldos s join wms.ingreso_lotes il on il.id = s.procedencia_id and il.ingreso_id = i.id
      join wms.posiciones ps on ps.id = s.posicion_id and ps.tipo_area = 'CUARENTENA'
     where s.cantidad > 0 and s.estado = 'CUARENTENA' and il.posicion_id is not null
    union all
    select jsonb_build_object('posicion_id', il.posicion_id, 'producto_id', s.producto_id, 'lote_id', s.lote_id, 'propietario_id', s.propietario_id,
             'estado', s.estado, 'origen', i.tipo, 'procedencia_id', s.procedencia_id, 'delta', s.cantidad)
      from wms.saldos s join wms.ingreso_lotes il on il.id = s.procedencia_id and il.ingreso_id = i.id
      join wms.posiciones ps on ps.id = s.posicion_id and ps.tipo_area = 'CUARENTENA'
     where s.cantidad > 0 and s.estado = 'CUARENTENA' and il.posicion_id is not null) t;
  if v is null then return null; end if;
  perform set_config('wms.acta_ctx', p_acta::text, true);
  return wms.postear_movimiento('MOVIMIENTO', 'Acta de recepción ' || a.numero || ' anulada: el stock vuelve a Recepción', v,
                                'acta_recepcion_anulada', p_acta::text, 'ACTA_RECEPCION', p_acta::text, null);
end $$;

select wms._parchar_funcion('anular_acta_recepcion',
  $q$         motivo_anulacion = trim(p_motivo) where id = p_acta;$q$,
  $q$         motivo_anulacion = trim(p_motivo) where id = p_acta;
  perform wms._devolver_a_recepcion(p_acta);$q$);

-- ── 12. Alerta: más de 24 horas en Recepción ─────────────────────────────────────────────────────────────────────

create or replace function wms.revisar_stock_en_recepcion() returns integer
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  r record; v_n int := 0; v_msg text;
  v_horas numeric := coalesce((select valor::numeric from wms.parametros where clave = 'plazo_en_recepcion_horas'), 24);
begin
  if not wms.es_usuario() then raise exception 'Sin permiso' using errcode = '42501'; end if;
  for r in
    select s.posicion_id, ps.codigo as posicion, s.lote_id, lt.codigo as lote, p.descripcion as producto, s.producto_id,
           s.procedencia_id, s.cantidad, il.ingreso_id, max(pa.ts) as desde
      from wms.saldos s
      join wms.posiciones ps on ps.id = s.posicion_id and ps.tipo_area = 'RECEPCION'
      join wms.lotes lt on lt.id = s.lote_id
      join catalogo.productos p on p.id = s.producto_id
      left join wms.ingreso_lotes il on il.id = s.procedencia_id
      join wms.partidas pa on pa.posicion_id = s.posicion_id and pa.lote_id = s.lote_id and pa.procedencia_id = s.procedencia_id and pa.delta > 0
     where s.cantidad > 0
     group by s.posicion_id, ps.codigo, s.lote_id, lt.codigo, p.descripcion, s.producto_id, s.procedencia_id, s.cantidad, il.ingreso_id
    having max(pa.ts) < now() - make_interval(secs => v_horas * 3600)
  loop
    v_msg := format('%s (lote %s, %s unidades) lleva más de %s horas en Recepción (%s). Falta firmar el acta de recepción para pasarlo a Cuarentena.',
                    r.producto, r.lote, r.cantidad, trim(to_char(v_horas, 'FM999990.##')), r.posicion);
    perform wms._alertar('STOCK_EN_RECEPCION', 'direccion_tecnica', r.ingreso_id, r.producto_id,
      'recepcion:' || r.posicion_id || ':' || r.lote_id || ':' || r.procedencia_id || ':direccion_tecnica', v_msg, r.lote);
    perform wms._alertar('STOCK_EN_RECEPCION', 'jefe_almacen', r.ingreso_id, r.producto_id,
      'recepcion:' || r.posicion_id || ':' || r.lote_id || ':' || r.procedencia_id || ':jefe_almacen', v_msg, r.lote);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ── 13. Saldo pendiente de cada línea de OC ──────────────────────────────────────────────────────────────────────

do $$
begin
  if to_regclass('wms.v_oc_lineas') is not null then
    execute $v$
      create or replace view wms.v_oc_saldo_pendiente with (security_invoker = true) as
      select v.oc_id, v.oc_item_id, v.cantidad_pedida, v.cantidad_recibida as recibida_compras,
             coalesce(w.cerrada, 0)::numeric as recibida_wms, coalesce(w.abierta, 0)::numeric as comprometida_wms,
             greatest(v.cantidad_pedida - greatest(v.cantidad_recibida, coalesce(w.cerrada, 0)) - coalesce(w.abierta, 0), 0)::numeric as saldo_pendiente
        from wms.v_oc_lineas v
        left join (select l.oc_item_id,
                          sum(l.cantidad) filter (where s.estado = 'CERRADA') as cerrada,
                          sum(l.cantidad) filter (where s.estado in ('BORRADOR', 'ENVIADA', 'PROGRAMADA', 'EN_RECEPCION')) as abierta
                     from wms.solicitud_ingreso_lineas l join wms.solicitudes_ingreso s on s.id = l.solicitud_id
                    where l.oc_item_id is not null group by l.oc_item_id) w on w.oc_item_id = v.oc_item_id
    $v$;
    execute 'grant select on wms.v_oc_saldo_pendiente to authenticated';
  end if;
end $$;

-- ── Permisos (default-deny) ──────────────────────────────────────────────────────────────────────────────────────

revoke execute on all functions in schema wms from public;
grant execute on function wms.iniciar_recepcion(uuid, uuid), wms.elegir_cuarentena_prevista(uuid, uuid), wms.revisar_stock_en_recepcion(),
  wms.verificar_linea(uuid, boolean, integer, text, date, text, uuid, text), wms.confirmar_ingreso(uuid), wms.crear_solicitud(text, uuid, jsonb, jsonb, boolean)
  to authenticated;
