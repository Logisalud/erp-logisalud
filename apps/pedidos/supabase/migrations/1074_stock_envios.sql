-- 1074 — Registro de cuándo salió el correo de stock.
--
-- El correo de stock pasa a salir CUANDO Administración sube el archivo,
-- y no a una hora fija. El motivo está en los datos: de 43 días con carga,
-- el almacén subió el archivo antes de las 10 sólo 5 veces, y la hora va
-- de 09:30 a 18:20. Ninguna hora fija le gana a eso, así que a cualquier
-- hora que se eligiera el correo llevaría, casi siempre, el stock de ayer.
--
-- El cron de las 10 NO se saca: queda de respaldo para el día en que nadie
-- carga nada. Pero entonces hacen falta dos cosas que antes no, y las dos
-- se resuelven con esta tabla:
--
--   1. Que el cron no mande un segundo correo si la carga ya mandó uno.
--   2. Que dos cargas seguidas (pasa: hubo tres días con dos cargas) no
--      manden dos correos con minutos de diferencia.
--
-- Una fila por DÍA de Lima, no por envío: la pregunta que hay que
-- responder siempre es "¿ya salió hoy?", y esa es la clave primaria.
-- `envios` cuenta cuántas veces salió ese día, que es el dato que se
-- perdería al quedarse con una sola fila.
--
-- Un reenvío legítimo sí vuelve a salir: si Administración corrige el
-- archivo a las 13:00, la FFVV tiene que recibir el bueno. Lo que se corta
-- es la repetición inmediata, no la corrección.
create table if not exists pedidos.stock_envios (
  dia date primary key,
  enviado_en timestamptz not null default now(),
  -- 'carga' = lo disparó la subida del archivo; 'cron' = el respaldo de
  -- las 10. Una prueba a mano no se registra nunca: no es el correo de la
  -- FFVV y no debe hacer que el de verdad se saltee.
  origen text not null check (origen in ('carga', 'cron')),
  destinatarios integer not null check (destinatarios >= 0),
  lotes integer not null check (lotes >= 0),
  envios integer not null default 1 check (envios >= 1)
);

alter table pedidos.stock_envios enable row level security;

-- Sin políticas a propósito: sólo la service role (el cron y la carga)
-- escribe y lee acá. RLS activada igual, que es la regla del repo — sin
-- ella la tabla quedaría abierta a todo autenticado por los grants por
-- defecto de Supabase.
revoke all on pedidos.stock_envios from anon, authenticated;
