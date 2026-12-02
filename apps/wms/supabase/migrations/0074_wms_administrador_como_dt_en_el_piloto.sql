-- 0074 · WMS · En el piloto, el Administrador también puede hacer lo de Dirección Técnica (decisión de Sebas, 2-dic-2026)
--
-- Hasta ahora (D-194, D-196) el Administrador hacía todo lo operativo pero nunca lo de Dirección Técnica. Sebas decidió que, **solo mientras el WMS esté en
-- modo piloto** (`modo_piloto` ≠ «no», con falla cerrada en `wms._modo_piloto()`), el Administrador cuente también como Dirección Técnica y como su asistente:
--   · `wms.tiene_rol`: el Administrador responde por `direccion_tecnica` y `asistente_dt` en el piloto (además de lo operativo de siempre).
--   · `wms.tiene_permiso`: en el piloto el Administrador suma los permisos de esos dos roles (aprobar, ajustar, autorizar_baja…).
--   · Toda firma con el rol DIRECCION_TECNICA que pone alguien SIN el rol real de Dirección Técnica queda marcada en `acta_firmas.nombre`:
--     «… (Administrador, en lugar de Dirección Técnica · piloto)». El `user_id` sigue siendo el de quien firmó.
-- Al salir del piloto (`modo_piloto = no`) todo vuelve solo: el Administrador deja de contar como Dirección Técnica, sin migración.
-- No cambia: nadie se da ni da el rol de Dirección Técnica desde la aplicación (guardias de 0034); las invariantes (dos personas por persona, actas inmutables…).
-- Re-ejecutable. Se aplica a mano (nunca al mergear).

create or replace function wms.tiene_rol(variadic p_roles text[])
returns boolean language sql stable security definer set search_path = wms, pg_temp as $$
  select exists (
    select 1 from wms.usuario_roles r
    where r.user_id = auth.uid()
      and r.desde <= current_date
      and (r.hasta is null or r.hasta >= current_date)
      and (r.rol = any (p_roles)
           or (r.rol = 'admin_wms' and p_roles && array['jefe_almacen', 'reemplazo_jefe', 'jefe_transporte', 'auxiliar'])
           or (r.rol = 'admin_wms' and p_roles && array['direccion_tecnica', 'asistente_dt'] and wms._modo_piloto())))
$$;

create or replace function wms.tiene_permiso(p_accion text)
returns boolean language sql stable security definer set search_path = wms, pg_temp as $$
  select exists (
    select 1 from wms.usuario_roles r
    join wms.permisos_rol p on p.rol = r.rol
                            or (r.rol = 'admin_wms' and p.rol in ('direccion_tecnica', 'asistente_dt') and wms._modo_piloto())
    where r.user_id = auth.uid()
      and p.accion = p_accion
      and r.desde <= current_date
      and (r.hasta is null or r.hasta >= current_date))
$$;

-- La marca en el acta: firma como Dirección Técnica alguien que no tiene ese rol (en el piloto, solo puede ser el Administrador).
create or replace function wms.trg_firma_dt_en_lugar() returns trigger
language plpgsql security definer set search_path = wms, pg_temp as $$
declare v_nombre text := btrim(coalesce(new.nombre, ''));
begin
  if new.rol_firma = 'DIRECCION_TECNICA' and new.user_id is not null
     and not exists (select 1 from wms.usuario_roles r where r.user_id = new.user_id and r.rol = 'direccion_tecnica'
                        and r.desde <= current_date and (r.hasta is null or r.hasta >= current_date))
     and position('en lugar de Dirección Técnica' in v_nombre) = 0 then
    -- El acta organoléptica guarda «Dirección Técnica» como nombre: se cambia por el de la persona (perfil, si la base lo tiene).
    if v_nombre in ('', 'Dirección Técnica') then
      v_nombre := 'Administrador';
      if to_regclass('public.perfiles') is not null then
        execute 'select coalesce(nullif(btrim(nombre), ''''), $2) from public.perfiles where id = $1' into v_nombre using new.user_id, 'Administrador';
        v_nombre := coalesce(v_nombre, 'Administrador');
      end if;
    end if;
    new.nombre := v_nombre || ' (Administrador, en lugar de Dirección Técnica · piloto)';
  end if;
  return new;
end $$;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'firma_dt_en_lugar' and tgrelid = 'wms.acta_firmas'::regclass and not tgisinternal) then
    create trigger firma_dt_en_lugar before insert on wms.acta_firmas for each row execute function wms.trg_firma_dt_en_lugar();
  end if;
end $$;

revoke execute on all functions in schema wms from public;
grant execute on function wms.tiene_rol(text[]), wms.tiene_permiso(text) to authenticated;
