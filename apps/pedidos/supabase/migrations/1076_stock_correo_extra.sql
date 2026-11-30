-- 1076 — Correos de más para el envío del stock.
--
-- El correo del stock va a los vendedores activos con cuenta, que salen
-- de `sellers`. Pero hay gente que necesita el stock y NO es vendedora:
-- gerencia, el almacén, un distribuidor. Meterlos como vendedores para
-- que les llegue el correo ensuciaría el maestro de la fuerza de ventas
-- —aparecerían en zonas, en reportes, en el ranking— así que van aparte.
--
-- La lista se edita desde Maestros → Stock, sin pedirle nada a nadie: el
-- caso típico es "sumá a fulano", y si eso requiere un despliegue, en la
-- práctica no se hace.
--
-- El correo es la clave primaria y se guarda en minúsculas: dos filas que
-- sólo se diferencian en mayúsculas serían la misma persona recibiendo
-- dos copias.
create table if not exists pedidos.stock_correo_extra (
  correo text primary key,
  -- Para qué está: "Gerencia comercial", "Almacén Lima". Sin esto, en seis
  -- meses nadie se acuerda por qué esa dirección está en la lista y nadie
  -- se anima a sacarla.
  nota text,
  agregado_por uuid references auth.users (id) on delete set null,
  agregado_en timestamptz not null default now(),
  constraint stock_correo_extra_minuscula check (correo = lower(correo)),
  constraint stock_correo_extra_formato check (correo ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
);

alter table pedidos.stock_correo_extra enable row level security;

-- Sin políticas: sólo la service role, igual que `stock_envios`. Quien
-- edita la lista pasa por una Server Action que exige administrador.
revoke all on pedidos.stock_correo_extra from anon, authenticated;
