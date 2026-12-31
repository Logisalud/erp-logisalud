-- 0094 · WMS · El registro sanitario avisa pero no frena, y los colores internos del stock (Gerencia, Sebas, 31-dic-2026)
--
--   1. Parámetro `registro_sanitario_bloquea` (nace en «no»). En «no», un producto sin registro sanitario, sin su fecha, con el registro vencido o con la ficha por validar se puede
--      aprobar, cargar y vender; Dirección Técnica lo sigue viendo en «Productos por completar» y en Alertas. En «si» (o sin el parámetro) frena como antes.
--      Cambian: `producto_completo`, `validar_movimiento`, `validar_carga_inicial` y `validar_producto`. Los demás datos de la ficha elegidos por Dirección
--      Técnica (`ficha_campos_obligatorios`) siguen frenando. La alerta de registro vencido ya no dice que el lote no se puede aprobar.
--   2. `stock_colores`: el color interno de un lote en un estado (por ejemplo, AMARILLO = vendible). Es solo una etiqueta: no mueve ni bloquea stock.
--      Se guarda por lote y estado para que siga al stock cuando cambia de rack.
--   3. `stock_colores_acceso`: quién ve los colores y quién los cambia, persona por persona. El Administrador siempre puede. Nadie más los lee (RLS).
--
--   4. La carga inicial acepta el estado DEVOLUCIONES: esas unidades entran a su zona de Devoluciones y esperan la decisión de Dirección Técnica.
--   5. «Stock por aprobar»: lo que entró por carga inicial en Cuarentena o en Devoluciones no tiene acta, así que se aprueba por lote, eligiendo su rack
--      (`aprobar_stock_de_carga`). Lo hace Dirección Técnica; el Jefe de Almacén también, solo hasta la fecha del parámetro
--      `carga_inicial_almacen_aprueba_hasta` (Gerencia, 31-dic-2026: solo por la carga inicial). Rechazar sigue siendo «Dar de baja».
--
-- Requiere 0027, 0035, 0071 y 0091. Re-ejecutable. Se aplica a mano (nunca al mergear).

-- 1. El registro sanitario

insert into wms.parametros (clave, valor, nota) values
  ('registro_sanitario_bloquea', 'no', 'si / no. En «no», la falta o el vencimiento del registro sanitario avisa a Dirección Técnica pero no impide aprobar, cargar ni vender (Gerencia, 31-dic-2026)')
on conflict (clave) do nothing;

create or replace function wms._rs_bloquea() returns boolean
language sql stable security definer set search_path = wms, pg_temp as $$
  select coalesce((select lower(btrim(p.valor)) <> 'no' from wms.parametros p where p.clave = 'registro_sanitario_bloquea'), true)
$$;

create or replace function wms.producto_completo(p_producto uuid) returns boolean
language sql stable security definer set search_path = wms, pg_temp as $$
  select not exists (
    select 1 from unnest(wms._campos_ficha_obligatorios()) as c
     where (c not in ('registro_sanitario', 'rs_vence') or wms._rs_bloquea())
       and not exists (
         select 1 from wms.producto_regulatorio pr
          where pr.producto_id = p_producto
            and (nullif(btrim(to_jsonb(pr) ->> c), '') is not null
                 or (c = 'rs_vence' and upper(regexp_replace(btrim(coalesce(pr.registro_sanitario, '')), '\s+', ' ', 'g')) = 'NO APLICA'))))
$$;

