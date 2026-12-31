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

revoke execute on all functions in schema wms from public;
-- `_rs_bloquea` la llama `validar_movimiento`, que corre con los permisos de quien registra el movimiento (igual que `producto_completo`).
grant execute on function wms._rs_bloquea(), wms.acceso_colores_stock(), wms.marcar_color_stock(uuid, text, text) to authenticated;
