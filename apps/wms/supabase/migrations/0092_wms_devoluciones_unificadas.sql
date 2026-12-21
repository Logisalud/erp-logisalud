-- 0092 · WMS · Devoluciones en un solo módulo (Sebas, 18-dic-2026)
--
--   1. Un caso DEV aprobado (por la matriz, por Natalia o por el enlace del cliente) crea solo su solicitud de ingreso tipo Devolución, vinculada al caso
--      (`devolucion_casos.solicitud_id`). El almacén la recibe como cualquier solicitud: llegada, ajuste y acta de recepción con sus firmas. Sandra la autoriza
--      (alerta RETORNO_POR_AUTORIZAR). Si falta la factura o boleta de origen, el caso lo dice y la solicitud se crea a mano desde el caso
--      (`crear_ingreso_de_devolucion`).
--   2. El conteo del caso es el del acta: cuando firma el «Responsable del conteo», el caso toma lo recibido (por producto y lote) y pasa a «conteo
--      verificado»; Facturación recibe el aviso en ese momento («Notas por emitir»). Si después se ajusta la solicitud y se vuelve a firmar, le llega «cambió».
--      Un caso vinculado ya no se cuenta en la pantalla vieja de conteo.
--   3. Motivo «No se pudo entregar» (NO_ENTREGADO) y «El cliente sí lo quiere otro día» (`reprogramar`): al cerrar la nota, aviso para que el vendedor
--      ingrese el pedido de nuevo (guía nueva = factura nueva).
--   4. Registran casos también quienes originaban retornos (DT, asistente DT, Jefe de Almacén, Jefe de Transporte). Una orden con un caso abierto ya no
--      admite un retorno suelto (se sigue el caso).
--   5. `devoluciones_avisadas_por_conductor()`: los rechazos y «no se pudo entregar» de Mis rutas que todavía no tienen caso.
-- Requiere 0025, 0075, 0088, 0089 y 0090. Re-ejecutable. Se aplica a mano (nunca al mergear).

-- 3. Motivo «No se pudo entregar»
insert into wms.devolucion_motivos (codigo, nombre, codigo_formato, requiere_texto, permite_automatica, solo_rechazo_entrega, orden)
values ('NO_ENTREGADO', 'No se pudo entregar', 6, false, true, true, 8)
on conflict (codigo) do nothing;

-- 1 y 3. Columnas del caso
alter table wms.devolucion_casos add column if not exists solicitud_id uuid references wms.solicitudes_ingreso(id);
alter table wms.devolucion_casos add column if not exists reprogramar boolean not null default false;
alter table wms.devolucion_casos add column if not exists conteo_avisado_en timestamptz;
create unique index if not exists devolucion_casos_solicitud_uidx on wms.devolucion_casos (solicitud_id) where solicitud_id is not null;

do $$ begin
  if exists (select 1 from pg_constraint where conname = 'devolucion_avisos_tipo_check' and conrelid = 'wms.devolucion_avisos'::regclass) then
    alter table wms.devolucion_avisos drop constraint devolucion_avisos_tipo_check;
  end if;
  alter table wms.devolucion_avisos add constraint devolucion_avisos_tipo_check check (tipo in ('CASO_NUEVO', 'POR_APROBAR', 'APROBADO', 'EXCEPCION_EN_RUTA', 'CONTEO_VERIFICADO',
    'NOTA_DEMORADA', 'CLIENTE_ENVIO', 'RECHAZO_EN_RUTA', 'RECHAZO_DESHECHO', 'CONTEO_CAMBIO', 'INGRESO_A_MANO', 'REPROGRAMAR'));
end $$;

-- 4. Quien originaba retornos también registra el caso; «El cliente sí lo quiere otro día» se guarda en el caso.
select wms._parchar_funcion('crear_caso_devolucion',
  $q$  perform wms._exigir_accion('gestionar_devoluciones', 'No tienes permiso para abrir casos de devolución');$q$,
  $q$  if not wms.tiene_permiso('originar_retorno') then perform wms._exigir_accion('gestionar_devoluciones', 'No tienes permiso para abrir casos de devolución'); end if;$q$);
select wms._parchar_funcion('crear_caso_devolucion',
  $q$decision_resultado, decision_en, creado_por)$q$,
  $q$decision_resultado, decision_en, creado_por, reprogramar)$q$);
select wms._parchar_funcion('crear_caso_devolucion',
  $q$case when v_estado = 'APROBADO' then now() end, auth.uid())$q$,
  $q$case when v_estado = 'APROBADO' then now() end, auth.uid(), coalesce((p ->> 'reprogramar')::boolean, false))$q$);

