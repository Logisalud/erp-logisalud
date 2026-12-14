-- 0085 · WMS · Facturación desde la pre-guía (decisión de Sebas, 2026-12-11; cambia D-130: la factura del piloto ya no espera a Pedidos)
--
-- Facturación (rol nuevo `facturacion`: Arlette y Marycielo) arma la FACTURA de una orden con pre-guía o guía, con lo DESPACHADO (una línea por lote) y los
-- precios que Pedidos tiene en ese momento (los trae el servidor con la ruta firmada `precios-pedido`), y la NOTA DE CRÉDITO desde una factura emitida.
-- En el piloto se emiten solo en la cuenta DEMO de Nubefact (la aplicación bloquea PRODUCCION).
--   · El comprobante nace BORRADOR (sin número). Al emitir, `reservar_numero_comprobante` le da el siguiente número de la serie con candado y lo pasa a ENVIANDO;
--     si Nubefact lo acepta, `registrar_emision_comprobante` lo deja EMITIDO (inmutable). Si Nubefact lo rechaza, `devolver_numero_comprobante` lo vuelve a
--     BORRADOR y, si era el último de la serie, devuelve el número (no quedan huecos). Si no hubo respuesta, queda ENVIANDO con su número para reintentar.
--   · Una factura viva por orden. La nota de crédito no devuelve más de lo facturado (sumando las notas que no están descartadas).
--   · Un borrador se descarta con motivo; nada se borra.
-- Aditiva y re-ejecutable. Se aplica a mano (nunca al mergear). Requiere 0055 y 0084.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Rol y permiso
-- ─────────────────────────────────────────────────────────────────────────────
select wms._ampliar_check_in('wms.usuario_roles', 'usuario_roles_rol_check', 'rol', array['facturacion']);
select wms._ampliar_check_in('wms.permisos_rol', 'permisos_rol_accion_check', 'accion', array['facturar']);
insert into wms.permisos_rol (rol, accion) values ('facturacion', 'ver'), ('facturacion', 'facturar'), ('admin_wms', 'facturar')
on conflict (rol, accion) do nothing;
-- Facturación es personal: lee las órdenes, las pre-guías y las guías (no mueve stock)
select wms._parchar_funcion('es_usuario', $v$'autoriza_salidas_sin_venta'])$v$, $v$'autoriza_salidas_sin_venta', 'facturacion'])$v$);

insert into wms.parametros (clave, valor, nota) values
  ('factura_serie', 'FFF1', 'Serie de las facturas que emite el WMS (0085)'),
  ('nota_credito_serie', 'FC01', 'Serie de las notas de crédito que emite el WMS (0085)'),
  ('factura_observaciones', 'Mi número de cuenta BCP Soles es 1917315019079.' || chr(10) || 'Mi número de cuenta interbancaria es 00219100731501907958.', 'Texto fijo de las observaciones de la factura (0085)'),
  ('factura_valor_referencial_bonificacion', '0.10', 'Valor referencial por unidad de una bonificación (gratuita) en la factura (0085)')
on conflict (clave) do nothing;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Tablas
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists wms.comprobante_correlativos (
  serie text primary key check (serie ~ '^F[A-Z0-9]{3}$'),
  ultimo integer not null default 0 check (ultimo >= 0)
);
alter table wms.comprobante_correlativos enable row level security;
do $$ begin
  if exists (select 1 from pg_policies where schemaname = 'wms' and tablename = 'comprobante_correlativos' and policyname = 'lectura') then drop policy lectura on wms.comprobante_correlativos; end if;
  create policy lectura on wms.comprobante_correlativos for select to authenticated using (wms.es_usuario());
end $$;
revoke all on wms.comprobante_correlativos from anon, authenticated;
grant select on wms.comprobante_correlativos to authenticated;

