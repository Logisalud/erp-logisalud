-- 0084 · WMS · El stock sale al emitir la guía (decisión de Sebas, 11-dic-2026)
--
-- Antes (0021, D-51 y D-87): el stock salía del saldo en la «Salida confirmada» de la ruta.
-- Ahora: sale apenas la guía electrónica queda creada en Nubefact, sea que la emita el WMS (`registrar_guia_electronica`)
-- o que se registre la emitida en el panel (`registrar_guia_panel`). Las unidades bajan de la zona de despacho y el libro
-- anota la SALIDA con su guía. La orden sigue ABIERTA hasta la «Salida confirmada», que ya no descuenta nada:
-- cierra las líneas y la orden y guarda la hora real de salida.
--
-- Si la guía se anula antes de que la ruta salga (no sube al camión, o se corrige la guía), el stock vuelve a la zona de
-- despacho con una REVERSA vinculada a esa salida (nada se borra), y sigue reservado para el pedido.
-- Si además el pedido ya no sale, «Ya no sale» crea la devolución de lo picado a su ubicación (queda pendiente
-- hasta que otra persona la verifica), como hasta hoy.
--
-- Las guías del cliente de almacenamiento (origen CLIENTE) y la entrega al transportista del cliente no cambian.
-- Re-ejecutable. Se aplica a mano, después de la 0083. Termina con el `revoke execute … from public` (regla de la 0011).

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Cada paso de salida sabe de qué reserva y de qué guía vino; la reversa apunta al paso que revierte
-- ─────────────────────────────────────────────────────────────────────────────
alter table wms.salida_movimientos add column if not exists reserva_id uuid references wms.reservas(id);
alter table wms.salida_movimientos add column if not exists guia_id uuid references wms.guias_remision(id);
alter table wms.salida_movimientos add column if not exists reversa_de uuid references wms.salida_movimientos(id);
create unique index if not exists salida_movimientos_una_reversa on wms.salida_movimientos (reversa_de) where reversa_de is not null;
create index if not exists salida_movimientos_guia_idx on wms.salida_movimientos (guia_id) where guia_id is not null;
select wms._ampliar_check_in('wms.salida_movimientos', 'salida_movimientos_tipo_check', 'tipo', array['REVERSA_SALIDA']);

-- La reversa de una salida resta de lo que salió (un retorno no puede superar lo que quedó afuera).
select wms._parchar_funcion('trg_invariantes_salida_movimientos',
  'coalesce(sum(cantidad) filter (where tipo = ''SALIDA''), 0),',
  'coalesce(sum(cantidad) filter (where tipo = ''SALIDA''), 0) - coalesce(sum(cantidad) filter (where tipo = ''REVERSA_SALIDA''), 0),');

-- El libro acepta la REVERSA de una salida solo desde el flujo de salidas (mismo contexto que SALIDA y RETORNO).
select wms._parchar_funcion('postear_movimiento',
  'or (p_tipo = ''RETORNO'' and m.tipo = ''RETORNO''));',
  'or (p_tipo = ''RETORNO'' and m.tipo = ''RETORNO'') or (p_tipo = ''REVERSA'' and m.tipo = ''REVERSA_SALIDA''));');

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Descontar por la guía y reponer si la guía se anula antes de salir
-- ─────────────────────────────────────────────────────────────────────────────
-- Lo que está en la zona de despacho para esta orden SALE del saldo, con su guía. La orden y sus líneas no cambian de estado.
create or replace function wms._descontar_stock_por_guia(p_salida uuid, p_guia uuid) returns integer
language plpgsql security definer set search_path = wms, pg_temp as $$
declare s wms.salidas; g wms.guias_remision; r wms.reservas; v_paso uuid; v_mov uuid; v_origen text; v_n integer := 0;
begin
  select * into s from wms.salidas where id = p_salida for update;
  if not found or s.estado <> 'ABIERTA' then return 0; end if;
  select * into g from wms.guias_remision where id = p_guia;
  if not found then return 0; end if;
  for r in select rs.* from wms.reservas rs join wms.salida_lineas sl on sl.id = rs.linea_id
            where sl.salida_id = p_salida and rs.estado = 'EN_STAGING' order by rs.id for update of rs loop
    select origen into v_origen from wms.partidas where procedencia_id = r.procedencia_id and lote_id = r.lote_id order by id limit 1;
    insert into wms.salida_movimientos (salida_id, linea_id, tipo, cantidad, actor_id, token, reserva_id, guia_id)
    values (p_salida, r.linea_id, 'SALIDA', r.cantidad, auth.uid(), 'guia:' || p_guia::text || ':' || r.id::text, r.id, p_guia) returning id into v_paso;
    perform set_config('wms.salida_ctx', jsonb_build_object('paso', v_paso)::text, true);
    v_mov := wms.postear_movimiento('SALIDA', 'Salida ' || s.numero || ' · guía ' || g.numero,
      jsonb_build_array(jsonb_build_object('posicion_id', r.posicion_id, 'producto_id', r.producto_id, 'lote_id', r.lote_id, 'propietario_id', r.propietario_id,
                                           'estado', r.estado_stock, 'origen', v_origen, 'procedencia_id', r.procedencia_id, 'delta', -r.cantidad)),
      'salida_linea', r.linea_id::text);
    perform set_config('wms.salida_ctx', '', true);
    update wms.salida_movimientos set movimiento_id = v_mov where id = v_paso;
    update wms.reservas set estado = 'CONSUMIDA', actualizada_en = now() where id = r.id;
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then
    perform wms.registrar_audit('stock_descontado_por_guia', 'salidas', p_salida::text, null, jsonb_build_object('guia', g.numero, 'reservas', v_n), null);
  end if;
  return v_n;
