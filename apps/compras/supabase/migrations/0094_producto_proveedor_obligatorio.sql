-- 0094 — Ningún producto sin proveedor (Gerencia, 2026-12-16).
--
-- Los productos los crea Compras (las cargas de catálogo, como 0091 Intipharma
-- y 0093 Daxolab) y el WMS completa su ficha sanitaria. El proveedor es el
-- dato con el que se compra, se filtra en Productos del WMS y, más adelante,
-- se reporta por línea, así que no puede faltar.
--
-- El 2026-12-16 se enlazaron en producción los 360 productos que no tenían
-- proveedor (los 89 normales a su proveedor y cada bonificado al de su
-- producto normal); quedaron 0 sin proveedor.
--
-- El CHECK entra NOT VALID: desde ya rechaza cualquier producto nuevo o
-- editado sin proveedor, sin revisar la tabla al crearse (trampa del CHECK
-- nuevo). Se valida contra la tabla entera solo si no queda ninguno sin
-- proveedor; si queda alguno, la migración no falla y deja un aviso.
-- Re-ejecutable.

do $$
begin
  if not exists (select 1 from pg_constraint
                  where conrelid = 'catalogo.productos'::regclass
                    and conname = 'productos_proveedor_obligatorio') then
    alter table catalogo.productos
      add constraint productos_proveedor_obligatorio
      check (proveedor_id is not null) not valid;
  end if;

  if exists (select 1 from catalogo.productos where proveedor_id is null) then
    raise notice 'Hay productos sin proveedor: el CHECK queda NOT VALID hasta enlazarlos.';
  elsif exists (select 1 from pg_constraint
                 where conrelid = 'catalogo.productos'::regclass
                   and conname = 'productos_proveedor_obligatorio'
                   and not convalidated) then
    alter table catalogo.productos validate constraint productos_proveedor_obligatorio;
  end if;
end $$;
