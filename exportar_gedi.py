"""
Centroamérica desde el espacio: el bosque que queda (altura del dosel con GEDI, NASA)
===================================================================================

Genera data/bosque_altura.json: altura del bosque medida por el láser GEDI (en la Estación Espacial,
2019–2025) en La Mosquitia y en el Parque Nacional Celaque, agrupada por celdas, más cifras por
zona: cuánto bosque alto queda dentro y fuera del área protegida.

Cómo:
  1. LARSE/GEDI/GEDI02_A_002_MONTHLY (disparos del láser rasterizados a 25 m).
  2. Solo disparos buenos: quality_flag = 1, degrade_flag = 0 y sensibilidad ≥ 0,98 (lo recomendado
     para bosque tropical denso: con menos, el láser no llega al suelo y la altura sale baja), y no
     sobre agua (persistencia de agua de Landsat < 10 %).
  3. Altura = rh98 (altura bajo la que queda el 98 % de la energía devuelta: el techo del bosque).
  4. Por celda (~1,1 km en La Mosquitia, ~280 m en Celaque): mediana de rh98 y número de disparos.
  5. Por zona: disparos, mediana y % con 30 m o más, dentro y fuera del área protegida.

Uso:
  python exportar_gedi.py --project maps-513613

Límites: GEDI mide en franjas con huecos, no un mapa continuo. En laderas empinadas (Celaque) la
altura puede salir varios metros más alta de lo real porque el pulso se ensancha con la pendiente.
"""

import argparse
import json
import pathlib
import time

import ee

DATOS = pathlib.Path(__file__).parent / "data"
GEDI = "LARSE/GEDI/GEDI02_A_002_MONTHLY"
WDPA = "WCMC/WDPA/current/polygons"
SENSIBILIDAD_MIN = 0.98
AGUA_MAX_PCT = 10                              # disparos sobre lagunas y ríos (persistencia Landsat ≥ 10 %): fuera
ALTO_M = 30                                    # "bosque alto"
DISPAROS_MIN_CELDA = 3
ZONAS = {
    "mosquitia": {"nombre": "La Mosquitia", "caja": [-85.7, 14.9, -84.3, 15.9], "celda": 0.01,
                  "area": "Plátano", "area_nombre": "Biosfera del Río Plátano"},
    "celaque": {"nombre": "Celaque", "caja": [-88.8, 14.42, -88.55, 14.68], "celda": 0.0025,
                "area": "Celaque", "area_nombre": "Parque Nacional Montaña de Celaque"},
}
ESCALA_M = 25


def disparos():
    def buenos(i):
        ok = (i.select("quality_flag").eq(1).And(i.select("degrade_flag").eq(0)).And(i.select("sensitivity").gte(SENSIBILIDAD_MIN))
              .And(i.select("landsat_water_persistence").lt(AGUA_MAX_PCT)))
        return i.select("rh98").updateMask(ok)
    return ee.ImageCollection(GEDI).map(buenos)


def celdas(col, caja, celda):
    """Mediana de rh98 y número de disparos por celda: cada píxel de 25 m lleva el número de su celda
    y un solo reductor agrupado hace todo (más liviano que reproyectar a la malla de celdas)."""
    region = ee.Geometry.Rectangle(caja, "EPSG:4326", False)
    med = col.filterBounds(region).median().rename("h")
    n = col.filterBounds(region).count().rename("n")
    ll = ee.Image.pixelLonLat()
    cols = round((caja[2] - caja[0]) / celda) + 1
    clave = (ll.select("latitude").subtract(caja[1]).divide(celda).floor().multiply(cols)
             .add(ll.select("longitude").subtract(caja[0]).divide(celda).floor())).toInt().rename("k")
    medianas = ee.Image.cat([med, clave]).updateMask(med.mask()).reduceRegion(
        ee.Reducer.median().group(groupField=1, groupName="k"), region, ESCALA_M, maxPixels=1e10, tileScale=4).get("groups")
    sumas = ee.Image.cat([n, clave]).updateMask(med.mask()).reduceRegion(
        ee.Reducer.sum().group(groupField=1, groupName="k"), region, ESCALA_M, maxPixels=1e10, tileScale=4).get("groups")
    medianas, sumas = ee.List([medianas, sumas]).getInfo()
    cuantos = {g["k"]: g["sum"] for g in sumas}
    salida = []
    for g in medianas:
        k, nn = g["k"], cuantos.get(g["k"], 0)
        if nn < DISPAROS_MIN_CELDA:
            continue
        fila, col_ = divmod(k, cols)
        salida.append([round(caja[1] + (fila + 0.5) * celda, 4), round(caja[0] + (col_ + 0.5) * celda, 4), round(g["median"], 1), int(nn)])
    return salida


