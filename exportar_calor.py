"""
Centroamérica desde el espacio: islas de calor urbanas (ECOSTRESS, NASA)
=======================================================================

Genera, para Tegucigalpa, San Pedro Sula y San Salvador:
  data/calor_<ciudad>.png   zonas más calientes (y más frescas) que su entorno, en EPSG:3857
  data/calor.json           límites, número de pasadas, cifras y escuelas/centros de salud en las zonas más calientes

Qué mide: temperatura de la SUPERFICIE (techos, asfalto, suelo, árboles) medida por el sensor
térmico ECOSTRESS de la Estación Espacial, a 70 m, solo en pasadas de 12:00 a 15:59 hora local
(el momento más caliente del día; Landsat pasa a las 10:30 y no lo ve). No es la temperatura del aire.

Cómo:
  1. Busca en CMR las pasadas de ECO_L2T_LSTE v002 (2018 a hoy) sobre cada ciudad.
  2. Lee solo el recorte de la ciudad de cada imagen (COG por HTTP, sin bajarla entera).
  3. Quita nubes (cloud = 1), agua y pasadas con menos del 80 % despejado o más frías que 15 °C de mediana
     (nubes que la máscara no vio).
  4. Corrige la altura: la superficie se enfría unos 6,5 °C por km de altitud, y sin corregir un cerro
     o un volcán del recuadro hace parecer caliente a toda la ciudad (verificado: en San Salvador
     484 de 524 escuelas salían "calientes" sin la corrección). Usa la capa height de ECOSTRESS.
  5. Anomalía de cada pasada = temperatura corregida − su mediana en el recorte (ciudad + alrededores).
     Así se pueden mezclar pasadas de días distintos.
  6. Mediana de las anomalías por píxel (mínimo 5 pasadas).

Necesita la cuenta gratuita de NASA Earthdata (~/.netrc o EARTHDATA_TOKEN).
  python exportar_calor.py
"""

import concurrent.futures
import json
import os
import pathlib
import sys
import time
import urllib.parse
import urllib.request

from exportar_batimetria import token as token_earthdata

