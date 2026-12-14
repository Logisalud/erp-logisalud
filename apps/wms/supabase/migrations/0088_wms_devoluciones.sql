-- 0088 · WMS · Devoluciones DEV-01, fase A (decisión de Sebas del 11-dic-2026; dominio en apps/wms/domain/devoluciones.ts)
--
-- El caso de devolución DEV-AAAA-NNNNN (correlativo por año) nace de un rechazo en la entrega o de un recojo posterior. Al crearlo, la base corre la MISMA matriz
-- que `evaluarMatriz` del dominio: aprueba sola (motivo que lo permite, guía identificada, cantidad ≤ despachada, Error de despacho y Deteriorado solo en el
-- rechazo en la entrega, Próximo vencimiento con 90 días o más) o lo manda a excepción. Más de 72 h desde la entrega: «Fuera de 72 h» y excepción; nunca
-- rechaza sola. Lo despachado lo toma la base de la guía de la orden (no lo escribe la pantalla).
--   · Natalia (aprobador_devoluciones) o un gestor aprueban o rechazan la excepción (rechazo con motivo).
--   · En el Área de Devoluciones se cuenta por línea; verifica OTRA persona (no quien contó). Al verificarse, aviso a Facturación en la bandeja interna.
--   · Arlette (registrar_nota_devolucion) registra la nota de crédito; con la fecha de envío cierra lo comercial.
--   · La tarea «Dar de baja la guía» se crea SOLO en el rechazo total (el cliente no se quedó con nada) y la cierra un gestor con la fecha.
--   · Avisos en la bandeja interna (wms.devolucion_avisos); nada de correo ni WhatsApp.
-- Roles: gestor_devoluciones (Marycielo, Roberto, Arlette) y aprobador_devoluciones (Natalia), mismo patrón que la 0085 con `facturacion`.
-- Fuera de esta fase (fase B): PDF LS-POE.57.01, enlace de provincia, hitos de Green, canje, reporte en Indicadores.
-- Aditiva y re-ejecutable. Se aplica a mano (nunca al mergear). Requiere 0085.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Roles, permisos y parámetros
-- ─────────────────────────────────────────────────────────────────────────────
select wms._ampliar_check_in('wms.usuario_roles', 'usuario_roles_rol_check', 'rol', array['gestor_devoluciones', 'aprobador_devoluciones']);
select wms._ampliar_check_in('wms.permisos_rol', 'permisos_rol_accion_check', 'accion', array['gestionar_devoluciones', 'aprobar_devoluciones', 'registrar_nota_devolucion']);
insert into wms.permisos_rol (rol, accion) values
  ('gestor_devoluciones', 'ver'), ('gestor_devoluciones', 'gestionar_devoluciones'),
  ('aprobador_devoluciones', 'ver'), ('aprobador_devoluciones', 'aprobar_devoluciones'),
  ('facturacion', 'registrar_nota_devolucion'),
  ('admin_wms', 'gestionar_devoluciones'), ('admin_wms', 'aprobar_devoluciones'), ('admin_wms', 'registrar_nota_devolucion')
on conflict (rol, accion) do nothing;
-- Los dos roles nuevos son personal (leen las órdenes y las guías para armar el caso)
select wms._parchar_funcion('es_usuario', $v$'autoriza_salidas_sin_venta', 'facturacion'])$v$, $v$'autoriza_salidas_sin_venta', 'facturacion', 'gestor_devoluciones', 'aprobador_devoluciones'])$v$);

insert into wms.parametros (clave, valor, nota) values
  ('devolucion_dias_minimos_vencimiento', '90', 'Próximo vencimiento: se aprueba solo con al menos estos días al vencimiento (0088)'),
  ('devolucion_horas_plazo', '72', 'Recojo posterior: más horas que estas desde la entrega va a excepción «Fuera de 72 h» (0088)'),
  ('devolucion_dias_alerta_nc', '2', 'Nota de crédito demorada: días hábiles desde el conteo verificado (0088)'),
  ('devolucion_correo', 'devoluciones@logisalud.com', 'Correo de devoluciones que se muestra al cliente (0088)')
on conflict (clave) do nothing;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Tablas
-- ─────────────────────────────────────────────────────────────────────────────
-- Lista cerrada editable de motivos (la de fábrica es MOTIVOS_DE_FABRICA del dominio)
create table if not exists wms.devolucion_motivos (
  codigo text primary key check (codigo ~ '^[A-Z_]+$'),
  nombre text not null,
  codigo_formato integer not null check (codigo_formato between 1 and 6),
  requiere_texto boolean not null default false,
  permite_automatica boolean not null default false,
  solo_rechazo_entrega boolean not null default false,
  activo boolean not null default true,
  orden integer not null default 0
);
alter table wms.devolucion_motivos enable row level security;
insert into wms.devolucion_motivos (codigo, nombre, codigo_formato, requiere_texto, permite_automatica, solo_rechazo_entrega, orden) values
  ('ERROR_DESPACHO', 'Error de despacho', 1, false, true, true, 1),
  ('PROXIMO_VENCIMIENTO', 'Próximo vencimiento', 2, false, true, false, 2),
  ('DETERIORADO', 'Producto deteriorado', 3, false, true, true, 3),
  ('DEFECTO_CALIDAD', 'Defectos de calidad', 4, false, true, false, 4),
  ('ERROR_PEDIDO', 'Error de pedido', 5, false, true, false, 5),
  ('VENCIDO', 'Vencido', 6, false, false, false, 6),
  ('OTROS', 'Otros', 6, true, false, false, 7)
on conflict (codigo) do nothing;

create table if not exists wms.devolucion_correlativos (
  anio integer primary key check (anio between 2020 and 2100),
  ultimo integer not null default 0 check (ultimo >= 0)
);
alter table wms.devolucion_correlativos enable row level security;

