-- 0079 · WMS · «Mis rutas» muestra las rutas en curso aunque su fecha no sea hoy (Sebas, 7-dic-2026)
--
-- Caso real: la RUT-2026-00005 tenía fecha del día siguiente, salió hoy y el conductor no la veía.
-- Ahora el conductor y el auxiliar ven sus rutas LIBERADA, EN_RUTA o PENDIENTE_CIERRE sea cual sea su fecha;
-- las CERRADA siguen saliendo solo el día de su fecha. Re-ejecutable. Se aplica a mano (nunca al mergear).

select wms._parchar_funcion('mis_rutas_del_dia',
  'where r.fecha = v_fecha and r.estado in (''LIBERADA'', ''EN_RUTA'', ''PENDIENTE_CIERRE'', ''CERRADA'')',
  'where ((r.fecha = v_fecha and r.estado = ''CERRADA'') or r.estado in (''LIBERADA'', ''EN_RUTA'', ''PENDIENTE_CIERRE''))');

revoke execute on all functions in schema wms from public;
grant execute on function wms.mis_rutas_del_dia(date) to authenticated;
