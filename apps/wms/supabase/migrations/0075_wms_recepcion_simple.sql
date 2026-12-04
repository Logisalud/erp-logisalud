-- 0075 · WMS · Recepción simple (Sebas con Dirección Técnica, 3-dic-2026)
--
-- 1. «Registrar la llegada» elige SOLO la posición de Recepción (A-1…A-5, A-M1; en una devolución, el Área de Devoluciones). El stock aparece ahí
--    en ese momento, con lo que dice la solicitud (estado Cuarentena, como en la 0070). La Cuarentena prevista la pone la base (la primera libre) y
--    se puede cambiar desde el acta hasta que se emite. Ya no hay verificación línea por línea: las líneas nacen verificadas («COINCIDE»).
-- 2. La solicitud se corrige con «Ajustar» / «Quitar» (ajustar_solicitud) hasta que el acta se EMITE (cuatro firmas). Cada cambio corrige solo el
--    stock de Recepción (reversa vinculada + entrada nueva) y queda en el historial. Si el acta en borrador ya tenía firmas, se REINICIAN: el acta
--    sube de «ronda» (`actas_recepcion.ronda`) y las firmas de la ronda anterior quedan guardadas pero dejan de contar. El acta conserva su número.
-- 3. Con el acta emitida, ni el acta ni la solicitud cambian. Para corregir: se anula el acta (el stock vuelve a Recepción, 0070), se ajusta la
--    solicitud (también quitar o agregar líneas) y se genera un acta nueva con otro número (`reemitir_acta_recepcion`). Al emitirse, sus actas
--    organolépticas se ponen al día (cantidad y muestra) y se crean las de las líneas nuevas; la de una línea quitada (sin decidir) se elimina y queda en la auditoría.
--
-- Re-ejecutable. Se aplica a mano (nunca al mergear). Requiere 0070.

-- ── 1. Rondas de firmas ──────────────────────────────────────────────────────────────────────────────────────────

alter table wms.actas_recepcion add column if not exists ronda integer not null default 1;
alter table wms.acta_firmas add column if not exists ronda integer not null default 1;
alter table wms.ingresos add column if not exists posicion_recepcion_id uuid references wms.posiciones(id);

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'acta_firmas_acta_tipo_acta_id_rol_firma_key' and conrelid = 'wms.acta_firmas'::regclass) then
    alter table wms.acta_firmas drop constraint acta_firmas_acta_tipo_acta_id_rol_firma_key;
  end if;
end $$;
create unique index if not exists acta_firmas_una_por_rol_y_ronda on wms.acta_firmas (acta_tipo, acta_id, rol_firma, ronda);

-- La firma toma la ronda vigente del acta de recepción.
create or replace function wms.trg_firma_ronda() returns trigger
language plpgsql security definer set search_path = wms, pg_temp as $$
begin
  if new.acta_tipo = 'RECEPCION' then
    new.ronda := coalesce((select ronda from wms.actas_recepcion where id = new.acta_id), 1);
  end if;
  return new;
end $$;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'firma_ronda' and tgrelid = 'wms.acta_firmas'::regclass and not tgisinternal) then
    create trigger firma_ronda before insert on wms.acta_firmas for each row execute function wms.trg_firma_ronda();
  end if;
end $$;

-- Solo cuentan las firmas de la ronda vigente.
select wms._parchar_funcion('firmar_acta_recepcion',
  $q$from wms.acta_firmas f where f.acta_tipo = 'RECEPCION' and f.acta_id = p_acta;$q$,
  $q$from wms.acta_firmas f where f.acta_tipo = 'RECEPCION' and f.acta_id = p_acta and f.ronda = a.ronda;$q$);
select wms._parchar_funcion('firmar_acta_recepcion',
  $q$f.acta_tipo = 'RECEPCION' and f.acta_id = p_acta and f.rol_firma = r);$q$,
  $q$f.acta_tipo = 'RECEPCION' and f.acta_id = p_acta and f.rol_firma = r and f.ronda = a.ronda);$q$);
