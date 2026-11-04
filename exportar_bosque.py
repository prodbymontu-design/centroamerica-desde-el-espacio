"""
Centroamérica desde el espacio: alarma de pérdida de vegetación en La Mosquitia (OPERA DIST-ALERT)
================================================================================================

Genera data/bosque_mosquitia.json: dónde se perdió vegetación en los últimos 12 meses en
La Mosquitia hondureña (Gracias a Dios, Iriona, Dulce Nombre de Culmí y Catacamas), según el
producto OPERA DIST-ALERT-HLS de la NASA (Landsat + Sentinel-2, píxeles de 30 m).

Cómo:
  1. Busca en CMR el gránulo más reciente de cada cuadro MGRS que toca la zona. Cada gránulo
     arrastra el estado de cada píxel durante un año, así que el último basta.
  2. Baja dos capas por cuadro: VEG-DIST-STATUS y VEG-DIST-DATE (~1,5 MB).
  3. Cuenta solo pérdida CONFIRMADA (alta confianza, ≥400 en la escala de la NASA):
       fuerte  = se perdió ≥50 % de la vegetación (códigos 6 y 8): típico de desmonte;
       parcial = <50 % (códigos 3 y 7): típico de quema, tala selectiva o degradación.
     Las detecciones "primera" y "provisional" (1, 2, 4, 5) se ignoran.
  4. Suma hectáreas por celda de ~1 km, por municipio, por área protegida y por mes.

Códigos según la especificación OPERA DIST HLS V1 (JPL D-108277, tabla 4-1).
Fecha = días desde el 31 de diciembre de 2020.

Necesita la cuenta gratuita de NASA Earthdata (~/.netrc o EARTHDATA_TOKEN).
  python exportar_bosque.py            # usa insumos/areas_mosquitia.geojson
  python exportar_bosque.py --areas    # vuelve a sacar las áreas protegidas de WDPA (Earth Engine)

Pérdida de vegetación NO es lo mismo que deforestación: incluye quemas de sabana de pino,
huracanes y ríos que cambian de cauce. Es una alerta para revisar, no un dato oficial
(la autoridad forestal es el ICF).
"""

import collections
import datetime as dt
import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

import numpy as np
import rasterio
from rasterio import features
from pyproj import Transformer

from exportar_batimetria import token as token_earthdata

RAIZ = pathlib.Path(__file__).parent
DATOS = RAIZ / "data"
CACHE = RAIZ / ".cache_dist"                                  # en .gitignore
AREAS = RAIZ / "insumos" / "areas_mosquitia.geojson"           # fuera de data/: no se publica (licencia WDPA)
COLECCION = "C2746980408-LPCLOUD"                             # OPERA_L3_DIST-ALERT-HLS_V1
CMR = "https://cmr.earthdata.nasa.gov/search/granules.json"
CAJA = (-86.0, 14.0, -83.1, 16.0)
MUNICIPIOS = ("Puerto Lempira", "Brus Laguna", "Ahuas", "Juan Francisco  Bulnes", "Ramón Villeda Morales",
              "Wampusirpi", "Iriona", "Dulce Nombre de Culmi", "Catacamas")
# Áreas protegidas (nombre en WDPA → nombre a mostrar). Río Plátano tiene varios polígonos: se unen.
AREAS_WDPA = {"Plátano": "Biosfera del Río Plátano", "Tawahka": "Biosfera Tawahka Asagni", "Patuca": "Parque Nacional Patuca",
              "Rus Rus": "Reserva Rus Rus", "Warunta": "Warunta", "Mocorón": "Mocorón"}
FUERTE, PARCIAL = (6, 8), (3, 7)
EPOCA = dt.date(2020, 12, 31)
HA_PIXEL = 0.09                                               # 30 m × 30 m
VENTANA_DIAS = 365
RECIENTE_DIAS = 30
CELDA = 0.01                                                  # ~1,1 km
HA_MIN_CELDA = 1.0                                            # celdas más chicas: manchas sueltas, se cuentan pero no se dibujan
DEDUP = 0.0003                                                # ~33 m: un píxel que aparece en dos cuadros cuenta una vez
BUSQUEDA_DIAS = 40
REINTENTOS = 4


def token():
    return os.environ.get("EARTHDATA_TOKEN") or token_earthdata()


def bajar(url, destino, tok):
    if destino.exists():
        return destino
    for intento in range(REINTENTOS):
        try:
            req = urllib.request.Request(url, headers={"Authorization": f"Bearer {tok}"})
            with urllib.request.urlopen(req, timeout=90) as r:
                parcial = destino.with_suffix(".parcial")
                parcial.write_bytes(r.read())
            parcial.rename(destino)
            return destino
        except (urllib.error.URLError, TimeoutError) as e:
            print(f"  {destino.name}: {e}; reintento {intento + 1}", flush=True)
            time.sleep(10 * (intento + 1))
    raise SystemExit(f"No se pudo bajar {url}")