create table if not exists wms.comprobantes (
  id uuid primary key default gen_random_uuid(),
  tipo text not null check (tipo in ('FACTURA', 'NOTA_CREDITO')),
  estado text not null default 'BORRADOR' check (estado in ('BORRADOR', 'ENVIANDO', 'EMITIDO', 'DESCARTADO')),
  serie text not null check (serie ~ '^F[A-Z0-9]{3}$'),
  numero integer check (numero is null or numero between 1 and 99999999),
  salida_id uuid references wms.salidas(id),
  pedido_id text,
  pedido_numero text,
  guia text,
  cliente_documento text not null,
  cliente_nombre text not null,
  cliente_direccion text not null,
  vendedor_codigo text,
  forma_pago text not null check (forma_pago in ('CONTADO', 'CREDITO')),
  dias_credito integer not null default 0 check (dias_credito >= 0),
  fecha_emision date not null,
  fecha_vencimiento date not null,
  observaciones text not null default '',
  lineas jsonb not null check (jsonb_typeof(lineas) = 'array' and jsonb_array_length(lineas) > 0),
  total_gravada numeric(14, 2) not null default 0,
  total_inafecta numeric(14, 2) not null default 0,
  total_gratuita numeric(14, 2) not null default 0,
  total_igv numeric(14, 2) not null default 0,
  total numeric(14, 2) not null default 0,
  referencia_id uuid references wms.comprobantes(id),
  motivo text check (motivo is null or motivo in ('01', '06', '07')),
  sustento text,
  entorno text check (entorno is null or entorno in ('SIMULADOR', 'PRUEBA', 'PRODUCCION')),
  enlace_pdf text, enlace_xml text, enlace_cdr text, hash text,
  aceptada_sunat boolean,
  error text,
  creado_por uuid not null,
  creado_en timestamptz not null default now(),
  emitido_por uuid,
  emitido_en timestamptz,
  descartado_por uuid,
  descartado_en timestamptz,
  motivo_descarte text,
  check ((tipo = 'NOTA_CREDITO') = (referencia_id is not null and motivo is not null and nullif(btrim(coalesce(sustento, '')), '') is not null)),
  check ((tipo = 'FACTURA') = (salida_id is not null)),
  check ((estado = 'EMITIDO') = (numero is not null and emitido_en is not null) or estado = 'ENVIANDO'),
  check (estado <> 'ENVIANDO' or numero is not null),
  check ((estado = 'DESCARTADO') = (descartado_en is not null and nullif(btrim(coalesce(motivo_descarte, '')), '') is not null))
);
alter table wms.comprobantes enable row level security;
create unique index if not exists comprobantes_numero_uk on wms.comprobantes (serie, numero) where numero is not null;
create unique index if not exists comprobantes_factura_viva_uk on wms.comprobantes (salida_id) where tipo = 'FACTURA' and estado <> 'DESCARTADO';
create index if not exists comprobantes_referencia_idx on wms.comprobantes (referencia_id) where referencia_id is not null;
do $$ begin
  if exists (select 1 from pg_policies where schemaname = 'wms' and tablename = 'comprobantes' and policyname = 'lectura') then drop policy lectura on wms.comprobantes; end if;
  create policy lectura on wms.comprobantes for select to authenticated using (wms.es_usuario());
end $$;
revoke all on wms.comprobantes from anon, authenticated;
grant select on wms.comprobantes to authenticated;

-- Lo emitido no se toca (solo se completan los enlaces de Nubefact); nada se borra.
create or replace function wms._comprobante_inmutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Un comprobante no se borra: el borrador se descarta con motivo' using errcode = 'P0001'; end if;
  if old.estado in ('EMITIDO', 'DESCARTADO') and (
       (new.tipo, new.estado, new.serie, new.numero, new.salida_id, new.cliente_documento, new.cliente_nombre, new.cliente_direccion, new.lineas, new.total, new.referencia_id, new.motivo, new.fecha_emision)
       is distinct from
       (old.tipo, old.estado, old.serie, old.numero, old.salida_id, old.cliente_documento, old.cliente_nombre, old.cliente_direccion, old.lineas, old.total, old.referencia_id, old.motivo, old.fecha_emision)) then
    raise exception 'Un comprobante emitido o descartado no se cambia' using errcode = 'P0001';
  end if;
  return new;
