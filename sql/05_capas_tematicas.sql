-- =====================================================================
--  GEOPORTAL ECUADOR · Paso 5: capas temáticas (salud, turismo, ambiente,
--  amenazas volcánicas y sísmicas, y niveles de planificación).
--  Una sola tabla PostGIS: cada fila es un elemento de una capa y sus atributos van en jsonb.
--  Los datos están en data/<capa>.geojson (se cargan con QGIS o por lotes).
-- =====================================================================
create table if not exists public.capas_tematicas (
  id    bigserial primary key,
  capa  text not null check (capa in ('salud','bupa','alojamiento','areas_protegidas',
        'volcanes','ceniza','lahares','peligro_volcanico',
        'sismos','peligro_sismico','fallas_tectonicas','fallas_geologicas',
        'zonas','distritos','circuitos','subcircuitos')),
  orden int not null default 0,
  props jsonb not null default '{}',
  geom  geometry(Geometry, 4326) not null
);
create index if not exists capas_tematicas_geom on public.capas_tematicas using gist (geom);
create index if not exists capas_tematicas_capa on public.capas_tematicas (capa, orden);

-- Lectura pública; nadie escribe desde el navegador
alter table public.capas_tematicas enable row level security;
drop policy if exists "lectura publica" on public.capas_tematicas;
create policy "lectura publica" on public.capas_tematicas for select to anon, authenticated using (true);

-- Un GeoJSON precalculado por capa
drop materialized view if exists public.capas_tematicas_web;
create materialized view public.capas_tematicas_web as
select capa, json_build_object('type','FeatureCollection','features',
         json_agg(json_build_object('type','Feature','properties', props, 'geometry', st_asgeojson(geom, 5)::json) order by orden)) as fc
from public.capas_tematicas group by capa;
create unique index on public.capas_tematicas_web (capa);
-- Después de cargar o actualizar datos:  refresh materialized view public.capas_tematicas_web;

-- capa_geojson ahora también entrega las capas temáticas
create or replace function public.capa_geojson(p_capa text)
returns json
language plpgsql stable security invoker
set search_path = public, extensions
as $$
begin
  if p_capa = 'aportes' then
    return (select json_build_object('type','FeatureCollection','features', coalesce(json_agg(json_build_object(
      'type','Feature',
      'geometry', st_asgeojson(geom, 6)::json,
      'properties', json_build_object('id', id, 'categoria', categoria, 'descripcion', descripcion,
                    'responsable', autor_nombre, 'creado', creado)) order by creado desc), '[]'))
      from (select * from aportes order by creado desc limit 3000) a);
  end if;
  if p_capa in ('eventos','siniestros') then
    return (select fc from capas_riesgo where capa = p_capa);
  end if;
  if p_capa in ('provincias','cantones','parroquias','red_vial') then
    return (select fc from capas_web where capa = p_capa);
  end if;
  if not exists (select 1 from capas_tematicas_web where capa = p_capa) then
    raise exception 'Capa no permitida: %', p_capa;
  end if;
  return (select fc from capas_tematicas_web where capa = p_capa);
end $$;

grant select on public.capas_tematicas, public.capas_tematicas_web to anon, authenticated;
grant execute on function public.capa_geojson(text) to anon, authenticated;