select wms._parchar_funcion('orden_para_devolucion',
  $q$  perform wms._exigir_accion('gestionar_devoluciones', 'No tienes permiso para gestionar devoluciones');$q$,
  $q$  if not wms.tiene_permiso('originar_retorno') then perform wms._exigir_accion('gestionar_devoluciones', 'No tienes permiso para gestionar devoluciones'); end if;$q$);

-- 1. La factura o boleta de origen del caso: la del caso; si no, la factura emitida en el WMS para su orden.
create or replace function wms._doc_origen_devolucion(p_caso uuid) returns jsonb
language sql stable security definer set search_path = wms, pg_temp as $$
  select coalesce(
    (select jsonb_build_object('tipo', case when upper(c.factura ->> 'numero') like 'B%' then 'BOLETA' else 'FACTURA' end, 'numero', upper(btrim(c.factura ->> 'numero')))
       from wms.devolucion_casos c where c.id = p_caso and nullif(btrim(coalesce(c.factura ->> 'numero', '')), '') is not null),
    (select jsonb_build_object('tipo', 'FACTURA', 'numero', k.serie || '-' || k.numero)
       from wms.devolucion_casos c join wms.comprobantes k on k.salida_id = c.salida_id and k.tipo = 'FACTURA' and k.estado = 'EMITIDO' and k.numero is not null
      where c.id = p_caso order by k.creado_en desc limit 1))
$$;

-- 1. Crea la solicitud de ingreso del caso (sin revisar permisos: la llaman el trigger y crear_ingreso_de_devolucion).
create or replace function wms._ingreso_de_caso_devolucion(p_caso uuid, p_doc jsonb) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  c wms.devolucion_casos; s wms.salidas; v_id uuid := gen_random_uuid(); v_num text; v_anio text := to_char(now(), 'YYYY'); l record; lt wms.lotes;
  v_prop uuid; v_motivo text; v_autor uuid; v_tipo text := upper(btrim(coalesce(p_doc ->> 'tipo', ''))); v_doc text := upper(btrim(coalesce(p_doc ->> 'numero', '')));
  v_prod uuid; v_n integer := 0;
begin
  select * into c from wms.devolucion_casos where id = p_caso for update;
  if not found then raise exception 'No encontramos ese caso' using errcode = 'P0001'; end if;
  if c.solicitud_id is not null then return c.solicitud_id; end if;
  if c.estado <> 'APROBADO' then raise exception 'La solicitud de ingreso se crea con el caso aprobado' using errcode = 'P0001'; end if;
  if v_tipo not in ('FACTURA', 'BOLETA') or v_doc = '' then
    raise exception 'Falta la factura o boleta de origen: escríbela en el caso para crear la solicitud de ingreso.' using errcode = 'P0001';
  end if;
  if c.salida_id is not null then select * into s from wms.salidas where id = c.salida_id; end if;
  v_prop := coalesce(s.propietario_id, (select id from wms.propietarios where activo order by es_dueno_almacen desc, creado_en limit 1));
  v_autor := coalesce(auth.uid(), c.creado_por);
  v_motivo := case when c.salida_id is null then null
                   when not exists (select 1 from wms.devolucion_lineas x where x.caso_id = p_caso and x.a_devolver > 0 and coalesce(x.motivo, '') <> 'NO_ENTREGADO') then 'NO_ENTREGADO'
                   else 'RECHAZADO_CLIENTE' end;

  v_num := 'SI-' || v_anio || '-' || lpad(wms.siguiente_correlativo('SI-' || v_anio)::text, 5, '0');
  insert into wms.solicitudes_ingreso (id, numero, tipo, propietario_id, estado, guia_numero, doc_original_tipo, doc_original_numero, motivo, observaciones,
                                       origen_creacion, creado_por, salida_id, retorno_motivo)
  values (v_id, v_num, 'DEVOLUCION', v_prop, 'ENVIADA', c.guia, v_tipo, v_doc,
          format('Devolución %s · %s', c.numero, c.cliente_nombre), c.observaciones, 'INTERNO', v_autor, c.salida_id, v_motivo);

  for l in select * from wms.devolucion_lineas where caso_id = p_caso and a_devolver > 0 order by orden loop
    v_prod := coalesce(l.producto_id, (select p.id from catalogo.productos p where p.codigo = l.producto_codigo limit 1));
    if v_prod is null then raise exception 'No encontramos el producto % en el catálogo', l.producto_codigo using errcode = 'P0001'; end if;
    select * into lt from wms.lotes where producto_id = v_prod and upper(codigo) = upper(l.lote) order by (propietario_id = v_prop) desc limit 1;
    if coalesce(lt.vence, l.vence) is null then
      raise exception '% (lote %): falta la fecha de vencimiento para anunciar la devolución', l.producto, l.lote using errcode = 'P0001';
    end if;
    insert into wms.solicitud_ingreso_lineas (solicitud_id, producto_id, registro_sanitario, lote, vence, vence_texto_original, cantidad)
    values (v_id, v_prod, (select registro_sanitario from wms.producto_regulatorio where producto_id = v_prod), coalesce(lt.codigo, l.lote),
            coalesce(lt.vence, l.vence), lt.vence_texto_original, l.a_devolver);
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'El caso no tiene productos por devolver' using errcode = 'P0001'; end if;

  update wms.devolucion_casos set solicitud_id = v_id where id = p_caso;
  perform wms._nueva_version_solicitud(v_id, 'Creada desde la devolución ' || c.numero);
  perform wms._evento_devolucion(p_caso, 'INGRESO_CREADO', format('Solicitud de ingreso %s (por autorizar).', v_num));
  perform wms._alertar('RETORNO_POR_AUTORIZAR', 'asistente_dt', null, null, 'retorno:' || v_id,
    format('La devolución %s (%s) tiene su solicitud de ingreso %s por autorizar. Autorízala para que el almacén la reciba.', c.numero, c.cliente_nombre, v_num), null, v_id);
  perform wms.registrar_audit('devolucion_ingreso_creado', 'solicitudes_ingreso', v_id::text, null, jsonb_build_object('caso', c.numero, 'solicitud', v_num, 'lineas', v_n));
  return v_id;
