"""
Centroamérica desde el espacio: el color del Golfo de Fonseca (Sentinel-2)
=========================================================================

Genera para la herramienta «Color del Golfo de Fonseca» de plataforma.html:
  data/fonseca_<indice>_<epoca>.png   sedimento (NDTI) y algas (NDCI) en época seca y de lluvias
  data/fonseca.json                   límites, fechas, imágenes usadas y % del golfo en cada clase

Por qué Sentinel-2 y no PACE: el golfo mide unos 40 × 70 km y sus esteros de manglar, cientos de
metros; PACE (OCI) tiene 1 km de píxel y datos desde 2024. Sentinel-2 tiene 20 m y datos desde 2017.

Índices (con reflectancia de superficie Sentinel-2 L2A, sin nubes según Cloud Score+):
  NDTI = (B4 − B3) / (B4 + B3)   turbidez / sedimento en suspensión (Lacaux et al., 2007)
  NDCI = (B5 − B4) / (B5 + B4)   clorofila: algas (Mishra y Mishra, 2012)
Solo agua: ocurrencia JRC ≥ 50 % y NDWI > 0 en el compuesto.

Uso:
  python exportar_fonseca.py --project maps-513613

Son índices relativos, no concentraciones en mg/L: sirven para ver dónde hay más sedimento o algas
y cómo cambia con las lluvias, no para decir si el agua es apta. Eso lo mide un laboratorio.
"""

import argparse
import datetime as dt
import json
import pathlib
import time
import urllib.request

import ee
from PIL import Image

DATOS = pathlib.Path(__file__).parent / "data"
S2 = "COPERNICUS/S2_SR_HARMONIZED"
NUBES = "GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED"
AGUA = "JRC/GSW1_4/GlobalSurfaceWater"
CAJA = [-88.05, 12.85, -87.25, 13.55]          # golfo completo: Honduras, El Salvador y Nicaragua
DESPEJADO_MIN = 0.65                           # Cloud Score+ cs_cdf: 1 = despejado
AGUA_PCT = 50
ANCHO_PNG = 1400
INDICES = {
    "ndti": {"nombre": "Sedimento (NDTI)", "bandas": ("B4", "B3"), "min": -0.2, "max": 0.25,
             "paleta": ["1B4F8A", "3B7DD8", "8FB8C9", "C9B27A", "9C6B30", "6B4220"]},
    "ndci": {"nombre": "Algas (NDCI)", "bandas": ("B5", "B4"), "min": -0.1, "max": 0.3,
             "paleta": ["1B4F8A", "3B7DD8", "7FC3A8", "4FA35A", "2E7D32", "1B5E20"]},
}
ALTO = {"ndti": 0.1, "ndci": 0.1}              # umbral de "mucho" para el % del golfo


def reducir(ruta, colores=64):
    """PNG con paleta: de ~1,2 MB a ~250 KB sin cambio visible (conserva la transparencia)."""
    im = Image.open(ruta).convert("RGBA")
    alfa = im.getchannel("A")
    rgba = im.convert("RGB").quantize(colores, method=Image.Quantize.MEDIANCUT).convert("RGBA")
    rgba.putalpha(alfa)
    rgba.quantize(colores + 1, method=Image.Quantize.FASTOCTREE).save(ruta, optimize=True)


def epocas(hoy):
    a = hoy.year if hoy.month >= 11 else hoy.year - 1
    return {"seca": (f"{a}-01-01", f"{a}-04-30", f"enero a abril de {a}"),
            "lluvias": (f"{a}-08-01", f"{a}-10-31", f"agosto a octubre de {a}")}


def compuesto(caja, desde, hasta):
    nubes = ee.ImageCollection(NUBES)
    col = (ee.ImageCollection(S2).filterBounds(caja).filterDate(desde, hasta)
           .linkCollection(nubes, ["cs_cdf"])
           .map(lambda i: i.updateMask(i.select("cs_cdf").gte(DESPEJADO_MIN)).divide(10000)))
    return col.median(), col.size()


def mascara_agua(img):
    jrc = ee.Image(AGUA).select("occurrence").gte(AGUA_PCT)
    ndwi = img.normalizedDifference(["B3", "B8"]).gt(0)
    return jrc.And(ndwi)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ee.Initialize(project=ap.parse_args().project)
    caja = ee.Geometry.Rectangle(CAJA, "EPSG:4326", False)
    salida, imagenes = {}, {}
    for clave_e, (d0, d1, etiqueta) in epocas(dt.date.today()).items():
        img, n = compuesto(caja, d0, d1)
        agua = mascara_agua(img)
        salida[clave_e] = {"etiqueta": etiqueta, "desde": d0, "hasta": d1, "imagenes": n.getInfo(), "indices": {}}
        imagenes[clave_e] = {k: img.normalizedDifference(list(I["bandas"])).updateMask(agua).rename("i") for k, I in INDICES.items()}
    # Escala de color: percentiles 2 y 98 de las dos épocas juntas, para que el cambio entre ellas se vea.
    for clave_i, I in INDICES.items():
        juntas = ee.ImageCollection([imagenes[e][clave_i] for e in imagenes]).mosaic()
        p = juntas.reduceRegion(ee.Reducer.percentile([2, 98]), caja, 60, maxPixels=1e9).getInfo()
        I["min"], I["max"] = round(p["i_p2"], 3), round(p["i_p98"], 3)
        ALTO[clave_i] = round(I["min"] + 0.75 * (I["max"] - I["min"]), 3)    # cuarto superior de la escala = "mucho"
        print(f"  escala {clave_i}: {I['min']} a {I['max']}", flush=True)
    for clave_e in imagenes:
        for clave_i, I in INDICES.items():
            idx = imagenes[clave_e][clave_i]
            vis = idx.visualize(min=I["min"], max=I["max"], palette=I["paleta"])
            url = vis.getThumbURL({"region": caja, "dimensions": ANCHO_PNG, "crs": "EPSG:3857", "format": "png"})
            ruta = DATOS / f"fonseca_{clave_i}_{clave_e}.png"
            ruta.write_bytes(urllib.request.urlopen(url, timeout=300).read())
            reducir(ruta)
            stats = idx.gte(ALTO[clave_i]).reduceRegion(ee.Reducer.mean(), caja, 60, maxPixels=1e9).get("i")
            med = idx.reduceRegion(ee.Reducer.median(), caja, 60, maxPixels=1e9).get("i")
            pct, mediana = ee.List([stats, med]).getInfo()
            salida[clave_e]["indices"][clave_i] = {"pct_alto": round(100 * (pct or 0), 1), "mediana": round(mediana or 0, 3)}
            print(f"  {clave_e} {clave_i}: {ruta.stat().st_size // 1024} KB, {salida[clave_e]['indices'][clave_i]}", flush=True)
    (DATOS / "fonseca.json").write_text(json.dumps({
        "fuente": "Copernicus Sentinel-2 L2A (ESA) vía Google Earth Engine; nubes: Cloud Score+; agua: JRC Global Surface Water",
        "generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "limites": [[CAJA[1], CAJA[0]], [CAJA[3], CAJA[2]]],
        "indices": {k: {"nombre": v["nombre"], "min": v["min"], "max": v["max"], "paleta": ["#" + c for c in v["paleta"]], "alto": ALTO[k]} for k, v in INDICES.items()},
        "epocas": salida,
        "aviso": "Índices relativos, no concentraciones: muestran dónde hay más sedimento o algas, no si el agua es apta.",
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("→ data/fonseca.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
