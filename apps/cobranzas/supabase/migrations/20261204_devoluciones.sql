-- Devolverle plata al cliente por un saldo a su favor.
--
-- La pantalla `/cobranzas/saldos-a-favor` ya mostraba a quién le debemos y
-- cuánto, pero era de sólo lectura: si se le devolvía la plata, no había
-- dónde anotarlo y el saldo seguía figurando para siempre. Al 2026-12-04
-- son 87 clientes y S/ 94.107.
--
-- Lo normal sigue siendo COMPENSAR ese saldo contra las compras
-- siguientes (decisión del usuario, nov-2026). Esto es la excepción: el
-- cliente pagó, se le hizo la nota de crédito y pide la plata de vuelta.
--
-- Tabla propia y NO una fila en `pagos`. Un pago es plata que entra; una
-- devolución es plata que sale. Metida en `pagos` se colaría en todo lo
-- que cuenta cobranza —el reporte diario, el ranking por vendedor, la
-- exportación a Nubecont, la conciliación— y cada uno necesitaría un
-- filtro nuevo. El día que alguien se olvide de uno, la empresa reporta
-- cobranza que no hizo.
--
-- Tampoco se toca `v_cobros` ni `v_saldos`: de ahí salen los 565 mil de
-- cartera, el vencido, la morosidad y el link del vendedor. Lo devuelto se
-- descuenta en la aplicación (`lib/saldos-a-favor.ts`), que es donde ya se
-- arma el saldo a favor.
create table if not exists public.devoluciones (
  id uuid primary key default gen_random_uuid(),
  cliente_ruc char(11) not null references public.clientes (ruc),
  -- La factura que generó el saldo a favor. Opcional en el esquema porque
  -- una devolución podría cubrir varias, aunque hoy la pantalla siempre
  -- manda una.
  documento_id uuid references public.documentos (id),
  monto numeric(12,2) not null check (monto > 0),
  fecha date not null,
  medio text not null default 'transferencia'
    check (medio in ('transferencia', 'efectivo', 'cheque')),
  referencia text,
  voucher_path text,
  -- Obligatorio: en seis meses es lo único que va a quedar para saber por
  -- qué salió esa plata.
  motivo text not null check (length(trim(motivo)) >= 3),
  registrado_por text,
  -- No se borra, se anula — igual que un canje de factoring. Devolver
  -- plata y después borrar la fila deja un agujero que nadie puede
  -- reconstruir. Al anularla, el saldo a favor vuelve a figurar pendiente.
  anulado boolean not null default false,
  anulado_motivo text,
  anulado_por text,
  anulado_en timestamptz,
  created_at timestamptz not null default now(),
  constraint devoluciones_anulada_con_motivo
    check (not anulado or (anulado_motivo is not null and length(trim(anulado_motivo)) >= 3))
);

create index if not exists devoluciones_cliente_idx on public.devoluciones (cliente_ruc);
create index if not exists devoluciones_documento_idx on public.devoluciones (documento_id);

comment on table public.devoluciones is
  'Plata devuelta al cliente por un saldo a su favor. Sale de la empresa: no es un pago.';

alter table public.devoluciones enable row level security;
