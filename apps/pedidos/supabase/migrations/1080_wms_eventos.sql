-- Bandeja de ENTRADA de los avisos del WMS (contrato OS-3:
-- docs/wms/contrato-pedidos-guia.md).
--
-- El WMS ya emite la guía y, desde su migración 0085, también la factura
-- (leyendo los precios de Pedidos por /api/integracion/wms/precios-pedido).
-- Cuando una guía se emite o se anula, le manda un aviso firmado a Pedidos.
-- Hasta hoy Pedidos NO TENÍA DÓNDE RECIBIRLO: la ruta
-- POST /api/integracion/wms/eventos no existía, así que los avisos se
-- acumulaban en la bandeja de salida del WMS (`wms.eventos_pedidos`).
--
-- Esta tabla es la contraparte: la bandeja de entrada.
--
-- Por qué una bandeja y no aplicar el aviso directo sobre el pedido:
--
-- 1. El WMS REINTENTA. Cualquier aviso puede llegar dos veces (el contrato
--    lo dice explícitamente: "Pedidos debe tratar `evento_id` como
--    idempotente"). La clave única sobre `evento_id` es lo que lo garantiza,
--    en la base y no en el código.
-- 2. Un aviso que llega cuando Pedidos no sabe qué hacer con él no se puede
--    perder: queda guardado con su motivo y se puede aplicar después.
-- 3. Es el registro de qué dijo el WMS y cuándo, que es lo primero que uno
--    quiere cuando una factura y una guía no cuadran.
--
-- NO aplica nada sobre el pedido todavía: eso llega en la pieza siguiente,
-- cuando se decida si el despacho de Pedidos (`confirm_dispatch`, hoy sin
-- un solo uso real: 0 filas en `fulfillments`) se retira o se alimenta
-- desde acá.

create table if not exists pedidos.wms_eventos (
  -- El id que mandó el WMS. Es la clave: un reintento del mismo aviso no
  -- entra dos veces.
  evento_id      uuid primary key,
  tipo           text not null,
  -- El pedido al que se refiere, como lo mandó el WMS. Texto y no una FK:
  -- un aviso de una venta manual del WMS («por conciliar») puede traer un
  -- pedido que Pedidos todavía no reconoce, y perderlo sería peor que
  -- guardarlo suelto.
  pedido_id      text,
  pedido_numero  text,
  guia           text,
  -- SIMULADOR y PRUEBA son avisos de un entorno que no es producción.
  -- El contrato es tajante: "Pedidos no debe facturar con ellos".
  entorno        text,
  creado_en_wms  timestamptz,
  payload        jsonb not null,
  -- Qué se hizo con el aviso. Arranca siempre sin aplicar: esta pieza solo
  -- recibe y guarda.
  aplicado       boolean not null default false,
  aplicado_en    timestamptz,
  motivo_no_aplicado text,
  recibido_en    timestamptz not null default now(),
  constraint chk_wms_eventos_aplicado
    check ((aplicado and aplicado_en is not null) or (not aplicado))
);

comment on table pedidos.wms_eventos is
  'Bandeja de entrada de los avisos del WMS (GUIA_EMITIDA / GUIA_ANULADA). Idempotente por evento_id: el WMS reintenta.';
comment on column pedidos.wms_eventos.entorno is
  'NUBEFACT en producción; SIMULADOR o PRUEBA en los entornos de prueba, sobre los que NO se debe facturar ni despachar.';

create index if not exists wms_eventos_pedido_idx on pedidos.wms_eventos (pedido_id);
create index if not exists wms_eventos_sin_aplicar_idx on pedidos.wms_eventos (recibido_en) where not aplicado;

-- RLS desde el create table, como toda tabla de este schema. Sin policies:
-- el único acceso es por service role desde la ruta de integración, que ya
-- está protegida por la firma HMAC.
alter table pedidos.wms_eventos enable row level security;