create table if not exists wms.devolucion_casos (
  id uuid primary key default gen_random_uuid(),
  numero text not null unique check (numero ~ '^DEV-[0-9]{4}-[0-9]{5}$'),
  origen text not null check (origen in ('RECHAZO_ENTREGA', 'RECOJO_POSTERIOR')),
  estado text not null check (estado in ('ESPERANDO_CLIENTE', 'POR_APROBAR', 'APROBADO', 'RECHAZADO', 'CONTADO', 'VERIFICADO', 'CERRADO')),
  ambito text not null check (ambito in ('LIMA', 'PROVINCIA')),
  resolucion text not null check (resolucion in ('NOTA_CREDITO', 'CANJE')),
  cliente_ruc text not null check (cliente_ruc ~ '^(10|15|17|20)[0-9]{9}$'),
  cliente_nombre text not null check (btrim(cliente_nombre) <> ''),
  cliente_direccion text,
  vendedor text,
  salida_id uuid references wms.salidas(id),
  salida_numero text,
  pedido_numero text,
  guia text,
  factura jsonb,
  contacto jsonb,
  recojo jsonb,
  entregado_en timestamptz,
  observaciones text,
  evaluacion jsonb not null,
  fuera_72h boolean not null default false,
  decision_resultado text check (decision_resultado in ('AUTOMATICA', 'EXCEPCION_APROBADA', 'RECHAZADA')),
  decision_por uuid,
  decision_en timestamptz,
  decision_motivo text,
  conteo_por uuid,
  conteo_en timestamptz,
  verificado_por uuid,
  verificado_en timestamptz,
  nota_numero text check (nota_numero is null or nota_numero ~ '^[A-Z0-9]{4}-[0-9]{1,8}$'),
  nota_fecha date,
  nota_enviada_en timestamptz,
  cierre_comercial_tipo text check (cierre_comercial_tipo in ('NOTA', 'EXCEPCIONAL', 'CANJE')),
  cierre_comercial_en timestamptz,
  creado_por uuid not null,
  creado_en timestamptz not null default now(),
  -- segunda persona: quien verifica no es quien contó
  check (verificado_por is null or (conteo_por is not null and verificado_por <> conteo_por)),
  check (estado <> 'RECHAZADO' or (decision_resultado = 'RECHAZADA' and nullif(btrim(coalesce(decision_motivo, '')), '') is not null)),
  check ((nota_numero is null) = (nota_fecha is null))
);
alter table wms.devolucion_casos enable row level security;
create index if not exists devolucion_casos_salida_idx on wms.devolucion_casos (salida_id) where salida_id is not null;

create table if not exists wms.devolucion_lineas (
  id uuid primary key default gen_random_uuid(),
  caso_id uuid not null references wms.devolucion_casos(id),
  orden integer not null default 0,
  producto_id uuid,
  producto_codigo text not null,
  producto text not null,
  lote text not null check (btrim(lote) <> ''),
  vence date,
  despachada integer check (despachada is null or despachada >= 0),
  aceptada integer check (aceptada is null or aceptada >= 0),
  a_devolver integer not null check (a_devolver >= 0),
  recibida integer check (recibida is null or recibida >= 0),
  estado_exterior text check (estado_exterior in ('BUEN_ESTADO', 'EMPAQUE_DANADO', 'PRODUCTO_DANADO')),
  guia text,
  factura text,
  motivo text not null references wms.devolucion_motivos(codigo),
  motivo_texto text
);
alter table wms.devolucion_lineas enable row level security;
create index if not exists devolucion_lineas_caso_idx on wms.devolucion_lineas (caso_id);

create table if not exists wms.devolucion_eventos (
  id uuid primary key default gen_random_uuid(),
  caso_id uuid not null references wms.devolucion_casos(id),
  tipo text not null,
  en timestamptz not null default now(),
  por uuid,
  detalle text
);
alter table wms.devolucion_eventos enable row level security;
create index if not exists devolucion_eventos_caso_idx on wms.devolucion_eventos (caso_id, en);

create table if not exists wms.devolucion_tareas (
  id uuid primary key default gen_random_uuid(),
  caso_id uuid not null references wms.devolucion_casos(id),
  tipo text not null check (tipo in ('BAJA_GUIA')),
  creada_en timestamptz not null default now(),
  cerrada_en timestamptz,
  cerrada_por uuid,
  fecha_baja date,
  check ((cerrada_en is null) = (fecha_baja is null)),
  unique (caso_id, tipo)
);
alter table wms.devolucion_tareas enable row level security;

-- Bandeja interna de avisos (nada sale por correo ni WhatsApp: «Copiar mensaje» lo hace la persona)
create table if not exists wms.devolucion_avisos (
  id uuid primary key default gen_random_uuid(),
  caso_id uuid not null references wms.devolucion_casos(id),
  tipo text not null check (tipo in ('CASO_NUEVO', 'POR_APROBAR', 'APROBADO', 'EXCEPCION_EN_RUTA', 'CONTEO_VERIFICADO', 'NOTA_DEMORADA', 'CLIENTE_ENVIO')),
  destino text not null check (destino in ('gestor_devoluciones', 'aprobador_devoluciones', 'facturacion')),
  mensaje text not null,
  creado_en timestamptz not null default now(),
  leido_en timestamptz,
  leido_por uuid
);
alter table wms.devolucion_avisos enable row level security;
create index if not exists devolucion_avisos_destino_idx on wms.devolucion_avisos (destino, creado_en) where leido_en is null;

