-- 0090 · Nota de crédito: la causa sale de una lista (Sebas, 15-dic-2026)
--
-- Para medir por qué se emiten notas de crédito, la causa ya no es texto libre: se elige de una lista cerrada, con
-- «Otro motivo» que obliga a escribirlo. Se guarda en `wms.comprobantes.causa` (solo notas de crédito; las anteriores
-- quedan sin causa). El sustento impreso en la nota se arma con la causa y el detalle (lo hace la aplicación).
-- `crear_nota_credito` pasa a pedir la causa (nuevo parámetro `p_causa`; la versión de 4 parámetros se quita).
--
-- Factura y nota de crédito «sin pedido» (Sebas, 16-dic-2026): Facturación emite una factura que no sale de una orden del WMS
-- (`crear_factura_sin_pedido`) y una nota de crédito de una factura que no está en el WMS (`crear_nota_credito_externa`, con la
-- serie-número y la fecha de esa factura). Mismas series (FFF1 y FC01). NO mueven stock: son solo el documento. El cliente, la
-- vendedora, la condición de pago y el precio de lista salen de Pedidos (solo lectura); el precio se puede cambiar.
-- Requiere 0085. Re-ejecutable. Se aplica a mano (nunca al mergear).

alter table wms.comprobantes add column if not exists causa text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'comprobantes_causa_check' and conrelid = 'wms.comprobantes'::regclass) then
    alter table wms.comprobantes add constraint comprobantes_causa_check check (
      (causa is null or tipo = 'NOTA_CREDITO') and
      (causa is null or causa in ('ERROR_DESPACHO', 'ERROR_PEDIDO', 'RECHAZO_ENTREGA', 'PRODUCTO_DANADO', 'DEFECTO_CALIDAD', 'PROXIMO_VENCIMIENTO',
                                  'VENCIDO', 'ERROR_PRECIO', 'ERROR_DATOS', 'DUPLICADO', 'OTRO')));
  end if;
end $$;
comment on column wms.comprobantes.causa is 'Nota de crédito: por qué se emite (lista cerrada, para medir). OTRO obliga a escribirlo en el sustento.';

do $$ begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'wms' and p.proname = 'crear_nota_credito' and pg_get_function_identity_arguments(p.oid) = 'p_factura uuid, p_motivo text, p_sustento text, p_datos jsonb') then
    drop function wms.crear_nota_credito(uuid, text, text, jsonb);
  end if;
