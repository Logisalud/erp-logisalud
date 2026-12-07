-- 0077 · WMS · El paquete documental ya no bloquea la carga (Sebas, 7-dic-2026)
--
-- «Listo para carga» era: conforme + embalado (o sin embalaje) + guía vigente (aceptada por SUNAT si es de Nubefact) + paquete documental completo (D-60).
-- Sebas: el paquete documental se saca a mano, así que deja de ser requisito. Sigue visible en la orden (qué falta y su PDF), pero no frena la carga.
-- Los mensajes de «no está listo» ya no mencionan el paquete documental.
-- Aditiva y re-ejecutable. Se aplica a mano (nunca al mergear).

create or replace function wms.listo_para_carga(p_salida uuid) returns boolean
language plpgsql stable security definer set search_path = wms, pg_temp as $$
begin
  if not wms.es_usuario() then raise exception 'Sin acceso' using errcode = '42501'; end if;
  return wms._salida_conforme(p_salida) and wms._salida_embalada(p_salida)
     and exists (select 1 from wms.guias_remision where salida_id = p_salida and estado = 'VIGENTE' and (origen <> 'NUBEFACT' or estado_sunat = 'ACEPTADA'));
end $$;

select wms._parchar_funcion('liberar_unidad',
  'no está listo para carga: faltan la guía, el paquete documental completo o el embalaje',
  'no está listo para carga: falta la guía aceptada por SUNAT, la conformidad o el embalaje');
select wms._parchar_funcion('cargar_bulto',
  'todavía no está listo para carga: faltan la guía, el paquete documental completo o el embalaje',
  'todavía no está listo para carga: falta la guía aceptada por SUNAT, la conformidad o el embalaje');
select wms._parchar_funcion('registrar_conteo_carga',
  'todavía no está listo para carga: faltan la guía, el paquete documental completo o la conformidad',
  'todavía no está listo para carga: falta la guía aceptada por SUNAT, la conformidad o el embalaje');
select wms._parchar_funcion('registrar_entrega_transportista_cliente',
  'faltan la conformidad, la GRE del cliente registrada, el paquete documental completo o el embalaje',
  'faltan la conformidad, la GRE del cliente registrada o el embalaje');

revoke execute on all functions in schema wms from public;
grant execute on function wms.listo_para_carga(uuid) to authenticated;
