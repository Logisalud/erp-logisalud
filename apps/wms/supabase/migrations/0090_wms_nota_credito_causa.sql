-- 0090 · Nota de crédito: la causa sale de una lista (Sebas, 15-dic-2026)
--
-- Para medir por qué se emiten notas de crédito, la causa ya no es texto libre: se elige de una lista cerrada, con
-- «Otro motivo» que obliga a escribirlo. Se guarda en `wms.comprobantes.causa` (solo notas de crédito; las anteriores
-- quedan sin causa). El sustento impreso en la nota se arma con la causa y el detalle (lo hace la aplicación).
-- `crear_nota_credito` pasa a pedir la causa (nuevo parámetro `p_causa`; la versión de 4 parámetros se quita).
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

drop function if exists wms.crear_nota_credito(uuid, text, text, jsonb);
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

revoke execute on all functions in schema wms from public;
grant execute on function wms.crear_nota_credito(uuid, text, text, text, jsonb) to authenticated;
