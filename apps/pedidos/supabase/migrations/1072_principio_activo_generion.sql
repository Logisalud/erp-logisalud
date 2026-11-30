-- 1072 — El principio activo de Generion.
--
-- Los 80 productos de Generion (40 base y sus 40 bonificados) estaban sin
-- principio activo: el laboratorio entero. No estaban en el catálogo de
-- compras, así que ni la 1070 ni la 1071 los alcanzaron. El dato vino en
-- la lista de precios de octubre 2026 que Generion manda vía DIMEXA, que
-- trae una columna PRINCIPIO ACTIVO junto al CÓDIGO LOGISALUD.
--
-- Se carga cruzando por CÓDIGO, y eso acá es seguro: se comprobaron los 40
-- contra el maestro y coinciden código Y nombre de producto, los 40 de 40.
-- La comprobación no es un trámite — en la lista de Prades (migración
-- 1071) el archivo y `pedidos` NO coincidían en qué producto era cada
-- código entre PLGS06 y PLGS09, y cruzar por código dejó tres composiciones
-- en la fila equivocada. Antes de cargar una lista nueva hay que verificar
-- esto, no suponerlo.
--
-- Los valores van transcritos tal cual vienen, sin normalizar mayúsculas ni
-- espacios: corregirle el estilo a un dato ajeno es inventar una diferencia
-- con el origen.
--
-- Solo rellena lo vacío: si alguien ya cargó uno a mano, su versión gana.
--
-- Resultado: los productos con stock y principio activo pasan de 204 a 215
-- de 221. Los 6 que quedan hay que pedírselos al proveedor: ASHWCALMEX de
-- Prades (no está en su lista de octubre) y uno de Dare Nutrition,
-- Diphasac, Biosana e Intipharma.

update pedidos.products p
set principio_activo = v.principio_activo,
    updated_at = now()
from (values
  ('GNR101', 'CETIRIZINA 10MG'),
  ('GNR102', 'CLORFENAMINA 4MG'),
  ('GNR103', 'IBUPROFENO 200MG + PARACETAMOL 500MG'),
  ('GNR104', 'DICLOFENACO SODICO 50MG'),
  ('GNR105', 'DICLOFENACO POTASICO 50MG'),
  ('GNR106', 'CELECOXIB 200MG'),
  ('GNR107', 'LEVOCETIRIZINA 5MG'),
  ('GNR108', 'SIMETICONA 80MG'),
  ('GNR109', 'PARACETAMOL 500MG + CAFEINA 65MG'),
  ('GNR110', 'NAPROXENO 550MG'),
  ('GNR111', 'VIT: 250MG B1 + 250MG B6 + 1MG B12'),
  ('GNR112', 'PARACETAMOL 500MG + FENILEFRINA 5MG'),
  ('GNR113', 'PARACETAMOL 500MG + FENILEFRINA 5MG + 2MG CLORFENAMINA 2MG'),
  ('GNR114', 'TADALAFILO 20MG'),
  ('GNR115', 'TADALAFILO 20MG'),
  ('GNR116', 'DIMENHIDRINATO 50MG'),
  ('GNR117', 'PARACETAMOL 1000MG'),
  ('GNR118', 'PARACETAMOL 450MG + ORFENADRINA 35MG'),
  ('GNR201', 'Azitromicina 500mg'),
  ('GNR202', 'Bisoprolol 5mg'),
  ('GNR203', 'Bromuro de Otilonio 40mg - NUEVO'),
  ('GNR204', 'Deflazacort 6mg'),
  ('GNR205', 'Deflazacort 30mg'),
  ('GNR206', 'Etoricoxib 90mg'),
  ('GNR207', 'Etoricoxib 120mg'),
  ('GNR208', 'Fenazopiridina 100 mg'),
  ('GNR209', 'Fluconazol 150 mg'),
  ('GNR210', 'Levofloxacino 500mg'),
  ('GNR211', 'Levofloxacino 750mg'),
  ('GNR212', 'Losartan 50mg'),
  ('GNR213', 'Nitazoxanida 500mg'),
  ('GNR214', 'Nitazoxanida 100mg/5ml'),
  ('GNR215', 'Orfenadrina 100mg'),
  ('GNR216', 'Paracetamol 1gr'),
  ('GNR217', 'Pregabalina 75mg - NUEVO'),
  ('GNR218', 'Pregabalina 150mg - NUEVO'),
  ('GNR219', 'Rivaroxaban 15mg'),
  ('GNR220', 'Rivaroxaban 20mg'),
  ('GNR221', 'Sildenafilo 50mg'),
  ('GNR222', 'Sildenafilo 100mg')
) as v(codigo, principio_activo)
where p.codigo_interno = v.codigo
  and (p.principio_activo is null or trim(p.principio_activo) = '');

-- Los bonificados de Generion SÍ siguen la convención del catálogo
-- (`BO` + código base: GNR101 → BOGNR101), así que heredan solos. Es el
-- mismo bloque de la 1071, repetido acá porque aquella ya corrió: un
-- bonificado cuya base se llena después queda vacío si nadie lo vuelve a
-- pasar.
update pedidos.products b
set principio_activo = base.principio_activo,
    updated_at = now()
from pedidos.products base
where b.codigo_interno like 'BO%'
  and base.codigo_interno = substring(b.codigo_interno from 3)
  and (b.principio_activo is null or trim(b.principio_activo) = '')
  and base.principio_activo is not null
  and trim(base.principio_activo) <> '';
