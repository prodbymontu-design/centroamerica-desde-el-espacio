"""
Centroamérica desde el espacio: estrés de la vegetación en el Corredor Seco (ECOSTRESS ESI, NASA)
===============================================================================================

Genera:
  data/corredor_seco.png    anomalía del índice de estrés evaporativo (ESI) de los últimos 60 días
                            frente a la misma época de 2019–2025, en EPSG:3857
  data/corredor_seco.json   límites, ventana, pasadas usadas y cifras por municipio

Qué es el ESI: evapotranspiración real / potencial (0 a 1). Cerca de 1, las plantas usan toda el agua
que podrían; bajo, están cerrando estomas por falta de agua (estrés). Lo calcula la NASA con la
temperatura de ECOSTRESS (producto ECO_L4T_ESI v002, 70 m).

Cómo:
  1. CMR: pasadas de día (08–17 h) sobre el recuadro del Corredor Seco en la ventana reciente
     (60 días hasta hoy) y en la misma ventana de 2019 a 2025.
  2. Cada pasada se reproyecta a una malla de ~500 m (mediana de los píxeles despejados).
  3. Ventana reciente: mediana por píxel. Normal: mediana de las medianas anuales (mínimo 3 años).
  4. Anomalía = reciente − normal. Por municipio: mediana de la anomalía de sus píxeles.

Necesita la cuenta de NASA Earthdata (~/.netrc o EARTHDATA_TOKEN).
  python exportar_corredor_seco.py

Límites: ECOSTRESS pasa a horas distintas y las nubes de la época de lluvias dejan huecos; no es un
dato semanal sino de la temporada. Mide toda la vegetación (bosque, potrero y cultivo juntos).
"""

import concurrent.futures
import datetime as dt
import json
import math
import os
import pathlib
import sys
import time
import urllib.parse
import urllib.request
import warnings

from exportar_batimetria import token as token_earthdata

