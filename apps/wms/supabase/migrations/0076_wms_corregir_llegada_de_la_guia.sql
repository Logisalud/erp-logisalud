-- 0076 · WMS · Corregir la dirección y el ubigeo de entrega de la guía en el WMS (Sebas, 7-dic-2026)
--
-- Un pedido puede llegar de Pedidos sin ubigeo (o con la dirección mal) y la guía no se puede emitir. Hasta ahora había que esperar a que Pedidos lo corrigiera.
-- Ahora quien emite la guía (`registrar_documentacion`: Jefe de Transporte, Administrador…) corrige la DIRECCIÓN y el UBIGEO del punto de llegada en la misma
-- pantalla, con su motivo, y sigue con su guía:
--   · Se guarda en `wms.salidas.llegada_corregida` ({direccion, ubigeo, motivo, por, en}); la copia del pedido NO se toca (es de Pedidos).
--   · Solo mientras la orden no tenga una guía vigente ni esté cancelada o confirmada. Queda en la auditoría con el antes y el después.
--   · `contexto_guia` no cambia: la aplicación usa la corrección cuando existe.
-- Aditiva y re-ejecutable. Se aplica a mano (nunca al mergear).

alter table wms.salidas add column if not exists llegada_corregida jsonb;

create or replace function wms.corregir_llegada_guia(p_salida uuid, p_direccion text, p_ubigeo text, p_motivo text) returns jsonb
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  s wms.salidas; v_dir text := nullif(btrim(coalesce(p_direccion, '')), ''); v_ub text := btrim(coalesce(p_ubigeo, ''));
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), ''); v_nueva jsonb;
begin
  perform wms._exigir_accion('registrar_documentacion', 'No tienes permiso para corregir la dirección de la guía');
  select * into s from wms.salidas where id = p_salida for update;
  if not found then raise exception 'No encontramos esa orden' using errcode = 'P0001'; end if;
  if s.estado in ('CANCELADA', 'CONFIRMADA') then raise exception 'La orden ya no está abierta: no se corrige su dirección' using errcode = 'P0001'; end if;
  if exists (select 1 from wms.guias_remision g where g.salida_id = p_salida and g.estado = 'VIGENTE') then
    raise exception 'La orden ya tiene su guía: para cambiar la dirección, primero anula la guía' using errcode = 'P0001';
  end if;
  if v_dir is null or length(v_dir) < 5 then raise exception 'Escribe la dirección de entrega' using errcode = 'P0001'; end if;
  if length(v_dir) > 150 then raise exception 'La dirección es demasiado larga (máximo 150 letras)' using errcode = 'P0001'; end if;
  if v_ub !~ '^[0-9]{6}$' then raise exception 'El ubigeo tiene 6 números (por ejemplo 150101)' using errcode = 'P0001'; end if;
  if v_motivo is null or length(v_motivo) < 5 then raise exception 'Escribe por qué corriges la dirección (al menos 5 letras)' using errcode = 'P0001'; end if;

  v_nueva := jsonb_build_object('direccion', v_dir, 'ubigeo', v_ub, 'motivo', v_motivo, 'por', auth.uid(), 'en', now());
  update wms.salidas set llegada_corregida = v_nueva where id = p_salida;
  perform wms.registrar_audit('guia_llegada_corregida', 'salidas', p_salida::text, s.llegada_corregida, v_nueva, v_motivo);
  return v_nueva;
end $$;

revoke execute on all functions in schema wms from public;
grant execute on function wms.corregir_llegada_guia(uuid, text, text, text) to authenticated;