end $$;
create or replace function wms.crear_nota_credito(p_factura uuid, p_motivo text, p_causa text, p_sustento text, p_datos jsonb) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare f wms.comprobantes; v_id uuid; v_serie text; l jsonb; v_fact numeric; v_prev numeric; v_causa text := upper(btrim(coalesce(p_causa, '')));
begin
  perform wms._exigir_accion('facturar', 'No tienes permiso para emitir notas de crédito');
  select * into f from wms.comprobantes where id = p_factura for update;
  if not found or f.tipo <> 'FACTURA' then raise exception 'No encontramos esa factura' using errcode = 'P0001'; end if;
  if f.estado <> 'EMITIDO' then raise exception 'La nota de crédito sale de una factura emitida' using errcode = 'P0001'; end if;
  if p_motivo is null or p_motivo not in ('01', '06', '07') then raise exception 'Elige el motivo de la nota de crédito' using errcode = 'P0001'; end if;
  if v_causa not in ('ERROR_DESPACHO', 'ERROR_PEDIDO', 'RECHAZO_ENTREGA', 'PRODUCTO_DANADO', 'DEFECTO_CALIDAD', 'PROXIMO_VENCIMIENTO',
                     'VENCIDO', 'ERROR_PRECIO', 'ERROR_DATOS', 'DUPLICADO', 'OTRO') then
    raise exception 'Elige por qué se hace la nota de crédito' using errcode = 'P0001';
  end if;
  if nullif(btrim(coalesce(p_sustento, '')), '') is null then raise exception 'Escribe el sustento de la nota de crédito' using errcode = 'P0001'; end if;
  if v_causa = 'OTRO' and length(btrim(p_sustento)) < 5 then raise exception 'Con «Otro motivo», escribe cuál es (al menos 5 letras)' using errcode = 'P0001'; end if;
  if p_motivo in ('01', '06') and exists (select 1 from wms.comprobantes where referencia_id = p_factura and estado <> 'DESCARTADO') then
    raise exception 'Esta factura ya tiene notas de crédito: usa «Devolución por ítem» por lo que queda' using errcode = 'P0001';
  end if;
  perform wms._validar_comprobante(p_datos);
  for l in select * from jsonb_array_elements(p_datos -> 'lineas') loop
    select coalesce(sum((x ->> 'cantidad')::numeric), 0) into v_fact from jsonb_array_elements(f.lineas) x where (x ->> 'item')::integer = (l ->> 'item')::integer;
    if v_fact = 0 then raise exception 'El ítem % no está en la factura', l ->> 'item' using errcode = 'P0001'; end if;
    select coalesce(sum((x ->> 'cantidad')::numeric), 0) into v_prev
      from wms.comprobantes c, jsonb_array_elements(c.lineas) x
     where c.referencia_id = p_factura and c.estado <> 'DESCARTADO' and (x ->> 'item')::integer = (l ->> 'item')::integer;
    if v_prev + (l ->> 'cantidad')::numeric > v_fact then
      raise exception 'Ítem %: quedan % por devolver', l ->> 'item', v_fact - v_prev using errcode = 'P0001';
    end if;
  end loop;
  select valor into v_serie from wms.parametros where clave = 'nota_credito_serie';
  insert into wms.comprobantes (tipo, serie, pedido_id, pedido_numero, guia, cliente_documento, cliente_nombre, cliente_direccion, vendedor_codigo, forma_pago, dias_credito,
    fecha_emision, fecha_vencimiento, observaciones, lineas, total_gravada, total_inafecta, total_gratuita, total_igv, total, referencia_id, motivo, causa, sustento, creado_por)
  values ('NOTA_CREDITO', coalesce(v_serie, 'FC01'), f.pedido_id, f.pedido_numero, f.guia, f.cliente_documento, f.cliente_nombre, f.cliente_direccion, f.vendedor_codigo, 'CONTADO', 0,
    (now() at time zone 'America/Lima')::date, (now() at time zone 'America/Lima')::date, f.observaciones, p_datos -> 'lineas',
    coalesce((p_datos ->> 'total_gravada')::numeric, 0), coalesce((p_datos ->> 'total_inafecta')::numeric, 0), coalesce((p_datos ->> 'total_gratuita')::numeric, 0),
    coalesce((p_datos ->> 'total_igv')::numeric, 0), (p_datos ->> 'total')::numeric, p_factura, p_motivo, v_causa, btrim(p_sustento), auth.uid())
  returning id into v_id;
  perform wms.registrar_audit('nota_credito_creada', 'comprobantes', v_id::text, null,
    jsonb_build_object('factura', f.serie || '-' || f.numero, 'motivo', p_motivo, 'causa', v_causa, 'total', p_datos ->> 'total'), p_sustento);
  return v_id;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Factura y nota de crédito sin pedido
-- ─────────────────────────────────────────────────────────────────────────────
alter table wms.comprobantes add column if not exists sin_pedido boolean not null default false;
alter table wms.comprobantes add column if not exists referencia_externa text;
alter table wms.comprobantes add column if not exists referencia_fecha date;
comment on column wms.comprobantes.sin_pedido is 'Factura sin orden del WMS o nota de crédito de una factura que no está en el WMS. No mueve stock.';
comment on column wms.comprobantes.referencia_externa is 'Nota de crédito sin pedido: serie-número de la factura que modifica (emitida fuera del WMS).';

-- Los checks de 0085 sin nombre (factura ⇔ salida; nota ⇔ referencia) se cambian por unos con nombre que admiten lo «sin pedido».
do $$ declare r record; begin
  for r in select conname, pg_get_constraintdef(oid) d from pg_constraint where conrelid = 'wms.comprobantes'::regclass and contype = 'c' loop
    if r.d ilike '%''FACTURA''%salida_id IS NOT NULL%' or r.d ilike '%''NOTA_CREDITO''%referencia_id IS NOT NULL%motivo IS NOT NULL%' then
      if r.conname not in ('comprobantes_factura_origen', 'comprobantes_nota_referencia') then execute format('alter table wms.comprobantes drop constraint %I', r.conname); end if;
    end if;
  end loop;
  if not exists (select 1 from pg_constraint where conname = 'comprobantes_factura_origen' and conrelid = 'wms.comprobantes'::regclass) then
    alter table wms.comprobantes add constraint comprobantes_factura_origen check (
      case when tipo = 'FACTURA' then (salida_id is not null) = (not sin_pedido) else salida_id is null end);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'comprobantes_nota_referencia' and conrelid = 'wms.comprobantes'::regclass) then
    alter table wms.comprobantes add constraint comprobantes_nota_referencia check (
      (tipo = 'NOTA_CREDITO') = ((referencia_id is not null or referencia_externa is not null) and motivo is not null and nullif(btrim(coalesce(sustento, '')), '') is not null)
      and (referencia_id is null or referencia_externa is null)
      and (referencia_externa is null or (referencia_externa ~ '^F[A-Z0-9]{3}-[0-9]{1,8}$' and referencia_fecha is not null and sin_pedido)));
  end if;
