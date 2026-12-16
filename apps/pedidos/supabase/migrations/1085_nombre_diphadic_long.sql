-- DHP026: el nombre le faltaba la presentación.
--
-- Quedó cargado como «DIPHADIC LONG» a secas. Es el ÚNICO de los 79
-- productos activos de Diphasac al que le falta: todos los demás llevan
-- dosis y presentación en el nombre, siguiendo la convención del proveedor.
--
-- No es cosmético. Esa descripción es la que el WMS lee por
-- /api/integracion/wms/precios-pedido para armar la factura, así que hoy al
-- cliente le llega un comprobante que dice «DIPHADIC LONG» sin decir que
-- son 100 cápsulas de liberación prolongada de 100 mg.
--
-- El dato no estaba perdido: vivía en `presentacion`
-- («100MG CAJA x 100 CÁPS. LIB. PROL.»). Esto sólo lo lleva al nombre con
-- la forma que usan sus hermanos.
--
-- El molde es DHP018, que es el caso gemelo — mismos 100 mg, mismas 100
-- unidades, misma liberación prolongada, y sólo cambia la forma
-- farmacéutica (tableta en vez de cápsula):
--
--   DHP018  DIPHARELAX 100 MG X 100 TAB LIB. PROL.
--   DHP001  DIPHACOXIB 400 400 MG CJA X 30 CAP.
--   DHP202  DIPHANATUR 500 500 MG CJA X 30 CAP. BDA.
--
-- Antes:  DIPHADIC LONG
-- Ahora:  DIPHADIC LONG 100 MG CJA X 100 CAP. LIB. PROL.
--
-- Va con WHERE por descripción además del código: si alguien ya lo corrigió
-- a mano, esta migración no lo pisa.

update pedidos.products
set descripcion = 'DIPHADIC LONG 100 MG CJA X 100 CAP. LIB. PROL.',
    updated_at = now()
where codigo_interno = 'DHP026'
  and descripcion = 'DIPHADIC LONG';
