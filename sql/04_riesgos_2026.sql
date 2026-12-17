-- =====================================================================
--  GEOPORTAL ECUADOR · Paso 4: riesgos 2026
--  · eventos_2026   : eventos adversos de "Época lluviosa" y "El Niño" registrados por la
--                     SNGR desde la alerta amarilla (18-may-2026), con la fase de alerta
--                     vigente en la fecha del evento (amarilla, naranja, roja, emergencia).
--  · siniestros_2026: siniestros de tránsito ANT de enero a octubre de 2026 (último mes
--                     publicado en la base de datos usada).
--  Los datos se preparan desde los Excel consolidados (ver README) y se cargan con QGIS
--  o con tools/cargar_supabase.py.
-- =====================================================================

create table if not exists public.eventos_2026 (
  id           serial primary key,
  fecha        date not null,
  fase         text check (fase in ('Amarilla','Naranja','Roja','Emergencia')),
  evento       text,
  causa        text,
  categoria    text,
  cod          text,              -- código DPA de la parroquia (6 dígitos)
  lugar        text,
  fallecidas   int default 0,
  afectadas    int default 0,
  damnificadas int default 0,
  viviendas    int default 0,     -- afectadas + destruidas
  geom         geometry(Point, 4326) not null
);
create index if not exists eventos_2026_geom on public.eventos_2026 using gist (geom);

create table if not exists public.siniestros_2026 (
  id         serial primary key,
  fecha      date not null,
  mes        int,
  tipo       text,
  causa      text,
  fallecidos int default 0,
  lesionados int default 0,
  cod        text,                -- código DPA de la parroquia (6 dígitos)
  geom       geometry(Point, 4326) not null
);
create index if not exists siniestros_2026_geom on public.siniestros_2026 using gist (geom);

-- Lectura pública (son datos oficiales agregados, sin datos personales)
alter table public.eventos_2026    enable row level security;
alter table public.siniestros_2026 enable row level security;
drop policy if exists "lectura publica" on public.eventos_2026;
drop policy if exists "lectura publica" on public.siniestros_2026;
create policy "lectura publica" on public.eventos_2026    for select to anon, authenticated using (true);
create policy "lectura publica" on public.siniestros_2026 for select to anon, authenticated using (true);

-- Capas web precalculadas (como capas_web): un GeoJSON listo por capa
drop materialized view if exists public.capas_riesgo;
create materialized view public.capas_riesgo as
select 'eventos'::text as capa, json_build_object('type','FeatureCollection','features', coalesce(json_agg(json_build_object(
    'type','Feature', 'geometry', st_asgeojson(geom, 5)::json,
    'properties', json_build_object('fecha', fecha, 'fase', fase, 'evento', evento, 'causa', causa, 'categoria', categoria,
                  'cod', cod, 'lugar', lugar, 'fallecidas', fallecidas, 'afectadas', afectadas,
                  'damnificadas', damnificadas, 'viviendas', viviendas)) order by fecha), '[]')) as fc
from public.eventos_2026
union all
select 'siniestros', json_build_object('type','FeatureCollection','features', coalesce(json_agg(json_build_object(
    'type','Feature', 'geometry', st_asgeojson(geom, 5)::json,
    'properties', json_build_object('fecha', fecha, 'mes', mes, 'tipo', tipo, 'causa', causa,
                  'fallecidos', fallecidos, 'lesionados', lesionados, 'cod', cod)) order by fecha), '[]'))
from public.siniestros_2026;
create unique index on public.capas_riesgo (capa);
-- Después de cargar o actualizar datos:  refresh materialized view public.capas_riesgo;

-- capa_geojson ahora también entrega 'eventos' y 'siniestros'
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
  if p_capa not in ('provincias','cantones','parroquias','red_vial') then
    raise exception 'Capa no permitida: %', p_capa;
  end if;
  return (select fc from capas_web where capa = p_capa);
end $$;

grant select on public.eventos_2026, public.siniestros_2026, public.capas_riesgo to anon, authenticated;
grant execute on function public.capa_geojson(text) to anon, authenticated;
