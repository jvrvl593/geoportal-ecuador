-- =====================================================================
--  GEOPORTAL ECUADOR · Paso 2: vistas y funciones (API para el visor)
--  El visor las llama por la API REST de Supabase:  POST /rest/v1/rpc/<funcion>
--  Los nombres de propiedades coinciden con data/*.geojson (modo demo),
--  así el mismo código del visor funciona con ambos orígenes.
-- =====================================================================

-- ---------- Kilómetros de red vial estatal por parroquia y estado ----------
-- ST_Intersection corta cada tramo por el límite parroquial; la longitud se mide en
-- metros reales con geography. Los km de cada estado se reparten según la valoración
-- MTOP del tramo (campos muy_bueno, bueno, regular, malo).
drop materialized view if exists public.capas_web;
drop materialized view if exists public.parroquia_vias;
create materialized view public.parroquia_vias as
with cortes as (
  select p.dpa_parroq as cod, v.*,
         st_length(st_intersection(v.geom, p.geom)::geography) / 1000 as km_tramo
  from public.parroquia p
  join public.red_vial_estatal v on st_intersects(v.geom, p.geom)
)
select cod,
  round(sum(case when total > 0 then km_tramo * muy_bueno / total when upper(estado)='MUY BUENO' then km_tramo else 0 end)::numeric, 2) as muy_bueno,
  round(sum(case when total > 0 then km_tramo * bueno     / total when upper(estado)='BUENO'     then km_tramo else 0 end)::numeric, 2) as bueno,
  round(sum(case when total > 0 then km_tramo * regular   / total when upper(estado)='REGULAR'   then km_tramo else 0 end)::numeric, 2) as regular,
  round(sum(case when total > 0 then km_tramo * malo      / total when upper(estado)='MALO'      then km_tramo else 0 end)::numeric, 2) as malo
from cortes group by cod;
create unique index on public.parroquia_vias (cod);
-- Si actualizas la red vial:  refresh materialized view public.parroquia_vias;

-- ---------- Capas web precalculadas (rápidas para el público) ----------
-- Las capas oficiales casi no cambian: se simplifican y se convierten a GeoJSON UNA vez
-- en esta vista materializada. Así cada visita solo lee un JSON ya listo y no choca con
-- el límite de tiempo de las consultas anónimas de Supabase.
-- Si cambias provincia/canton/parroquia/red_vial_estatal ejecuta:
--   refresh materialized view public.parroquia_vias;  refresh materialized view public.capas_web;
drop materialized view if exists public.capas_web;
create materialized view public.capas_web as
select 'provincias'::text as capa, json_build_object('type','FeatureCollection','features', coalesce(json_agg(json_build_object(
    'type','Feature',
    'geometry', st_asgeojson(st_simplifypreservetopology(geom, 0.006), 5)::json,
    'properties', json_build_object('cod', codpro, 'nombre', provincia,
                  'area_km2', round((st_area(geom::geography)/1e6)::numeric, 1)))), '[]')) as fc
from public.provincia
union all
select 'cantones', json_build_object('type','FeatureCollection','features', coalesce(json_agg(json_build_object(
    'type','Feature',
    'geometry', st_asgeojson(st_simplifypreservetopology(geom, 0.003), 5)::json,
    'properties', json_build_object('cod', dpa_canton, 'nombre', dpa_descan, 'provincia', dpa_despro,
                  'area_km2', round((st_area(geom::geography)/1e6)::numeric, 1)))), '[]'))
from public.canton
union all
select 'parroquias', json_build_object('type','FeatureCollection','features', coalesce(json_agg(json_build_object(
    'type','Feature',
    'geometry', st_asgeojson(st_simplifypreservetopology(p.geom, 0.0018), 5)::json,
    'properties', json_build_object('cod', p.dpa_parroq, 'nombre', p.dpa_despar, 'canton', p.dpa_descan,
                  'provincia', p.dpa_despro, 'tipo', initcap(p.txt),
                  'area_km2', round((st_area(p.geom::geography)/1e6)::numeric, 2),
                  'vias_km', json_strip_nulls(json_build_object(
                      'muy_bueno', nullif(v.muy_bueno,0), 'bueno', nullif(v.bueno,0),
                      'regular', nullif(v.regular,0), 'malo', nullif(v.malo,0)))))), '[]'))
from public.parroquia p left join public.parroquia_vias v on v.cod = p.dpa_parroq
union all
select 'red_vial', json_build_object('type','FeatureCollection','features', coalesce(json_agg(json_build_object(
    'type','Feature',
    'geometry', st_asgeojson(st_simplify(v.geom, 0.0005), 5)::json,
    'properties', json_build_object('nombre', v.nombre, 'codigo', v."ubicación", 'jerarquia', initcap(v.jerarquia),
                  'provincia', initcap(v.provincia), 'rodadura', initcap(v.rodadura), 'estado', initcap(v.estado),
                  'carriles', v.nro_carril, 'ancho_m', v.ancho_de_c,
                  'km', round((st_length(v.geom::geography)/1000)::numeric, 2),
                  'parr', (select json_agg(p.dpa_parroq order by p.dpa_parroq) from public.parroquia p
                           where st_intersects(p.geom, v.geom))))), '[]'))
from public.red_vial_estatal v;
create unique index on public.capas_web (capa);

-- ---------- Una capa como FeatureCollection (lo que pide el visor) ----------
create or replace function public.capa_geojson(p_capa text)
returns json
language plpgsql stable security invoker
set search_path = public, extensions
as $$
begin
  if p_capa = 'aportes' then          -- capa viva: se arma en cada consulta
    return (select json_build_object('type','FeatureCollection','features', coalesce(json_agg(json_build_object(
      'type','Feature',
      'geometry', st_asgeojson(geom, 6)::json,
      'properties', json_build_object('id', id, 'categoria', categoria, 'descripcion', descripcion,
                    'responsable', autor_nombre, 'creado', creado)) order by creado desc), '[]'))
      from (select * from aportes order by creado desc limit 3000) a);
  end if;
  if p_capa not in ('provincias','cantones','parroquias','red_vial') then
    raise exception 'Capa no permitida: %', p_capa;
  end if;
  return (select fc from capas_web where capa = p_capa);
end $$;

-- ---------- Visitas: registrar y contar ----------
-- security definer: el público puede sumar una visita y ver los totales,
-- pero NO puede leer la tabla visitas directamente (RLS sin política de lectura).
create or replace function public.registrar_visita(p_pagina text default '/', p_movil boolean default null, p_ref text default null)
returns json
language plpgsql volatile security definer
set search_path = public
as $$
begin
  insert into visitas (pagina, movil, ref) values (left(p_pagina, 200), p_movil, left(p_ref, 30));
  return contar_visitas();
end $$;

create or replace function public.contar_visitas()
returns json
language sql stable security definer
set search_path = public
as $$
  select json_build_object(
    'total', (select count(*) from visitas),
    'hoy',   (select count(*) from visitas where creado >= date_trunc('day', now() at time zone 'America/Guayaquil') at time zone 'America/Guayaquil'),
    'mes',   (select count(*) from visitas where creado >= date_trunc('month', now() at time zone 'America/Guayaquil') at time zone 'America/Guayaquil'),
    'movil', (select count(*) from visitas where movil),
    'qr',    (select count(*) from visitas where ref = 'qr'));
$$;

-- Detalle diario: solo para usuarios con sesión iniciada
create or replace function public.estadisticas_visitas(p_dias int default 30)
returns json
language plpgsql stable security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión para ver las estadísticas'; end if;
  return (select coalesce(json_agg(json_build_object('dia', d::date, 'n', coalesce(n, 0)) order by d), '[]')
          from generate_series((now() at time zone 'America/Guayaquil')::date - (least(p_dias,365) - 1),
                               (now() at time zone 'America/Guayaquil')::date, interval '1 day') d
          left join (select (creado at time zone 'America/Guayaquil')::date dia, count(*) n
                     from visitas group by 1) v on v.dia = d::date);
end $$;

-- ---------- Perfil del usuario con sesión ----------
create or replace function public.mi_perfil()
returns json
language sql stable security invoker
set search_path = public
as $$
  select json_build_object('usuario', usuario, 'nombre', nombre, 'rol', rol) from perfiles where id = auth.uid();
$$;

-- ---------- Registrar un aporte (formulario PÚBLICO, sin iniciar sesión) ----------
-- Es la ÚNICA puerta de escritura: el público no tiene permiso INSERT directo sobre la
-- tabla. La función valida los datos, limita el ritmo de envíos y arma la geometría.
drop function if exists public.registrar_aporte(text, text, double precision, double precision, real);
create or replace function public.registrar_aporte(
  p_categoria text, p_descripcion text, p_nombre text,
  p_lat double precision, p_lon double precision, p_precision real default null)
returns bigint
language plpgsql volatile security definer
set search_path = public, extensions
as $$
declare nuevo bigint;
begin
  if p_lat is null or p_lon is null
     or not st_intersects(st_setsrid(st_makepoint(p_lon, p_lat), 4326), st_makeenvelope(-92.5, -5.1, -75.0, 1.7, 4326)) then
    raise exception 'La ubicación debe estar dentro del Ecuador';
  end if;
  if (select count(*) from aportes where creado > now() - interval '1 minute') >= 20 then
    raise exception 'Demasiados envíos en este momento; intenta en un minuto';
  end if;
  insert into aportes (categoria, descripcion, autor, autor_nombre, precision_m, geom)
  values (p_categoria, trim(p_descripcion), auth.uid(),
          coalesce((select coalesce(nombre, usuario) from perfiles where id = auth.uid()),
                   nullif(left(trim(p_nombre), 80), ''), 'Anónimo'),
          p_precision, st_setsrid(st_makepoint(p_lon, p_lat), 4326))
  returning id into nuevo;
  return nuevo;
end $$;

grant execute on function public.capa_geojson(text)                          to anon, authenticated;
grant execute on function public.registrar_visita(text, boolean, text)       to anon, authenticated;
grant execute on function public.contar_visitas()                            to anon, authenticated;
grant execute on function public.estadisticas_visitas(int)                   to authenticated;
grant execute on function public.mi_perfil()                                 to authenticated;
grant execute on function public.registrar_aporte(text, text, text, double precision, double precision, real) to anon, authenticated;
revoke execute on function public.estadisticas_visitas(int) from anon;