_TOK = os.environ.get("EARTHDATA_TOKEN") or token_earthdata()
# GDAL lee los COG por rangos HTTP con el token; sin HEAD (LP DAAC responde 404 al HEAD).
os.environ.update({"GDAL_HTTP_AUTH": "BEARER", "GDAL_HTTP_BEARER": _TOK, "CPL_VSIL_CURL_USE_HEAD": "NO",
                   "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "GDAL_HTTP_MAX_RETRY": "4", "GDAL_HTTP_RETRY_DELAY": "5"})

import math
import warnings

import numpy as np
import rasterio
from PIL import Image
from rasterio.enums import Resampling
from rasterio.transform import from_bounds
from rasterio.vrt import WarpedVRT
from pyproj import Transformer

DATOS = pathlib.Path(__file__).parent / "data"
COLECCION = "C2076090826-LPCLOUD"                 # ECO_L2T_LSTE v002 (desde 2018; la v003 solo trae 2025–2026)
CMR = "https://cmr.earthdata.nasa.gov/search/granules.json"
CIUDADES = {
    "tegucigalpa": ("Tegucigalpa y Comayagüela", (-87.32, 13.98, -87.08, 14.18)),
    "san_pedro_sula": ("San Pedro Sula", (-88.10, 15.40, -87.88, 15.60)),
    "san_salvador": ("San Salvador y alrededores", (-89.32, 13.62, -89.08, 13.78)),
}
DESDE = "2018-07-01T00:00:00Z"
HORAS_LOCALES = range(12, 16)                     # 12:00–15:59, UTC−6 en ambos países
UTC_LOCAL = -6
PIXEL_M = 70
DESPEJADO_MIN = 0.8
MEDIANA_MIN_K = 288.15                             # 15 °C: una tarde "más fría" que eso es nube no detectada
PASADAS_MIN = 5
LEER_A_LA_VEZ = 6
GRADIENTE_C_POR_M = 0.0065                        # enfriamiento con la altura (gradiente estándar)
CALIENTE_C = 4.0                                   # umbral de "zona mucho más caliente que su entorno"
# Clases del PNG: (desde °C de anomalía, color RGBA). Las frescas, en azul tenue.
CLASES = [(8, (122, 20, 14, 235)), (6, (196, 48, 28, 225)), (4, (232, 108, 32, 210)), (2, (245, 166, 35, 170))]
FRESCO = (-3, (127, 176, 240, 150))


def granulos(caja):
    lon, lat = (caja[0] + caja[2]) / 2, (caja[1] + caja[3]) / 2
    salida, pagina = [], 1
    while True:
        q = urllib.parse.urlencode({"collection_concept_id": COLECCION, "point": f"{lon},{lat}", "temporal": f"{DESDE},",
                                    "page_size": 2000, "page_num": pagina})
        lote = json.load(urllib.request.urlopen(f"{CMR}?{q}", timeout=120))["feed"]["entry"]
        for g in lote:
            hora = (int(g["time_start"][11:13]) + UTC_LOCAL) % 24
            lst = next((l["href"] for l in g["links"] if l["href"].startswith("https://") and l["href"].endswith("_LST.tif")), None)
            if hora in HORAS_LOCALES and lst:
                salida.append((g["time_start"], lst))
        if len(lote) < 2000:
            return sorted(salida)
        pagina += 1


def malla(caja):
    """Malla común en EPSG:3857 para todas las pasadas de una ciudad."""
    a3857 = Transformer.from_crs("EPSG:4326", "EPSG:3857", always_xy=True)
    x0, y0 = a3857.transform(caja[0], caja[1])
    x1, y1 = a3857.transform(caja[2], caja[3])
    paso = PIXEL_M / math.cos(math.radians((caja[1] + caja[3]) / 2))   # 70 m reales
    ancho, alto = round((x1 - x0) / paso), round((y1 - y0) / paso)
    return from_bounds(x0, y0, x1, y1, ancho, alto), ancho, alto


def leer(url, transform, ancho, alto):
    def capa(nombre, resamp):
        with rasterio.open("/vsicurl/" + url.replace("_LST.tif", f"_{nombre}.tif")) as r:
            with WarpedVRT(r, crs="EPSG:3857", transform=transform, width=ancho, height=alto, resampling=resamp) as v:
                return v.read(1)
    nube = capa("cloud", Resampling.nearest)
    despejado = nube == 0
    if despejado.mean() < DESPEJADO_MIN:
        return None
    lst = capa("LST", Resampling.bilinear).astype("float32")
    agua = capa("water", Resampling.nearest) == 1
    ok = despejado & ~agua & np.isfinite(lst) & (lst > 250) & (lst < 345)
    if ok.mean() < DESPEJADO_MIN or np.median(lst[ok]) < MEDIANA_MIN_K:
        return None
    return np.where(ok, lst, np.nan)


def png(anom, ruta):
    rgba = np.zeros(anom.shape + (4,), dtype="uint8")
    for desde, color in reversed(CLASES):
        rgba[anom >= desde] = color
    rgba[anom <= FRESCO[0]] = FRESCO[1]
    Image.fromarray(rgba, "RGBA").save(ruta, optimize=True)


def lugares_calientes(anom, transform, caja):
    """Escuelas y centros de salud de OSM en píxeles con anomalía ≥ CALIENTE_C."""
    a3857 = Transformer.from_crs("EPSG:4326", "EPSG:3857", always_xy=True)
    salida, revisados = [], 0
    for archivo, tipo in (("osm_schools.json", "escuela"), ("osm_health.json", "salud")):
        ruta = DATOS / archivo
        if not ruta.exists():
            continue
        for e in json.loads(ruta.read_text(encoding="utf-8")).get("elements", []):
            la, lo = e.get("lat"), e.get("lon")
            if la is None or not (caja[0] <= lo <= caja[2] and caja[1] <= la <= caja[3]):
                continue
            fila, col = rasterio.transform.rowcol(transform, *a3857.transform(lo, la))
            if not (0 <= fila < anom.shape[0] and 0 <= col < anom.shape[1]) or not np.isfinite(anom[fila, col]):
                continue
            revisados += 1
            if anom[fila, col] >= CALIENTE_C:
                salida.append({"n": e.get("tags", {}).get("name") or ("Escuela sin nombre" if tipo == "escuela" else "Centro de salud sin nombre"),
                               "tipo": tipo, "lat": round(la, 5), "lon": round(lo, 5), "anom": round(float(anom[fila, col]), 1)})
    return sorted(salida, key=lambda x: -x["anom"]), revisados


def altura(url, transform, ancho, alto):
    with rasterio.open("/vsicurl/" + url.replace("_LST.tif", "_height.tif")) as r:
        with WarpedVRT(r, crs="EPSG:3857", transform=transform, width=ancho, height=alto, resampling=Resampling.bilinear) as v:
            return v.read(1).astype("float32")


def ciudad(clave, nombre, caja):
    lista = granulos(caja)
    transform, ancho, alto = malla(caja)
    print(f"{nombre}: {len(lista)} pasadas de tarde; leyendo {ancho}×{alto} píxeles de cada una…", flush=True)
    def una(par):
        fecha, url = par
        try:
            return fecha, url, leer(url, transform, ancho, alto)
        except rasterio.errors.RasterioIOError as e:
            print(f"  {fecha[:10]}: no se pudo leer ({str(e)[:80]}); se omite", flush=True)
            return fecha, url, None
    with concurrent.futures.ThreadPoolExecutor(LEER_A_LA_VEZ) as hilos:
        buenas = [(f, u, a) for f, u, a in hilos.map(una, lista) if a is not None]
    print(f"  {len(buenas)} pasadas despejadas", flush=True)
    if len(buenas) < PASADAS_MIN:
        raise SystemExit(f"{nombre}: muy pocas pasadas despejadas ({len(buenas)})")
    h = altura(buenas[0][1], transform, ancho, alto)
    print(f"  altura en el recuadro: {np.nanmin(h):.0f}–{np.nanmax(h):.0f} m (mediana {np.nanmedian(h):.0f} m)", flush=True)
    pila = np.stack([a for _, _, a in buenas])
    corregida = pila + GRADIENTE_C_POR_M * (h - np.nanmedian(h))
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)              # píxeles sin ninguna pasada despejada
        anomalias = corregida - np.nanmedian(corregida, axis=(1, 2), keepdims=True)
        cuantas = np.isfinite(anomalias).sum(axis=0)
        anom = np.where(cuantas >= PASADAS_MIN, np.nanmedian(anomalias, axis=0), np.nan)
        temp_c = np.where(cuantas >= PASADAS_MIN, np.nanmedian(pila, axis=0) - 273.15, np.nan)
    png(anom, DATOS / f"calor_{clave}.png")
    lugares, revisados = lugares_calientes(anom, transform, caja)
    validos = np.isfinite(anom)
    caliente = anom >= CALIENTE_C
    fechas = [f[:10] for f, _, _ in buenas]
    resultado = {
        "nombre": nombre, "limites": [[caja[1], caja[0]], [caja[3], caja[2]]],
        "pasadas": len(buenas), "pasadas_revisadas": len(lista), "periodo": [fechas[0], fechas[-1]],
        "meses": dict(sorted({m: sum(f[5:7] == m for f in fechas) for m in {f[5:7] for f in fechas}}.items())),
        "km2_calientes": round(float(caliente.sum() * PIXEL_M ** 2 / 1e6), 1),
        "pct_calientes": round(float(100 * caliente.sum() / validos.sum()), 1),
        "anom_max": round(float(np.nanpercentile(anom, 99.9)), 1),
        "temp_tipica_c": round(float(np.nanmedian(temp_c)), 1),
        "temp_caliente_c": round(float(np.nanmedian(temp_c[caliente])), 1) if caliente.any() else None,
        "lugares": lugares, "lugares_revisados": revisados,
    }
    print(f"  {resultado['km2_calientes']} km² a +{CALIENTE_C:g} °C o más; superficie típica {resultado['temp_tipica_c']} °C, "
          f"zonas calientes {resultado['temp_caliente_c']} °C; {len(lugares)} de {revisados} escuelas/salud en zona caliente", flush=True)
    return resultado


def main():
    ciudades = {clave: ciudad(clave, nombre, caja) for clave, (nombre, caja) in CIUDADES.items()}
    (DATOS / "calor.json").write_text(json.dumps({
        "fuente": "NASA ECOSTRESS ECO_L2T_LSTE v002 (LP DAAC), 70 m, pasadas de 12:00 a 15:59",
        "generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "umbral_caliente_c": CALIENTE_C,
        "clases": [[d, "#%02X%02X%02X" % c[:3]] for d, c in CLASES[::-1]], "fresco": [FRESCO[0], "#%02X%02X%02X" % FRESCO[1][:3]],
        "aviso": "Temperatura de la superficie (techos, asfalto, suelo), no del aire. Anomalía frente a la mediana del recorte en cada pasada, corregida por altura (6,5 °C/km).",
        "ciudades": ciudades,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("→ data/calor.json y data/calor_*.png")
    return 0


if __name__ == "__main__":
    sys.exit(main())