end $$;
do $$ begin if exists (select 1 from pg_trigger where tgname = 'comprobantes_inmutable' and tgrelid = 'wms.comprobantes'::regclass) then drop trigger comprobantes_inmutable on wms.comprobantes; end if; end $$;
create trigger comprobantes_inmutable before update or delete on wms.comprobantes for each row execute function wms._comprobante_inmutable();

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Lectura
-- ─────────────────────────────────────────────────────────────────────────────
-- Las órdenes de venta con pre-guía (reservada o ya enviada) o guía vigente y sin factura viva.
create or replace function wms.ordenes_por_facturar() returns table (
  salida_id uuid, salida_numero text, pedido_id text, pedido_numero text, cliente text, ruc text, guia text, es_pre_guia boolean, fecha date, unidades bigint, lineas bigint)
language plpgsql stable security definer set search_path = wms, pg_temp as $$
begin
  perform wms._exigir_accion('facturar', 'No tienes permiso para facturar');
  return query
  with guia as (
    select g.salida_id, g.numero, false as pre, g.registrada_en::date as fecha from wms.guias_remision g where g.estado = 'VIGENTE'
    union all
    select n.salida_id, n.serie || '-' || n.numero, true, n.reservado_en::date from wms.guia_numeros n
     where n.pre_guia and n.estado = 'RESERVADO' and not n.archivado and n.salida_id is not null
       and not exists (select 1 from wms.guias_remision g where g.salida_id = n.salida_id and g.estado = 'VIGENTE')
  )
  select s.id, s.numero, p.pedido_id, coalesce(p.numero, s.pedido_numero), coalesce(p.cliente_nombre, s.cliente_manual ->> 'razon_social', ''), coalesce(p.cliente_ruc, s.cliente_manual ->> 'ruc'),
         gu.numero, gu.pre, gu.fecha,
         (select coalesce(sum((l ->> 'cantidad')::numeric), 0)::bigint from jsonb_array_elements(wms._lineas_de_guia(s.id)) l),
         (select count(*) from jsonb_array_elements(wms._lineas_de_guia(s.id)))
    from guia gu join wms.salidas s on s.id = gu.salida_id
    left join lateral (select pd.pedido_id, pd.numero, pd.cliente_nombre, pd.cliente_ruc from wms.pedidos_despacho pd where pd.salida_id = s.id order by pd.vigente desc, pd.version desc limit 1) p on true
   where s.estado <> 'CANCELADA' and s.motivo = 'VENTA'
     and not exists (select 1 from wms.comprobantes c where c.salida_id = s.id and c.tipo = 'FACTURA' and c.estado <> 'DESCARTADO')
   order by gu.fecha desc, s.numero desc;
end $$;

