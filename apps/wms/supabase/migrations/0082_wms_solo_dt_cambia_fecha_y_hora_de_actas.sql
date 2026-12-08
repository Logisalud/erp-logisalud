-- 0082 piloto (Sebas, 8-dic-2026): solo Dirección Técnica cambia la fecha y hora de las actas firmadas.
--
-- · DT cambia la fecha del acta, las horas de inicio y fin y la hora de TODAS las firmas (transportista, responsable de conteo, Jefe de Almacén y la suya);
--   en la organoléptica, la de su firma. Nadie más (el Administrador cuenta como DT en el piloto, 0074).
-- · El acta (pantalla, PDF y Excel) se muestra con la nueva fecha y hora sin ninguna marca. El registro (valor anterior, motivo, quién) sigue solo en la base.
-- Re-ejecutable. Se aplica a mano (nunca al mergear).

do $$ begin if exists (select 1 from pg_constraint where conname = 'actas_ajustes_fecha_campo_check' and conrelid = 'wms.actas_ajustes_fecha'::regclass) then alter table wms.actas_ajustes_fecha drop constraint actas_ajustes_fecha_campo_check; end if; end $$;
alter table wms.actas_ajustes_fecha add constraint actas_ajustes_fecha_campo_check
  check (campo in ('FECHA_ACTA', 'HORA_INICIO', 'HORA_FIN', 'FIRMA_TRANSPORTISTA', 'FIRMA_RESPONSABLE_CONTEO', 'FIRMA_JEFE_ALMACEN', 'FIRMA_DIRECCION_TECNICA'));

create or replace function wms.ajustar_fecha_acta(p_tipo text, p_acta uuid, p_campo text, p_valor timestamptz, p_motivo text) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  v_tipo text := upper(btrim(coalesce(p_tipo, ''))); v_campo text := upper(btrim(coalesce(p_campo, ''))); v_motivo text := btrim(coalesce(p_motivo, ''));
  r wms.actas_recepcion; o wms.actas_organolepticas; v_anterior timestamptz; v_desde timestamptz := '-infinity'; v_id uuid := gen_random_uuid(); v_numero text;
begin
  if auth.uid() is null then raise exception 'Inicia sesión' using errcode = '42501'; end if;
  if v_tipo not in ('RECEPCION', 'ORGANOLEPTICA') then raise exception 'Acta no válida' using errcode = 'P0001'; end if;
  if v_campo not in ('FECHA_ACTA', 'HORA_INICIO', 'HORA_FIN', 'FIRMA_TRANSPORTISTA', 'FIRMA_RESPONSABLE_CONTEO', 'FIRMA_JEFE_ALMACEN', 'FIRMA_DIRECCION_TECNICA') or (v_tipo = 'ORGANOLEPTICA' and v_campo <> 'FIRMA_DIRECCION_TECNICA') then
    raise exception 'Ese dato no se corrige en esta acta' using errcode = 'P0001';
  end if;
  -- 0082: solo Dirección Técnica (el Administrador cuenta como DT en el piloto, 0074)
  if not wms.tiene_rol('direccion_tecnica') then raise exception 'Solo Dirección Técnica cambia la fecha y hora de las actas' using errcode = '42501'; end if;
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

revoke execute on all functions in schema wms from public;
grant execute on function wms.ajustar_fecha_acta(text, uuid, text, timestamptz, text) to authenticated;