do $$ declare f text; begin
  perform wms._parchar_funcion('validar_movimiento',
    E'if not exists (select 1 from wms.producto_regulatorio pr\n', E'if wms._rs_bloquea() and not exists (select 1 from wms.producto_regulatorio pr\n');
  perform wms._parchar_funcion('validar_movimiento',
    E'if exists (select 1 from wms.producto_regulatorio pr\n', E'if wms._rs_bloquea() and exists (select 1 from wms.producto_regulatorio pr\n');
  perform wms._parchar_funcion('validar_movimiento',
    'if exists (select 1 from wms.producto_regulatorio pr where pr.producto_id = r.producto_id and pr.por_validar) then',
    'if wms._rs_bloquea() and exists (select 1 from wms.producto_regulatorio pr where pr.producto_id = r.producto_id and pr.por_validar) then');
  perform wms._parchar_funcion('validar_carga_inicial',
    $q$if v_prod is not null and v_estado = 'APROBADO' then$q$, $q$if v_prod is not null and v_estado = 'APROBADO' and wms._rs_bloquea() then$q$);
  -- El texto nuevo contiene al viejo (así la 0091 se puede repetir después): se parcha una sola vez.
  if position('_rs_bloquea' in pg_get_functiondef('wms.validar_producto(uuid)'::regprocedure)) = 0 then
    perform wms._parchar_funcion('validar_producto',
      $q$if nullif(trim(v.registro_sanitario), '') is null or (v.rs_vence is null and upper(regexp_replace(btrim(v.registro_sanitario), '\s+', ' ', 'g')) <> 'NO APLICA') then$q$,
      $q$if not wms._rs_bloquea() then null; elsif nullif(trim(v.registro_sanitario), '') is null or (v.rs_vence is null and upper(regexp_replace(btrim(v.registro_sanitario), '\s+', ' ', 'g')) <> 'NO APLICA') then$q$);
  end if;
  foreach f in array array['crear_solicitud', 'confirmar_ingreso', 'crear_retorno'] loop
    perform wms._parchar_funcion(f, 'Su lote no se puede aprobar hasta que lo resuelvas.', 'Confirma su vencimiento en la ficha del producto.');
  end loop;
end $$;

-- 4. La carga inicial acepta stock que ya está en Devoluciones. Entra con origen DEVOLUCION (es lo que esa zona exige) y no pasa por Cuarentena.
do $$ begin
  if exists (select 1 from pg_constraint where conname = 'cargas_iniciales_lineas_estado_carga_check' and conrelid = 'wms.cargas_iniciales_lineas'::regclass) then
    alter table wms.cargas_iniciales_lineas drop constraint cargas_iniciales_lineas_estado_carga_check;
  end if;
  alter table wms.cargas_iniciales_lineas add constraint cargas_iniciales_lineas_estado_carga_check
    check (estado in ('APROBADO', 'CUARENTENA', 'BAJAS_RECHAZADOS', 'DEVOLUCIONES'));
  perform wms._parchar_funcion('validar_carga_inicial',
    $q$elsif v_estado not in ('APROBADO', 'CUARENTENA', 'BAJAS_RECHAZADOS') then$q$, $q$elsif v_estado not in ('APROBADO', 'CUARENTENA', 'BAJAS_RECHAZADOS', 'DEVOLUCIONES') then$q$);
  perform wms._parchar_funcion('validar_carga_inicial', 'usa Aprobado, Cuarentena o Bajas/Rechazados', 'usa Aprobado, Cuarentena, Devoluciones o Bajas/Rechazados');
  perform wms._parchar_funcion('validar_carga_inicial',
    $q$origen_requerido = 'CARGA_INICIAL')$q$, $q$origen_requerido = case when v_estado = 'DEVOLUCIONES' then 'DEVOLUCION' else 'CARGA_INICIAL' end)$q$);
  perform wms._parchar_funcion('confirmar_carga_inicial', $q$if r.estado = 'CUARENTENA' then$q$, $q$if r.estado in ('CUARENTENA', 'DEVOLUCIONES') then$q$);
  perform wms._parchar_funcion('confirmar_carga_inicial',
    E'v_ing_c := v_ing_c || jsonb_build_object(\'posicion_id\', r.posicion_id, \'producto_id\', r.producto_id, \'lote_id\', v_lote, \'propietario_id\', r.propietario_id,\n        \'estado\', \'CUARENTENA\', \'origen\', \'CARGA_INICIAL\',',
    E'v_ing_c := v_ing_c || jsonb_build_object(\'posicion_id\', r.posicion_id, \'producto_id\', r.producto_id, \'lote_id\', v_lote, \'propietario_id\', r.propietario_id,\n        \'estado\', r.estado, \'origen\', case when r.estado = \'DEVOLUCIONES\' then \'DEVOLUCION\' else \'CARGA_INICIAL\' end,');
  perform wms._parchar_funcion('confirmar_carga_inicial',
    $q$|| ': ingreso en Cuarentena (se queda en Cuarentena hasta que Dirección Técnica decida)',$q$,
    $q$|| case when not v_ing_c @> '[{"estado":"DEVOLUCIONES"}]' then ': ingreso en Cuarentena (se queda en Cuarentena hasta que Dirección Técnica decida)' else ': ingreso en Cuarentena o en Devoluciones (se queda ahí hasta que Dirección Técnica decida)' end,$q$);