end $$;

-- 1. Al aprobarse el caso (en la misma transacción, con sus líneas ya guardadas) nace su solicitud. Si algo falta, el caso lo dice y se hace a mano.
create or replace function wms.trg_devolucion_crea_ingreso() returns trigger
language plpgsql security definer set search_path = wms, pg_temp as $$
declare c wms.devolucion_casos; v_doc jsonb;
begin
  select * into c from wms.devolucion_casos where id = new.id;
  if c.estado <> 'APROBADO' or c.solicitud_id is not null then return null; end if;
  -- un caso de una orden que ya tiene su retorno suelto (camino viejo) no crea otro
  if c.salida_id is not null and exists (select 1 from wms.solicitudes_ingreso si where si.salida_id = c.salida_id and si.estado <> 'ANULADA'
                                           and not exists (select 1 from wms.devolucion_casos o where o.solicitud_id = si.id)) then
    return null;
  end if;
  v_doc := wms._doc_origen_devolucion(c.id);
  begin
    perform wms._ingreso_de_caso_devolucion(c.id, v_doc);
  exception when others then
    if not exists (select 1 from wms.devolucion_eventos e where e.caso_id = c.id and e.tipo = 'INGRESO_A_MANO') then
      perform wms._evento_devolucion(c.id, 'INGRESO_A_MANO', sqlerrm);
      perform wms._avisar_devolucion(c.id, 'INGRESO_A_MANO', 'gestor_devoluciones',
        format('Devolución %s (%s): no se pudo crear su solicitud de ingreso (%s). Complétala desde el caso.', c.numero, c.cliente_nombre, sqlerrm));
    end if;
  end;
  return null;
end $$;
do $$ begin
  if exists (select 1 from pg_trigger where tgname = 'devolucion_crea_ingreso' and tgrelid = 'wms.devolucion_casos'::regclass) then
    drop trigger devolucion_crea_ingreso on wms.devolucion_casos;
  end if;
end $$;
create constraint trigger devolucion_crea_ingreso after insert or update of estado on wms.devolucion_casos
  deferrable initially deferred for each row when (new.estado = 'APROBADO' and new.solicitud_id is null)
  execute function wms.trg_devolucion_crea_ingreso();

-- 1. A mano, desde el caso: con la factura o boleta que se escriba (Marycielo o Sandra).
create or replace function wms.crear_ingreso_de_devolucion(p_caso uuid, p_doc_tipo text, p_doc_numero text) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare v_id uuid; v_num text := upper(btrim(coalesce(p_doc_numero, '')));
begin
  if not wms.tiene_permiso('originar_retorno') then perform wms._exigir_accion('gestionar_devoluciones', 'No tienes permiso para crear la solicitud de esta devolución'); end if;
  if v_num !~ '^[A-Z0-9]{4}-[0-9]{1,8}$' then raise exception 'Escribe la factura o boleta como serie-número (ej.: F001-123)' using errcode = 'P0001'; end if;
  v_id := wms._ingreso_de_caso_devolucion(p_caso, jsonb_build_object('tipo', upper(btrim(coalesce(p_doc_tipo, ''))), 'numero', v_num));
  update wms.devolucion_avisos set leido_en = now(), leido_por = auth.uid() where caso_id = p_caso and tipo = 'INGRESO_A_MANO' and leido_en is null;
  return v_id;