end $$;

-- Lo emitido no se toca: ahora también la referencia externa y la marca «sin pedido».
create or replace function wms._comprobante_inmutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Un comprobante no se borra: el borrador se descarta con motivo' using errcode = 'P0001'; end if;
  if old.estado in ('EMITIDO', 'DESCARTADO') and (
       (new.tipo, new.estado, new.serie, new.numero, new.salida_id, new.cliente_documento, new.cliente_nombre, new.cliente_direccion, new.lineas, new.total, new.referencia_id, new.motivo, new.fecha_emision,
        new.referencia_externa, new.referencia_fecha, new.sin_pedido, new.causa)
       is distinct from
       (old.tipo, old.estado, old.serie, old.numero, old.salida_id, old.cliente_documento, old.cliente_nombre, old.cliente_direccion, old.lineas, old.total, old.referencia_id, old.motivo, old.fecha_emision,
        old.referencia_externa, old.referencia_fecha, old.sin_pedido, old.causa)) then
    raise exception 'Un comprobante emitido o descartado no se cambia' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- Una nota de crédito de una factura externa no espera a una factura del WMS para emitirse.
do $$ begin
  perform wms._parchar_funcion('reservar_numero_comprobante',
    $v$if c.tipo = 'NOTA_CREDITO' and not exists$v$,
    $n$if c.tipo = 'NOTA_CREDITO' and c.referencia_id is not null and not exists$n$);
end $$;

create or replace function wms._exigir_cliente_comprobante(p jsonb) returns void language plpgsql immutable set search_path = wms, pg_temp as $$
begin
  if nullif(btrim(coalesce(p ->> 'cliente_nombre', '')), '') is null then raise exception 'Falta la razón social del cliente' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'forma_pago', 'CONTADO') not in ('CONTADO', 'CREDITO') then raise exception 'La forma de pago no es válida' using errcode = 'P0001'; end if;
end $$;

-- Factura sin orden del WMS: solo el documento (no mueve stock). Mismas series.
create or replace function wms.crear_factura_sin_pedido(p_datos jsonb) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare v_id uuid; v_serie text; v_hoy date := (now() at time zone 'America/Lima')::date;
begin
  perform wms._exigir_accion('facturar', 'No tienes permiso para facturar');
  perform wms._exigir_cliente_comprobante(p_datos);
  perform wms._validar_comprobante(p_datos);
  if coalesce((p_datos ->> 'fecha_emision')::date, v_hoy) > v_hoy then raise exception 'La fecha de emisión no puede ser futura' using errcode = 'P0001'; end if;
  select valor into v_serie from wms.parametros where clave = 'factura_serie';
  insert into wms.comprobantes (tipo, serie, sin_pedido, pedido_numero, guia, cliente_documento, cliente_nombre, cliente_direccion, vendedor_codigo, forma_pago, dias_credito,
    fecha_emision, fecha_vencimiento, observaciones, lineas, total_gravada, total_inafecta, total_gratuita, total_igv, total, creado_por)
  values ('FACTURA', coalesce(v_serie, 'FFF1'), true, nullif(btrim(coalesce(p_datos ->> 'pedido_numero', '')), ''), nullif(upper(btrim(coalesce(p_datos ->> 'guia', ''))), ''),
    btrim(p_datos ->> 'cliente_documento'), btrim(p_datos ->> 'cliente_nombre'), btrim(p_datos ->> 'cliente_direccion'), nullif(btrim(coalesce(p_datos ->> 'vendedor_codigo', '')), ''),
    coalesce(p_datos ->> 'forma_pago', 'CONTADO'), greatest(coalesce((p_datos ->> 'dias_credito')::integer, 0), 0),
    coalesce((p_datos ->> 'fecha_emision')::date, v_hoy), coalesce((p_datos ->> 'fecha_vencimiento')::date, v_hoy), coalesce(p_datos ->> 'observaciones', ''), p_datos -> 'lineas',
    coalesce((p_datos ->> 'total_gravada')::numeric, 0), coalesce((p_datos ->> 'total_inafecta')::numeric, 0), coalesce((p_datos ->> 'total_gratuita')::numeric, 0),
    coalesce((p_datos ->> 'total_igv')::numeric, 0), (p_datos ->> 'total')::numeric, auth.uid())
  returning id into v_id;
  perform wms.registrar_audit('factura_sin_pedido_creada', 'comprobantes', v_id::text, null, jsonb_build_object('cliente', p_datos ->> 'cliente_documento', 'total', p_datos ->> 'total'));
  return v_id;