end $$;

-- 2 y 3. Los colores del stock

create table if not exists wms.stock_colores_acceso (
  user_id       uuid primary key references auth.users (id) on delete cascade,
  puede_cambiar boolean not null default false,
  creado_en     timestamptz not null default now()
);
alter table wms.stock_colores_acceso enable row level security;

create table if not exists wms.stock_colores (
  lote_id         uuid not null references wms.lotes (id),
  estado          text not null references wms.estados_sanitarios (codigo),
  color           text not null check (color in ('AMARILLO', 'ROJO', 'NARANJA', 'AZUL', 'VERDE', 'MORADO')),
  actualizado_por uuid,
  actualizado_en  timestamptz not null default now(),
  primary key (lote_id, estado)
);
alter table wms.stock_colores enable row level security;

-- Lo que puede la persona que pregunta: 'NO', 'VER' o 'CAMBIAR'.
create or replace function wms.acceso_colores_stock() returns text
language sql stable security definer set search_path = wms, pg_temp as $$
  select case
    when auth.uid() is null or not wms.es_usuario() then 'NO'
    when wms.tiene_rol('admin_wms') then 'CAMBIAR'
    else coalesce((select case when a.puede_cambiar then 'CAMBIAR' else 'VER' end from wms.stock_colores_acceso a where a.user_id = auth.uid()), 'NO')
  end
$$;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'wms' and tablename = 'stock_colores' and policyname = 'stock_colores_lectura') then
    create policy stock_colores_lectura on wms.stock_colores for select to authenticated using ((select wms.acceso_colores_stock()) <> 'NO');
  end if;
end $$;
revoke all on wms.stock_colores, wms.stock_colores_acceso from anon, authenticated;
grant select on wms.stock_colores to authenticated;

-- Pone, cambia o quita (color nulo) el color de un lote en un estado. Solo una etiqueta: no toca el stock.
create or replace function wms.marcar_color_stock(p_lote uuid, p_estado text, p_color text) returns void
language plpgsql security definer set search_path = wms, pg_temp as $$
declare v_antes text; v_color text := nullif(upper(btrim(coalesce(p_color, ''))), '');
begin
  if wms.acceso_colores_stock() <> 'CAMBIAR' then raise exception 'No tienes permiso para cambiar los colores del stock' using errcode = '42501'; end if;
  if v_color is not null and v_color not in ('AMARILLO', 'ROJO', 'NARANJA', 'AZUL', 'VERDE', 'MORADO') then raise exception 'Ese color no está en la lista' using errcode = 'P0001'; end if;
  if not exists (select 1 from wms.saldos s where s.lote_id = p_lote and s.estado = p_estado and s.cantidad > 0) then
    raise exception 'Ese lote ya no tiene stock en ese estado. Actualiza la pantalla' using errcode = 'P0001';
  end if;
  select c.color into v_antes from wms.stock_colores c where c.lote_id = p_lote and c.estado = p_estado for update;
  if v_antes is not distinct from v_color then return; end if;
  if v_color is null then
    delete from wms.stock_colores where lote_id = p_lote and estado = p_estado;
  else
    insert into wms.stock_colores (lote_id, estado, color, actualizado_por) values (p_lote, p_estado, v_color, auth.uid())
    on conflict (lote_id, estado) do update set color = excluded.color, actualizado_por = excluded.actualizado_por, actualizado_en = now();
  end if;
  perform wms.registrar_audit('color_stock_cambiado', 'lotes', p_lote::text, jsonb_build_object('estado', p_estado, 'color', v_antes), jsonb_build_object('estado', p_estado, 'color', v_color), null);