end $$;

-- La guía se anuló y la orden todavía no salió: lo que salió por ESA guía vuelve a la zona de despacho (reversa vinculada) y sigue reservado.
-- Idempotente: un paso ya revertido no se revierte otra vez.
create or replace function wms._reponer_stock_de_guia(p_guia uuid, p_motivo text) returns integer
language plpgsql security definer set search_path = wms, pg_temp as $$
declare g wms.guias_remision; s wms.salidas; m wms.salida_movimientos; v_paso uuid; v_mov uuid; v_partidas jsonb; v_n integer := 0;
  v_mot text := coalesce(nullif(btrim(coalesce(p_motivo, '')), ''), 'Guía anulada antes de salir');
begin
  select * into g from wms.guias_remision where id = p_guia;
  if not found then return 0; end if;
  select * into s from wms.salidas where id = g.salida_id for update;
  if not found or s.estado <> 'ABIERTA' then return 0; end if;
  for m in select x.* from wms.salida_movimientos x
            where x.guia_id = p_guia and x.tipo = 'SALIDA'
              and not exists (select 1 from wms.salida_movimientos y where y.reversa_de = x.id)
            order by x.creado_en, x.id for update loop
    select jsonb_agg(jsonb_build_object('posicion_id', p.posicion_id, 'producto_id', p.producto_id, 'lote_id', p.lote_id, 'propietario_id', p.propietario_id,
                                        'estado', p.estado, 'origen', p.origen, 'procedencia_id', p.procedencia_id, 'delta', -p.delta))
      into v_partidas from wms.partidas p where p.movimiento_id = m.movimiento_id;
    insert into wms.salida_movimientos (salida_id, linea_id, tipo, cantidad, actor_id, reserva_id, guia_id, reversa_de)
    values (m.salida_id, m.linea_id, 'REVERSA_SALIDA', m.cantidad, auth.uid(), m.reserva_id, p_guia, m.id) returning id into v_paso;
    perform set_config('wms.salida_ctx', jsonb_build_object('paso', v_paso)::text, true);
    v_mov := wms.postear_movimiento('REVERSA', 'Guía ' || g.numero || ' anulada antes de salir: ' || v_mot, v_partidas, 'movimiento', m.movimiento_id::text, null, null, m.movimiento_id);
    perform set_config('wms.salida_ctx', '', true);
    update wms.salida_movimientos set movimiento_id = v_mov where id = v_paso;
    update wms.reservas set estado = 'EN_STAGING', actualizada_en = now() where id = m.reserva_id and estado = 'CONSUMIDA';
    v_n := v_n + 1;
  end loop;
  if v_n > 0 then
    perform wms.registrar_audit('stock_repuesto_por_guia_anulada', 'salidas', s.id::text, null, jsonb_build_object('guia', g.numero, 'reservas', v_n), v_mot);
  end if;
  return v_n;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Cuándo: al crearse la guía (WMS o panel) y al anularse (por la persona, por Nubefact o por un rechazo de SUNAT)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function wms._tr_guia_mueve_stock() returns trigger
language plpgsql security definer set search_path = wms, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if new.estado = 'VIGENTE' and new.origen in ('NUBEFACT', 'PANEL') then perform wms._descontar_stock_por_guia(new.salida_id, new.id); end if;
  elsif old.estado = 'VIGENTE' and new.estado = 'ANULADA' then
    perform wms._reponer_stock_de_guia(new.id, new.motivo_anulacion);
  end if;
  return null;
end $$;
do $$ begin
  if exists (select 1 from pg_trigger where tgname = 'guias_remision_mueve_stock' and tgrelid = 'wms.guias_remision'::regclass and not tgisinternal) then
    drop trigger guias_remision_mueve_stock on wms.guias_remision;
  end if;
end $$;
create trigger guias_remision_mueve_stock after insert or update of estado on wms.guias_remision for each row execute function wms._tr_guia_mueve_stock();

-- Al anular «me equivoqué en el contenido», la conformidad se reabre: antes, el stock tiene que volver a la zona de despacho.
select wms._parchar_funcion('anular_guia',
  '  if p_caso = 2 then
    perform wms._reabrir_conformidad(g.salida_id, v_mot);',
  '  if s.estado = ''ABIERTA'' then perform wms._reponer_stock_de_guia(p_guia, v_mot); end if;   -- 0084: el stock salió con la guía; vuelve a despacho
  if p_caso = 2 then
    perform wms._reabrir_conformidad(g.salida_id, v_mot);');

revoke execute on all functions in schema wms from public;