select wms._parchar_funcion('agregar_transportista_desde_acta',
  $q$f.acta_id = p_acta and f.rol_firma = 'TRANSPORTISTA')$q$,
  $q$f.acta_id = p_acta and f.rol_firma = 'TRANSPORTISTA' and f.ronda = (select ar2.ronda from wms.actas_recepcion ar2 where ar2.id = p_acta))$q$);

create or replace function wms._ingreso_con_firmas(p_ingreso uuid) returns boolean
language sql stable security definer set search_path = wms, pg_temp as $$
  select exists (
    select 1 from wms.actas_recepcion a join wms.acta_firmas f on f.acta_tipo = 'RECEPCION' and f.acta_id = a.id and f.ronda = a.ronda
     where a.ingreso_id = p_ingreso and a.estado in ('BORRADOR', 'FIRMADA'))
$$;

-- ── 2. Registrar la llegada: el stock aparece en Recepción con lo que dice la solicitud ─────────────────────────────

-- Lo que la solicitud todavía no tiene en Recepción (una línea nueva o corregida) entra en la posición de la llegada, ya verificado.
create or replace function wms._reponer_recepcion(p_ingreso uuid) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare i wms.ingresos; r record;
begin
  select * into i from wms.ingresos where id = p_ingreso;
  if not found or i.posicion_recepcion_id is null then return; end if;
  update wms.ingreso_lotes set posicion_id = coalesce(posicion_id, i.posicion_recepcion_id),
         verificacion = case when verificacion = 'PENDIENTE' then 'AJUSTADA' else verificacion end
   where ingreso_id = p_ingreso and (verificacion = 'PENDIENTE' or posicion_id is null);
  for r in select id from wms.ingreso_lotes where ingreso_id = p_ingreso loop
    perform wms._stock_recepcion_linea(r.id);
  end loop;
end $$;

do $$
begin
  if to_regprocedure('wms.iniciar_recepcion(uuid, uuid)') is not null then drop function wms.iniciar_recepcion(uuid, uuid); end if;
end $$;
create or replace function wms.iniciar_recepcion(p_solicitud uuid, p_recepcion uuid default null, p_cuarentena uuid default null) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare s wms.solicitudes_ingreso; v_id uuid; v_cuar uuid; v_rec uuid; v_area text;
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
  v_area := case when s.tipo = 'DEVOLUCION' then 'DEVOLUCIONES' else 'RECEPCION' end;
  v_rec := coalesce(p_recepcion, (select p.id from wms.posiciones p where p.tipo_area = v_area and p.activa order by length(p.codigo), p.codigo limit 1));
  if (select tipo_area from wms.posiciones where id = v_rec and activa) is distinct from v_area then
    raise exception '%', case when s.tipo = 'DEVOLUCION' then 'Una devolución se deja en el Área de Devoluciones'
                         else 'Lo que llega se deja en Recepción: elige una posición de Recepción (A-1 a A-5 o A-M1)' end using errcode = 'P0001';
  end if;
  if s.tipo <> 'DEVOLUCION' then
    v_cuar := coalesce(p_cuarentena, wms._cuarentena_por_defecto());
    if (select tipo_area from wms.posiciones where id = v_cuar) is distinct from 'CUARENTENA' then
      raise exception 'La posición prevista tiene que ser de Cuarentena (A-6 a A-9)' using errcode = 'P0001';
    end if;
  end if;
  insert into wms.ingresos (tipo, propietario_id, estado, solicitud_id, oc_codigo, contraparte_nombre, contraparte_ruc, guia_numero,
                            doc_original_tipo, doc_original_numero, motivo, creado_por, hora_inicio, posicion_cuarentena_id, posicion_recepcion_id)
  values (s.tipo, s.propietario_id, 'EN_RECEPCION', p_solicitud, s.oc_codigo, s.contraparte_nombre, s.contraparte_ruc, s.guia_numero,
          s.doc_original_tipo, s.doc_original_numero, s.motivo, auth.uid(), now(), v_cuar, v_rec)
  returning id into v_id;
  update wms.solicitudes_ingreso set estado = 'EN_RECEPCION' where id = p_solicitud;
  perform wms._sincronizar_recepcion(p_solicitud);
  update wms.ingreso_lotes set posicion_id = v_rec, verificacion = 'COINCIDE' where ingreso_id = v_id;
  perform wms._reponer_recepcion(v_id);
  perform wms.registrar_audit('recepcion_iniciada', 'ingresos', v_id::text, null,
    jsonb_build_object('solicitud', s.numero, 'recepcion', (select codigo from wms.posiciones where id = v_rec),
                       'cuarentena_prevista', (select codigo from wms.posiciones where id = v_cuar)));
  return v_id;