end $$;

-- 2. El conteo del caso es el del acta de recepción de su solicitud: al firmar el Responsable del conteo.
create or replace function wms.trg_devolucion_conteo_por_acta() returns trigger
language plpgsql security definer set search_path = wms, pg_temp as $$
declare c wms.devolucion_casos; v_ing uuid; v_dif text; v_cambio boolean;
begin
  if new.acta_tipo <> 'RECEPCION' or new.rol_firma <> 'RESPONSABLE_CONTEO' then return null; end if;
  select a.ingreso_id into v_ing from wms.actas_recepcion a where a.id = new.acta_id;
  select dc.* into c from wms.devolucion_casos dc join wms.ingresos i on i.solicitud_id = dc.solicitud_id where i.id = v_ing for update of dc;
  if not found or c.estado not in ('APROBADO', 'VERIFICADO') then return null; end if;
  if c.estado = 'VERIFICADO' and (c.nota_numero is not null or c.cierre_comercial_tipo is not null) then return null; end if;

  update wms.devolucion_lineas dl set recibida = coalesce((
      select sum(il.cantidad)::integer from wms.ingreso_lotes il
       where il.ingreso_id = v_ing and upper(il.lote_codigo) = upper(dl.lote)
         and il.producto_id = coalesce(dl.producto_id, (select p.id from catalogo.productos p where p.codigo = dl.producto_codigo limit 1))), 0)
   where dl.caso_id = c.id and dl.a_devolver > 0;
  select string_agg(format('%s (lote %s): esperado %s, recibido %s', producto, lote, a_devolver, recibida), '; ' order by orden) into v_dif
    from wms.devolucion_lineas where caso_id = c.id and a_devolver > 0 and recibida <> a_devolver;
  v_cambio := c.conteo_avisado_en is not null;
  update wms.devolucion_casos set estado = 'VERIFICADO', conteo_por = new.user_id, conteo_en = new.firmado_en, verificado_en = now(), conteo_avisado_en = now()
   where id = c.id;
  perform wms._evento_devolucion(c.id, case when v_cambio then 'CONTEO_CAMBIO' else 'CONTEO_EN_ACTA' end,
    format('Conteo del acta (firma de %s). %s', new.nombre, coalesce('Diferencias: ' || v_dif, 'Sin diferencias.')));
  if c.resolucion = 'NOTA_CREDITO' then
    perform wms._avisar_devolucion(c.id, case when v_cambio then 'CONTEO_CAMBIO' else 'CONTEO_VERIFICADO' end, 'facturacion',
      case when v_cambio then format('Devolución %s (%s): el conteo cambió. Revisa las cantidades antes de emitir la nota de crédito%s.', c.numero, c.cliente_nombre, coalesce('. Diferencias: ' || v_dif, ''))
           else format('Devolución %s (%s): ya está contada. Emite la nota de crédito por lo recibido%s.', c.numero, c.cliente_nombre, coalesce('. Diferencias: ' || v_dif, '')) end);
  else
    perform wms._avisar_devolucion(c.id, case when v_cambio then 'CONTEO_CAMBIO' else 'CONTEO_VERIFICADO' end, 'gestor_devoluciones',
      format('Devolución %s (%s): ya está contada. Entrega el reemplazo (cambio mano a mano)%s.', c.numero, c.cliente_nombre, coalesce('. Diferencias: ' || v_dif, '')));
  end if;
  return null;
end $$;
do $$ begin
  if exists (select 1 from pg_trigger where tgname = 'devolucion_conteo_por_acta' and tgrelid = 'wms.acta_firmas'::regclass) then
    drop trigger devolucion_conteo_por_acta on wms.acta_firmas;
  end if;
end $$;
create trigger devolucion_conteo_por_acta after insert on wms.acta_firmas for each row execute function wms.trg_devolucion_conteo_por_acta();

