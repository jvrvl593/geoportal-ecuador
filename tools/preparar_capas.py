"""Convierte las capas oficiales (shapefile UTM 17S) en GeoJSON livianos para el visor
y precalcula los indicadores de red vial por parroquia.

Entradas (rutas por defecto en este equipo; puedes pasar otras con --prov --can --par --vias):
  - CONALI/CNE 2022: provincias, cantones, parroquias
  - MTOP: Estado de la red vial estatal 2019

Salidas:
  data/provincias.geojson  data/cantones.geojson  data/parroquias.geojson  data/red_vial.geojson

Requiere: pip install pyshp shapely pyproj
Uso:      python tools/preparar_capas.py
"""
import argparse, json, os
import shapefile
import shapely
from shapely.geometry import shape, mapping
from shapely.ops import transform
from pyproj import Transformer

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D1 = r"C:\Users\Usuario\Documents\ArcGIS\Projects\01Shape\CONELI2022"
ap = argparse.ArgumentParser()
ap.add_argument("--prov", default=D1 + r"\01Provincias\LIMITE_PROVINCIAL_CONALI_CNE_2022.shp")
ap.add_argument("--can", default=D1 + r"\02Cantones\ORGANIZACIÓN TERRITORIAL CANTONAL.shp")
ap.add_argument("--par", default=D1 + r"\03Parroquias\ORGANIZACION_TERRITORIAL_PARROQUIAL.shp")
ap.add_argument("--vias", default=r"C:\Users\Usuario\Desktop\MTOP estado de la red vial estatal 2019\ESTADO_DE_LA_RED_VIAL_ESTATAL_2019.shp")
args = ap.parse_args()

to4326 = Transformer.from_crs("EPSG:32717", "EPSG:4326", always_xy=True).transform


def leer(path):
    # Algunos .dbf mezclan UTF-8 y Windows-1252: se lee en UTF-8 y lo que falle se reinterpreta
    r = shapefile.Reader(path, encoding="utf-8", encodingErrors="surrogateescape")
    def fix(v):
        if isinstance(v, str):
            try:
                v.encode("utf-8")
            except UnicodeEncodeError:
                v = v.encode("utf-8", "surrogateescape").decode("cp1252", "replace")
        return v
    for sr in r.iterShapeRecords():
        yield shape(sr.shape.__geo_interface__), {k: fix(v) for k, v in sr.record.as_dict().items()}


def redondear(geom, nd=5):
    return json.loads(json.dumps(mapping(geom)), parse_float=lambda x: round(float(x), nd))


def titulo(s):
    s = (s or "").strip()
    return s if not s.isupper() else s.title()


def guardar(nombre, feats):
    p = os.path.join(BASE, "data", nombre + ".geojson")
    with open(p, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": feats}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{nombre}: {len(feats)} entidades, {os.path.getsize(p)/1e6:.2f} MB")


def poligonos(path, tol, props_fn):
    geoms, props = [], []
    for g, rec in leer(path):
        g = shapely.make_valid(g)
        geoms.append(g)
        props.append(props_fn(rec, g))
    # Simplificación de cobertura: conserva los bordes compartidos (sin huecos ni traslapes)
    simp = shapely.coverage_simplify(geoms, tolerance=tol) if hasattr(shapely, "coverage_simplify") \
        else [g.simplify(tol, preserve_topology=True) for g in geoms]
    global SIMP_PAR
    SIMP_PAR = list(simp)
    feats = []
    for g, p in zip(simp, props):
        g = transform(to4326, g)
        feats.append({"type": "Feature", "properties": p, "geometry": redondear(g)})
    return geoms, props, feats


# ---------- Límites ----------
prov_g, prov_p, prov_f = poligonos(args.prov, 900, lambda r, g: {
    "cod": r["CODPRO"], "nombre": titulo(r["PROVINCIA"]), "area_km2": round(g.area / 1e6, 1)})
par_g, par_p, par_f = poligonos(args.par, 250, lambda r, g: {
    "cod": r["DPA_PARROQ"], "nombre": titulo(r["DPA_DESPAR"]), "canton": titulo(r["DPA_DESCAN"]),
    "provincia": titulo(r["DPA_DESPRO"]), "tipo": titulo(r["txt"]), "area_km2": round(g.area / 1e6, 2)})

# Cantones: atributos de la capa cantonal; geometría = unión de sus parroquias ya simplificadas
# (así los tres niveles encajan perfectamente y el archivo queda liviano)
can_p = []
for _, r in leer(args.can):
    can_p.append({"cod": r["DPA_CANTON"], "nombre": titulo(r["DPA_DESCAN"]), "provincia": titulo(r["DPA_DESPRO"])})
grupos = {}
for g, p in zip(SIMP_PAR, par_p):
    grupos.setdefault(p["cod"][:4], []).append(g)
can_f = []
for p in can_p:
    partes = grupos.get(p["cod"])
    if not partes:
        continue
    u = shapely.unary_union(partes)
    p["area_km2"] = round(sum(x["area_km2"] for x in par_p if x["cod"][:4] == p["cod"]), 1)
    can_f.append({"type": "Feature", "properties": p, "geometry": redondear(transform(to4326, u))})

# ---------- Red vial estatal + cruce con parroquias ----------
arbol = shapely.STRtree(par_g)
ESTADOS = ["MUY BUENO", "BUENO", "REGULAR", "MALO"]
km_par = {p["cod"]: {e: 0.0 for e in ESTADOS} for p in par_p}
vias_f = []
for g, r in leer(args.vias):
    g = shapely.force_2d(g)
    estado = (r.get("ESTADO") or "SIN DATO").strip().upper()
    codigos = []
    for i in arbol.query(g, predicate="intersects"):
        tramo_km = g.intersection(par_g[i]).length / 1000
        if tramo_km <= 0:
            continue
        cod = par_p[i]["cod"]
        codigos.append(cod)
        # distribuye la longitud en buen/regular/malo según la valoración MTOP del tramo
        total = r.get("TOTAL") or 0
        if total:
            for e, campo in (("MUY BUENO", "MUY_BUENO"), ("BUENO", "BUENO"), ("REGULAR", "REGULAR"), ("MALO", "MALO")):
                km_par[cod][e] += tramo_km * (r.get(campo) or 0) / total
        elif estado in km_par[cod]:
            km_par[cod][estado] += tramo_km
    s = transform(to4326, g.simplify(60))
    vias_f.append({"type": "Feature", "geometry": redondear(s), "properties": {
        "nombre": titulo(r.get("NOMBRE")), "codigo": (r.get("UBICACIÓN") or "").strip(),
        "jerarquia": titulo(r.get("JERARQUIA")), "provincia": titulo(r.get("PROVINCIA")),
        "rodadura": titulo(r.get("RODADURA")), "estado": titulo(estado),
        "carriles": int(r.get("Nro_CARRIL") or 0) or None, "ancho_m": r.get("ANCHO_DE_C") or None,
        "km": round(g.length / 1000, 2), "parr": sorted(set(codigos))}})

for p, f in zip(par_p, par_f):
    k = km_par[p["cod"]]
    f["properties"]["vias_km"] = {e.lower().replace(" ", "_"): round(v, 2) for e, v in k.items() if v > 0.005}

os.makedirs(os.path.join(BASE, "data"), exist_ok=True)
guardar("provincias", prov_f)
guardar("cantones", can_f)
guardar("parroquias", par_f)
guardar("red_vial", vias_f)
