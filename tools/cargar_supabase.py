"""Carga las capas del geoportal en Supabase/PostGIS y ejecuta los scripts SQL.

Alternativa a "QGIS > Administrador de BBDD > Importar capa" (ambas dejan las mismas tablas).

1. En Supabase: Connect > Session pooler > copia la cadena URI (postgresql://postgres.xxxx:[TU-CLAVE]@...:5432/postgres)
2. Crea el archivo  geoportal/.env.local  (está en .gitignore, NUNCA se sube a GitHub) con una línea:
       DATABASE_URL=postgresql://postgres.xxxx:TU-CLAVE@aws-0-....pooler.supabase.com:5432/postgres
3. pip install "psycopg[binary]" pyshp shapely pyproj
4. python tools/cargar_supabase.py            (la primera vez)
   python tools/cargar_supabase.py --reemplazar  (vacía y vuelve a cargar las 4 capas)

Límites: se cargan desde data/*.geojson (ya simplificados y sin huecos entre niveles).
Red vial: se carga desde el shapefile del MTOP con todos sus atributos (estado por km).
"""
import argparse, json, os, sys
import psycopg

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VIAS_SHP = r"C:\Users\Usuario\Desktop\MTOP estado de la red vial estatal 2019\ESTADO_DE_LA_RED_VIAL_ESTATAL_2019.shp"

ap = argparse.ArgumentParser()
ap.add_argument("--reemplazar", action="store_true", help="vacía las 4 tablas de capas antes de cargar")
ap.add_argument("--vias", default=VIAS_SHP)
args = ap.parse_args()


def leer_env():
    ruta = os.path.join(BASE, ".env.local")
    if os.environ.get("DATABASE_URL"):
        return os.environ["DATABASE_URL"]
    if not os.path.exists(ruta):
        sys.exit("Falta geoportal/.env.local con DATABASE_URL=... (ver instrucciones al inicio del script)")
    for linea in open(ruta, encoding="utf-8"):
        if linea.strip().startswith("DATABASE_URL="):
            return linea.split("=", 1)[1].strip().strip('"')
    sys.exit("No encontré DATABASE_URL en .env.local")


def sql_archivo(cur, nombre):
    print("· Ejecutando", nombre)
    cur.execute(open(os.path.join(BASE, "sql", nombre), encoding="utf-8").read())


def geojson(nombre):
    return json.load(open(os.path.join(BASE, "data", nombre + ".geojson"), encoding="utf-8"))["features"]


def vias_mtop(ruta):
    import shapefile
    from shapely.geometry import shape, mapping
    from shapely.ops import transform
    import shapely
    from pyproj import Transformer
    t = Transformer.from_crs("EPSG:32717", "EPSG:4326", always_xy=True).transform
    r = shapefile.Reader(ruta, encoding="utf-8", encodingErrors="surrogateescape")

    def fix(v):
        if isinstance(v, str):
            try:
                v.encode("utf-8")
            except UnicodeEncodeError:
                v = v.encode("utf-8", "surrogateescape").decode("cp1252", "replace")
            return v.strip()
        return v
    for sr in r.iterShapeRecords():
        d = {k: fix(v) for k, v in sr.record.as_dict().items()}
        g = transform(t, shapely.force_2d(shape(sr.shape.__geo_interface__)))
        yield d, json.dumps(mapping(g))


with psycopg.connect(leer_env(), autocommit=False) as con, con.cursor() as cur:
    sql_archivo(cur, "01_tablas.sql")
    cur.execute("select (select count(*) from provincia) + (select count(*) from canton) + (select count(*) from parroquia) + (select count(*) from red_vial_estatal)")
    if cur.fetchone()[0] and not args.reemplazar:
        sys.exit("Las tablas ya tienen datos. Usa --reemplazar para volver a cargarlas.")
    if args.reemplazar:
        cur.execute("truncate provincia, canton, parroquia, red_vial_estatal restart identity")

    print("· Provincias")
    for f in geojson("provincias"):
        p = f["properties"]
        cur.execute("insert into provincia (codpro, provincia, geom) values (%s, %s, st_multi(st_setsrid(st_geomfromgeojson(%s), 4326)))",
                    (p["cod"], p["nombre"], json.dumps(f["geometry"])))
    print("· Cantones")
    for f in geojson("cantones"):
        p = f["properties"]
        cur.execute("insert into canton (dpa_canton, dpa_descan, dpa_provin, dpa_despro, geom) values (%s,%s,%s,%s, st_multi(st_setsrid(st_geomfromgeojson(%s), 4326)))",
                    (p["cod"], p["nombre"], p["cod"][:2], p["provincia"], json.dumps(f["geometry"])))
    print("· Parroquias")
    for f in geojson("parroquias"):
        p = f["properties"]
        cur.execute("insert into parroquia (dpa_parroq, dpa_despar, dpa_canton, dpa_descan, dpa_provin, dpa_despro, txt, geom) values (%s,%s,%s,%s,%s,%s,%s, st_multi(st_setsrid(st_geomfromgeojson(%s), 4326)))",
                    (p["cod"], p["nombre"], p["cod"][:4], p["canton"], p["cod"][:2], p["provincia"], (p.get("tipo") or "").upper(), json.dumps(f["geometry"])))
    print("· Red vial estatal (MTOP)")
    n = 0
    for d, g in vias_mtop(args.vias):
        cur.execute("""insert into red_vial_estatal (nombre, "ubicación", jerarquia, provincia, rodadura, estado, nro_carril, ancho_de_c,
                       muy_bueno, bueno, regular, malo, total, geom)
                       values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s, st_multi(st_setsrid(st_geomfromgeojson(%s), 4326)))""",
                    (d.get("NOMBRE"), d.get("UBICACIÓN"), d.get("JERARQUIA"), d.get("PROVINCIA"), d.get("RODADURA"), d.get("ESTADO"),
                     d.get("Nro_CARRIL"), d.get("ANCHO_DE_C"), d.get("MUY_BUENO"), d.get("BUENO"), d.get("REGULAR"), d.get("MALO"), d.get("TOTAL"), g))
        n += 1
    print("  ", n, "tramos")

    sql_archivo(cur, "02_vistas_funciones.sql")
    sql_archivo(cur, "03_seguridad_rls.sql")
    con.commit()

    cur.execute("select count(*) from provincia"); a = cur.fetchone()[0]
    cur.execute("select count(*) from canton"); b = cur.fetchone()[0]
    cur.execute("select count(*) from parroquia"); c = cur.fetchone()[0]
    cur.execute("select count(*), round(sum(st_length(geom::geography))/1000) from red_vial_estatal"); v = cur.fetchone()
    cur.execute("select round(sum(muy_bueno+bueno+regular+malo)) from parroquia_vias"); km = cur.fetchone()[0]
    print(f"\nListo: {a} provincias, {b} cantones, {c} parroquias, {v[0]} tramos ({v[1]} km), {km} km cruzados con parroquias.")
    print("Prueba en el navegador:  <SUPABASE_URL>/rest/v1/rpc/capa_geojson  con {\"p_capa\":\"provincias\"}")