def resumen(col, geom):
    """Disparos, mediana y % ≥ ALTO_M dentro de una geometría (a nivel de disparo de 25 m)."""
    h = col.filterBounds(geom).map(lambda i: i.rename("h"))
    n = h.count().reduceRegion(ee.Reducer.sum(), geom, ESCALA_M, maxPixels=1e10, tileScale=4).get("h")
    alto = h.map(lambda i: i.gte(ALTO_M).selfMask()).count().reduceRegion(ee.Reducer.sum(), geom, ESCALA_M, maxPixels=1e10, tileScale=4).get("h")
    med = h.median().reduceRegion(ee.Reducer.percentile([50, 99]), geom, ESCALA_M, maxPixels=1e10, tileScale=4)
    d = ee.Dictionary({"n": n, "alto": alto, "med": med}).getInfo()
    total = d["n"] or 0
    return {"disparos": round(total), "mediana_m": round(d["med"].get("h_p50") or 0, 1), "p99_m": round(d["med"].get("h_p99") or 0, 1),
            "pct_alto": round(100 * (d["alto"] or 0) / total, 1) if total else None}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ee.Initialize(project=ap.parse_args().project)
    col = disparos()
    wdpa = ee.FeatureCollection(WDPA).filter(ee.Filter.eq("ISO3", "HND"))
    salida = {}
    for clave, z in ZONAS.items():
        caja = ee.Geometry.Rectangle(z["caja"], "EPSG:4326", False)
        area = wdpa.filter(ee.Filter.stringContains("NAME", z["area"])).geometry().dissolve(100).intersection(caja, 100)
        print(f"{z['nombre']}: celdas…", flush=True)
        puntos = celdas(col, z["caja"], z["celda"])
        print(f"  {len(puntos)} celdas; cifras dentro y fuera de {z['area_nombre']}…", flush=True)
        dentro = resumen(col, area)
        fuera = resumen(col, caja.difference(area, 100))
        print(f"  dentro: {dentro}\n  fuera: {fuera}", flush=True)
        salida[clave] = {"nombre": z["nombre"], "area": z["area_nombre"], "limites": [[z["caja"][1], z["caja"][0]], [z["caja"][3], z["caja"][2]]],
                         "celda_grados": z["celda"], "dentro": dentro, "fuera": fuera, "puntos": puntos}
    (DATOS / "bosque_altura.json").write_text(json.dumps({
        "fuente": "NASA GEDI L2A v002 (LARSE/GEDI/GEDI02_A_002_MONTHLY, Earth Engine), abril 2019 a julio 2025",
        "generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "filtro": f"quality_flag = 1, degrade_flag = 0, sensibilidad ≥ {SENSIBILIDAD_MIN}; altura = rh98",
        "alto_m": ALTO_M,
        "aviso": "Muestras del láser en franjas, no un mapa continuo. En laderas empinadas la altura puede salir varios metros más alta.",
        "campos": ["lat", "lon", "altura_m (mediana rh98)", "disparos"], "zonas": salida,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("→ data/bosque_altura.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