-- Lo que la factura toma de la orden: la guía (o pre-guía), el pedido y lo despachado por lote.
create or replace function wms.contexto_factura(p_salida uuid) returns jsonb
language plpgsql stable security definer set search_path = wms, pg_temp as $$
declare s wms.salidas; v_ped record; v_guia text; v_pre boolean := false; v_par jsonb;
begin
  perform wms._exigir_accion('facturar', 'No tienes permiso para facturar');
  select * into s from wms.salidas where id = p_salida;
  if not found then raise exception 'No encontramos esa orden' using errcode = 'P0001'; end if;
  select g.numero into v_guia from wms.guias_remision g where g.salida_id = p_salida and g.estado = 'VIGENTE';
  if v_guia is null then
    select n.serie || '-' || n.numero into v_guia from wms.guia_numeros n where n.salida_id = p_salida and n.pre_guia and n.estado = 'RESERVADO' and not n.archivado;
    v_pre := v_guia is not null;
  end if;
  select pd.pedido_id, pd.numero into v_ped from wms.pedidos_despacho pd where pd.salida_id = p_salida order by pd.vigente desc, pd.version desc limit 1;
  select coalesce(jsonb_object_agg(clave, valor), '{}'::jsonb) into v_par from wms.parametros where clave in ('factura_serie', 'nota_credito_serie', 'factura_observaciones', 'factura_valor_referencial_bonificacion');
  return jsonb_build_object('salida', jsonb_build_object('id', s.id, 'numero', s.numero, 'estado', s.estado, 'motivo', s.motivo),
    'pedido_id', v_ped.pedido_id, 'pedido_numero', coalesce(v_ped.numero, s.pedido_numero), 'guia', v_guia, 'es_pre_guia', v_pre,
    'lineas', wms._lineas_de_guia(p_salida), 'parametros', v_par);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Escritura
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function wms._validar_comprobante(p jsonb) returns void language plpgsql immutable set search_path = wms, pg_temp as $$
declare l jsonb; v_total numeric := 0;
begin
  if coalesce(btrim(p ->> 'cliente_documento'), '') !~ '^(10|15|17|20)[0-9]{9}$' then raise exception 'La factura necesita el RUC del cliente' using errcode = 'P0001'; end if;
  if nullif(btrim(coalesce(p ->> 'cliente_direccion', '')), '') is null then raise exception 'Falta la dirección fiscal del cliente' using errcode = 'P0001'; end if;
  if jsonb_typeof(p -> 'lineas') <> 'array' or jsonb_array_length(p -> 'lineas') = 0 then raise exception 'El comprobante no tiene ítems' using errcode = 'P0001'; end if;
  for l in select * from jsonb_array_elements(p -> 'lineas') loop
    if coalesce((l ->> 'cantidad')::numeric, 0) <= 0 then raise exception 'Cada ítem necesita una cantidad mayor que cero' using errcode = 'P0001'; end if;
    if coalesce((l ->> 'bonificacion')::boolean, false) = false then v_total := v_total + coalesce((l ->> 'total')::numeric, 0); end if;
  end loop;
  -- los totales de la cabecera son los de las líneas (tolerancia de un céntimo por redondeo)
  if abs(v_total - coalesce((p ->> 'total')::numeric, -1)) > 0.01 then raise exception 'El total no cuadra con los ítems' using errcode = 'P0001'; end if;
end $$;

create or replace function wms.crear_factura(p_salida uuid, p_datos jsonb) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare s wms.salidas; v_id uuid; v_serie text; v_guia text;
begin
  perform wms._exigir_accion('facturar', 'No tienes permiso para facturar');
  select * into s from wms.salidas where id = p_salida for update;
  if not found then raise exception 'No encontramos esa orden' using errcode = 'P0001'; end if;
  if s.estado = 'CANCELADA' then raise exception 'La orden está cancelada: no se factura' using errcode = 'P0001'; end if;
  if s.motivo <> 'VENTA' then raise exception 'Solo se factura una orden de venta' using errcode = 'P0001'; end if;
  v_guia := (wms.contexto_factura(p_salida)) ->> 'guia';
  if v_guia is null then raise exception 'La orden todavía no tiene pre-guía' using errcode = 'P0001'; end if;
  if exists (select 1 from wms.comprobantes where salida_id = p_salida and tipo = 'FACTURA' and estado <> 'DESCARTADO') then
    raise exception 'Esta orden ya tiene su factura' using errcode = 'P0001';
  end if;
  perform wms._validar_comprobante(p_datos);
  select valor into v_serie from wms.parametros where clave = 'factura_serie';
  insert into wms.comprobantes (tipo, serie, salida_id, pedido_id, pedido_numero, guia, cliente_documento, cliente_nombre, cliente_direccion, vendedor_codigo, forma_pago, dias_credito,
    fecha_emision, fecha_vencimiento, observaciones, lineas, total_gravada, total_inafecta, total_gratuita, total_igv, total, creado_por)
  values ('FACTURA', coalesce(v_serie, 'FFF1'), p_salida, p_datos ->> 'pedido_id', p_datos ->> 'pedido_numero', v_guia, btrim(p_datos ->> 'cliente_documento'), btrim(p_datos ->> 'cliente_nombre'),
    btrim(p_datos ->> 'cliente_direccion'), nullif(btrim(coalesce(p_datos ->> 'vendedor_codigo', '')), ''), coalesce(p_datos ->> 'forma_pago', 'CONTADO'), coalesce((p_datos ->> 'dias_credito')::integer, 0),
    coalesce((p_datos ->> 'fecha_emision')::date, (now() at time zone 'America/Lima')::date), coalesce((p_datos ->> 'fecha_vencimiento')::date, (now() at time zone 'America/Lima')::date),
    coalesce(p_datos ->> 'observaciones', ''), p_datos -> 'lineas',
    coalesce((p_datos ->> 'total_gravada')::numeric, 0), coalesce((p_datos ->> 'total_inafecta')::numeric, 0), coalesce((p_datos ->> 'total_gratuita')::numeric, 0),
    coalesce((p_datos ->> 'total_igv')::numeric, 0), (p_datos ->> 'total')::numeric, auth.uid())
  returning id into v_id;
  perform wms.registrar_audit('factura_creada', 'comprobantes', v_id::text, null, jsonb_build_object('salida', s.numero, 'guia', v_guia, 'total', p_datos ->> 'total'));
  return v_id;
