-- 0078 · WMS · El cierre de la ruta ya no exige el archivo del data logger (Sebas, 7-dic-2026)
--
-- Por ahora la temperatura mínima y máxima se anota a mano: subir el informe del Elitech RC-61 queda opcional (la pantalla ya no lo pide).
-- Si se adjunta, se valida igual que antes. Aditiva y re-ejecutable. Se aplica a mano (nunca al mergear).

alter table wms.ruta_cierres alter column archivo_ref drop not null;
alter table wms.ruta_cierres alter column archivo_nombre drop not null;
alter table wms.ruta_cierres alter column archivo_hash drop not null;
alter table wms.ruta_cierres alter column archivo_bytes drop not null;

select wms._parchar_funcion('cerrar_ruta',
  'perform wms._validar_adjunto(''data_logger'', p_archivo_ref, p_archivo_nombre, p_archivo_hash, p_archivo_bytes);',
  'if p_archivo_ref is not null then perform wms._validar_adjunto(''data_logger'', p_archivo_ref, p_archivo_nombre, p_archivo_hash, p_archivo_bytes); end if;');
select wms._parchar_funcion('corregir_cierre_ruta',
  'perform wms._validar_adjunto(''data_logger'', p_archivo_ref, p_archivo_nombre, p_archivo_hash, p_archivo_bytes);',
  'if p_archivo_ref is not null then perform wms._validar_adjunto(''data_logger'', p_archivo_ref, p_archivo_nombre, p_archivo_hash, p_archivo_bytes); end if;');

-- El interruptor: NO = la pantalla no pide ni lee el informe del data logger (temperatura a mano). SI = vuelve la subida y lectura del RC-61 (el código no se borra).
insert into wms.parametros (clave, valor, nota) values
  ('data_logger_activo', 'NO', 'NO = el cierre de la ruta se hace con la temperatura mínima y máxima a mano, sin subir el informe del data logger. SI = vuelve la subida y lectura del Elitech RC-61 (decisión de Sebas, 7-dic-2026: apagado por ahora).')
on conflict (clave) do nothing;

revoke execute on all functions in schema wms from public;
