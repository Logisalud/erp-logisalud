-- 1070 — El principio activo que ya estaba cargado en el ERP de compras.
--
-- La pantalla de stock pasa a mostrar el principio activo (pedido de la
-- FFVV), pero de los 221 productos con stock solo 121 lo tenían. Cuatro
-- proveedores estaban enteros en cero: JAM Pharma (38), P Harmed (13),
-- Intipharma (13) y Generion (11).
--
-- El dato existía. Al cargar esas listas al catálogo de compras
-- (`catalogo.productos`) venía la columna y se guardó; nunca se copió a
-- `pedidos.products` porque son dos proyectos Supabase distintos y cada
-- carga tocó uno solo. Esto trae los 63 que se recuperan cruzando por
-- código — los códigos son los mismos en los dos sistemas, es la
-- convención del catálogo.
--
-- Se transcriben los valores en vez de leerlos en vivo del otro proyecto:
-- no hay forma de hacer un join entre dos bases separadas. Copiados tal
-- cual, sin normalizar mayúsculas ni formato: corregir el estilo de un dato
-- ajeno es inventar una diferencia con el origen.
--
-- Solo rellena lo vacío: si alguien ya cargó uno a mano en pedidos, su
-- versión gana.
--
-- Resultado: los productos con stock y principio activo pasan de 121 a 184
-- de 221. Quedan 37 sin el dato —Prades 16, Generion 11, Diphasac 7 y 3
-- sueltos— que no están en el catálogo de compras y hay que pedírselos al
-- proveedor.
--
-- Aplicado a mano contra la base. Re-ejecutable.
update pedidos.products p
set principio_activo = v.principio_activo,
    updated_at = now()
from (values
  ('BOJAM104','TAMSULOSINA 0.4MG'),
  ('BOJAM105','DOXAZOSINA 4MG'),
  ('BOJAM109','LEVOFLOXACINO 500MG'),
  ('BOJAM110','LEVOFLOXACINO 750MG'),
  ('BOJAM203','CLORH. DE CICLOBENZAPRINA 15MG'),
  ('BOJAM302','OLMESARTAN 20MG'),
  ('BOJAM303','OLMESARTAN 40MG'),
  ('BOJAM304','OLMESARTAN 40 MG+ HCTZ 12.5MG'),
  ('BOJAM306','TELMISARTAN 40MG'),
  ('BOJAM307','TELMISARTAN 80MG'),
  ('BOJAM308','TELMISARTAN 80MG + HCTZ 12.5MG'),
  ('BOJAM309','ROSUVASTATINA 10MG'),
  ('BOJAM310','ROSUVASTATINA 20MG'),
  ('BOJAM311','RIVAROXABAN 15MG'),
  ('BOJAM312','RIVAROXABAN 20MG'),
  ('BOJAM401','DULOXETINA 30MG'),
  ('BOJAM402','DULOXETINA 60MG'),
  ('ITP001','Pancreatina 100mg + Pepsina 25mg + Papaína 50mg + Diastasa 15mg + Lipasa 13mg + Celulasa 15mg'),
  ('ITP002','Vitamina D3 x 2,000 UI'),
  ('ITP003','Paracetamol 325mg + Clorfenamina 2mg + Fenilefrina 5mg + Dextrometorfano 10mg'),
  ('ITP005','Vit B1 (100mg) + B6 (100mg) + B12 (1,000mcg) x 2 ml'),
  ('ITP006','DHA, EPA, Multivitaminas, Hierro, Yodo, Probióticos'),
  ('ITP008','Acido ursodesoxicólico 300mg'),
  ('ITP009','Vit D3 x 50,000 UI (Colecalciferol)'),
  ('ITP010','Amoxicilina 875 mg + Acido Clavulánico 125 mg'),
  ('ITP011','Paracetamol 160mg/5ml'),
  ('ITP012','Metamizol 500mg/ml'),
  ('ITP013','Metamizol 250mg/5ml'),
  ('ITP014','Metamizol 500mg'),
  ('JAM104','TAMSULOSINA 0.4MG'),
  ('JAM105','DOXAZOSINA 4MG'),
  ('JAM107','TAMSULOSINA 30MG + SOLIFENACINA 6MG'),
  ('JAM109','LEVOFLOXACINO 500MG'),
  ('JAM110','LEVOFLOXACINO 750MG'),
  ('JAM203','CLORH. DE CICLOBENZAPRINA 15MG'),
  ('JAM302','OLMESARTAN 20MG'),
  ('JAM303','OLMESARTAN 40MG'),
  ('JAM304','OLMESARTAN 40 MG+ HCTZ 12.5MG'),
  ('JAM306','TELMISARTAN 40MG'),
  ('JAM307','TELMISARTAN 80MG'),
  ('JAM308','TELMISARTAN 80MG + HCTZ 12.5MG'),
  ('JAM309','ROSUVASTATINA 10MG'),
  ('JAM310','ROSUVASTATINA 20MG'),
  ('JAM311','RIVAROXABAN 15MG'),
  ('JAM312','RIVAROXABAN 20MG'),
  ('JAM313','EMPAGLIFLOZINA 10 MG'),
  ('JAM314','EMPAGLIFLOZINA 25 MG'),
  ('JAM316','APIXABAN 2.5MG'),
  ('JAM401','DULOXETINA 30MG'),
  ('JAM402','DULOXETINA 60MG'),
  ('PRD101','ETORICOXIB 90 MG'),
  ('PRD102','ETORICOXIB 120 MG'),
  ('PRD103','IBUPROFENO 200 MG + PARACETAMOL 500 MG'),
  ('PRD104','IBUPROFENO 200 MG + PARACETAMOL 500 MG'),
  ('PRD105','PARACETAMOL 450 MG + ORFENADRINA CITRATO 35 MG'),
  ('PRD106','DICLOFENACO SÓDICO 50 MG + VIT. B1 + VIT. B6 + VIT. B12'),
  ('PRD107','KETOROLACO TROMETAMINA 10 MG'),
  ('PRD109','ORFENADRINA CITRATO 100 MG'),
  ('PRD202','FLUCONAZOL 150 MG'),
  ('PRD501','PREGABALINA 75 MG'),
  ('PRD502','PREGABALINA 150 MG'),
  ('PRD701','SILDENAFILO 50 MG'),
  ('PRD702','SILDENAFILO 100 MG')
) as v(codigo, principio_activo)
where p.codigo_interno = v.codigo
  and (p.principio_activo is null or trim(p.principio_activo) = '');
