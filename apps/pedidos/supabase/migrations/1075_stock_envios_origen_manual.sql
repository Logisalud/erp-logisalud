-- 1075 — El correo de stock ya no sale solo.
--
-- Hasta hoy salía de tres lugares a la vez: un cron a hora fija, la carga
-- del archivo, y una URL que mandaba un correo por cada visita. El
-- resultado del primer día fue que el stock salió cuatro veces en una
-- tarde sin que nadie lo pidiera. El problema no era ninguno de los tres
-- por separado: era que había cosas que mandaban correo solas.
--
-- Los tres se sacaron. Queda un botón en Maestros → Stock, y nada más.
-- Así que los orígenes posibles pasan a ser 'manual' (el botón, a la
-- FFVV) y 'prueba' (el botón, sólo a quien lo aprieta — y ésa ni se
-- registra).
--
-- Los valores viejos siguen siendo válidos a propósito: las filas que
-- dicen 'cron' son historia real de lo que pasó, y un CHECK que las
-- rechace obligaría a borrarlas o a reescribirlas. Ninguna de las dos
-- cosas: lo que pasó, pasó.
alter table pedidos.stock_envios drop constraint if exists stock_envios_origen_check;
alter table pedidos.stock_envios
  add constraint stock_envios_origen_check
  check (origen in ('manual', 'prueba', 'carga', 'cron'));