-- Lectura: el personal del WMS (mismo criterio que wms.comprobantes). Escritura: solo por las funciones.
do $$
declare t text;
begin
  foreach t in array array['devolucion_motivos', 'devolucion_correlativos', 'devolucion_casos', 'devolucion_lineas', 'devolucion_eventos', 'devolucion_tareas', 'devolucion_avisos'] loop
    if exists (select 1 from pg_policies where schemaname = 'wms' and tablename = t and policyname = 'lectura') then execute format('drop policy lectura on wms.%I', t); end if;
    execute format('create policy lectura on wms.%I for select to authenticated using (wms.es_usuario())', t);
    execute format('revoke all on wms.%I from anon, authenticated', t);
    execute format('grant select on wms.%I to authenticated', t);
  end loop;
end $$;

-- Nada se borra; el historial no se cambia.
create or replace function wms._devolucion_sin_borrar() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'En devoluciones nada se borra' using errcode = 'P0001'; end if;
  if tg_table_name = 'devolucion_eventos' then raise exception 'El historial del caso no se cambia' using errcode = 'P0001'; end if;
  return new;
end $$;
do $$
declare t text; v_tg text;
begin
  foreach t in array array['devolucion_casos', 'devolucion_lineas', 'devolucion_eventos', 'devolucion_tareas'] loop
    v_tg := t || '_sin_borrar';
    if exists (select 1 from pg_trigger where tgname = v_tg and tgrelid = ('wms.' || t)::regclass) then execute format('drop trigger %I on wms.%I', v_tg, t); end if;
    if t = 'devolucion_eventos' then
      execute format('create trigger %I before update or delete on wms.%I for each row execute function wms._devolucion_sin_borrar()', v_tg, t);
    else
      execute format('create trigger %I before delete on wms.%I for each row execute function wms._devolucion_sin_borrar()', v_tg, t);
    end if;
  end loop;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Ayudantes internos (no se conceden)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function wms._parametro_devolucion(p_clave text, p_defecto numeric) returns numeric
language sql stable security definer set search_path = wms, pg_temp as $$
  select coalesce((select nullif(btrim(valor), '')::numeric from wms.parametros where clave = p_clave), p_defecto)
$$;

create or replace function wms._evento_devolucion(p_caso uuid, p_tipo text, p_detalle text default null) returns void
language sql security definer set search_path = wms, pg_temp as $$
  insert into wms.devolucion_eventos (caso_id, tipo, por, detalle) values (p_caso, p_tipo, auth.uid(), p_detalle)
$$;

create or replace function wms._avisar_devolucion(p_caso uuid, p_tipo text, p_destino text, p_mensaje text) returns void
language sql security definer set search_path = wms, pg_temp as $$
  insert into wms.devolucion_avisos (caso_id, tipo, destino, mensaje) values (p_caso, p_tipo, p_destino, p_mensaje)
$$;

-- La matriz de aprobación: la MISMA que `evaluarMatriz` (domain/devoluciones.ts), regla por regla y con el mismo texto.
-- p_lineas: [{producto, lote, vence, despachada, a_devolver, motivo}]. Devuelve {resultado, reglas, fuera72h, parametros}.
create or replace function wms._evaluar_matriz_devolucion(p_origen text, p_resolucion text, p_guia text, p_lineas jsonb, p_entregado timestamptz, p_ahora timestamptz)
returns jsonb language plpgsql stable security definer set search_path = wms, pg_temp as $$
declare
  v_reglas jsonb := '[]'::jsonb; l jsonb; m wms.devolucion_motivos; v_nombre text; v_tope integer; v_dev integer; v_dias integer; v_horas numeric := 0; v_fuera boolean;
  v_min integer := wms._parametro_devolucion('devolucion_dias_minimos_vencimiento', 90)::integer;
  v_plazo integer := wms._parametro_devolucion('devolucion_horas_plazo', 72)::integer;
  v_guia text := nullif(btrim(coalesce(p_guia, '')), '');
  v_hoy date := (p_ahora at time zone 'UTC')::date;
