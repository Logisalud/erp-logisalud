-- 0095 · Productos de los clientes de almacenamiento (Gerencia, 31-dic-2026).
--
-- Un cliente que solo contrata almacenamiento (p. ej. Medic Pharma Lab) no pasa por Compras: sus productos los registran Dirección Técnica y su asistente
-- en el WMS, uno por uno o con un Excel. Excepción EXPRESA a PIL-8 («Compras crea los productos»), aprobada por Gerencia, y solo para estos clientes:
-- nunca para el dueño del almacén, que sigue creando los suyos en Compras. Única escritura: `insert` en `catalogo.productos`, sin precio.
--
-- Compras exige proveedor en todo producto (su 0094). Aquí el proveedor ES el cliente: el que tiene enlazado en `wms.propietarios.proveedor_id` o, si no, el
-- proveedor de Compras con su mismo RUC. El WMS no crea proveedores: si no existe, lo dice.
--
-- Requiere 0027 y 0094. Re-ejecutable.

create or replace function wms._proveedor_de_cliente(p_propietario uuid) returns uuid
language sql stable security definer set search_path = wms, pg_temp as $$
  select coalesce(o.proveedor_id, (select v.id from compras.proveedores v where nullif(btrim(o.ruc), '') is not null and v.ruc = btrim(o.ruc)))
    from wms.propietarios o where o.id = p_propietario
$$;

create or replace function wms.crear_productos_cliente(p_propietario uuid, p_productos jsonb) returns integer
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  c wms.propietarios; v_prov uuid; x jsonb; v_id uuid; v_cod text; v_nom text; v_rs text; v_vence date; n integer := 0;
begin
  perform wms._exigir_regulatorio();
  select * into c from wms.propietarios where id = p_propietario and activo;
  if not found then raise exception 'Elige el cliente' using errcode = 'P0001'; end if;
  if c.es_dueno_almacen then raise exception 'Los productos de % se crean en Compras: aquí solo van los de clientes de almacenamiento', c.razon_social using errcode = 'P0001'; end if;
  v_prov := wms._proveedor_de_cliente(c.id);
  if v_prov is null then raise exception '% todavía no está registrado como proveedor en Compras. Pide que lo registren con su RUC y vuelve a intentar', c.razon_social using errcode = 'P0001'; end if;
  if p_productos is null or jsonb_typeof(p_productos) <> 'array' or jsonb_array_length(p_productos) = 0 then raise exception 'No hay productos para registrar' using errcode = 'P0001'; end if;
  if jsonb_array_length(p_productos) > 2000 then raise exception 'Sube como máximo 2000 productos por archivo' using errcode = 'P0001'; end if;

  -- Todo o nada: si una fila falla, no queda ninguna.
  for x in select value from jsonb_array_elements(p_productos) loop
    v_cod := btrim(coalesce(x->>'codigo', '')); v_nom := btrim(coalesce(x->>'descripcion', ''));
    if v_cod = '' or v_nom = '' then raise exception 'Cada producto necesita código y nombre' using errcode = 'P0001'; end if;
    if exists (select 1 from catalogo.productos p where upper(p.codigo) = upper(v_cod)) then raise exception 'Ya existe un producto con el código %', v_cod using errcode = 'P0001'; end if;
    v_rs := nullif(btrim(x->>'registro_sanitario'), ''); v_vence := nullif(x->>'rs_vence', '')::date;
    insert into catalogo.productos (codigo, descripcion, presentacion, marca, principio_activo, unidad_medida, proveedor_id)
    values (v_cod, v_nom, nullif(btrim(x->>'presentacion'), ''), nullif(btrim(x->>'marca'), ''), nullif(btrim(x->>'principio_activo'), ''),
            coalesce(nullif(btrim(x->>'unidad_medida'), ''), 'UND'), v_prov)
    returning id into v_id;
    insert into wms.producto_regulatorio (producto_id, registro_sanitario, rs_vence, fabricante, forma_presentacion, concentracion, condicion_almacenamiento,
                                          creado_por, estado_validacion, validado_por, validado_en, por_validar)
    values (v_id, v_rs, v_vence, nullif(btrim(x->>'fabricante'), ''), nullif(btrim(x->>'forma_presentacion'), ''), nullif(btrim(x->>'concentracion'), ''),
            nullif(btrim(x->>'condicion_almacenamiento'), ''), auth.uid(), case when wms._puede_validar() then 'VALIDADO' else 'PENDIENTE' end,
            case when wms._puede_validar() then auth.uid() end, case when wms._puede_validar() then now() end, not wms._puede_validar());
    insert into wms.producto_regulatorio_cambios (producto_id, campo, antes, despues, usuario, motivo)
    select v_id, k.campo, null, k.valor, auth.uid(), 'Alta del producto'
      from (values ('registro_sanitario', v_rs), ('rs_vence', v_vence::text), ('fabricante', nullif(btrim(x->>'fabricante'), '')), ('forma_presentacion', nullif(btrim(x->>'forma_presentacion'), '')),
                   ('concentracion', nullif(btrim(x->>'concentracion'), '')), ('condicion_almacenamiento', nullif(btrim(x->>'condicion_almacenamiento'), ''))) k(campo, valor)
     where k.valor is not null;
    -- De quién es: el producto queda ligado a su cliente (y se busca también por ese código).
    insert into wms.producto_codigos (producto_id, tipo, codigo, propietario_id, creado_por) values (v_id, 'CLIENTE', v_cod, c.id, auth.uid());
    perform wms.registrar_audit('producto_de_cliente_creado', 'productos', v_id::text, null, jsonb_build_object('codigo', v_cod, 'cliente', c.codigo), 'Alta de producto de cliente de almacenamiento');
    n := n + 1;
  end loop;
  return n;
end $$;

revoke execute on all functions in schema wms from public;
grant execute on function wms.crear_productos_cliente(uuid, jsonb) to authenticated;