end $$;

-- La nota de crédito de una factura emitida. No devuelve más de lo facturado por ítem (sumando las notas no descartadas).
create or replace function wms.crear_nota_credito(p_factura uuid, p_motivo text, p_sustento text, p_datos jsonb) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare f wms.comprobantes; v_id uuid; v_serie text; l jsonb; v_fact numeric; v_prev numeric;
begin
  perform wms._exigir_accion('facturar', 'No tienes permiso para emitir notas de crédito');
  select * into f from wms.comprobantes where id = p_factura for update;
  if not found or f.tipo <> 'FACTURA' then raise exception 'No encontramos esa factura' using errcode = 'P0001'; end if;
  if f.estado <> 'EMITIDO' then raise exception 'La nota de crédito sale de una factura emitida' using errcode = 'P0001'; end if;
  if p_motivo is null or p_motivo not in ('01', '06', '07') then raise exception 'Elige el motivo de la nota de crédito' using errcode = 'P0001'; end if;
  if nullif(btrim(coalesce(p_sustento, '')), '') is null then raise exception 'Escribe el sustento de la nota de crédito' using errcode = 'P0001'; end if;
  if p_motivo in ('01', '06') and exists (select 1 from wms.comprobantes where referencia_id = p_factura and estado <> 'DESCARTADO') then
    raise exception 'Esta factura ya tiene notas de crédito: usa «Devolución por ítem» por lo que queda' using errcode = 'P0001';
  end if;
  perform wms._validar_comprobante(p_datos);
  for l in select * from jsonb_array_elements(p_datos -> 'lineas') loop
    select coalesce(sum((x ->> 'cantidad')::numeric), 0) into v_fact from jsonb_array_elements(f.lineas) x where (x ->> 'item')::integer = (l ->> 'item')::integer;
    if v_fact = 0 then raise exception 'El ítem % no está en la factura', l ->> 'item' using errcode = 'P0001'; end if;
    select coalesce(sum((x ->> 'cantidad')::numeric), 0) into v_prev
      from wms.comprobantes c, jsonb_array_elements(c.lineas) x
     where c.referencia_id = p_factura and c.estado <> 'DESCARTADO' and (x ->> 'item')::integer = (l ->> 'item')::integer;
    if v_prev + (l ->> 'cantidad')::numeric > v_fact then
      raise exception 'Ítem %: quedan % por devolver', l ->> 'item', v_fact - v_prev using errcode = 'P0001';
    end if;
  end loop;
  select valor into v_serie from wms.parametros where clave = 'nota_credito_serie';
  insert into wms.comprobantes (tipo, serie, pedido_id, pedido_numero, guia, cliente_documento, cliente_nombre, cliente_direccion, vendedor_codigo, forma_pago, dias_credito,
    fecha_emision, fecha_vencimiento, observaciones, lineas, total_gravada, total_inafecta, total_gratuita, total_igv, total, referencia_id, motivo, sustento, creado_por)
  values ('NOTA_CREDITO', coalesce(v_serie, 'FC01'), f.pedido_id, f.pedido_numero, f.guia, f.cliente_documento, f.cliente_nombre, f.cliente_direccion, f.vendedor_codigo, 'CONTADO', 0,
    (now() at time zone 'America/Lima')::date, (now() at time zone 'America/Lima')::date, f.observaciones, p_datos -> 'lineas',
    coalesce((p_datos ->> 'total_gravada')::numeric, 0), coalesce((p_datos ->> 'total_inafecta')::numeric, 0), coalesce((p_datos ->> 'total_gratuita')::numeric, 0),
    coalesce((p_datos ->> 'total_igv')::numeric, 0), (p_datos ->> 'total')::numeric, p_factura, p_motivo, btrim(p_sustento), auth.uid())
  returning id into v_id;
  perform wms.registrar_audit('nota_credito_creada', 'comprobantes', v_id::text, null, jsonb_build_object('factura', f.serie || '-' || f.numero, 'motivo', p_motivo, 'total', p_datos ->> 'total'), p_sustento);
  return v_id;
