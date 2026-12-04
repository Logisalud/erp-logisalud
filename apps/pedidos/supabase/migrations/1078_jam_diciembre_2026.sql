-- 1078 — Lista de JAM Pharma de diciembre 2026.
--
-- Contra lo que estaba cargado (lista de octubre) cambiaron tres cosas y
-- nada más; los otros 33 productos quedaron iguales al céntimo:
--
--   JAM107  FENACINA DUO            199,20 → 180,00
--   JAM205  JAMSUPRAL 1G             19,90 →  14,00
--   JAM318  OLMECARD AM 40MG + 5MG      —  → 159,00  (producto nuevo)
--
-- Lo que NO se tocó, a propósito: el NOMBRE de FENACINA DUO. El catálogo
-- lo tiene como «FENACINA DUO 5MG», y las dos hojas del archivo del
-- proveedor se contradicen entre sí —una dice «6MG + 0.4MG» con principio
-- SOLIFENACINA 6MG + TAMSULOSINA 0.4MG, la otra «5MG» con TAMSULOSINA
-- 30MG + SOLIFENACINA 6MG, y esos 30MG de tamsulosina no existen—. Con el
-- archivo diciendo dos cosas distintas, renombrar un producto sería
-- elegir una al azar. Queda pendiente de confirmar con JAM Pharma.
--
-- El precio sí se actualizó porque en eso las dos hojas coinciden.

-- Los dos precios que cambiaron, en los seis canales.
update pedidos.price_list_items pli
set precio = v.precio
from (values ('JAM107', 180.00::numeric), ('JAM205', 14.00::numeric)) as v(codigo, precio),
     pedidos.products p
where p.codigo_interno = v.codigo
  and pli.product_id = p.id;

-- OLMECARD AM: alta del producto y su bonificado. Se sigue la convención
-- del resto de JAM Pharma en el catálogo: descripción en mayúsculas con la
-- presentación pegada, `unidad_medida` 'CJA', sin `codigo_proveedor` ni
-- `presentacion`, y la base apuntando a su bonificado.
insert into pedidos.products (
  codigo_interno, descripcion, unidad_medida, supplier_id, estado,
  controla_lote, controla_vencimiento, principio_activo, codigo_bonificacion
)
select v.codigo,
       'OLMECARD AM 40MG + 5MG CJA X 30 TAB REC',
       'CJA',
       (select id from pedidos.suppliers where nombre = 'JAM Pharma'),
       'activo', false, false,
       'OLMESARTAN 40MG + AMLODIPINO 5MG',
       v.bonif
from (values ('JAM318', 'BOJAM318'), ('BOJAM318', null)) as v(codigo, bonif)
on conflict (codigo_interno) do nothing;

-- El bonificado NO lleva precio: se entrega, no se vende (de 240
-- bonificados del catálogo, sólo 2 tienen fila en una lista de precios).
insert into pedidos.price_list_items (price_list_id, product_id, sales_channel_id, precio, vigente_desde)
select pl.id,
       (select id from pedidos.products where codigo_interno = 'JAM318'),
       sc.id,
       159.00,
       '2026-12-01'::date
from pedidos.price_lists pl
cross join pedidos.sales_channels sc
where pl.supplier_id = (select id from pedidos.suppliers where nombre = 'JAM Pharma')
  and pl.fecha_fin is null
  and not exists (
    select 1 from pedidos.price_list_items x
    where x.price_list_id = pl.id
      and x.product_id = (select id from pedidos.products where codigo_interno = 'JAM318')
      and x.sales_channel_id = sc.id
  );
