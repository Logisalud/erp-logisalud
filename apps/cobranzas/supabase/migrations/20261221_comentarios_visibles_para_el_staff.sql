-- Los comentarios de cobranza se podían escribir pero no leer desde las
-- pantallas con sesión.
--
-- `comentarios_cliente` y `comentarios_documento` nacieron con RLS activado
-- y SIN ninguna policy. Con RLS encendido y cero policies, el rol
-- `authenticated` no ve ni una fila: no da error, devuelve vacío.
--
-- Por eso el comentario se veía en la pantalla de cartera —esa lo lee por
-- `/api/comentarios`, que usa el service role y saltea RLS— y al mismo
-- tiempo salía en blanco en el Excel de estado de cuenta, que lo lee con
-- el cliente de sesión. Las columnas «Comentario Factura» y «Comentario
-- Cliente» existen en ese Excel desde el PR #285 y nunca trajeron nada.
--
-- Caso real (20-nov-2026): el comentario de Mariela sobre CORPORACION
-- FARMACEUTICA SUASNABAR —«está pagando S/ 200 diarios, fecha meta 10 ene
-- 2027»— se ve en pantalla y no en el Excel.
--
-- Se les da la misma policy que ya tienen `documentos`, `pagos`, `letras` y
-- `clientes`: lectura para el staff de cartera, con la misma función. No se
-- agregan policies de escritura a propósito: los comentarios se escriben
-- por `/api/comentarios`, que usa el service role, así que una policy de
-- INSERT/UPDATE abriría una puerta que hoy nadie usa.
do $$
begin
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'puede_leer_cartera'
  ) then
    raise exception 'No existe public.puede_leer_cartera(): revisar antes de seguir.';
  end if;
end $$;

drop policy if exists cartera_lectura_staff on public.comentarios_cliente;
create policy cartera_lectura_staff on public.comentarios_cliente
  for select to authenticated
  using (puede_leer_cartera());

drop policy if exists cartera_lectura_staff on public.comentarios_documento;
create policy cartera_lectura_staff on public.comentarios_documento
  for select to authenticated
  using (puede_leer_cartera());