end $$;

-- Recepciones en curso al aplicar esta migración: su posición de Recepción es la de sus líneas.
update wms.ingresos i set posicion_recepcion_id = (select il.posicion_id from wms.ingreso_lotes il join wms.posiciones p on p.id = il.posicion_id
                                                      where il.ingreso_id = i.id and p.tipo_area in ('RECEPCION', 'DEVOLUCIONES') limit 1)
 where i.posicion_recepcion_id is null;

-- ── 3. Corregir la solicitud hasta que el acta se emite ─────────────────────────────────────────────────────────────

-- Tras anular un acta emitida: la recepción ya estaba confirmada. Las líneas cambiadas corrigen su saldo en Recepción; las nuevas entran.
create or replace function wms._sincronizar_recepcion_confirmada(p_solicitud uuid) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare i wms.ingresos; l wms.solicitud_ingreso_lineas; x wms.ingreso_lotes; o wms.actas_organolepticas;
begin
  select * into i from wms.ingresos where solicitud_id = p_solicitud and estado = 'CONFIRMADO';
  if not found then return; end if;
  for l in select * from wms.solicitud_ingreso_lineas where solicitud_id = p_solicitud loop
    select * into x from wms.ingreso_lotes where solicitud_linea_id = l.id;
    if l.cantidad = 0 then
      -- Línea quitada: su saldo sale de Recepción, su organoléptica en borrador se elimina (queda en la auditoría) y su faltante se cierra.
      if x.id is not null then
        perform wms._revertir_stock_linea(x.id, 'La línea se quitó tras anular el acta');
        select * into o from wms.actas_organolepticas where ingreso_lote_id = x.id;
        if o.id is not null then
          perform wms.registrar_audit('acta_organoleptica_eliminada', 'actas_organolepticas', o.id::text, to_jsonb(o), null,
            'La línea se quitó de la solicitud tras anular el acta de recepción');
          update wms.expediente_faltantes set estado = 'RESUELTO', resuelto_por = auth.uid(), resuelto_en = now(),
                 nota = 'La línea se quitó de la solicitud tras anular el acta de recepción'
           where tipo = 'ACTA_ORGANOLEPTICA' and estado = 'ABIERTO' and documento like 'Acta organoléptica ' || o.numero || ' %';
          delete from wms.actas_organolepticas where id = o.id;
        end if;
        delete from wms.ingreso_lotes where id = x.id;
      end if;
    elsif x.id is null then
      insert into wms.ingreso_lotes (ingreso_id, solicitud_linea_id, producto_id, lote_codigo, cantidad, vence, vence_texto_original, posicion_id, verificacion)
      values (i.id, l.id, l.producto_id, l.lote, l.cantidad, l.vence, l.vence_texto_original, i.posicion_recepcion_id, 'AJUSTADA');
    elsif (x.cantidad, x.lote_codigo, x.vence) is distinct from (l.cantidad, l.lote, l.vence) then
      perform wms._revertir_stock_linea(x.id, 'La solicitud cambió tras anular el acta');
      update wms.ingreso_lotes set cantidad = l.cantidad, lote_codigo = l.lote, vence = l.vence, vence_texto_original = l.vence_texto_original,
             verificacion = 'AJUSTADA', posicion_id = coalesce(posicion_id, i.posicion_recepcion_id)
       where id = x.id;
    end if;
  end loop;
end $$;

-- Una organoléptica sin decidir se elimina solo en la corrección tras anular el acta (línea quitada); nunca una firmada.
select wms._parchar_funcion('trg_acta_org_guardia',
  $q$  if tg_op = 'DELETE' then
    raise exception 'Un acta no se borra' using errcode = 'P0001';$q$,
  $q$  if tg_op = 'DELETE' then
    if old.estado <> 'FIRMADA' and old.decision is null and coalesce(nullif(current_setting('wms.correccion_tras_anular', true), ''), '-')
         = coalesce((select solicitud_id::text from wms.ingresos where id = old.ingreso_id), '') then
      return old;
    end if;
    raise exception 'Un acta no se borra' using errcode = 'P0001';$q$);

