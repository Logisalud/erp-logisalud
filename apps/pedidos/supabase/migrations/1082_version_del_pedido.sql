-- La versión del pedido, de verdad.
--
-- El contrato con el WMS (docs/wms/salidas/contrato-pedidos-wms.md) define
-- `version` como «un número entero desde 1 que sube cada vez que el pedido
-- se modifica después de quedar listo», y el WMS la usa para todo:
--
--   «Versión nueva: la anterior queda como historia, el pedido pasa a
--    "Cambió: revisar" con lo que cambió en palabras y se crea la alerta
--    PEDIDO_CAMBIADO para el Jefe de Transporte. Nadie pisa nada en
--    silencio.»
--   «Versión nueva sin cancelar: el WMS actualiza la Orden de Salida
--    (línea quitada → se cancela y libera; cantidad reducida → libera lo
--    sobrante; línea agregada o aumentada → se asigna por FEFO).»
--
-- Hasta hoy Pedidos NO TENÍA esa columna: la versión se DEDUCÍA contando
-- cuántas veces el pedido entró a «listo» o «cancelado»
-- (domain/wms-pedidos-listos.ts). El agujero: **si editás un pedido que ya
-- está listo, la cuenta no cambia**. El WMS nunca se entera de que le
-- quitaste una línea o le bajaste una cantidad, y sigue preparando lo
-- viejo. Hoy las 618 órdenes del contrato derivan todas a 1, justamente
-- porque editar no mueve el número.
--
-- Acá la versión pasa a ser un dato, no una deducción.

alter table pedidos.orders add column if not exists version integer not null default 1;
comment on column pedidos.orders.version is
  'Versión del pedido para el WMS. Arranca en 1 y sube con cada cambio posterior a READY_FOR_OPERATIONS: líneas, dirección de entrega, condición de pago, o una nueva entrada a «listo». Ver docs/wms/salidas/contrato-pedidos-wms.md.';

-- Backfill: todas las existentes derivan a 1 (verificado sobre las 618 en
-- READY_FOR_OPERATIONS y DISPATCHED), así que el default ya las deja bien y
-- el WMS no ve un retroceso de versión en lo que ya importó.

/*
  Qué sube la versión, y por qué se hace con un trigger y no en el código:

  un pedido se edita desde varias pantallas y server actions. Si la regla
  viviera en el código habría que acordarse en cada una, y el día que
  alguien agregue la séptima el WMS se queda ciego otra vez sin que nadie
  lo note. En la base es una sola.
*/
create or replace function pedidos.trg_version_pedido()
returns trigger language plpgsql as $$
begin
  -- Sube sólo si quien escribe no la está moviendo ya (evita el doble
  -- conteo cuando el trigger de las líneas hace su propio update).
  if new.version = old.version then
    -- Volver a entrar a «listo» es una versión nueva, pero no la primera
    -- vez: ahí la versión es 1. El historial de ESTA transición se escribe
    -- después del update (ver pedidos.apply_order_transition), así que acá
    -- el exists sólo ve las entradas anteriores.
    if new.estado = 'READY_FOR_OPERATIONS' and old.estado is distinct from 'READY_FOR_OPERATIONS'
       and exists (select 1 from pedidos.order_status_history h
                   where h.order_id = new.id and h.estado_nuevo = 'READY_FOR_OPERATIONS') then
      new.version := old.version + 1;

    -- Cambios de fondo mientras el pedido ya está listo: el WMS tiene que
    -- enterarse. La dirección cambia a dónde va; la condición de pago,
    -- cómo se factura.
    elsif new.estado = 'READY_FOR_OPERATIONS' and old.estado = 'READY_FOR_OPERATIONS'
       and (new.customer_address_id is distinct from old.customer_address_id
            or new.payment_terms_id is distinct from old.payment_terms_id) then
      new.version := old.version + 1;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_version on pedidos.orders;
create trigger orders_version before update on pedidos.orders
for each row execute function pedidos.trg_version_pedido();

-- Las líneas: lo que el WMS prepara. Una línea agregada, quitada o con otra
-- cantidad es exactamente lo que el contrato describe.
create or replace function pedidos.trg_version_por_linea()
returns trigger language plpgsql as $$
declare
  v_order uuid := coalesce(new.order_id, old.order_id);
begin
  if tg_op = 'UPDATE' and new.cantidad = old.cantidad and new.product_id = old.product_id then
    return null;  -- un cambio de precio no cambia lo que hay que preparar
  end if;
  update pedidos.orders set version = version + 1
  where id = v_order and estado = 'READY_FOR_OPERATIONS';
  return null;
end;
$$;

drop trigger if exists order_items_version on pedidos.order_items;
create trigger order_items_version after insert or update or delete on pedidos.order_items
for each row execute function pedidos.trg_version_por_linea();

revoke all on function pedidos.trg_version_pedido() from public, anon, authenticated;
revoke all on function pedidos.trg_version_por_linea() from public, anon, authenticated;