def granulos_recientes():
    """El gránulo más reciente de cada cuadro MGRS: {cuadro: (fecha, {capa: url})}."""
    desde = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=BUSQUEDA_DIAS)).strftime("%Y-%m-%dT%H:%M:%SZ")
    ultimos, pagina = {}, 1
    while True:
        q = urllib.parse.urlencode({"collection_concept_id": COLECCION, "bounding_box": ",".join(map(str, CAJA)),
                                    "temporal": f"{desde},", "page_size": 2000, "page_num": pagina, "sort_key": "-start_date"})
        lote = json.load(urllib.request.urlopen(f"{CMR}?{q}", timeout=120))["feed"]["entry"]
        for g in lote:
            cuadro = g["title"].split("_")[3]                     # OPERA_L3_DIST-ALERT-HLS_T16PGB_...
            if cuadro in ultimos and ultimos[cuadro][0] >= g["time_start"]:
                continue
            capas = {}
            for l in g["links"]:
                h = l["href"]
                if h.startswith("https://") and h.endswith(".tif"):
                    capas[h.rsplit("_", 1)[-1][:-4]] = h
            if "VEG-DIST-STATUS" in capas and "VEG-DIST-DATE" in capas:
                ultimos[cuadro] = (g["time_start"], capas)
        if len(lote) < 2000:
            return ultimos
        pagina += 1


def poligonos(geom):
    if geom["type"] == "GeometryCollection":                   # dissolve de Earth Engine puede dejar líneas sueltas
        return [pol for g in geom["geometries"] if g["type"] in ("Polygon", "MultiPolygon") for pol in poligonos(g)]
    return geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]


def municipios():
    geo = json.loads((DATOS / "municipios.geojson").read_text(encoding="utf-8"))
    elegidos = [f for f in geo["features"] if f["properties"]["n"] in MUNICIPIOS and f["properties"].get("p", "HN") == "HN"]
    faltan = set(MUNICIPIOS) - {f["properties"]["n"] for f in elegidos}
    if faltan:
        raise SystemExit(f"No encontré estos municipios en municipios.geojson: {faltan}")
    return [(f["properties"]["n"], {"type": "MultiPolygon", "coordinates": f["geometry"]["coordinates"]}) for f in elegidos]


def sacar_areas():
    """Polígonos simplificados de WDPA (Earth Engine). Solo para calcular: no se publican."""
    import ee
    ee.Initialize(project="maps-513613")
    wdpa = ee.FeatureCollection("WCMC/WDPA/current/polygons").filterBounds(ee.Geometry.Rectangle(list(CAJA))).filter(ee.Filter.eq("ISO3", "HND"))
    salida = []
    for clave, nombre in AREAS_WDPA.items():
        sel = wdpa.filter(ee.Filter.stringContains("NAME", clave))
        geom = sel.geometry().dissolve(100).simplify(100).getInfo()
        salida.append({"type": "Feature", "properties": {"n": nombre, "wdpa": sel.aggregate_array("NAME").getInfo()}, "geometry": geom})
        print(f"  {nombre}: {len(salida[-1]['properties']['wdpa'])} polígono(s) de WDPA", flush=True)
    AREAS.parent.mkdir(exist_ok=True)
    AREAS.write_text(json.dumps({"type": "FeatureCollection", "fuente": "WDPA vía Earth Engine; no redistribuir", "features": salida}), encoding="utf-8")


def a_utm(geom, transf):
    pols = []
    for pol in poligonos(geom):
        pols.append([[list(transf.transform(x, y)) for x, y in anillo] for anillo in pol])
    return {"type": "MultiPolygon", "coordinates": pols}


def pixeles(cuadro, capas, tok, munis, areas, hoy):
    """Píxeles con pérdida confirmada en la ventana: lat, lon, fuerte (bool), día, municipio, bits de área."""
    carpeta = CACHE / cuadro
    carpeta.mkdir(parents=True, exist_ok=True)
    rutas = {c: bajar(capas[c], carpeta / capas[c].rsplit("/", 1)[-1], tok) for c in ("VEG-DIST-STATUS", "VEG-DIST-DATE")}
    with rasterio.open(rutas["VEG-DIST-STATUS"]) as r:
        estado, transform, crs, forma = r.read(1), r.transform, r.crs, r.shape
    with rasterio.open(rutas["VEG-DIST-DATE"]) as r:
        dia = r.read(1)
    a_proj = Transformer.from_crs("EPSG:4326", crs, always_xy=True)
    id_muni = features.rasterize([(a_utm(g, a_proj), i + 1) for i, (_, g) in enumerate(munis)], out_shape=forma, transform=transform, dtype="uint8")
    bits = np.zeros(forma, dtype="uint8")
    for i, (_, g) in enumerate(areas):
        bits |= features.rasterize([(a_utm(g, a_proj), 1 << i)], out_shape=forma, transform=transform, dtype="uint8")
    desde = (hoy - EPOCA).days - VENTANA_DIAS
    ok = np.isin(estado, FUERTE + PARCIAL) & (dia > desde) & (id_muni > 0)
    filas, cols = np.nonzero(ok)
    xs, ys = rasterio.transform.xy(transform, filas, cols)
    lon, lat = Transformer.from_crs(crs, "EPSG:4326", always_xy=True).transform(np.asarray(xs), np.asarray(ys))
    return np.column_stack([lat, lon, np.isin(estado[ok], FUERTE), dia[ok], id_muni[ok], bits[ok]])