-- Las líneas de una solicitud cerrada no se tocan, salvo en la corrección tras anular su acta (la marca la pone ajustar_solicitud en su transacción).
select wms._parchar_funcion('trg_solicitud_linea_guardia',
  $q$  if v_estado in ('CERRADA', 'ANULADA') then$q$,
  $q$  if v_estado = 'ANULADA' or (v_estado = 'CERRADA'
       and coalesce(nullif(current_setting('wms.correccion_tras_anular', true), ''), '-') <> coalesce(new.solicitud_id, old.solicitud_id)::text) then$q$);

select wms._parchar_funcion('trg_ingreso_confirmado_inmutable',
  $q$  if v_estado = 'CONFIRMADO' then$q$,
  $q$  if v_estado = 'CONFIRMADO' and coalesce(nullif(current_setting('wms.correccion_tras_anular', true), ''), '-')
                                  <> coalesce((select solicitud_id::text from wms.ingresos where id = v_ing), '') then$q$);

create or replace function wms.ajustar_solicitud(p_solicitud uuid, p_cambios jsonb, p_motivo text default null) returns integer
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  s wms.solicitudes_ingreso; v integer; v_ing uuid; i wms.ingresos; a wms.actas_recepcion; v_n integer; v_post boolean := false; op jsonb; v_cont jsonb;
begin
  if auth.uid() is null then raise exception 'Sesión requerida' using errcode = '42501'; end if;
  select * into s from wms.solicitudes_ingreso where id = p_solicitud for update;
  if not found then raise exception 'Solicitud inexistente' using errcode = 'P0001'; end if;
  if s.estado = 'ANULADA' then raise exception 'La solicitud % está anulada: no se edita', s.numero using errcode = 'P0001'; end if;
  v_ing := wms._ingreso_de_solicitud(p_solicitud);
  if v_ing is not null then select * into i from wms.ingresos where id = v_ing for update; end if;
  select * into a from wms.actas_recepcion where ingreso_id = v_ing and estado in ('BORRADOR', 'FIRMADA') order by generada_en desc limit 1;
  if a.estado = 'FIRMADA' then
    raise exception 'El acta % ya se emitió: ni el acta ni la solicitud cambian. Para corregir, anula el acta con su motivo y luego edita la solicitud', a.numero
      using errcode = 'P0001';
  end if;
  if s.estado = 'CERRADA' then
    if i.id is null or not exists (select 1 from wms.actas_recepcion where ingreso_id = i.id and estado = 'ANULADA') then
      raise exception 'La solicitud % ya está cerrada: no se edita', s.numero using errcode = 'P0001';
    end if;
    if i.tipo = 'DEVOLUCION' then
      raise exception 'Una devolución con acta emitida no se corrige aquí: avisa a Dirección Técnica' using errcode = 'P0001';
    end if;
    if not exists (select 1 from wms.movimientos m join wms.actas_recepcion ar on ar.id::text = m.referencia_id
                    where m.referencia_tipo = 'acta_recepcion_anulada' and ar.ingreso_id = i.id) then
      raise exception 'Este ingreso se recibió antes del flujo actual: su acta anulada no devolvió el stock a Recepción. Avisa a Dirección Técnica' using errcode = 'P0001';
    end if;
    if exists (select 1 from wms.actas_organolepticas o where o.ingreso_id = i.id and o.decision is not null) then
      raise exception 'Dirección Técnica ya decidió un lote de este ingreso: la solicitud ya no se corrige' using errcode = 'P0001';
    end if;
    v_post := true;
  end if;
  if s.estado in ('BORRADOR', 'ENVIADA') then
    perform wms._exigir_preparar();
  else
    if not (wms.tiene_permiso('ejecutar') or wms.tiene_rol('direccion_tecnica', 'asistente_dt')) then
      raise exception 'No tienes permiso para ajustar esta solicitud' using errcode = '42501';
    end if;
    if nullif(trim(p_motivo), '') is null then
      raise exception 'Todo cambio de una solicitud autorizada necesita su motivo' using errcode = 'P0001';
    end if;
  end if;

  -- El acta en borrador ya firmada por alguien: sus firmas se reinician (quedan guardadas en la ronda anterior).
  if a.estado = 'BORRADOR' then
    select count(*) into v_n from wms.acta_firmas f where f.acta_tipo = 'RECEPCION' and f.acta_id = a.id and f.ronda = a.ronda;
    if v_n > 0 then
      update wms.actas_recepcion set ronda = ronda + 1 where id = a.id;
      perform wms.registrar_audit('firmas_reiniciadas', 'actas_recepcion', a.id::text, jsonb_build_object('ronda', a.ronda, 'firmas', v_n),
        jsonb_build_object('ronda', a.ronda + 1), 'La solicitud se corrigió: ' || trim(p_motivo));
    end if;
  end if;

  if v_post then perform set_config('wms.correccion_tras_anular', p_solicitud::text, true); end if;
  v := wms._aplicar_cambios(p_solicitud, p_cambios, p_motivo);
  if v_post then perform wms._sincronizar_recepcion_confirmada(p_solicitud); else perform wms._sincronizar_recepcion(p_solicitud); end if;
  if v_ing is not null then perform wms._reponer_recepcion(v_ing); end if;
  perform set_config('wms.correccion_tras_anular', '', true);

  if a.estado = 'BORRADOR' then
    v_cont := wms._contenido_acta_recepcion(v_ing, a.numero);
    update wms.actas_recepcion set contenido = v_cont, hash_contenido = wms._hash(v_cont) where id = a.id;
  end if;
  return v;
