-- 1087 — El precio puede depender de a dónde va el pedido.
--
-- Hasta ahora el precio se buscaba por producto + canal del cliente, y
-- nada más. Prades manda dos listas, una de Lima y otra de regiones, y la
-- segunda no se podía cargar: no había dónde decir "este precio es el de
-- provincia". Los 51 pedidos a provincia con productos Prades salieron a
-- precio de Lima, S/ 953,50 facturados de menos.
--
-- Se agrega un ámbito al precio, con dos valores:
--
--   'general'  — el precio de siempre. Es el default, así que las 2.000 y
--                pico de filas que ya existen quedan igual y ningún otro
--                proveedor cambia de comportamiento.
--   'regiones' — sobreescribe al anterior SOLO cuando el pedido se entrega
--                fuera de Lima y Callao.
--
-- Es aditivo a propósito: un proveedor con una sola lista no necesita
-- ninguna fila 'regiones', y el precio general le sigue sirviendo a todo
-- el país. Sólo hay que cargar las filas que de verdad cambian — en el
-- caso de Prades, 18 de 110.
--
-- El ámbito lo decide la DIRECCIÓN DE ENTREGA del pedido, no el vendedor.
-- Un vendedor de Lima que le vende a una botica de Trujillo tiene que
-- cobrar precio de provincia igual, porque el flete se paga igual. Atarlo
-- al vendedor dejaría ese caso afuera.

-- ---------------------------------------------------------------------
-- 1. La columna
-- ---------------------------------------------------------------------
alter table pedidos.price_list_items
  add column if not exists ambito text not null default 'general';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'pedidos.price_list_items'::regclass
      and conname = 'price_list_items_ambito_check'
  ) then
    alter table pedidos.price_list_items
      add constraint price_list_items_ambito_check
      check (ambito in ('general', 'regiones'));
  end if;
end $$;

comment on column pedidos.price_list_items.ambito is
  '"general" vale para todo el país; "regiones" sobreescribe al general '
  'cuando la dirección de entrega del pedido está fuera de Lima y Callao.';

-- ---------------------------------------------------------------------
-- 2. Las llaves tienen que contar el ámbito
-- ---------------------------------------------------------------------
-- Sin esto, cargar el precio de provincia de un producto chocaría con el
-- de Lima y no entraría ninguno de los dos.
drop index if exists pedidos.price_list_items_current_per_channel;
create unique index if not exists price_list_items_current_per_channel
  on pedidos.price_list_items (product_id, sales_channel_id, ambito)
  where vigente_hasta is null;

alter table pedidos.price_list_items
  drop constraint if exists price_list_items_price_list_id_product_id_sales_channel_id_key;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'pedidos.price_list_items'::regclass
      and conname = 'price_list_items_lista_producto_canal_ambito_key'
  ) then
    alter table pedidos.price_list_items
      add constraint price_list_items_lista_producto_canal_ambito_key
      unique (price_list_id, product_id, sales_channel_id, ambito);
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 3. El versionado cierra la fila anterior DEL MISMO ÁMBITO
-- ---------------------------------------------------------------------
-- Si no, cargar el precio de provincia cerraría el de Lima y a los 677
-- clientes de Lima se les quedaría el producto sin precio.
create or replace function pedidos.close_previous_price_list_item()
returns trigger
language plpgsql
security definer
set search_path to 'pedidos', 'public'
as $fn$
begin
  update pedidos.price_list_items
  set vigente_hasta = greatest(vigente_desde, new.vigente_desde - 1)
  where product_id = new.product_id
    and sales_channel_id = new.sales_channel_id
    and ambito = new.ambito
    and vigente_hasta is null;
  return new;
end;
$fn$;

