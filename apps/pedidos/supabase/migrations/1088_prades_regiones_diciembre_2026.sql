-- 1088 — Precios de provincia de Prades (lista de diciembre 2026).
--
-- Prades manda dos listas, Lima y regiones. Mirándolas en paralelo, la
-- diferencia está en UN SOLO canal: FARMA, que en el ERP es "Horizontal".
-- Subdistribuidores, minicadenas y mayorista/top cuestan exactamente lo
-- mismo en todo el país, así que esas filas no se tocan — el precio
-- general les sigue sirviendo.
--
-- Que sea un solo canal no lo hace chico: 342 de los 344 clientes de
-- provincia son Horizontal. En la práctica cambia todo el negocio de
-- provincia.
--
-- Los precios de Lima NO cambiaron. Lo cargado coincide producto por
-- producto con la lista de diciembre, así que no se toca nada de Lima.
--
-- Ojo con los códigos: Prades los renumeró entre agosto y diciembre
-- (su PLGS06 de diciembre es el PLGS07 del ERP, su PLGS14 es el PLGS23,
-- etc.). El cruce de abajo se hizo POR NOMBRE DE PRODUCTO, no por código,
-- y está confirmado por el usuario. Cruzar por código le habría puesto el
-- precio del colágeno al Nutrivida.
--
-- Ashwaganda x 120 cap ya no existe: ahora se llama Ashwcalmex (PLGS24) y
-- lleva el mismo precio. Se le carga el de provincia a los dos: el viejo
-- sigue activo en el maestro y mientras lo esté tiene que cobrar bien.
-- Darlo de baja es una decisión aparte.

-- Las filas van sin `price_list_id`. `price_lists.importado_por` es NOT
-- NULL y apunta a quien subió el archivo por la pantalla de importación;
-- una migración no tiene a nadie a quien atribuirle la carga, y poner ahí
-- a cualquiera sería inventar un dato de auditoría. Es lo mismo que ya se
-- hizo con las correcciones puntuales de precio (PLGS24, entre otras).
-- Cuando el importador aprenda a cargar listas de provincia, esa pantalla
-- sí va a dejar la lista completa.
do $migracion$
declare
  v_prades smallint;
  v_horizontal smallint;
  v_cargadas int := 0;
  v_fila record;
begin
  select id into v_prades from pedidos.suppliers where nombre = 'Prades';
  if v_prades is null then
    raise exception 'No existe el proveedor Prades';
  end if;

  select id into v_horizontal from pedidos.sales_channels where nombre = 'Horizontal';
  if v_horizontal is null then
    raise exception 'No existe el canal Horizontal';
  end if;

  for v_fila in
    select *
    from (values
      ('PLGS01',  86.00),  -- Collagen Bioarti Fort lata x 300 gr
      ('PLGS02',  88.00),  -- Collagen Bioarti Fort caja x 33 sachets
      ('PLGS03',  58.00),  -- Ci-Trem Plus pote x 300 gr
      ('PLGS05',  86.00),  -- Collagen Pretty Vitals lata x 300 gr
      ('PLGS06',  88.00),  -- Collagen Pretty Vitals caja x 33 sachets
      ('PLGS10',  43.00),  -- Melatonina 2 mg x 100 gomitas
      ('PLGS11',  49.00),  -- Melatonina 5 mg x 100 gomitas
      ('PLGS12',  39.50),  -- Cit-K pote x 200
      ('PLGS13',  39.50),  -- Cit-K x 100 cápsulas
      ('PLGS15',  27.50),  -- Blacky Fe gomitas x 70
      ('PLGS16',  66.00),  -- Ashwaganda x 120 cap (= Ashwcalmex)
      ('PLGS17',  47.00),  -- Selenio x 60 cap
      ('PLGS18',  48.00),  -- Aguaje + Fenogreco x 90 cap
      ('PLGS19',  65.00),  -- NAD 900 + Resveratrol x 60 cap
      ('PLGS20',  63.00),  -- Melena de León x 60 cap
      ('PLGS21',  68.00),  -- Zinc + L-Arginina x 90 cap
      ('PLGS23',  92.00),  -- Ovamet 40-1 x 120 cap
      ('PLGS24',  66.00)   -- Ashwcalmex x 120 cap
    ) as t(codigo, precio)
  loop
    insert into pedidos.price_list_items
      (price_list_id, product_id, sales_channel_id, precio, ambito)
    select null::uuid, p.id, v_horizontal, v_fila.precio, 'regiones'
    from pedidos.products p
    where p.codigo_interno = v_fila.codigo
      and p.supplier_id = v_prades
      and not exists (
        select 1 from pedidos.price_list_items pli
        where pli.product_id = p.id
          and pli.sales_channel_id = v_horizontal
          and pli.ambito = 'regiones'
          and pli.vigente_hasta is null
          and pli.precio = v_fila.precio);

    v_cargadas := v_cargadas + 1;
  end loop;

  raise notice 'Prades regiones: % productos recorridos', v_cargadas;
end;
$migracion$;
