-- 1073 — Sacar "- NUEVO" del principio activo.
--
-- La lista de Generion que cargó la 1072 traía tres productos con la
-- marca comercial pegada a la composición:
--
--     Pregabalina 75mg - NUEVO
--     Pregabalina 150mg - NUEVO
--     Bromuro de Otilonio 40mg - NUEVO
--
-- "NUEVO" no es un principio activo: es cómo el proveedor marca lo que
-- acaba de incorporar a su catálogo. En la columna que lee la FFVV queda
-- como si fuera parte de la fórmula.
--
-- La 1072 los dejó tal cual a propósito —el criterio de estas cargas es no
-- corregirle el estilo a un dato ajeno— y esto es la decisión contraria,
-- explícita y en su propia migración, pedida por el usuario el 2026-11-30.
-- Queda separada justamente para que se vea que es una corrección nuestra
-- y no lo que mandó el proveedor.
--
-- Son seis filas: los tres productos y sus tres bonificados, que ya habían
-- heredado el valor con la marca. Se toman por el sufijo y no por una lista
-- de códigos para que alcance también a cualquier otro que haya entrado
-- igual.
update pedidos.products
set principio_activo = trim(regexp_replace(principio_activo, '\s*-\s*NUEVO\s*$', '', 'i')),
    updated_at = now()
where principio_activo ~* '\s-\s*NUEVO\s*$';