def resumen(sel):
    fuerte = sel[:, 2] == 1
    return {"ha_fuerte": round(float(fuerte.sum() * HA_PIXEL), 1), "ha_parcial": round(float((~fuerte).sum() * HA_PIXEL), 1)}


def main():
    if "--areas" in sys.argv or not AREAS.exists():
        print("Sacando áreas protegidas de WDPA…", flush=True)
        sacar_areas()
    tok = token()
    hoy = dt.date.today()
    munis = municipios()
    areas = [(f["properties"]["n"], f["geometry"]) for f in json.loads(AREAS.read_text(encoding="utf-8"))["features"]]
    granulos = granulos_recientes()
    print(f"{len(granulos)} cuadros MGRS con datos recientes", flush=True)
    todos = []
    for cuadro, (fecha, capas) in sorted(granulos.items()):
        p = pixeles(cuadro, capas, tok, munis, areas, hoy)
        print(f"  {cuadro} ({fecha[:10]}): {len(p):,} píxeles con pérdida confirmada", flush=True)
        todos.append(p)
    p = np.concatenate(todos)
    # Los cuadros MGRS se solapan unos 10 km: el mismo píxel cuenta una sola vez.
    claves = np.round(p[:, 0] / DEDUP).astype(np.int64) * 10_000_000 + np.round(p[:, 1] / DEDUP).astype(np.int64)
    _, unicos = np.unique(claves, return_index=True)
    p = p[unicos]
    dia_hoy = (hoy - EPOCA).days
    print(f"{len(p):,} píxeles únicos ({len(p) * HA_PIXEL:,.0f} ha)", flush=True)

    fil, col = np.round(p[:, 0] / CELDA).astype(np.int64), np.round(p[:, 1] / CELDA).astype(np.int64)
    celdas, cual = np.unique(np.column_stack([fil, col]), axis=0, return_inverse=True)
    cual = cual.ravel()
    n_fuerte = np.bincount(cual, weights=p[:, 2], minlength=len(celdas))
    n_todos = np.bincount(cual, minlength=len(celdas))
    ultimo = np.zeros(len(celdas), dtype=np.int64)
    np.maximum.at(ultimo, cual, p[:, 3].astype(np.int64))
    fecha = lambda d: str(EPOCA + dt.timedelta(days=int(d)))
    puntos = sorted(([round(int(k[0]) * CELDA, 3), round(int(k[1]) * CELDA, 3), round(float(f) * HA_PIXEL, 1), round(float(t - f) * HA_PIXEL, 1), fecha(u)]
                     for k, f, t, u in zip(celdas, n_fuerte, n_todos, ultimo) if t * HA_PIXEL >= HA_MIN_CELDA), key=lambda x: x[4])

    reciente = p[:, 3] > dia_hoy - RECIENTE_DIAS
    por_muni = {n: {**resumen(p[p[:, 4] == i + 1]), "ha_30d": round(float(((p[:, 4] == i + 1) & reciente).sum() * HA_PIXEL), 1)}
                for i, (n, _) in enumerate(munis)}
    por_area = {}
    for i, (n, _) in enumerate(areas):
        dentro = (p[:, 5].astype(np.uint8) & (1 << i)) > 0
        por_area[n] = {**resumen(p[dentro]), "ha_30d": round(float((dentro & reciente).sum() * HA_PIXEL), 1)}
    dias, cuantos = np.unique(p[:, 3].astype(np.int64), return_counts=True)
    meses = collections.Counter()
    for d, c in zip(dias, cuantos):
        meses[fecha(d)[:7]] += int(c)
    serie = [[m, round(meses[m] * HA_PIXEL)] for m in sorted(meses)]

    total = resumen(p)
    (DATOS / "bosque_mosquitia.json").write_text(json.dumps({
        "fuente": "NASA OPERA DIST-ALERT-HLS v1 (LP DAAC), píxeles de 30 m",
        "generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "desde": fecha(dia_hoy - VENTANA_DIAS), "hasta": str(hoy),
        "granulos": {c: f[:10] for c, (f, _) in sorted(granulos.items())},
        "caja": CAJA, "celda_grados": CELDA,
        "total": {**total, "ha_30d": round(float(reciente.sum() * HA_PIXEL), 1)},
        "municipios": por_muni, "areas": por_area, "meses": serie,
        "aviso": "Pérdida de vegetación confirmada por satélite, no necesariamente deforestación: incluye quemas, huracanes y ríos. Alerta para revisar; la autoridad forestal es el ICF.",
        "campos": ["lat", "lon", "ha_fuerte (≥50 %)", "ha_parcial (<50 %)", "ultima_deteccion"], "puntos": puntos,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"→ data/bosque_mosquitia.json: {len(puntos)} celdas; {total['ha_fuerte']:,} ha fuerte + {total['ha_parcial']:,} ha parcial en 12 meses")
    for n, v in por_area.items():
        print(f"   {n}: {v}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