-- 2. Un caso con solicitud no se cuenta en la pantalla vieja.
select wms._parchar_funcion('registrar_conteo_devolucion',
  $q$  if c.estado <> 'APROBADO' then raise exception 'Solo se cuenta un caso aprobado' using errcode = 'P0001'; end if;$q$,
  $q$  if c.estado <> 'APROBADO' then raise exception 'Solo se cuenta un caso aprobado' using errcode = 'P0001'; end if;
  if c.solicitud_id is not null then raise exception 'Este caso se cuenta en el acta de recepción de su solicitud de ingreso' using errcode = 'P0001'; end if;$q$);

-- 3. Al registrar la nota de un caso reprogramado: el vendedor ingresa el pedido de nuevo (guía nueva = factura nueva).
create or replace function wms.trg_devolucion_reprogramar() returns trigger
language plpgsql security definer set search_path = wms, pg_temp as $$
begin
  if new.reprogramar and new.nota_numero is not null and old.nota_numero is null then
    perform wms._evento_devolucion(new.id, 'REPROGRAMAR', 'El cliente sí lo quiere otro día: el pedido se ingresa de nuevo en Pedidos.');
    perform wms._avisar_devolucion(new.id, 'REPROGRAMAR', 'aprobador_devoluciones',
      format('Devolución %s (%s): nota %s emitida. El cliente sí quiere el pedido %s otro día: pide al vendedor que lo ingrese de nuevo en Pedidos (sale con guía y factura nuevas).',
             new.numero, new.cliente_nombre, new.nota_numero, coalesce(new.pedido_numero, '')));
  end if;
  return null;
end $$;
do $$ begin
  if exists (select 1 from pg_trigger where tgname = 'devolucion_reprogramar' and tgrelid = 'wms.devolucion_casos'::regclass) then
    drop trigger devolucion_reprogramar on wms.devolucion_casos;
  end if;
end $$;
create trigger devolucion_reprogramar after update of nota_numero on wms.devolucion_casos for each row execute function wms.trg_devolucion_reprogramar();

-- 4. Una orden con un caso de devolución abierto no admite un retorno suelto.
select wms._parchar_funcion('crear_retorno',
  $q$  if p_motivo is null or p_motivo not in ('RECHAZADO_CLIENTE', 'NO_ENTREGADO') then$q$,
  $q$  if exists (select 1 from wms.devolucion_casos dc where dc.salida_id = p_salida and dc.estado <> 'RECHAZADO') then
    raise exception 'Esta orden ya tiene su devolución (%): síguela desde Devoluciones', (select dc.numero from wms.devolucion_casos dc where dc.salida_id = p_salida and dc.estado <> 'RECHAZADO' order by dc.creado_en desc limit 1) using errcode = 'P0001';
  end if;
  if p_motivo is null or p_motivo not in ('RECHAZADO_CLIENTE', 'NO_ENTREGADO') then$q$);

-- 5. Lo que avisó el conductor y todavía no tiene caso (rechazado o no se pudo entregar, sin deshacer).
create or replace function wms.devoluciones_avisadas_por_conductor() returns jsonb
language plpgsql stable security definer set search_path = wms, pg_temp as $$
begin
  if not (wms.tiene_permiso('gestionar_devoluciones') or wms.tiene_permiso('originar_retorno') or wms.tiene_permiso('aprobar_devoluciones')) then
    raise exception 'No tienes permiso para ver las devoluciones' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('parada_id', p.id, 'evento', e.evento, 'motivo', e.motivo, 'hora', e.hora, 'ruta', r.numero,
             'conductor', pt.nombre, 'salida_id', p.salida_id, 'salida_numero', s.numero, 'pedido_numero', pd.numero,
             'cliente', pd.cliente_nombre, 'ruc', pd.cliente_ruc) order by e.hora desc)
      from wms.ruta_paradas_eventos e
      join wms.ruta_paradas p on p.id = e.parada_id
      join wms.rutas r on r.id = e.ruta_id
      join wms.pedidos_despacho pd on pd.id = p.pedido_despacho_id
      left join wms.salidas s on s.id = p.salida_id
      left join wms.personal_transporte pt on pt.id = r.conductor_id
     where e.evento in ('RECHAZADO', 'NO_ENTREGADO') and wms._resultado_vigente(e.id)
       and p.salida_id is not null
       and not exists (select 1 from wms.devolucion_casos dc where dc.salida_id = p.salida_id and dc.estado <> 'RECHAZADO')
       and not exists (select 1 from wms.solicitudes_ingreso si where si.salida_id = p.salida_id and si.estado <> 'ANULADA')), '[]'::jsonb);
end $$;

revoke execute on all functions in schema wms from public;
grant execute on function wms.crear_ingreso_de_devolucion(uuid, text, text) to authenticated;
grant execute on function wms.devoluciones_avisadas_por_conductor() to authenticated;
