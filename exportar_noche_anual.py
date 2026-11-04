"""
Centroamérica desde el espacio: la noche año por año (VIIRS, 2014 a hoy)
=======================================================================

Genera para la herramienta «La noche año por año» de plataforma.html:
  data/noche_<año>.png     luz nocturna de Honduras y El Salvador, una imagen por año (EPSG:3857)
  data/noche_anual.json    años, límites de las imágenes y, por municipio y año, luz media y
                           km² iluminados (para saber qué municipios ganaron luz)

Fuente: NOAA VIIRS DNB VCMSLCFG (mensual, corregido por luz parásita), la misma de las cifras del
sitio. Cada año es la mediana de sus meses; el año en curso usa los meses que haya y se marca
como parcial: NO es comparable (verificado en nov 2026: con 9 meses pesan más la estación seca y los
incendios, que este producto mensual no filtra, y el área iluminada "sube" 25 % de golpe). 2012–2013 no entran: la serie mensual empieza en 2014, y el Black Marble de 2012
tiene otro procesamiento (mezclarlos daría saltos falsos).

Uso:
  python exportar_noche_anual.py --project maps-513613
"""

import argparse
import datetime as dt
import json
import pathlib
import time
import urllib.request

import ee

DATOS = pathlib.Path(__file__).parent / "data"
VIIRS = "NOAA/VIIRS/DNB/MONTHLY_V1/VCMSLCFG"
MUNICIPIOS = "WM/geoLab/geoBoundaries/600/ADM2"
PAISES = {"HND": "HN", "SLV": "SV"}
CAJA = [-90.3, 12.8, -83.0, 16.6]             # la misma de la imagen de la portada
PRIMER_ANIO = 2014
ESCALA_M = 463.83
UMBRAL = 1.0                                  # nW/cm²/sr: por debajo, ruido de fondo
ANCHO_PNG = 1800
LOG_MAX = 1.7                                 # log10(50 nW)
# Escala logarítmica: 1 nW (apenas) → 50 nW (centro de ciudad). Colores de «sodio» del Atlas nocturno.
PALETA = ["9A5A00", "D98A10", "F2B045", "FFE3A3", "FFFFFF"]
MESES_MIN = 6                                 # un año con menos meses no se publica
REINTENTOS = 3


def anios():
    hoy = dt.date.today()
    col = ee.ImageCollection(VIIRS)
    salida = []
    for a in range(PRIMER_ANIO, hoy.year + 1):
        meses = col.filterDate(f"{a}-01-01", f"{a + 1}-01-01").size().getInfo()
        if meses >= MESES_MIN:
            salida.append((a, meses))
    return salida


def anual(a):
    return (ee.ImageCollection(VIIRS).select("avg_rad").filterDate(f"{a}-01-01", f"{a + 1}-01-01")
            .median().max(0).rename(f"y{a}"))


def png(a, caja):
    img = anual(a)
    vis = img.updateMask(img.gte(UMBRAL)).log10().visualize(min=0, max=LOG_MAX, palette=PALETA)
    url = vis.getThumbURL({"region": caja, "dimensions": ANCHO_PNG, "crs": "EPSG:3857", "format": "png"})
    for intento in range(REINTENTOS):
        try:
            datos = urllib.request.urlopen(url, timeout=300).read()
            (DATOS / f"noche_{a}.png").write_bytes(datos)
            return len(datos)
        except OSError as e:
            print(f"  {a}: {e}; reintento", flush=True)
            time.sleep(10 * (intento + 1))
    raise SystemExit(f"No se pudo bajar la imagen de {a}")


def por_municipio(lista):
    """Luz media y km² iluminados por municipio y año."""
    fc = (ee.FeatureCollection(MUNICIPIOS).filter(ee.Filter.inList("shapeGroup", list(PAISES)))
          .map(lambda f: ee.Feature(f.geometry(), {"id": f.get("shapeID")})))
    luz = ee.Image.cat([anual(a) for a, _ in lista])
    km2 = ee.Image.cat([anual(a).gte(UMBRAL).multiply(ee.Image.pixelArea()).divide(1e6).rename(f"k{a}") for a, _ in lista])
    medias = luz.reduceRegions(collection=fc, reducer=ee.Reducer.mean(), scale=ESCALA_M, tileScale=8).getInfo()["features"]
    areas = km2.reduceRegions(collection=fc, reducer=ee.Reducer.sum(), scale=ESCALA_M, tileScale=8).getInfo()["features"]
    r = lambda v, d: None if v is None else round(v, d)
    salida = {f["properties"]["id"]: {"luz": [r(f["properties"].get(f"y{a}"), 2) for a, _ in lista]} for f in medias}
    for f in areas:
        salida[f["properties"]["id"]]["km2"] = [r(f["properties"].get(f"k{a}"), 1) for a, _ in lista]
    return salida


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ee.Initialize(project=ap.parse_args().project)
    caja = ee.Geometry.Rectangle(CAJA, proj="EPSG:4326", geodesic=False)
    lista = anios()
    print(f"Años: {', '.join(f'{a} ({m} meses)' for a, m in lista)}", flush=True)
    for a, _ in lista:
        print(f"  {a}.png: {png(a, caja) // 1024} KB", flush=True)
    print("Luz por municipio…", flush=True)
    munis = por_municipio(lista)
    (DATOS / "noche_anual.json").write_text(json.dumps({
        "fuente": "NOAA VIIRS DNB VCMSLCFG (Earth Engine), mediana anual de avg_rad",
        "generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "anios": [a for a, _ in lista], "meses": [m for _, m in lista],
        "limites": [[CAJA[1], CAJA[0]], [CAJA[3], CAJA[2]]],
        "umbral": UMBRAL, "paleta": ["#" + c for c in PALETA], "escala": [1, round(10 ** LOG_MAX)],
        "municipios": munis,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"→ data/noche_anual.json: {len(munis)} municipios × {len(lista)} años")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