-- ---------------------------------------------------------------------
-- 4. De un ubigeo al ámbito
-- ---------------------------------------------------------------------
-- Un ubigeo que no está en el catálogo cae en 'general'. Es el lado
-- conservador: se cobra el precio de Lima, que es el más barato. Hoy son
-- 9 direcciones de 1.030.
create or replace function pedidos.ambito_de_ubigeo(p_ubigeo text)
returns text
language sql
stable
set search_path to 'pedidos', 'public'
as $fn$
  select case
    when exists (
      select 1 from pedidos.ubigeos u
      where u.codigo_inei = p_ubigeo
        and u.departamento not in ('LIMA', 'CALLAO'))
    then 'regiones'
    else 'general'
  end;
$fn$;

comment on function pedidos.ambito_de_ubigeo(text) is
  'El ámbito de precio que le toca a un ubigeo: "regiones" fuera de Lima '
  'y Callao, "general" adentro o si el ubigeo no está en el catálogo.';

-- ---------------------------------------------------------------------
-- 5. El precio vigente, ya resuelto
-- ---------------------------------------------------------------------
-- Prefiere la fila del ámbito pedido y cae a la general si no hay. Así un
-- proveedor sin lista de provincia sigue vendiendo en todo el país con su
-- precio único, sin tener que duplicar nada.
create or replace function pedidos.precio_vigente(
  p_product_id uuid,
  p_sales_channel_id smallint,
  p_ambito text)
returns numeric
language sql
stable
set search_path to 'pedidos', 'public'
as $fn$
  select pli.precio
  from pedidos.price_list_items pli
  where pli.product_id = p_product_id
    and pli.sales_channel_id = p_sales_channel_id
    and pli.vigente_hasta is null
    and pli.ambito in ('general', coalesce(p_ambito, 'general'))
  order by case when pli.ambito = 'regiones' then 0 else 1 end
  limit 1;
$fn$;

-- El que usan las pantallas: resuelve canal y ubigeo desde el pedido, así
-- nadie tiene que acordarse de pasarlos.
--
-- A propósito NO es SECURITY DEFINER: así el RLS de `orders` sigue
-- valiendo y un vendedor solo puede preguntar por el precio de SUS
-- pedidos. Adentro de submit_order, que sí es definer, funciona igual.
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

grant execute on function pedidos.ambito_de_ubigeo(text) to authenticated;
grant execute on function pedidos.precio_vigente(uuid, smallint, text) to authenticated;
grant execute on function pedidos.precio_vigente_de_pedido(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 6. submit_order vuelve a mirar el precio, ahora con ámbito
-- ---------------------------------------------------------------------
-- submit_order ya refrescaba el precio de cada línea al enviar (de ahí
-- sale el "drift" que reporta). Eso cubre solo el caso que más preocupa:
-- cargar las líneas con una dirección de Lima y cambiarla a provincia
-- antes de enviar. Con este parche, ese pedido se re-precia solo.
do $migracion$
declare
  v_def text;
  v_viejo constant text :=
$viejo$    select pli.precio into v_precio_lista
    from pedidos.price_list_items pli
    where pli.product_id = v_item.product_id
      and pli.sales_channel_id = v_customer.canal_id
      and pli.vigente_hasta is null;
$viejo$;
  v_nuevo constant text :=
$nuevo$    v_precio_lista := pedidos.precio_vigente_de_pedido(
      p_order_id, v_item.product_id);
$nuevo$;
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'pedidos' and p.proname = 'submit_order';

  if v_def is null then
    raise exception 'No existe pedidos.submit_order';
  end if;

  if position('precio_vigente_de_pedido' in v_def) > 0 then
    raise notice 'submit_order ya resuelve el precio por ámbito; no se toca nada.';
    return;
  end if;

  if position(v_viejo in v_def) = 0 then
    raise exception
      'No encontré la búsqueda de precio dentro de submit_order. '
      'Alguien la cambió: revisar a mano antes de seguir.';
  end if;

  v_def := replace(v_def, v_viejo, v_nuevo);
  execute v_def;
end;
$migracion$;