end $$;

-- 5. Aprobar el stock que entró por carga inicial

insert into wms.parametros (clave, valor, nota) values
  ('carga_inicial_almacen_aprueba_hasta', '2027-01-31', 'Hasta este día (inclusive) el Jefe de Almacén también aprueba stock que entró por la carga inicial. Después, solo Dirección Técnica (Gerencia, 31-dic-2026)')
on conflict (clave) do nothing;

create table if not exists wms.carga_aprobaciones (
  id                      uuid primary key default gen_random_uuid(),
  lote_id                 uuid not null references wms.lotes (id),
  estado_origen           text not null check (estado_origen in ('CUARENTENA', 'DEVOLUCIONES')),
  desde_posicion_id       uuid not null references wms.posiciones (id),
  hasta_posicion_id       uuid not null references wms.posiciones (id),
  cantidad                integer not null check (cantidad > 0),
  nota                    text,
  aprobado_por            uuid not null,
  aprobado_en             timestamptz not null default now(),
  movimiento_estado_id    uuid references wms.movimientos (id),
  movimiento_ubicacion_id uuid references wms.movimientos (id)
);
alter table wms.carga_aprobaciones enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'wms' and tablename = 'carga_aprobaciones' and policyname = 'lectura') then
    create policy lectura on wms.carga_aprobaciones for select to authenticated using (wms.es_usuario());
  end if;
end $$;
revoke all on wms.carga_aprobaciones from anon, authenticated;
grant select on wms.carga_aprobaciones to authenticated;

create or replace function wms.puede_aprobar_stock_de_carga() returns boolean
language sql stable security definer set search_path = wms, pg_temp as $$
  select auth.uid() is not null and (wms.tiene_rol('direccion_tecnica')
    or (wms.tiene_rol('jefe_almacen')
        and wms._hoy_lima() <= coalesce((select p.valor::date from wms.parametros p where p.clave = 'carga_inicial_almacen_aprueba_hasta' and p.valor ~ '^\d{4}-\d{2}-\d{2}$'), '-infinity'::date)))
$$;

-- El permiso para el libro mayor: solo dentro de `aprobar_stock_de_carga`, contra la fila que esa función dejó escrita (quien llama no puede fabricarla).
create or replace function wms._aprobacion_de_carga_en_curso() returns boolean
language plpgsql stable security definer set search_path = wms, pg_temp as $$
declare v text := nullif(current_setting('wms.aprobacion_carga_ctx', true), '');
begin
  if v is null or auth.uid() is null then return false; end if;
  return wms.puede_aprobar_stock_de_carga()
     and exists (select 1 from wms.carga_aprobaciones a where a.id::text = v and a.aprobado_por = auth.uid() and a.movimiento_ubicacion_id is null);
end $$;

do $$ begin
  perform wms._parchar_funcion('postear_movimiento',
    'wms._dictamen_en_curso(p_referencia_tipo, p_referencia_id)) then', 'wms._dictamen_en_curso(p_referencia_tipo, p_referencia_id) or wms._aprobacion_de_carga_en_curso()) then');
  perform wms._parchar_funcion('postear_movimiento',
    'and not wms._acta_recepcion_en_curso() then', 'and not wms._acta_recepcion_en_curso() and not wms._aprobacion_de_carga_en_curso() then');
