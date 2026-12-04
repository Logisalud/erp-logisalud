-- 1077 — Tres bonificados que el almacén tiene y el ERP no conocía.
--
-- La carga del stock rechazó `BODHP201`, `BODHP215` y `BOBSA325`: el
-- archivo del almacén los trae porque la mercadería está en el estante,
-- pero no existían en el maestro. Sus tres bases sí existen y están
-- activas (DIPHANATUR 300, NAYFLEX MUJER y VIGOR MAX).
--
-- Que el importador los haya rechazado está BIEN y no se toca: inventar
-- un producto al vuelo porque apareció un código suelto en un archivo es
-- cómo se llena un catálogo de basura. Lo que corresponde es darlos de
-- alta a mano, que es esto.
--
-- Un bonificado es el MISMO producto que su base —misma descripción,
-- mismo proveedor, misma presentación, mismo principio activo— y la
-- convención del catálogo es `BO` + el código base. Se copia la fila
-- entera en vez de escribir los valores a mano: así no hay forma de que
-- queden distintos por un error de tipeo, y si mañana la base cambia de
-- presentación, la diferencia se ve.
--
-- No llevan precio. Es lo normal: de 240 bonificados, sólo 2 tienen fila
-- en una lista de precios. Un bonificado se entrega, no se vende.
insert into pedidos.products (
  codigo_interno, codigo_proveedor, descripcion, presentacion, supplier_id,
  marca, unidad_medida, estado, controla_lote, controla_vencimiento,
  principio_activo
)
select
  'BO' || base.codigo_interno,
  base.codigo_proveedor,
  base.descripcion,
  base.presentacion,
  base.supplier_id,
  base.marca,
  base.unidad_medida,
  base.estado,
  base.controla_lote,
  base.controla_vencimiento,
  base.principio_activo
from pedidos.products base
where base.codigo_interno in ('DHP201', 'DHP215', 'BSA325')
on conflict (codigo_interno) do nothing;

-- La base apunta a su bonificado, que es como están las parejas que ya
-- existían (DHP002 → BODHP002). Sin esto el motor de promociones no sabe
-- qué entregar cuando una escala da bonificación de este producto.
update pedidos.products base
set codigo_bonificacion = 'BO' || base.codigo_interno,
    updated_at = now()
where base.codigo_interno in ('DHP201', 'DHP215', 'BSA325')
  and base.codigo_bonificacion is null
  and exists (
    select 1 from pedidos.products b
    where b.codigo_interno = 'BO' || base.codigo_interno
  );
