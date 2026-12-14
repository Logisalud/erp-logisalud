-- Cheques diferidos: un medio de cobro más, con la misma mecánica de
-- "cobrado, por depositar" que el efectivo.
--
-- Decisión de negocio (Andrés, 2026-12-14): el cheque se registra como PAGO,
-- así que la factura baja a saldo cero el día que se recibe el cheque, no el
-- día que se cobra. Se eligió a sabiendas sobre la alternativa de modelarlo
-- como una letra (que lo habría dejado en cartera hasta cobrarse): "igual se
-- va a cobrar, lo importante es que se quede como el efectivo por depositar".
--
-- Consecuencia que conviene tener presente: si un cheque rebota hay que
-- revertir el pago a mano, y mientras tanto la cartera está contada de menos
-- por ese monto. La pantalla de "Efectivo y cheques por depositar" es el
-- lugar donde se ve cuánta plata está en esa situación.
--
-- Lo que NO cambia: `v_cobros` y `v_saldos` no se tocan. Un cheque es un pago
-- como cualquier otro para ellas — suman todos los pagos sin mirar el medio.

-- 1. El medio de cobro admite 'cheque'. Solo amplía la lista: ninguna fila
--    existente puede quedar fuera.
alter table public.pagos drop constraint if exists pagos_medio_cobro_check;
alter table public.pagos add constraint pagos_medio_cobro_check
  check (medio_cobro = any (array['transferencia','efectivo','compensacion','cheque']));

-- 2. `estado_efectivo` deja de ser exclusivo del efectivo: ahora marca dónde
--    está cualquier valor que se tiene en mano y todavía no llegó al banco.
--    El nombre de la columna se conserva (renombrarla tocaría ocho archivos y
--    el export a Nubecont sin ganar nada).
alter table public.pagos drop constraint if exists chk_estado_efectivo_solo_en_efectivo;
alter table public.pagos add constraint chk_estado_efectivo_solo_valores_en_mano
  check (
    (medio_cobro in ('efectivo','cheque') and estado_efectivo is not null)
    or
    (medio_cobro not in ('efectivo','cheque') and estado_efectivo is null)
  );

-- 3. Datos propios del cheque.
alter table public.pagos add column if not exists cheque_numero text;
alter table public.pagos add column if not exists cheque_banco  text;
alter table public.pagos add column if not exists cheque_fecha  date;

comment on column public.pagos.cheque_numero is 'N° del cheque. Obligatorio cuando medio_cobro = cheque.';
comment on column public.pagos.cheque_banco  is 'Banco girador del cheque (texto libre).';
comment on column public.pagos.cheque_fecha  is 'Fecha del cheque: a partir de ella se puede depositar. Obligatoria cuando medio_cobro = cheque.';

-- Los tres campos existen solo en un cheque, y el número y la fecha son
-- obligatorios ahí: un cheque sin número ni fecha no se puede ni buscar ni
-- depositar. El banco queda opcional (a veces el papel no lo dice claro).
alter table public.pagos drop constraint if exists chk_cheque_datos;
alter table public.pagos add constraint chk_cheque_datos
  check (
    (medio_cobro = 'cheque' and cheque_numero is not null and btrim(cheque_numero) <> '' and cheque_fecha is not null)
    or
    (medio_cobro <> 'cheque' and cheque_numero is null and cheque_banco is null and cheque_fecha is null)
  );

-- 4. La cuenta bancaria deja de ser exclusiva de la transferencia: un cheque
--    se deposita en una cuenta concreta y el export a Nubecont la necesita
--    para decir a qué cuenta financiera entró la plata. (El efectivo no la
--    usa: siempre va a CF010, ver lib/nubecontExport.ts.)
alter table public.pagos drop constraint if exists chk_cuenta_bancaria_solo_transferencia;
alter table public.pagos add constraint chk_cuenta_bancaria_transferencia_o_cheque
  check (cuenta_bancaria_codigo is null or medio_cobro in ('transferencia','cheque'));

-- 5. Un cheque depositado tiene que decir cuándo. Ya existía para el efectivo
--    (chk_fecha_deposito_solo_si_depositado) y vale igual acá: no se toca.

-- Los cheques pendientes se consultan seguido desde la pantalla; el índice
-- parcial los encuentra sin recorrer toda la tabla de pagos.
create index if not exists idx_pagos_valores_por_depositar
  on public.pagos (medio_cobro, cheque_fecha)
  where estado_efectivo = 'cobrado_por_depositar';
