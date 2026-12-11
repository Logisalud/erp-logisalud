-- 0083 piloto (Sebas, 11-dic-2026): en el piloto no se confirma el correlativo real de la serie de guías.
--
-- Roberto confirmó el correlativo de TTT1 durante el piloto (Nubefact DEMO): la serie quedó «confirmada para producción» y desde ahí
-- «Emitir guía» fallaba con «no se reservan números de prueba». Confirmar el primer número real es un paso del go-live
-- (`modo_piloto = no`), así que con `modo_piloto = si` la base lo rechaza con un mensaje claro (la pantalla tampoco lo ofrece).
-- No toca datos: revertir la confirmación de TTT1 es aparte, con OK de Sebas. Re-ejecutable. Se aplica a mano (nunca al mergear).

create or replace function wms.confirmar_correlativo_guia(p_serie text, p_inicial integer, p_nota text default null) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare c wms.guia_correlativos; v_serie text := upper(btrim(coalesce(p_serie, '')));
begin
  if auth.uid() is null then raise exception 'Sesión requerida' using errcode = '42501'; end if;
  if not (wms.tiene_permiso('anular_guia') or wms.tiene_permiso('configurar')) then
    raise exception 'Solo el Jefe de Transporte o la administración del WMS confirman el correlativo de las guías' using errcode = '42501';
  end if;
  if coalesce(wms._modo_piloto(), true) then
    raise exception 'Estamos en el piloto: el correlativo real de la serie se confirma al salir a producción, no antes (las guías del piloto son de prueba)' using errcode = 'P0001';
  end if;
  if p_inicial is null or p_inicial < 1 or p_inicial > 99999999 then
    raise exception 'Escribe el primer número que usará el WMS: un entero de 1 a 99 999 999 (el siguiente al último que muestra Nubefact)' using errcode = 'P0001';
  end if;
  select * into c from wms.guia_correlativos where serie = v_serie for update;
  if not found then raise exception 'La serie % de guías no está configurada', v_serie using errcode = 'P0001'; end if;
  if exists (select 1 from wms.guias_remision where origen = 'NUBEFACT' and entorno = 'PRODUCCION' and numero like v_serie || '-%') then
    raise exception 'El WMS ya emitió guías reales de la serie %: el correlativo no se cambia aquí, se corrige con «Corregir el correlativo» y un motivo', v_serie using errcode = 'P0001';
  end if;
  if exists (select 1 from wms.guia_numeros where serie = v_serie and estado = 'RESERVADO' and not archivado) then
    raise exception 'Hay una guía en curso en la serie %: espera a que termine para confirmar el correlativo', v_serie using errcode = 'P0001';
  end if;
  update wms.guia_numeros set archivado = true where serie = v_serie and not archivado;          -- lo de pruebas queda como historia, no se borra
  update wms.guia_correlativos set ultimo = p_inicial - 1, confirmado = true, confirmado_por = auth.uid(), confirmado_en = now(),
         nota = coalesce(nullif(btrim(coalesce(p_nota, '')), ''), 'Correlativo inicial confirmado: la primera guía real será la ' || p_inicial) where serie = v_serie;
  update wms.parametros set valor = p_inicial::text where clave = 'guia_correlativo_inicial';
  perform wms.registrar_audit('guia_correlativo_confirmado', 'guia_correlativos', v_serie, jsonb_build_object('ultimo', c.ultimo, 'confirmado', c.confirmado),
                              jsonb_build_object('inicial', p_inicial), nullif(btrim(coalesce(p_nota, '')), ''));
end $$;

revoke execute on all functions in schema wms from public;
grant execute on function wms.confirmar_correlativo_guia(text, integer, text) to authenticated;