end $$;

-- El número de la serie, con candado. Idempotente: un comprobante ENVIANDO conserva su número (reintento tras una red caída).
create or replace function wms.reservar_numero_comprobante(p_id uuid, p_entorno text) returns jsonb
language plpgsql security definer set search_path = wms, pg_temp as $$
declare c wms.comprobantes; v_num integer;
begin
  perform wms._exigir_accion('facturar', 'No tienes permiso para emitir comprobantes');
  if p_entorno is null or p_entorno not in ('SIMULADOR', 'PRUEBA', 'PRODUCCION') then raise exception 'Falta el entorno de Nubefact' using errcode = 'P0001'; end if;
  if p_entorno = 'PRODUCCION' and coalesce((select valor from wms.parametros where clave = 'modo_piloto'), 'si') = 'si' then
    raise exception 'Estamos en el piloto: las facturas solo se emiten en la cuenta DEMO de Nubefact' using errcode = 'P0001';
  end if;
  select * into c from wms.comprobantes where id = p_id for update;
  if not found then raise exception 'No encontramos ese comprobante' using errcode = 'P0001'; end if;
  if c.estado = 'ENVIANDO' then return jsonb_build_object('serie', c.serie, 'numero', c.numero, 'reintento', true); end if;
  if c.estado <> 'BORRADOR' then raise exception 'Este comprobante ya no se puede emitir' using errcode = 'P0001'; end if;
  if c.tipo = 'NOTA_CREDITO' and not exists (select 1 from wms.comprobantes f where f.id = c.referencia_id and f.estado = 'EMITIDO') then
    raise exception 'La factura de esta nota de crédito no está emitida' using errcode = 'P0001';
  end if;
  insert into wms.comprobante_correlativos (serie) values (c.serie) on conflict (serie) do nothing;
  update wms.comprobante_correlativos set ultimo = ultimo + 1 where serie = c.serie returning ultimo into v_num;
  update wms.comprobantes set estado = 'ENVIANDO', numero = v_num, entorno = p_entorno, error = null where id = p_id;
  return jsonb_build_object('serie', c.serie, 'numero', v_num, 'reintento', false);
end $$;