begin
  v_reglas := v_reglas || jsonb_build_object('regla', 'RESOLUCION', 'cumple', p_resolucion <> 'CANJE',
    'detalle', case when p_resolucion = 'CANJE' then 'El canje siempre es excepción.' else 'Resolución: nota de crédito.' end);
  v_reglas := v_reglas || jsonb_build_object('regla', 'GUIA_ORIGEN', 'cumple', v_guia is not null,
    'detalle', case when v_guia is not null then format('Guía de origen %s.', p_guia) else 'Sin guía de origen identificada.' end);
  for l in select * from jsonb_array_elements(p_lineas) loop
    v_dev := coalesce((l ->> 'a_devolver')::integer, 0);
    continue when v_dev <= 0;
    select * into m from wms.devolucion_motivos where codigo = l ->> 'motivo';
    v_nombre := format('%s (lote %s)', l ->> 'producto', l ->> 'lote');
    v_reglas := v_reglas || jsonb_build_object('regla', 'MOTIVO', 'cumple', coalesce(m.permite_automatica, false),
      'detalle', format('%s: %s%s.', v_nombre, coalesce(m.nombre, 'motivo desconocido'), case when coalesce(m.permite_automatica, false) then '' else ', siempre es excepción' end));
    v_tope := (l ->> 'despachada')::integer;
    v_reglas := v_reglas || jsonb_build_object('regla', 'CANTIDAD', 'cumple', v_tope is not null and v_dev <= v_tope,
      'detalle', case when v_tope is null then format('%s: no se sabe cuánto se despachó.', v_nombre) else format('%s: devuelve %s de %s despachadas.', v_nombre, v_dev, v_tope) end);
    if coalesce(m.solo_rechazo_entrega, false) then
      v_reglas := v_reglas || jsonb_build_object('regla', 'SOLO_RECHAZO_ENTREGA', 'cumple', p_origen = 'RECHAZO_ENTREGA',
        'detalle', format('%s: %s se aprueba solo en el rechazo en la entrega.', v_nombre, m.nombre));
    end if;
    if m.codigo = 'PROXIMO_VENCIMIENTO' then
      v_dias := case when nullif(l ->> 'vence', '') is null then null else ((l ->> 'vence')::date - v_hoy) end;
      v_reglas := v_reglas || jsonb_build_object('regla', 'DIAS_VENCIMIENTO', 'cumple', v_dias is not null and v_dias >= v_min,
        'detalle', case when v_dias is null then format('%s: sin fecha de vencimiento.', v_nombre) else format('%s: faltan %s días al vencimiento (mínimo %s).', v_nombre, v_dias, v_min) end);
    end if;
  end loop;
  if p_entregado is not null then v_horas := extract(epoch from (p_ahora - p_entregado)) / 3600; end if;
  v_fuera := p_origen = 'RECOJO_POSTERIOR' and p_entregado is not null and v_horas > v_plazo;
  v_reglas := v_reglas || jsonb_build_object('regla', 'PLAZO', 'cumple', not v_fuera,
    'detalle', case when v_fuera then format('Fuera de %s h: pasaron %s h desde la entrega.', v_plazo, floor(v_horas)::integer) else format('Dentro de %s h.', v_plazo) end);
  return jsonb_build_object(
    'resultado', case when not exists (select 1 from jsonb_array_elements(v_reglas) r where not (r ->> 'cumple')::boolean) then 'AUTOMATICA' else 'EXCEPCION' end,
    'reglas', v_reglas, 'fuera72h', v_fuera, 'parametros', jsonb_build_object('diasMinimosVencimiento', v_min, 'horasPlazo', v_plazo));
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Lectura: la orden de origen (por guía, pedido u orden), con lo despachado por lote
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function wms.orden_para_devolucion(p_texto text) returns jsonb
language plpgsql stable security definer set search_path = wms, pg_temp as $$
declare v_q text := upper(btrim(coalesce(p_texto, ''))); v_out jsonb := '[]'::jsonb; r record;
begin
  perform wms._exigir_accion('gestionar_devoluciones', 'No tienes permiso para gestionar devoluciones');
  if length(v_q) < 3 then return v_out; end if;
  for r in
    with guias as (
      select g.salida_id, g.numero from wms.guias_remision g where g.estado = 'VIGENTE'
      union all
      select n.salida_id, n.serie || '-' || n.numero from wms.guia_numeros n
       where n.pre_guia and n.estado in ('RESERVADO', 'USADO') and not n.archivado and n.salida_id is not null
         and not exists (select 1 from wms.guias_remision g where g.salida_id = n.salida_id and g.estado = 'VIGENTE')
    )
    select s.id, s.numero, gu.numero as guia, coalesce(p.numero, s.pedido_numero) as pedido, coalesce(p.cliente_nombre, s.cliente_manual ->> 'razon_social', '') as cliente,
           coalesce(p.cliente_ruc, s.cliente_manual ->> 'ruc') as ruc, wms._entrega_de_salida(s.id) as entrega
      from wms.salidas s
      join guias gu on gu.salida_id = s.id
      left join lateral (select pd.numero, pd.cliente_nombre, pd.cliente_ruc from wms.pedidos_despacho pd where pd.salida_id = s.id order by pd.vigente desc, pd.version desc limit 1) p on true
     where s.estado <> 'CANCELADA'
       and (upper(s.numero) like '%' || v_q || '%' or upper(gu.numero) like '%' || v_q || '%' or upper(coalesce(p.numero, s.pedido_numero, '')) like '%' || v_q || '%')
     order by s.numero desc
     limit 10
  loop
    v_out := v_out || jsonb_build_object('salida_id', r.id, 'salida_numero', r.numero, 'guia', r.guia, 'pedido_numero', r.pedido, 'cliente', r.cliente, 'ruc', r.ruc,
      'entrega', r.entrega, 'lineas', wms._lineas_de_guia(r.id));
  end loop;
  return v_out;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Escritura
