-- 1089 — `precio_vigente_de_pedido` deja de ser SECURITY DEFINER.
--
-- La 1087 la creó como SECURITY DEFINER por inercia (las funciones de
-- pedidos suelen serlo) y no hace falta: la función solo lee, y sin
-- definer el RLS de `orders` sigue valiendo, así que un vendedor solo
-- puede preguntar por el precio de SUS pedidos. Adentro de submit_order,
-- que sí es definer, funciona igual.
--
-- Va en una migración aparte porque cambiar esa propiedad obliga a borrar
-- y recrear la función, y eso en producción pide confirmación a mano.
-- En una base nueva la 1087 ya la crea bien y esta no cambia nada.
--
-- PENDIENTE: al 17/12/2026 esto NO está aplicado en producción — el
-- `drop` quedó esperando confirmación. En producción la función sigue
-- siendo SECURITY DEFINER. No afecta el cálculo del precio, solo quién
-- puede preguntar por el de un pedido ajeno.
drop function if exists pedidos.precio_vigente_de_pedido(uuid, uuid);

create or replace function pedidos.precio_vigente_de_pedido(
  p_order_id uuid,
  p_product_id uuid)
returns numeric
language sql
stable
set search_path to 'pedidos', 'public'
as $fn$
  select pedidos.precio_vigente(
           p_product_id,
           c.canal_id,
           pedidos.ambito_de_ubigeo(a.ubigeo))
  from pedidos.orders o
  join pedidos.customers c on c.id = o.customer_id
  left join pedidos.customer_addresses a on a.id = o.customer_address_id
  where o.id = p_order_id;
$fn$;

grant execute on function pedidos.precio_vigente_de_pedido(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
