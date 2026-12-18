-- 1090 — Bonificaciones de JAM Pharma, lista de diciembre 2026.
--
-- La 1078 cargó los precios de diciembre pero no miró las bonificaciones.
-- Comparando la columna «VENTA / BONIFICADO» del archivo contra lo
-- cargado, cambian tres y nada más; las otras 25 quedan iguales.
--
--   JAM311  LIXAVAN 15MG     2+1 → 1+1
--   JAM312  LIXAVAN 20MG     2+1 → 1+1
--   JAM318  OLMECARD AM       —  → 1+1
--
-- Los dos LIXAVAN mejoran para el cliente: antes tenía que comprar dos
-- cajas para llevarse una, ahora con una caja se lleva otra. Mientras
-- estuvo cargado 2+1 el vendedor ofrecía menos de lo que JAM daba.
--
-- El OLMECARD AM es un olvido de la 1078: ahí se dio de alta el producto
-- (JAM318) con su precio y su bonificado (BOJAM318), pero nunca se creó
-- la bonificación. Desde el 1 de diciembre se vendió sin ella.
--
-- Los precios NO se tocan: los 36 del archivo coinciden al céntimo con lo
-- cargado. Quedan dos pendientes de confirmar con JAM, que NO se tocan
-- acá porque el archivo se contradice a sí mismo: FENACINA DUO (la hoja
-- de distribuidora dice 180,00 y la de farmacia 149,00) y JAMSUPRAL
-- (14,00 contra 19,90). El ERP tiene el valor de la hoja de
-- distribuidora, que es la que se usó en la 1078.
--
-- Las bonificaciones van en los seis canales, como todas las de JAM: el
-- archivo no distingue por canal (las dos hojas traen los mismos
-- «VENTA / BONIFICADO»).

-- ---------------------------------------------------------------------
-- 1. Los dos LIXAVAN pasan de 2+1 a 1+1
-- ---------------------------------------------------------------------
-- Se cierra lo vigente ayer y lo nuevo arranca hoy, en vez de pisar la
-- fila: así queda en la base que hasta el 17 de diciembre se vendió 2+1.
update pedidos.promo_bonificaciones b
set vigente_hasta = '2026-12-17'::date
from pedidos.products p
where p.id = b.product_id
  and p.codigo_interno in ('JAM311', 'JAM312')
  and b.vigente_hasta is null
  and b.cantidad_comprada = 2
  and b.cantidad_gratis = 1;

insert into pedidos.promo_bonificaciones (
  product_id, sales_channel_id, cantidad_comprada, cantidad_gratis,
  producto_bonificado_id, vigente_desde
)
select p.id, sc.id, 1, 1, bo.id, '2026-12-18'::date
from (values ('JAM311', 'BOJAM311'), ('JAM312', 'BOJAM312')) as v(codigo, bonificado)
join pedidos.products p on p.codigo_interno = v.codigo
join pedidos.products bo on bo.codigo_interno = v.bonificado
cross join pedidos.sales_channels sc
where not exists (
  select 1 from pedidos.promo_bonificaciones x
  where x.product_id = p.id
    and x.sales_channel_id = sc.id
    and x.vigente_desde = '2026-12-18'::date
);

-- ---------------------------------------------------------------------
-- 2. OLMECARD AM estrena bonificación
-- ---------------------------------------------------------------------
-- Arranca el 1 de diciembre, que es cuando entró el producto con la
-- lista nueva (la 1078 le puso esa fecha al precio). La bonificación
-- existía desde entonces; lo que faltaba era cargarla.
insert into pedidos.promo_bonificaciones (
  product_id, sales_channel_id, cantidad_comprada, cantidad_gratis,
  producto_bonificado_id, vigente_desde
)
select p.id, sc.id, 1, 1, bo.id, '2026-12-01'::date
from pedidos.products p
join pedidos.products bo on bo.codigo_interno = 'BOJAM318'
cross join pedidos.sales_channels sc
where p.codigo_interno = 'JAM318'
  and not exists (
    select 1 from pedidos.promo_bonificaciones x
    where x.product_id = p.id
      and x.sales_channel_id = sc.id
      and x.vigente_hasta is null
  );
