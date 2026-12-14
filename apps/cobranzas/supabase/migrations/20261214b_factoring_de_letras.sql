-- Factoring de letras.
--
-- Hasta ahora el factoring trabajaba solo sobre facturas, y una factura
-- canjeada por letras estaba EXPLÍCITAMENTE bloqueada:
--   "<comprobante> tiene letras — no se puede pasar a factoring."
-- Pero el caso existe: se factoriza la letra, no la factura.
--
-- La unidad de factoring pasa a ser el par (documento, letra):
--   letra_id NULL  → factoring de la factura, exactamente como hasta hoy.
--   letra_id lleno → factoring de ESA letra sobre ESA factura.
--
-- Se modela así, y no con una letra suelta, porque una letra puede estar
-- repartida entre varias facturas (`letra_documento` es muchos a muchos) y
-- `v_cobros` ya calcula el saldo de una letra POR FACTURA. Factorizar "la
-- letra" sin decir de qué factura dejaría el saldo sin saber a quién bajarle.
--
-- Lo que hace que esto sea barato: `pagos.letra_id` ya existe desde la
-- migración 20261112 (abono a una letra) y `v_cobros` ya descuenta esos
-- abonos del par (letra, documento). El ingreso al banco de un factoring de
-- letra es exactamente eso: un pago con letra_id. No hay motor nuevo.
--
-- Lo que NO cambia: `v_cobros` y `v_saldos` no se tocan. Y el estado de la
-- letra TAMPOCO: una letra factorizada sigue diciendo lo que dice. El abono
-- ya la deja en cero en la cartera, y marcarla 'pagada' sería mentir (el
-- cliente no pagó: adelantó el factor) y además la sacaría de `v_cobros`,
-- que filtra por estado <> 'pagada', contando el cobro dos veces. Mismo
-- criterio que el abono a letra: "una letra protestada que el cliente está
-- pagando en cuotas sigue diciendo protestada, que es su historia."

alter table public.factoring_canje_facturas
  add column if not exists letra_id uuid references public.letras(id);

alter table public.factoring_ingreso_facturas
  add column if not exists letra_id uuid references public.letras(id);

comment on column public.factoring_canje_facturas.letra_id is
  'NULL = factoring de la factura. Con valor = factoring de esa letra sobre esa factura.';
comment on column public.factoring_ingreso_facturas.letra_id is
  'NULL = ingreso de la factura. Con valor = ingreso de esa letra sobre esa factura.';

-- Una letra canjeada tiene que pertenecer de verdad a la factura con la que
-- se la canjea. Sin esto se podría canjear la letra de un cliente contra la
-- factura de otro y el saldo nunca cerraría.
create or replace function public.chk_letra_pertenece_al_documento(p_letra uuid, p_documento uuid)
returns boolean language sql stable as $$
  select p_letra is null
      or exists (select 1 from public.letra_documento ld
                  where ld.letra_id = p_letra and ld.documento_id = p_documento);
$$;

alter table public.factoring_canje_facturas drop constraint if exists chk_canje_letra_del_documento;
alter table public.factoring_canje_facturas add constraint chk_canje_letra_del_documento
  check (public.chk_letra_pertenece_al_documento(letra_id, documento_id));

alter table public.factoring_ingreso_facturas drop constraint if exists chk_ingreso_letra_del_documento;
alter table public.factoring_ingreso_facturas add constraint chk_ingreso_letra_del_documento
  check (public.chk_letra_pertenece_al_documento(letra_id, documento_id));

-- Buscar por letra es la consulta nueva de todas las pantallas de factoring.
create index if not exists idx_factoring_canje_facturas_letra
  on public.factoring_canje_facturas (letra_id) where letra_id is not null;
create index if not exists idx_factoring_ingreso_facturas_letra
  on public.factoring_ingreso_facturas (letra_id) where letra_id is not null;