end $$;

-- ── 4. Acta nueva tras anular: las organolépticas se ponen al día ───────────────────────────────────────────────────

create or replace function wms._organolepticas_al_dia(p_ingreso uuid) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare r record; v_num text; v_exp uuid := (select expediente_id from wms.ingresos where id = p_ingreso);
begin
  update wms.actas_organolepticas o set cantidad_lote = il.cantidad, cantidad_muestra = wms.muestra_de_lote(il.id)
    from wms.ingreso_lotes il
   where il.id = o.ingreso_lote_id and o.ingreso_id = p_ingreso and o.decision is null and o.cantidad_lote is distinct from il.cantidad;
  for r in select il.id as il_id, il.cantidad, lt.codigo as lote, p.descripcion as producto
             from wms.ingreso_lotes il join wms.lotes lt on lt.id = il.lote_id join catalogo.productos p on p.id = il.producto_id
            where il.ingreso_id = p_ingreso and not exists (select 1 from wms.actas_organolepticas o where o.ingreso_lote_id = il.id) loop
    v_num := 'O-' || to_char(now(), 'YYYYMM') || '-' || lpad(wms.siguiente_correlativo('O-' || to_char(now(), 'YYYYMM'))::text, 4, '0');
    insert into wms.actas_organolepticas (ingreso_lote_id, ingreso_id, numero, cantidad_lote, cantidad_muestra)
    values (r.il_id, p_ingreso, v_num, r.cantidad, wms.muestra_de_lote(r.il_id));
    if v_exp is not null then
      insert into wms.expediente_faltantes (expediente_id, tipo, documento, responsable, creado_por)
      values (v_exp, 'ACTA_ORGANOLEPTICA', 'Acta organoléptica ' || v_num || ' · ' || r.producto || ' · lote ' || r.lote, 'Dirección Técnica', auth.uid());
    end if;
  end loop;
end $$;

select wms._parchar_funcion('_emitir_acta_recepcion',
  $q$    perform wms._mover_recepcion_a_cuarentena(i.id, p_acta);$q$,
  $q$    perform wms._mover_recepcion_a_cuarentena(i.id, p_acta);
    perform wms._organolepticas_al_dia(i.id);   -- 0075: acta nueva tras anular$q$);

-- ── Permisos (default-deny) ─────────────────────────────────────────────────────────────────────────────────────────

revoke execute on all functions in schema wms from public;
grant execute on function wms.iniciar_recepcion(uuid, uuid, uuid), wms.ajustar_solicitud(uuid, jsonb, text) to authenticated;