_TOK = os.environ.get("EARTHDATA_TOKEN") or token_earthdata()
os.environ.update({"GDAL_HTTP_AUTH": "BEARER", "GDAL_HTTP_BEARER": _TOK, "CPL_VSIL_CURL_USE_HEAD": "NO",
                   "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "GDAL_HTTP_MAX_RETRY": "4", "GDAL_HTTP_RETRY_DELAY": "5"})

import numpy as np
import rasterio
from PIL import Image
from pyproj import Transformer
from rasterio import features
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT

DATOS = pathlib.Path(__file__).parent / "data"
COLECCION = "C2076104650-LPCLOUD"              # ECO_L4T_ESI v002 (desde 2018; la v003 empieza en 2025)
CMR = "https://cmr.earthdata.nasa.gov/search/granules.json"
CAJA = (-89.5, 12.9, -86.0, 14.6)              # sur de Honduras y oriente de El Salvador (aprox.)
VENTANA_DIAS = 60
ANIOS_NORMAL = range(2019, 2026)
ANIOS_MIN = 3
HORAS = range(8, 18)
UTC_LOCAL = -6
PIXEL_M = 500
LEER_A_LA_VEZ = 8
MUNI_PIXELES_MIN = 20
# Anomalía (ESI): marrón = más estrés que lo normal; azul verdoso = menos.
CLASES = [(-0.25, (110, 52, 12, 230)), (-0.15, (166, 97, 26, 215)), (-0.05, (223, 194, 125, 170)),
          (0.05, None), (0.15, (128, 205, 193, 170)), (0.25, (53, 151, 143, 215)), (9, (1, 102, 94, 230))]


def granulos(desde, hasta):
    q = urllib.parse.urlencode({"collection_concept_id": COLECCION, "bounding_box": ",".join(map(str, CAJA)),
                                "temporal": f"{desde}T00:00:00Z,{hasta}T23:59:59Z", "page_size": 2000})
    salida = []
    for g in json.load(urllib.request.urlopen(f"{CMR}?{q}", timeout=120))["feed"]["entry"]:
        hora = (int(g["time_start"][11:13]) + UTC_LOCAL) % 24
        url = next((l["href"] for l in g["links"] if l["href"].startswith("https://") and l["href"].endswith("_ESI.tif")), None)
        if hora in HORAS and url:
            salida.append(url)
    return salida


def malla():
    a3857 = Transformer.from_crs("EPSG:4326", "EPSG:3857", always_xy=True)
    x0, y0 = a3857.transform(CAJA[0], CAJA[1])
    x1, y1 = a3857.transform(CAJA[2], CAJA[3])
    paso = PIXEL_M / math.cos(math.radians((CAJA[1] + CAJA[3]) / 2))
    ancho, alto = round((x1 - x0) / paso), round((y1 - y0) / paso)
    return from_bounds(x0, y0, x1, y1, ancho, alto), ancho, alto


def leer(url, transform, ancho, alto):
    try:
        with rasterio.open("/vsicurl/" + url) as r:
            with WarpedVRT(r, crs="EPSG:3857", transform=transform, width=ancho, height=alto,
                           resampling=Resampling.med, src_nodata=np.nan, nodata=np.nan) as v:
                a = v.read(1).astype("float32")
        a[(a < 0) | (a > 1.2)] = np.nan
        return a if np.isfinite(a).any() else None
    except rasterio.errors.RasterioIOError as e:
        print(f"  no se pudo leer {url.rsplit('/', 1)[-1][:60]} ({str(e)[:60]})", flush=True)
        return None


def compuesto(urls, transform, ancho, alto, etiqueta):
    """Mediana por píxel de todas las pasadas, sin guardar todas en memoria a la vez: se apilan por lotes."""
    with concurrent.futures.ThreadPoolExecutor(LEER_A_LA_VEZ) as hilos:
        capas = [a for a in hilos.map(lambda u: leer(u, transform, ancho, alto), urls) if a is not None]
    print(f"  {etiqueta}: {len(capas)} de {len(urls)} pasadas con datos", flush=True)
    if not capas:
        return None, 0
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        return np.nanmedian(np.stack(capas), axis=0), len(capas)


def png(anom, ruta):
    rgba = np.zeros(anom.shape + (4,), dtype="uint8")
    previo = -np.inf
    for hasta, color in CLASES:
        sel = (anom >= previo) & (anom < hasta)
        if color:
            rgba[sel] = color
        previo = hasta
    Image.fromarray(rgba, "RGBA").save(ruta, optimize=True)


def por_municipio(anom, reciente, normal, transform, ancho, alto):
    geo = json.loads((DATOS / "municipios.geojson").read_text(encoding="utf-8"))
    a3857 = Transformer.from_crs("EPSG:4326", "EPSG:3857", always_xy=True)
    salida = {}
    for f in geo["features"]:
        if f["properties"]["n"] in ("Null", None, ""):        # cuerpos de agua sin nombre de geoBoundaries (SV)
            continue
        pols = [[[list(a3857.transform(x, y)) for x, y in anillo] for anillo in pol] for pol in f["geometry"]["coordinates"]]
        xs = [x for pol in f["geometry"]["coordinates"] for x, _ in pol[0]]
        ys = [y for pol in f["geometry"]["coordinates"] for _, y in pol[0]]
        cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        if not (CAJA[0] <= cx <= CAJA[2] and CAJA[1] <= cy <= CAJA[3]):
            continue
        m = features.rasterize([({"type": "MultiPolygon", "coordinates": pols}, 1)], out_shape=(alto, ancho), transform=transform, dtype="uint8") == 1
        ok = m & np.isfinite(anom)
        if ok.sum() < MUNI_PIXELES_MIN:
            continue
        salida[f["id"]] = {"n": f["properties"]["n"], "p": f["properties"]["p"], "lat": round(cy, 3), "lon": round(cx, 3),
                           "anom": round(float(np.median(anom[ok])), 3), "esi": round(float(np.median(reciente[ok])), 2),
                           "normal": round(float(np.median(normal[ok])), 2), "cobertura": round(float(ok.sum() / m.sum()), 2)}
    return salida


def main():
    hoy = dt.date.today()
    desde = hoy - dt.timedelta(days=VENTANA_DIAS)
    transform, ancho, alto = malla()
    print(f"Malla {ancho}×{alto} de ~{PIXEL_M} m; ventana {desde} a {hoy}", flush=True)
    reciente, n_rec = compuesto(granulos(desde, hoy), transform, ancho, alto, f"{hoy.year} (reciente)")
    if reciente is None:
        raise SystemExit("No hay pasadas recientes con datos.")
    anuales, usados = [], []
    for a in ANIOS_NORMAL:
        d0, d1 = desde.replace(year=a), hoy.replace(year=a)
        comp, n = compuesto(granulos(d0, d1), transform, ancho, alto, str(a))
        if comp is not None:
            anuales.append(comp); usados.append([a, n])
    pila = np.stack(anuales)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        normal = np.where(np.isfinite(pila).sum(axis=0) >= ANIOS_MIN, np.nanmedian(pila, axis=0), np.nan)
    anom = reciente - normal
    png(anom, DATOS / "corredor_seco.png")
    munis = por_municipio(anom, reciente, normal, transform, ancho, alto)
    validos = np.isfinite(anom)
    (DATOS / "corredor_seco.json").write_text(json.dumps({
        "fuente": "NASA ECOSTRESS ECO_L4T_ESI v002 (LP DAAC), 70 m, agregado a ~500 m",
        "generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "ventana": [str(desde), str(hoy)], "pasadas_recientes": n_rec, "anios_normal": usados,
        "limites": [[CAJA[1], CAJA[0]], [CAJA[3], CAJA[2]]],
        "clases": [[h, "#%02X%02X%02X" % c[:3] if c else None] for h, c in CLASES],
        "pct_mas_estres": round(float(100 * (anom[validos] < -0.05).mean()), 1),
        "pct_menos_estres": round(float(100 * (anom[validos] > 0.05).mean()), 1),
        "cobertura": round(float(validos.mean()), 2),
        "aviso": "Estrés de toda la vegetación (bosque, potrero y cultivo), no solo de cultivos. Las nubes dejan huecos. No es un pronóstico de cosecha.",
        "municipios": munis,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    peores = sorted(munis.values(), key=lambda m: m["anom"])[:8]
    print(f"→ data/corredor_seco.json: {len(munis)} municipios; cobertura {validos.mean():.0%}")
    for m in peores:
        print(f"   {m['n']} ({m['p']}): anomalía {m['anom']:+.2f} (ESI {m['esi']} vs normal {m['normal']}, cobertura {m['cobertura']:.0%})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