-- ─────────────────────────────────────────────────────────────────────────────
-- Crea el caso, corre la matriz y deja la tarea de baja de guía si es rechazo total. Devuelve {id, numero, resultado, fuera72h}.
create or replace function wms.crear_caso_devolucion(p jsonb) returns jsonb
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  v_origen text := p ->> 'origen'; v_ambito text := coalesce(p ->> 'ambito', 'LIMA'); v_res text := coalesce(p ->> 'resolucion', 'NOTA_CREDITO');
  v_ruc text := btrim(coalesce(p #>> '{cliente,ruc}', '')); v_nombre text := btrim(coalesce(p #>> '{cliente,nombre}', ''));
  v_salida wms.salidas; v_guia text := nullif(btrim(coalesce(p ->> 'guia', '')), ''); v_pedido text := nullif(btrim(coalesce(p ->> 'pedido_numero', '')), '');
  v_guia_lineas jsonb := '[]'::jsonb; v_lineas jsonb := '[]'::jsonb; l jsonb; m wms.devolucion_motivos; v_desp integer; v_dev integer; v_n text;
  v_entregado timestamptz := nullif(p ->> 'entregado_en', '')::timestamptz; v_eval jsonb; v_anio integer; v_num integer; v_id uuid; v_numero text; v_estado text;
  v_total boolean; v_orden integer := 0;
begin
  perform wms._exigir_accion('gestionar_devoluciones', 'No tienes permiso para abrir casos de devolución');
  if v_origen is null or v_origen not in ('RECHAZO_ENTREGA', 'RECOJO_POSTERIOR') then raise exception 'Elige si es un rechazo en la entrega o un recojo posterior' using errcode = 'P0001'; end if;
  if v_ambito not in ('LIMA', 'PROVINCIA') then raise exception 'Elige Lima o provincia' using errcode = 'P0001'; end if;
  if v_res not in ('NOTA_CREDITO', 'CANJE') then raise exception 'Elige nota de crédito o canje' using errcode = 'P0001'; end if;
  if v_ruc !~ '^(10|15|17|20)[0-9]{9}$' then raise exception 'Escribe el RUC del cliente (11 dígitos).' using errcode = 'P0001'; end if;
  if v_nombre = '' then raise exception 'Falta la razón social del cliente.' using errcode = 'P0001'; end if;
  if jsonb_typeof(p -> 'lineas') is distinct from 'array' or not exists (select 1 from jsonb_array_elements(p -> 'lineas') x where coalesce((x ->> 'a_devolver')::numeric, 0) > 0) then
    raise exception 'Indica cuánto se devuelve de al menos un producto.' using errcode = 'P0001';
  end if;

  -- La orden de origen: la guía y lo despachado los pone la base
  if nullif(p ->> 'salida_id', '') is not null then
    select * into v_salida from wms.salidas where id = (p ->> 'salida_id')::uuid;
    if not found then raise exception 'No encontramos esa orden' using errcode = 'P0001'; end if;
    select g.numero into v_guia from wms.guias_remision g where g.salida_id = v_salida.id and g.estado = 'VIGENTE';
    if v_guia is null then
      select n.serie || '-' || n.numero into v_guia from wms.guia_numeros n
       where n.salida_id = v_salida.id and n.pre_guia and n.estado in ('RESERVADO', 'USADO') and not n.archivado order by n.estado limit 1;
    end if;
    select coalesce(pd.numero, v_salida.pedido_numero) into v_pedido from wms.pedidos_despacho pd where pd.salida_id = v_salida.id order by pd.vigente desc, pd.version desc limit 1;
    v_pedido := coalesce(v_pedido, v_salida.pedido_numero);
    v_guia_lineas := wms._lineas_de_guia(v_salida.id);
    if v_entregado is null then v_entregado := (wms._entrega_de_salida(v_salida.id))::timestamp at time zone 'America/Lima'; end if;
  elsif v_origen = 'RECHAZO_ENTREGA' then
    raise exception 'El rechazo en la entrega sale de una orden con guía: búscala por guía, pedido u orden.' using errcode = 'P0001';
  end if;

  for l in select * from jsonb_array_elements(p -> 'lineas') loop
    v_orden := v_orden + 1;
    if (l ->> 'a_devolver') !~ '^[0-9]+$' then raise exception '%: la cantidad es un número entero.', coalesce(l ->> 'producto', 'Producto') using errcode = 'P0001'; end if;
    v_dev := (l ->> 'a_devolver')::integer;
    v_n := format('%s (lote %s)', l ->> 'producto', coalesce(nullif(btrim(coalesce(l ->> 'lote', '')), ''), 's/l'));
    if nullif(btrim(coalesce(l ->> 'producto_codigo', '')), '') is null or nullif(btrim(coalesce(l ->> 'producto', '')), '') is null then raise exception 'Falta el producto de una línea' using errcode = 'P0001'; end if;
    if nullif(btrim(coalesce(l ->> 'lote', '')), '') is null then raise exception '%: escribe el lote.', v_n using errcode = 'P0001'; end if;
    select * into m from wms.devolucion_motivos where codigo = l ->> 'motivo' and activo;
    if v_dev > 0 then
      if not found then raise exception '%: elige el motivo.', v_n using errcode = 'P0001'; end if;
      if m.requiere_texto and nullif(btrim(coalesce(l ->> 'motivo_texto', '')), '') is null then raise exception '%: «%» obliga a escribir el motivo.', v_n, m.nombre using errcode = 'P0001'; end if;
    end if;
    -- lo despachado sale de la guía (producto y lote); sin orden, no se sabe
    v_desp := null;
    if v_salida.id is not null then
      select sum((x ->> 'cantidad')::integer) into v_desp from jsonb_array_elements(v_guia_lineas) x
       where x ->> 'producto_codigo' = btrim(l ->> 'producto_codigo') and upper(x ->> 'lote') = upper(btrim(l ->> 'lote'));
    end if;
    if v_origen = 'RECHAZO_ENTREGA' and v_desp is not null and v_dev > v_desp then
      raise exception '%: no se puede rechazar más de lo despachado (%).', v_n, v_desp using errcode = 'P0001';
    end if;
    v_lineas := v_lineas || jsonb_build_object('orden', v_orden, 'producto_id', nullif(l ->> 'producto_id', ''), 'producto_codigo', btrim(l ->> 'producto_codigo'), 'producto', btrim(l ->> 'producto'),
      'lote', btrim(l ->> 'lote'), 'vence', nullif(l ->> 'vence', ''), 'despachada', v_desp,
      'aceptada', case when v_origen = 'RECHAZO_ENTREGA' and v_desp is not null then v_desp - v_dev end,
      'a_devolver', v_dev, 'guia', coalesce(nullif(btrim(coalesce(l ->> 'guia', '')), ''), v_guia), 'factura', nullif(btrim(coalesce(l ->> 'factura', '')), ''),
      'motivo', coalesce(m.codigo, l ->> 'motivo', 'OTROS'), 'motivo_texto', nullif(btrim(coalesce(l ->> 'motivo_texto', '')), ''));
  end loop;

  v_eval := wms._evaluar_matriz_devolucion(v_origen, v_res, v_guia, v_lineas, v_entregado, now());
  v_estado := case when v_eval ->> 'resultado' = 'AUTOMATICA' then 'APROBADO' else 'POR_APROBAR' end;

  -- DEV-AAAA-NNNNN con candado (se reinicia cada año)
  v_anio := extract(year from wms._hoy_lima())::integer;
  insert into wms.devolucion_correlativos (anio) values (v_anio) on conflict (anio) do nothing;
  update wms.devolucion_correlativos set ultimo = ultimo + 1 where anio = v_anio returning ultimo into v_num;
  v_numero := format('DEV-%s-%s', v_anio, lpad(v_num::text, 5, '0'));

  insert into wms.devolucion_casos (numero, origen, estado, ambito, resolucion, cliente_ruc, cliente_nombre, cliente_direccion, vendedor, salida_id, salida_numero, pedido_numero, guia,
    factura, contacto, recojo, entregado_en, observaciones, evaluacion, fuera_72h, decision_resultado, decision_en, creado_por)
  values (v_numero, v_origen, v_estado, v_ambito, v_res, v_ruc, v_nombre, nullif(btrim(coalesce(p #>> '{cliente,direccion}', '')), ''), nullif(btrim(coalesce(p ->> 'vendedor', '')), ''),
    v_salida.id, v_salida.numero, v_pedido, v_guia, p -> 'factura', p -> 'contacto', p -> 'recojo', v_entregado, nullif(btrim(coalesce(p ->> 'observaciones', '')), ''),
    v_eval, (v_eval ->> 'fuera72h')::boolean, case when v_estado = 'APROBADO' then 'AUTOMATICA' end, case when v_estado = 'APROBADO' then now() end, auth.uid())
  returning id into v_id;

  insert into wms.devolucion_lineas (caso_id, orden, producto_id, producto_codigo, producto, lote, vence, despachada, aceptada, a_devolver, guia, factura, motivo, motivo_texto)
  select v_id, (x ->> 'orden')::integer, (x ->> 'producto_id')::uuid, x ->> 'producto_codigo', x ->> 'producto', x ->> 'lote', (x ->> 'vence')::date, (x ->> 'despachada')::integer,
         (x ->> 'aceptada')::integer, (x ->> 'a_devolver')::integer, x ->> 'guia', x ->> 'factura', x ->> 'motivo', x ->> 'motivo_texto'
    from jsonb_array_elements(v_lineas) x;

  perform wms._evento_devolucion(v_id, 'CREADO', format('%s · %s', case v_origen when 'RECHAZO_ENTREGA' then 'Rechazo en la entrega' else 'Recojo posterior' end, v_nombre));
  if v_estado = 'APROBADO' then
    perform wms._evento_devolucion(v_id, 'APROBADO_AUTOMATICO', 'La matriz lo aprobó sola.');
  else
    perform wms._evento_devolucion(v_id, 'EXCEPCION', case when (v_eval ->> 'fuera72h')::boolean then 'Fuera de 72 h: va a excepción (no se rechaza sola).' else 'La matriz lo mandó a excepción.' end);
    perform wms._avisar_devolucion(v_id, 'POR_APROBAR', 'aprobador_devoluciones',
      format('Devolución %s (%s) espera tu aprobación%s.', v_numero, v_nombre, case when (v_eval ->> 'fuera72h')::boolean then ': Fuera de 72 h' else '' end));
  end if;

  -- Rechazo total en la entrega: el cliente no se quedó con nada de la guía. Solo ahí se da de baja la guía.
  v_total := v_origen = 'RECHAZO_ENTREGA' and jsonb_array_length(v_lineas) > 0
    and not exists (select 1 from jsonb_array_elements(v_lineas) x where coalesce((x ->> 'despachada')::integer, 0) <= 0 or (x ->> 'a_devolver')::integer <> (x ->> 'despachada')::integer)
    and (select coalesce(sum((x ->> 'a_devolver')::integer), 0) from jsonb_array_elements(v_lineas) x) = (select coalesce(sum((x ->> 'cantidad')::integer), 0) from jsonb_array_elements(v_guia_lineas) x);
  if v_total then
    insert into wms.devolucion_tareas (caso_id, tipo) values (v_id, 'BAJA_GUIA') on conflict (caso_id, tipo) do nothing;
    perform wms._evento_devolucion(v_id, 'TAREA_BAJA_GUIA', format('Rechazo total: dar de baja la guía %s.', coalesce(v_guia, '')));
  end if;

  perform wms.registrar_audit('devolucion_creada', 'devolucion_casos', v_id::text, null,
    jsonb_build_object('numero', v_numero, 'origen', v_origen, 'resultado', v_eval ->> 'resultado', 'fuera72h', v_eval -> 'fuera72h', 'rechazo_total', v_total));
  return jsonb_build_object('id', v_id, 'numero', v_numero, 'resultado', v_eval ->> 'resultado', 'fuera72h', (v_eval ->> 'fuera72h')::boolean, 'rechazo_total', v_total);
end $$;

-- Natalia (o un gestor) aprueba o rechaza la excepción. Rechazar pide motivo.
create or replace function wms.decidir_excepcion_devolucion(p_caso uuid, p_aprobar boolean, p_motivo text) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare c wms.devolucion_casos;
begin
  if not wms.tiene_permiso('gestionar_devoluciones') then perform wms._exigir_accion('aprobar_devoluciones', 'No tienes permiso para aprobar devoluciones'); end if;
  select * into c from wms.devolucion_casos where id = p_caso for update;
  if not found then raise exception 'No encontramos ese caso' using errcode = 'P0001'; end if;
  if c.estado <> 'POR_APROBAR' then raise exception 'Este caso no está por aprobar' using errcode = 'P0001'; end if;
  if p_aprobar is null then raise exception 'Elige aprobar o rechazar' using errcode = 'P0001'; end if;
  if not p_aprobar and nullif(btrim(coalesce(p_motivo, '')), '') is null then raise exception 'Escribe por qué no procede' using errcode = 'P0001'; end if;
  update wms.devolucion_casos set estado = case when p_aprobar then 'APROBADO' else 'RECHAZADO' end,
    decision_resultado = case when p_aprobar then 'EXCEPCION_APROBADA' else 'RECHAZADA' end, decision_por = auth.uid(), decision_en = now(),
    decision_motivo = nullif(btrim(coalesce(p_motivo, '')), '')
   where id = p_caso;
  perform wms._evento_devolucion(p_caso, case when p_aprobar then 'EXCEPCION_APROBADA' else 'RECHAZADO' end, nullif(btrim(coalesce(p_motivo, '')), ''));
  update wms.devolucion_avisos set leido_en = now(), leido_por = auth.uid() where caso_id = p_caso and tipo = 'POR_APROBAR' and leido_en is null;
  if p_aprobar then
    perform wms._avisar_devolucion(p_caso, 'APROBADO', 'gestor_devoluciones', format('Devolución %s (%s): excepción aprobada. Sigue el recojo y el conteo.', c.numero, c.cliente_nombre));
  end if;
  perform wms.registrar_audit(case when p_aprobar then 'devolucion_excepcion_aprobada' else 'devolucion_rechazada' end, 'devolucion_casos', p_caso::text, null, jsonb_build_object('numero', c.numero), p_motivo);
end $$;

-- Conteo en el Área de Devoluciones: por línea, cantidad recibida y estado exterior. p_conteo: [{linea_id, recibida, estado_exterior}].
create or replace function wms.registrar_conteo_devolucion(p_caso uuid, p_conteo jsonb) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare c wms.devolucion_casos; l wms.devolucion_lineas; x jsonb;
begin
  if not wms.tiene_permiso('gestionar_devoluciones') then perform wms._exigir_accion('ejecutar', 'No tienes permiso para contar devoluciones'); end if;
  select * into c from wms.devolucion_casos where id = p_caso for update;
  if not found then raise exception 'No encontramos ese caso' using errcode = 'P0001'; end if;
  if c.estado <> 'APROBADO' then raise exception 'Solo se cuenta un caso aprobado' using errcode = 'P0001'; end if;
  if exists (select 1 from wms.devolucion_tareas t where t.caso_id = p_caso and t.cerrada_en is null) is null then null; end if;
  for l in select * from wms.devolucion_lineas where caso_id = p_caso and a_devolver > 0 order by orden loop
    select e into x from jsonb_array_elements(coalesce(p_conteo, '[]'::jsonb)) e where e ->> 'linea_id' = l.id::text limit 1;
    if x is null then raise exception '% (lote %): falta contar.', l.producto, l.lote using errcode = 'P0001'; end if;
    if coalesce(x ->> 'recibida', '') !~ '^[0-9]+$' then raise exception '% (lote %): la cantidad es un número entero.', l.producto, l.lote using errcode = 'P0001'; end if;
    if coalesce(x ->> 'estado_exterior', '') not in ('BUEN_ESTADO', 'EMPAQUE_DANADO', 'PRODUCTO_DANADO') then raise exception '% (lote %): marca el estado exterior.', l.producto, l.lote using errcode = 'P0001'; end if;
    update wms.devolucion_lineas set recibida = (x ->> 'recibida')::integer, estado_exterior = x ->> 'estado_exterior' where id = l.id;
  end loop;
  update wms.devolucion_casos set estado = 'CONTADO', conteo_por = auth.uid(), conteo_en = now() where id = p_caso;
  perform wms._evento_devolucion(p_caso, 'CONTADO', (select string_agg(format('%s (lote %s): %s de %s', producto, lote, recibida, a_devolver), '; ' order by orden) from wms.devolucion_lineas where caso_id = p_caso and a_devolver > 0));
  perform wms.registrar_audit('devolucion_contada', 'devolucion_casos', p_caso::text, null, jsonb_build_object('numero', c.numero));
end $$;

-- La segunda persona verifica el conteo (no quien contó). Avisa a Facturación (si la resolución es nota de crédito).
create or replace function wms.verificar_conteo_devolucion(p_caso uuid) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare c wms.devolucion_casos; v_dif text;
begin
  if not wms.tiene_permiso('gestionar_devoluciones') then perform wms._exigir_accion('ejecutar', 'No tienes permiso para verificar devoluciones'); end if;
  select * into c from wms.devolucion_casos where id = p_caso for update;
  if not found then raise exception 'No encontramos ese caso' using errcode = 'P0001'; end if;
  if c.estado <> 'CONTADO' then raise exception 'Este caso no está contado' using errcode = 'P0001'; end if;
  if c.conteo_por = auth.uid() then raise exception 'Verifica otra persona: tú hiciste el conteo' using errcode = 'P0001'; end if;
  update wms.devolucion_casos set estado = 'VERIFICADO', verificado_por = auth.uid(), verificado_en = now() where id = p_caso;
  select string_agg(format('%s (lote %s): esperado %s, recibido %s', producto, lote, a_devolver, recibida), '; ' order by orden) into v_dif
    from wms.devolucion_lineas where caso_id = p_caso and recibida is not null and recibida <> a_devolver;
  perform wms._evento_devolucion(p_caso, 'VERIFICADO', coalesce('Con diferencias: ' || v_dif, 'Sin diferencias.'));
  if c.resolucion = 'NOTA_CREDITO' then
    perform wms._avisar_devolucion(p_caso, 'CONTEO_VERIFICADO', 'facturacion',
      format('Devolución %s (%s): conteo verificado. Ya puedes emitir la nota de crédito por lo recibido%s.', c.numero, c.cliente_nombre, coalesce('. Diferencias: ' || v_dif, '')));
  end if;
  perform wms.registrar_audit('devolucion_verificada', 'devolucion_casos', p_caso::text, null, jsonb_build_object('numero', c.numero, 'diferencias', v_dif));
end $$;

-- Arlette registra la nota de crédito (serie-número y fecha). Con la fecha de envío al cliente, cierra lo comercial.
create or replace function wms.registrar_nota_devolucion(p_caso uuid, p_numero text, p_fecha date, p_enviada_en timestamptz) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare c wms.devolucion_casos; v_num text := upper(btrim(coalesce(p_numero, '')));
begin
  perform wms._exigir_accion('registrar_nota_devolucion', 'No tienes permiso para registrar la nota de crédito');
  select * into c from wms.devolucion_casos where id = p_caso for update;
  if not found then raise exception 'No encontramos ese caso' using errcode = 'P0001'; end if;
  if c.estado <> 'VERIFICADO' then raise exception 'La nota de crédito va después del conteo verificado' using errcode = 'P0001'; end if;
  if c.resolucion <> 'NOTA_CREDITO' then raise exception 'Este caso se resuelve con canje, no con nota de crédito' using errcode = 'P0001'; end if;
  if c.nota_enviada_en is not null then raise exception 'La nota de crédito ya está registrada y enviada' using errcode = 'P0001'; end if;
  if v_num !~ '^[A-Z0-9]{4}-[0-9]{1,8}$' then raise exception 'Escribe la serie y el número de la nota (por ejemplo FC01-123)' using errcode = 'P0001'; end if;
  if p_fecha is null then raise exception 'Escribe la fecha de la nota' using errcode = 'P0001'; end if;
  if p_enviada_en is not null and p_enviada_en::date < p_fecha then raise exception 'El envío no puede ser anterior a la fecha de la nota' using errcode = 'P0001'; end if;
  update wms.devolucion_casos set nota_numero = v_num, nota_fecha = p_fecha, nota_enviada_en = p_enviada_en,
    cierre_comercial_tipo = case when p_enviada_en is not null then 'NOTA' end, cierre_comercial_en = case when p_enviada_en is not null then now() end
   where id = p_caso;
  perform wms._evento_devolucion(p_caso, case when p_enviada_en is not null then 'NOTA_ENVIADA' else 'NOTA_REGISTRADA' end, format('Nota %s del %s', v_num, p_fecha));
  if p_enviada_en is not null then
    update wms.devolucion_avisos set leido_en = now(), leido_por = auth.uid() where caso_id = p_caso and tipo = 'CONTEO_VERIFICADO' and leido_en is null;
  end if;
  perform wms.registrar_audit('devolucion_nota_registrada', 'devolucion_casos', p_caso::text, null, jsonb_build_object('numero', c.numero, 'nota', v_num, 'enviada', p_enviada_en is not null));
end $$;

-- Marycielo o Roberto dan de baja la guía en el panel de Nubefact y anotan la fecha aquí (el WMS no lo hace por la API).
create or replace function wms.cerrar_tarea_baja_guia(p_caso uuid, p_fecha date) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare c wms.devolucion_casos; t wms.devolucion_tareas;
begin
  perform wms._exigir_accion('gestionar_devoluciones', 'No tienes permiso para cerrar la tarea de baja de guía');
  select * into c from wms.devolucion_casos where id = p_caso;
  if not found then raise exception 'No encontramos ese caso' using errcode = 'P0001'; end if;
  select * into t from wms.devolucion_tareas where caso_id = p_caso and tipo = 'BAJA_GUIA' for update;
  if not found then raise exception 'Este caso no tiene tarea de baja de guía (solo el rechazo total la tiene)' using errcode = 'P0001'; end if;
  if t.cerrada_en is not null then raise exception 'La baja de la guía ya está registrada' using errcode = 'P0001'; end if;
  if p_fecha is null then raise exception 'Escribe la fecha de la baja' using errcode = 'P0001'; end if;
  if p_fecha > wms._hoy_lima() then raise exception 'La fecha de la baja no puede ser futura' using errcode = 'P0001'; end if;
  update wms.devolucion_tareas set cerrada_en = now(), cerrada_por = auth.uid(), fecha_baja = p_fecha where id = t.id;
  perform wms._evento_devolucion(p_caso, 'BAJA_GUIA', format('Guía %s dada de baja el %s.', coalesce(c.guia, ''), p_fecha));
  perform wms.registrar_audit('devolucion_baja_guia', 'devolucion_tareas', t.id::text, null, jsonb_build_object('numero', c.numero, 'guia', c.guia, 'fecha', p_fecha));
end $$;

-- Marca leído un aviso de la bandeja (quien tiene el rol de destino o el Administrador).
create or replace function wms.marcar_aviso_devolucion(p_aviso uuid) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare a wms.devolucion_avisos;
begin
  if auth.uid() is null then raise exception 'Sesión requerida' using errcode = '42501'; end if;
  select * into a from wms.devolucion_avisos where id = p_aviso for update;
  if not found then raise exception 'No encontramos ese aviso' using errcode = 'P0001'; end if;
  if not (wms.tiene_rol(a.destino) or wms.tiene_rol('admin_wms')) then raise exception 'Este aviso no es para ti' using errcode = '42501'; end if;
  if a.leido_en is null then update wms.devolucion_avisos set leido_en = now(), leido_por = auth.uid() where id = p_aviso; end if;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Grants (default-deny)
-- ─────────────────────────────────────────────────────────────────────────────
revoke execute on all functions in schema wms from public;
grant execute on function wms.orden_para_devolucion(text), wms.crear_caso_devolucion(jsonb), wms.decidir_excepcion_devolucion(uuid, boolean, text),
  wms.registrar_conteo_devolucion(uuid, jsonb), wms.verificar_conteo_devolucion(uuid), wms.registrar_nota_devolucion(uuid, text, date, timestamptz),
  wms.cerrar_tarea_baja_guia(uuid, date), wms.marcar_aviso_devolucion(uuid)
  to authenticated;