end $$;

-- Nota de crédito de una factura que no está en el WMS (emitida antes o en el panel de Nubefact).
create or replace function wms.crear_nota_credito_externa(p_referencia text, p_fecha date, p_motivo text, p_causa text, p_sustento text, p_datos jsonb) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare v_id uuid; v_serie text; v_ref text := upper(btrim(coalesce(p_referencia, ''))); v_causa text := upper(btrim(coalesce(p_causa, ''))); v_hoy date := (now() at time zone 'America/Lima')::date;
begin
  perform wms._exigir_accion('facturar', 'No tienes permiso para emitir notas de crédito');
  if v_ref !~ '^F[A-Z0-9]{3}-[0-9]{1,8}$' then raise exception 'Escribe la serie y número de la factura (por ejemplo, F001-1234)' using errcode = 'P0001'; end if;
  v_ref := split_part(v_ref, '-', 1) || '-' || (split_part(v_ref, '-', 2))::bigint;
  if exists (select 1 from wms.comprobantes f where f.tipo = 'FACTURA' and f.numero is not null and f.serie || '-' || f.numero = v_ref) then
    raise exception 'La factura % está en el WMS: haz la nota de crédito desde esa factura', v_ref using errcode = 'P0001';
  end if;
  if p_fecha is null or p_fecha > v_hoy then raise exception 'Escribe la fecha de la factura (no puede ser futura)' using errcode = 'P0001'; end if;
  if p_motivo is null or p_motivo not in ('01', '06', '07') then raise exception 'Elige el motivo de la nota de crédito' using errcode = 'P0001'; end if;
  if v_causa not in ('ERROR_DESPACHO', 'ERROR_PEDIDO', 'RECHAZO_ENTREGA', 'PRODUCTO_DANADO', 'DEFECTO_CALIDAD', 'PROXIMO_VENCIMIENTO',
                     'VENCIDO', 'ERROR_PRECIO', 'ERROR_DATOS', 'DUPLICADO', 'OTRO') then
    raise exception 'Elige por qué se hace la nota de crédito' using errcode = 'P0001';
  end if;
  if nullif(btrim(coalesce(p_sustento, '')), '') is null then raise exception 'Escribe el sustento de la nota de crédito' using errcode = 'P0001'; end if;
  if v_causa = 'OTRO' and length(btrim(p_sustento)) < 5 then raise exception 'Con «Otro motivo», escribe cuál es (al menos 5 letras)' using errcode = 'P0001'; end if;
  perform wms._exigir_cliente_comprobante(p_datos);
  perform wms._validar_comprobante(p_datos);
  select valor into v_serie from wms.parametros where clave = 'nota_credito_serie';
  insert into wms.comprobantes (tipo, serie, sin_pedido, referencia_externa, referencia_fecha, cliente_documento, cliente_nombre, cliente_direccion, vendedor_codigo, forma_pago, dias_credito,
    fecha_emision, fecha_vencimiento, observaciones, lineas, total_gravada, total_inafecta, total_gratuita, total_igv, total, motivo, causa, sustento, creado_por)
  values ('NOTA_CREDITO', coalesce(v_serie, 'FC01'), true, v_ref, p_fecha, btrim(p_datos ->> 'cliente_documento'), btrim(p_datos ->> 'cliente_nombre'), btrim(p_datos ->> 'cliente_direccion'),
    nullif(btrim(coalesce(p_datos ->> 'vendedor_codigo', '')), ''), 'CONTADO', 0, v_hoy, v_hoy, coalesce(p_datos ->> 'observaciones', ''), p_datos -> 'lineas',
    coalesce((p_datos ->> 'total_gravada')::numeric, 0), coalesce((p_datos ->> 'total_inafecta')::numeric, 0), coalesce((p_datos ->> 'total_gratuita')::numeric, 0),
    coalesce((p_datos ->> 'total_igv')::numeric, 0), (p_datos ->> 'total')::numeric, p_motivo, v_causa, btrim(p_sustento), auth.uid())
  returning id into v_id;
  perform wms.registrar_audit('nota_credito_externa_creada', 'comprobantes', v_id::text, null,
    jsonb_build_object('factura', v_ref, 'motivo', p_motivo, 'causa', v_causa, 'total', p_datos ->> 'total'), p_sustento);
  return v_id;
end $$;

revoke execute on all functions in schema wms from public;
grant execute on function wms.crear_nota_credito(uuid, text, text, text, jsonb), wms.crear_factura_sin_pedido(jsonb),
  wms.crear_nota_credito_externa(text, date, text, text, text, jsonb) to authenticated;