end $$;

-- Lo que entró por carga inicial y sigue esperando decisión, por lote y ubicación. El stock de un cliente de almacenamiento lo libera su propio Director Técnico.
create or replace function wms.stock_de_carga_por_aprobar()
returns table (lote_id uuid, posicion_id uuid, estado text, producto_codigo text, producto text, lote text, vence date, propietario_id uuid, propietario text, posicion text, cantidad integer)
language plpgsql stable security definer set search_path = wms, pg_temp as $$
begin
  if not wms.puede_aprobar_stock_de_carga() then return; end if;
  return query
    select s.lote_id, s.posicion_id, s.estado, p.codigo, p.descripcion, l.codigo, l.vence, o.id, o.codigo, ps.codigo,
           sum(s.cantidad - wms._comprometido(s.posicion_id, s.lote_id, s.estado, s.procedencia_id))::integer
      from wms.saldos s join wms.cargas_iniciales_lineas cl on cl.id = s.procedencia_id
      join wms.lotes l on l.id = s.lote_id join catalogo.productos p on p.id = s.producto_id
      join wms.propietarios o on o.id = s.propietario_id join wms.posiciones ps on ps.id = s.posicion_id
     where s.estado in ('CUARENTENA', 'DEVOLUCIONES') and s.cantidad > 0 and o.es_dueno_almacen
     group by 1, 2, 3, 4, 5, 6, 7, 8, 9, 10
    having sum(s.cantidad - wms._comprometido(s.posicion_id, s.lote_id, s.estado, s.procedencia_id)) > 0
     order by p.descripcion, l.vence, l.codigo, ps.codigo;
end $$;

create or replace function wms.aprobar_stock_de_carga(p_lote uuid, p_desde uuid, p_estado text, p_hasta uuid, p_cantidad integer, p_nota text default null) returns uuid
language plpgsql security definer set search_path = wms, pg_temp as $$
declare
  v_id uuid; v_falta integer := p_cantidad; v_toma integer; r record; lt wms.lotes; v_base jsonb;
  v_estado jsonb := '[]'::jsonb; v_ubic jsonb := '[]'::jsonb; m1 uuid; m2 uuid;
