-- 1071 — El principio activo que faltaba: bonificados y Prades.
--
-- Después de la 1070 quedaban 37 productos con stock sin principio activo.
-- Dos huecos distintos, y los dos se llenan sin pedirle nada al proveedor:
--
-- 1) Los BONIFICADOS. Un bonificado es el mismo producto que su base —la
--    convención del catálogo es `BO` + el código base (PRD101 → BOPRD101)—
--    así que su principio activo es, por definición, el de la base. La 1070
--    cruzó por código contra el catálogo de compras, donde los bonificados
--    no están, y por eso los salteó a todos.
--
-- 2) PRADES. Su lista de precios de octubre 2026 trae una columna
--    COMPOSICIÓN que nunca se había cargado. Los bonificados de Prades
--    (`BOP000xxx`) no siguen la convención `BO` + código base —su base es
--    `PLGSxx`—, así que el bloque 1 no los alcanza: se cruzan por
--    descripción contra su base.
--
-- 3) La CORRECCIÓN. El archivo de Prades y `pedidos` no coinciden en qué
--    producto es cada código entre PLGS06 y PLGS09: están rotados.
--
--        código    el archivo dice              pedidos dice
--        PLGS06    NUTRIVIDA KIDS vainilla      COLLAGEN PRETTY VITALS sachets
--        PLGS07    NUTRIVIDA KIDS chocolate     NUTRIVIDA KIDS vainilla
--        PLGS08    NUTRIVIDA ADVANCE            NUTRIVIDA KIDS chocolate
--        PLGS09    COLLAGEN PRETTY VITALS sach. NUTRIVIDA ADVANCE
--
--    Cruzar por código deja la composición en la fila equivocada, y así
--    habían quedado tres: PLGS06 con la de NUTRIVIDA KIDS, PLGS08 con la de
--    ADVANCE y PLGS09 con la del colágeno. Se corrigen cruzando por nombre
--    de producto, que es lo único en lo que los dos sistemas sí coinciden.
--    Este bloque PISA el valor existente —a diferencia del resto, que solo
--    rellena lo vacío— porque lo que hay es un dato equivocado, no un dato
--    cargado a mano por alguien.
--
-- Resultado: los productos con stock y principio activo pasan de 184 a 204
-- de 221. Los 17 que siguen sin el dato hay que pedírselos al proveedor:
-- Generion (11, el laboratorio entero), Prades 2 (ASHWCALMEX, que no está
-- en la lista de octubre), y uno de Dare Nutrition, Diphasac, Biosana e
-- Intipharma cada uno.
--
-- ASHWCALMEX se deja vacío a propósito. Es tentador copiarle la de
-- ASHWAGANDA (PLGS16) porque el nombre se parece, pero son dos productos
-- distintos de la misma lista: suponer que comparten fórmula sería
-- inventar el dato.

-- 1) Los bonificados heredan el principio activo de su base.
update pedidos.products b
set principio_activo = base.principio_activo,
    updated_at = now()
from pedidos.products base
where b.codigo_interno like 'BO%'
  and base.codigo_interno = substring(b.codigo_interno from 3)
  and (b.principio_activo is null or trim(b.principio_activo) = '')
  and base.principio_activo is not null
  and trim(base.principio_activo) <> '';

-- 2) Prades: los BOP000xxx, que no siguen la convención, por descripción.
update pedidos.products b
set principio_activo = base.principio_activo,
    updated_at = now()
from pedidos.products base
where b.codigo_interno like 'BOP0000%'
  and base.codigo_interno like 'PLGS%'
  and upper(trim(base.descripcion)) = upper(trim(b.descripcion))
  and (b.principio_activo is null or trim(b.principio_activo) = '')
  and base.principio_activo is not null
  and trim(base.principio_activo) <> '';

-- 3) La rotación de códigos PLGS06..PLGS09. Valores transcritos de la
--    columna COMPOSICIÓN tal cual vienen, sin normalizar mayúsculas ni
--    espacios: corregirle el estilo a un dato ajeno es inventar una
--    diferencia con el origen.
update pedidos.products
set principio_activo = 'COLAGENO HIDROLIZADO,ACIDO HIALURONICO,RESVERATROL,COENZIMA Q10,BIOTINA',
    updated_at = now()
where codigo_interno = 'PLGS06';

update pedidos.products
set principio_activo = 'PROTEINAS DE LECHE , DHA, ARA, OMEGA 3-6-9, VITAMINAS,MINERALES FRUCTUOLIGASACARIDOS, CEPAS PROBIOTICAS',
    updated_at = now()
where codigo_interno = 'PLGS08';

update pedidos.products
set principio_activo = 'PROTEINAS DE LECHE Y SOYA , DHA, ARA, OMEGA 3-6-9, VITAMINAS, MINERALES, HMB, CEPAS PROBIOTICAS',
    updated_at = now()
where codigo_interno = 'PLGS09';
