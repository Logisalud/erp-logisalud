-- Escalas de Daxolab — lista de precios DICIEMBRE 2026.
--
-- Daxolab tenía los 65 productos con precio cargado (idéntico a la Escala 1
-- de su lista, en los 6 canales) pero CERO filas en promo_escalas: un
-- cliente que pedía 10 cajas de ABRIDAX pagaba S/ 15 en vez de S/ 13.8225.
--
-- La lista trae tres escalas con dos esquemas de cantidad según la familia:
--
--   Familia A — Farmacéuticos (DXL*) y Nutracéuticos DXN001–DXN028:
--     Escala 1 = 1 a 3   ·  Escala 2 = 4 a 7   ·  Escala 3 = 8 a más
--   Familia B — Genéricos (DXG*) y Gomitas DXN029–DXN041:
--     Escala 1 = 1 a 5   ·  Escala 2 = 6 a 11  ·  Escala 3 = 12 a más
--
-- El descuento es ENCADENADO, no acumulativo sobre la Escala 1: la Escala 2
-- es -3% sobre la 1, y la Escala 3 es -5% sobre la 2 (las columnas "0.03" y
-- "0.05" del Excel del proveedor). Contra la Escala 1 eso da -7.85%, que es
-- el porcentaje que se guarda, porque promo_escalas mide el descuento
-- siempre contra el precio de lista.
--
-- El precio sale de price_list_items (lo ya cargado y verificado contra el
-- Excel producto por producto) en vez de pegarse a mano: si mañana cambia el
-- precio base, se vuelve a correr este mismo cálculo y las escalas siguen
-- cuadrando con su lista.
--
-- Aplicada a mano el 2026-12-10 vía Supabase MCP (las migraciones de este
-- repo no se aplican solas). Snapshot previo:
-- pedidos.promo_escalas_backup_20261210 (1.104 filas).
-- Resultado: 780 filas nuevas (65 productos x 2 escalas x 6 canales),
-- 1.104 -> 1.884. Ningún otro proveedor fue tocado.

with base as (
  select p.id product_id, p.codigo_interno, i.sales_channel_id, i.precio,
         case when p.codigo_interno like 'DXG%'
                or (p.codigo_interno like 'DXN%' and substring(p.codigo_interno from 4)::int >= 29)
              then 'B' else 'A' end familia
  from pedidos.products p
  join pedidos.suppliers s on s.id = p.supplier_id
  join pedidos.price_list_items i on i.product_id = p.id and i.vigente_hasta is null
  where s.nombre = 'Daxolab'
), escalas as (
  select product_id, sales_channel_id,
         (case when familia = 'B' then 6 else 4 end)::numeric cantidad_minima,
         3.00::numeric pct,
         round(precio * 0.97, 4) precio_esc,
         case when familia = 'B' then 'Daxolab dic-2026 · 6 a 11' else 'Daxolab dic-2026 · 4 a 7' end etiqueta
  from base
  union all
  select product_id, sales_channel_id,
         (case when familia = 'B' then 12 else 8 end)::numeric,
         7.85::numeric,
         round(precio * 0.9215, 4),
         case when familia = 'B' then 'Daxolab dic-2026 · 12 a más' else 'Daxolab dic-2026 · 8 a más' end
  from base
)
insert into pedidos.promo_escalas
  (product_id, sales_channel_id, cantidad_minima, porcentaje_descuento,
   precio_promocional_declarado, etiqueta_origen, vigente_desde, vigente_hasta)
select product_id, sales_channel_id, cantidad_minima, pct, precio_esc, etiqueta, date '2026-12-01', null
from escalas;