begin
  if not wms.puede_aprobar_stock_de_carga() then raise exception 'Solo Dirección Técnica (y el Jefe de Almacén mientras dure la carga inicial) aprueba este stock' using errcode = '42501'; end if;
  if p_estado is null or p_estado not in ('CUARENTENA', 'DEVOLUCIONES') then raise exception 'Solo se aprueba stock que está en Cuarentena o en Devoluciones' using errcode = 'P0001'; end if;
  if p_cantidad is null or p_cantidad <= 0 then raise exception 'La cantidad debe ser mayor que cero' using errcode = 'P0001'; end if;
  select * into lt from wms.lotes where id = p_lote;
  if not found then raise exception 'No encontramos ese lote' using errcode = 'P0001'; end if;
  if not exists (select 1 from wms.propietarios o where o.id = lt.propietario_id and o.es_dueno_almacen) then
    raise exception 'Este stock es de un cliente de almacenamiento: lo libera su Director Técnico' using errcode = 'P0001';
  end if;
  if lt.vence is not null and lt.vence < wms._hoy_lima() then raise exception 'El lote % está vencido: no se aprueba. Regístralo en «Dar de baja»', lt.codigo using errcode = 'P0001'; end if;
  if not exists (select 1 from wms.posiciones ps where ps.id = p_hasta and ps.tipo_area = 'APROBADOS') or not wms.posicion_acepta(p_hasta, lt.propietario_id, current_date) then
    raise exception 'Elige un rack de Aprobados que sea de ese propietario' using errcode = 'P0001';
  end if;
  if exists (select 1 from wms.conteo_lineas cl join wms.conteos c on c.id = cl.conteo_id where cl.posicion_id in (p_desde, p_hasta) and c.estado <> 'CERRADO') then
    raise exception 'Una de las ubicaciones está en conteo: no se mueve hasta cerrarlo' using errcode = 'P0001';
  end if;
  perform wms._candado_stock(lt.producto_id, lt.propietario_id);
  for r in
    select s.procedencia_id, s.cantidad - wms._comprometido(s.posicion_id, s.lote_id, s.estado, s.procedencia_id) as libre,
           (select pa.origen from wms.partidas pa where pa.procedencia_id = s.procedencia_id and pa.lote_id = s.lote_id order by pa.id limit 1) as origen
      from wms.saldos s join wms.cargas_iniciales_lineas cl on cl.id = s.procedencia_id
     where s.lote_id = p_lote and s.posicion_id = p_desde and s.estado = p_estado and s.cantidad > 0 order by s.procedencia_id
  loop
    exit when v_falta = 0;
    v_toma := least(v_falta, r.libre);
    continue when v_toma <= 0;
    v_base := jsonb_build_object('posicion_id', p_desde, 'producto_id', lt.producto_id, 'lote_id', lt.id, 'propietario_id', lt.propietario_id, 'origen', r.origen, 'procedencia_id', r.procedencia_id);
    v_estado := v_estado || (v_base || jsonb_build_object('estado', p_estado, 'delta', -v_toma)) || (v_base || jsonb_build_object('estado', 'APROBADO', 'delta', v_toma));
    v_ubic := v_ubic || (v_base || jsonb_build_object('estado', 'APROBADO', 'delta', -v_toma)) || (v_base || jsonb_build_object('posicion_id', p_hasta, 'estado', 'APROBADO', 'delta', v_toma));
    v_falta := v_falta - v_toma;
  end loop;
  if v_falta > 0 then raise exception 'No hay tantas unidades de carga inicial en ese lugar: quedan % disponibles', p_cantidad - v_falta using errcode = 'P0002'; end if;

  insert into wms.carga_aprobaciones (lote_id, estado_origen, desde_posicion_id, hasta_posicion_id, cantidad, nota, aprobado_por)
  values (p_lote, p_estado, p_desde, p_hasta, p_cantidad, nullif(btrim(p_nota), ''), auth.uid()) returning id into v_id;
  perform set_config('wms.aprobacion_carga_ctx', v_id::text, true);
  m1 := wms.postear_movimiento('CAMBIO_ESTADO', 'Aprobación de stock de la carga inicial (sin acta organoléptica)', v_estado, 'carga_aprobacion', v_id::text, 'carga_aprobacion', v_id::text);
  m2 := wms.postear_movimiento('MOVIMIENTO', 'A su rack, tras aprobar stock de la carga inicial', v_ubic, 'carga_aprobacion', v_id::text);
  perform set_config('wms.aprobacion_carga_ctx', '', true);
  update wms.carga_aprobaciones set movimiento_estado_id = m1, movimiento_ubicacion_id = m2 where id = v_id;
  perform wms.registrar_audit('stock_de_carga_aprobado', 'carga_aprobaciones', v_id::text, jsonb_build_object('estado', p_estado),
    jsonb_build_object('estado', 'APROBADO', 'lote', lt.codigo, 'cantidad', p_cantidad, 'hasta', (select codigo from wms.posiciones where id = p_hasta)), p_nota);
  return v_id;
end $$;

revoke execute on all functions in schema wms from public;
-- `_rs_bloquea` la llama `validar_movimiento`, que corre con los permisos de quien registra el movimiento (igual que `producto_completo`).
grant execute on function wms._rs_bloquea(), wms.acceso_colores_stock(), wms.marcar_color_stock(uuid, text, text),
  wms.puede_aprobar_stock_de_carga(), wms.stock_de_carga_por_aprobar(), wms.aprobar_stock_de_carga(uuid, uuid, text, uuid, integer, text) to authenticated;
