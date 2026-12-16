-- 0091 · WMS · «NO APLICA» en el registro sanitario = el producto no lleva registro sanitario (Gerencia, Sebas, 16-dic-2026)
--
--   Hay productos que no necesitan registro sanitario (por ejemplo, hisopos). En su ficha el registro dice «NO APLICA» (sin importar mayúsculas ni espacios).
--   Ese dato está completo: no pide la fecha de vencimiento del registro y no bloquea aprobar sus lotes. Un registro de verdad sigue pidiendo su vencimiento.
--   El dominio aplica la misma regla (`rsNoAplica` en domain/regulatorio.ts).
--
--   Cambios (sin funciones nuevas; parches por texto con `wms._parchar_funcion` de la 0035, que no reaplica lo ya aplicado):
--     · `wms.producto_completo`: el vencimiento del registro cuenta como completo con «NO APLICA».
--     · `wms.validar_movimiento` y `wms.validar_carga_inicial`: aprobar no exige vencimiento con «NO APLICA».
--     · `wms.editar_regulatorio` y `wms.crear_producto`: guardar «NO APLICA» sin vencimiento no da error.
--     · `wms.validar_producto`: Dirección Técnica valida un producto con «NO APLICA» sin vencimiento.
--
-- Aditiva y re-ejecutable. Se aplica a mano (nunca al mergear). Requiere 0035 y 0071.

create or replace function wms.producto_completo(p_producto uuid) returns boolean
language sql stable security definer set search_path = wms, pg_temp as $$
  select coalesce((select bool_and(nullif(btrim(to_jsonb(pr) ->> c), '') is not null
                                   or (c = 'rs_vence' and upper(regexp_replace(btrim(coalesce(pr.registro_sanitario, '')), '\s+', ' ', 'g')) = 'NO APLICA'))
                     from wms.producto_regulatorio pr, unnest(wms._campos_ficha_obligatorios()) as c
                    where pr.producto_id = p_producto), false)
$$;

do $$ begin
  perform wms._parchar_funcion('validar_movimiento',
    $q$and pr.rs_vence is not null) then$q$,
    $q$and (pr.rs_vence is not null or upper(regexp_replace(btrim(coalesce(pr.registro_sanitario, '')), '\s+', ' ', 'g')) = 'NO APLICA')) then$q$);
  perform wms._parchar_funcion('validar_carga_inicial',
    $q$and pr.rs_vence is not null) then$q$,
    $q$and (pr.rs_vence is not null or upper(regexp_replace(btrim(coalesce(pr.registro_sanitario, '')), '\s+', ' ', 'g')) = 'NO APLICA')) then$q$);
  perform wms._parchar_funcion('editar_regulatorio',
    $q$if nullif(trim(v.registro_sanitario), '') is not null and v.rs_vence is null then$q$,
    $q$if nullif(trim(v.registro_sanitario), '') is not null and v.rs_vence is null and upper(regexp_replace(btrim(v.registro_sanitario), '\s+', ' ', 'g')) <> 'NO APLICA' then$q$);
  perform wms._parchar_funcion('crear_producto',
    $q$if nullif(trim(p_registro_sanitario), '') is not null and p_rs_vence is null then$q$,
    $q$if nullif(trim(p_registro_sanitario), '') is not null and p_rs_vence is null and upper(regexp_replace(btrim(p_registro_sanitario), '\s+', ' ', 'g')) <> 'NO APLICA' then$q$);
  perform wms._parchar_funcion('validar_producto',
    $q$if nullif(trim(v.registro_sanitario), '') is null or v.rs_vence is null then$q$,
    $q$if nullif(trim(v.registro_sanitario), '') is null or (v.rs_vence is null and upper(regexp_replace(btrim(v.registro_sanitario), '\s+', ' ', 'g')) <> 'NO APLICA') then$q$);
end $$;

revoke execute on all functions in schema wms from public;
