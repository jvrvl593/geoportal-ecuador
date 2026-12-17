-- =====================================================================
--  GEOPORTAL ECUADOR · Paso 1: PostGIS y tablas
--  Ejecutar en Supabase > SQL Editor.
--
--  CARGA DE CAPAS DESDE QGIS (como en el curso):
--   1. Conecta QGIS a Supabase (PostgreSQL > Nueva conexión, host del pooler, puerto 5432).
--   2. Administrador de BBDD > Importar capa, SRC destino EPSG:4326, esquema public:
--        LIMITE_PROVINCIAL_CONALI_CNE_2022          -> tabla  provincia
--        ORGANIZACIÓN TERRITORIAL CANTONAL          -> tabla  canton
--        ORGANIZACION_TERRITORIAL_PARROQUIAL        -> tabla  parroquia
--        ESTADO_DE_LA_RED_VIAL_ESTATAL_2019 (MTOP)  -> tabla  red_vial_estatal
--      Marca "Convertir nombres de campo a minúsculas" y "Crear índice espacial".
--      (Si importas en UTM 17S / EPSG:32717 cambia el SRID abajo o reproyecta al importar.)
--   Las tablas de abajo documentan la estructura esperada; si QGIS ya las creó, se omiten.
-- =====================================================================

create extension if not exists postgis;

create table if not exists public.provincia (
  id serial primary key,
  codpro varchar(2), provincia varchar(100),
  geom geometry(MultiPolygon, 4326)
);

create table if not exists public.canton (
  id serial primary key,
  dpa_canton varchar(4), dpa_descan varchar(100),
  dpa_provin varchar(2), dpa_despro varchar(100),
  geom geometry(MultiPolygon, 4326)
);

create table if not exists public.parroquia (
  id serial primary key,
  dpa_parroq varchar(6), dpa_despar varchar(150),
  dpa_canton varchar(4), dpa_descan varchar(100),
  dpa_provin varchar(2), dpa_despro varchar(100),
  txt varchar(60),           -- CABECERA CANTONAL / PARROQUIA RURAL / PARROQUIA URBANA
  geom geometry(MultiPolygon, 4326)
);

create table if not exists public.red_vial_estatal (
  id serial primary key,
  nombre varchar(254), "ubicación" varchar(20), jerarquia varchar(30), provincia varchar(60),
  rodadura varchar(60), estado varchar(20), nro_carril numeric, ancho_de_c numeric,
  muy_bueno numeric, bueno numeric, regular numeric, malo numeric, total numeric,
  geom geometry(MultiLineString, 4326)
);

-- ---------- Aportes ciudadanos (solo usuarios con sesión) ----------
create table if not exists public.aportes (
  id           bigint generated always as identity primary key,
  categoria    text not null check (categoria in ('Vía en mal estado','Punto de interés','Riesgo','Servicio','Otro')),
  descripcion  text not null check (char_length(descripcion) between 3 and 500),
  autor        uuid default auth.uid() references auth.users(id) on delete set null,
  autor_nombre text,
  precision_m  real,
  creado       timestamptz not null default now(),
  geom         geometry(Point, 4326) not null
);

-- ---------- Contador de visitas ----------
create table if not exists public.visitas (
  id      bigint generated always as identity primary key,
  creado  timestamptz not null default now(),
  pagina  text,
  movil   boolean,
  ref     text            -- de dónde llegó (qr, enlace, directo)
);

-- ---------- Perfiles y roles de los usuarios del login ----------
create table if not exists public.perfiles (
  id      uuid primary key references auth.users(id) on delete cascade,
  usuario text unique not null,
  nombre  text,
  rol     text not null default 'editor' check (rol in ('editor','admin'))
);

-- Índices espaciales y de fecha
create index if not exists provincia_geom_idx on public.provincia using gist (geom);
create index if not exists canton_geom_idx    on public.canton    using gist (geom);
create index if not exists parroquia_geom_idx on public.parroquia using gist (geom);
create index if not exists red_vial_geom_idx  on public.red_vial_estatal using gist (geom);
create index if not exists aportes_geom_idx   on public.aportes   using gist (geom);
create index if not exists visitas_creado_idx on public.visitas (creado);

-- Revisar las capas cargadas:
-- select f_table_name, type, srid from geometry_columns where f_table_schema='public' order by 1;