-- Nubefact lo aceptó: queda EMITIDO (con sus enlaces).
create or replace function wms.registrar_emision_comprobante(p_id uuid, p_resultado jsonb) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare c wms.comprobantes;
begin
  perform wms._exigir_accion('facturar', 'No tienes permiso para emitir comprobantes');
  select * into c from wms.comprobantes where id = p_id for update;
  if not found then raise exception 'No encontramos ese comprobante' using errcode = 'P0001'; end if;
  if c.estado = 'EMITIDO' then
    update wms.comprobantes set enlace_pdf = coalesce(p_resultado ->> 'enlace_pdf', enlace_pdf), enlace_xml = coalesce(p_resultado ->> 'enlace_xml', enlace_xml),
      enlace_cdr = coalesce(p_resultado ->> 'enlace_cdr', enlace_cdr), aceptada_sunat = coalesce((p_resultado ->> 'aceptada_sunat')::boolean, aceptada_sunat) where id = p_id;
    return;
  end if;
  if c.estado <> 'ENVIANDO' then raise exception 'Este comprobante no estaba en envío' using errcode = 'P0001'; end if;
  update wms.comprobantes set estado = 'EMITIDO', emitido_por = auth.uid(), emitido_en = now(), error = null,
    enlace_pdf = p_resultado ->> 'enlace_pdf', enlace_xml = p_resultado ->> 'enlace_xml', enlace_cdr = p_resultado ->> 'enlace_cdr', hash = p_resultado ->> 'hash',
    aceptada_sunat = coalesce((p_resultado ->> 'aceptada_sunat')::boolean, false)
   where id = p_id;
  perform wms.registrar_audit(case when c.tipo = 'FACTURA' then 'factura_emitida' else 'nota_credito_emitida' end, 'comprobantes', p_id::text, null,
    jsonb_build_object('numero', c.serie || '-' || c.numero, 'entorno', c.entorno, 'total', c.total));
end $$;

-- Nubefact lo rechazó (no existe ante SUNAT): vuelve a BORRADOR con el error. Si era el último número de la serie, se devuelve (sin huecos).
create or replace function wms.devolver_numero_comprobante(p_id uuid, p_error text) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare c wms.comprobantes;
begin
  perform wms._exigir_accion('facturar', 'No tienes permiso para emitir comprobantes');
  select * into c from wms.comprobantes where id = p_id for update;
  if not found then raise exception 'No encontramos ese comprobante' using errcode = 'P0001'; end if;
  if c.estado <> 'ENVIANDO' then return; end if;
  perform 1 from wms.comprobante_correlativos where serie = c.serie for update;
  update wms.comprobantes set estado = 'BORRADOR', numero = null, entorno = null, error = left(coalesce(p_error, 'Nubefact lo rechazó'), 500) where id = p_id;
  update wms.comprobante_correlativos set ultimo = ultimo - 1 where serie = c.serie and ultimo = c.numero;
  perform wms.registrar_audit('comprobante_rechazado', 'comprobantes', p_id::text, null, jsonb_build_object('numero', c.serie || '-' || c.numero), p_error);
end $$;

create or replace function wms.descartar_comprobante(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare c wms.comprobantes;
begin
  perform wms._exigir_accion('facturar', 'No tienes permiso para descartar comprobantes');
  if nullif(btrim(coalesce(p_motivo, '')), '') is null then raise exception 'Escribe por qué se descarta' using errcode = 'P0001'; end if;
  select * into c from wms.comprobantes where id = p_id for update;
  if not found then raise exception 'No encontramos ese comprobante' using errcode = 'P0001'; end if;
  if c.estado <> 'BORRADOR' then raise exception 'Solo se descarta un borrador' using errcode = 'P0001'; end if;
  update wms.comprobantes set estado = 'DESCARTADO', descartado_por = auth.uid(), descartado_en = now(), motivo_descarte = btrim(p_motivo) where id = p_id;
  perform wms.registrar_audit('comprobante_descartado', 'comprobantes', p_id::text, null, null, p_motivo);
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Grants (default-deny)
-- ─────────────────────────────────────────────────────────────────────────────
revoke execute on all functions in schema wms from public;
grant execute on function wms.ordenes_por_facturar(), wms.contexto_factura(uuid), wms.crear_factura(uuid, jsonb), wms.crear_nota_credito(uuid, text, text, jsonb),
  wms.reservar_numero_comprobante(uuid, text), wms.registrar_emision_comprobante(uuid, jsonb), wms.devolver_numero_comprobante(uuid, text), wms.descartar_comprobante(uuid, text)
  to authenticated;
