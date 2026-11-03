"""
Centroamérica desde el espacio: con qué frecuencia se inunda el Valle de Sula (OPERA DSWx-S1)
============================================================================================

Genera para plataforma.html:
  data/inundacion_sula.png    Imagen transparente: % de pasadas del radar con agua en cada
                              píxel de 30 m, sin el agua permanente (ríos, lagunas, mar).
  data/inundacion_sula.json   Límites de la imagen, método y escuelas y centros de salud de
                              OpenStreetMap con agua frecuente a menos de 100 m.

Uso (mismo entorno que exportar_viirs.py):
  python exportar_inundacion.py --project TU-PROYECTO-GEE

Fuentes: OPERA DSWx-S1 (NASA JPL, radar Sentinel-1, ve a través de las nubes; desde agosto
de 2024), JRC Global Surface Water 1.4 (agua permanente), OpenStreetMap (ODbL).
Es una estimación por satélite: no es un mapa oficial de amenaza ni reemplaza a COPECO.
"""

import argparse
import datetime as dt
import json
import pathlib
import time
import urllib.request

import ee

DATOS = pathlib.Path(__file__).parent / "data"
DSWX_S1 = "OPERA/DSWX/L3_V1/S1"
AGUA_PERMANENTE = "JRC/GSW1_4/GlobalSurfaceWater"
CAJA = [-88.25, 15.15, -87.55, 15.95]        # Valle de Sula y costa de Puerto Cortés
ESCALA_M = 30
PERMANENTE_PCT = 75                           # ocurrencia JRC ≥ 75 %: agua permanente
MIN_FREC = 0.05                               # por debajo del 5 % de pasadas no se dibuja
MIN_PASADAS = 10                              # píxeles con menos pasadas válidas: sin dato
RADIO_LUGAR_M = 100                           # agua frecuente a menos de esto de una escuela
FREC_LUGAR = 0.02                             # ~2-3 pasadas con agua: al menos una crecida en el periodo
ANCHO_PNG = 1600
ACTIVO = "projects/{proyecto}/assets/inundacion_sula_frec"  # resultado guardado en Earth Engine
PALETA = ["#B8D3F0", "#6FA8DC", "#2F6DB5", "#123C7A"]  # 5–15, 15–30, 30–50, ≥50 %


def frecuencia():
    caja = ee.Geometry.Rectangle(CAJA)
    col = ee.ImageCollection(DSWX_S1).filterBounds(caja).select("BWTR_Binary_water")
    valido = col.map(lambda i: i.lte(1))                   # 0 = seco, 1 = agua; 250+ = sin ver
    agua = col.map(lambda i: i.eq(1))
    n = valido.sum()
    frec = agua.sum().divide(n).updateMask(n.gte(MIN_PASADAS))
    permanente = ee.Image(AGUA_PERMANENTE).select("occurrence").gte(PERMANENTE_PCT).unmask(0)
    fechas = col.aggregate_array("system:time_start")
    info = {"imagenes": col.size().getInfo(),
            "desde": ee.Date(fechas.reduce(ee.Reducer.min())).format("YYYY-MM-dd").getInfo(),
            "hasta": ee.Date(fechas.reduce(ee.Reducer.max())).format("YYYY-MM-dd").getInfo()}
    return frec.updateMask(permanente.Not()).clip(caja).rename("f").toFloat(), caja, info


def guardado(frec, caja, activo):
    """1000+ imágenes de radar no caben en una consulta interactiva: se calcula una vez como
    tarea de Earth Engine (sin límite de tiempo) y se guarda en el proyecto."""
    try:
        ee.data.getAsset(activo)
        print(f"  Usando el resultado ya guardado en {activo}")
        return ee.Image(activo)
    except ee.EEException:
        pass
    tarea = ee.batch.Export.image.toAsset(image=frec, description="inundacion_sula_frec", assetId=activo,
                                          region=caja, scale=ESCALA_M, maxPixels=1e10)
    tarea.start()
    print(f"  Tarea de Earth Engine iniciada ({tarea.id}); suele tardar entre 10 y 30 minutos…", flush=True)
    while (estado := tarea.status())["state"] in ("READY", "RUNNING"):
        time.sleep(30)
    if estado["state"] != "COMPLETED":
        raise SystemExit(f"La tarea terminó en {estado['state']}: {estado.get('error_message', 'sin detalle')}")
    print("  Tarea completada.", flush=True)
    return ee.Image(activo)


def exportar_png(frec, caja):
    clases = (frec.gte(MIN_FREC).add(frec.gte(.15)).add(frec.gte(.30)).add(frec.gte(.50)))
    vis = clases.updateMask(clases.gt(0)).subtract(1).visualize(min=0, max=3, palette=PALETA)
    url = vis.getThumbURL({"region": caja, "dimensions": ANCHO_PNG, "format": "png", "crs": "EPSG:3857"})  # misma proyección que Leaflet: calza exacto
    with urllib.request.urlopen(url, timeout=300) as r:
        (DATOS / "inundacion_sula.png").write_bytes(r.read())
    print(f"  → data/inundacion_sula.png ({(DATOS / 'inundacion_sula.png').stat().st_size // 1024} KB)")


def lugares(frec):
    """Escuelas y salud de OSM dentro de la caja, con la frecuencia máxima a menos de 100 m."""
    puntos = []
    for clave, archivo in (("escuela", "osm_schools.json"), ("salud", "osm_health.json")):
        for e in json.loads((DATOS / archivo).read_text())["elements"]:
            if CAJA[0] <= e["lon"] <= CAJA[2] and CAJA[1] <= e["lat"] <= CAJA[3]:
                puntos.append(ee.Feature(ee.Geometry.Point([e["lon"], e["lat"]]).buffer(RADIO_LUGAR_M),
                                         {"tipo": clave, "n": e.get("tags", {}).get("name", ""), "lat": e["lat"], "lon": e["lon"]}))
    res = frec.reduceRegions(collection=ee.FeatureCollection(puntos), reducer=ee.Reducer.max(), scale=ESCALA_M).getInfo()
    todos = [f["properties"] for f in res["features"]]
    seguido = sorted(({"tipo": p["tipo"], "n": p["n"] or ("Escuela sin nombre" if p["tipo"] == "escuela" else "Centro de salud sin nombre"),
                       "lat": round(p["lat"], 5), "lon": round(p["lon"], 5), "frec": round(100 * p["max"])}
                      for p in todos if p.get("max") is not None and p["max"] >= FREC_LUGAR), key=lambda x: -x["frec"])
    print(f"  {len(todos)} lugares de OSM en el valle; {len(seguido)} con agua en ≥{int(FREC_LUGAR * 100)} % de las pasadas a menos de {RADIO_LUGAR_M} m")
    return len(todos), seguido


def main():
    ap = argparse.ArgumentParser(description="Frecuencia de inundación del Valle de Sula con OPERA DSWx-S1.")
    ap.add_argument("--project", required=True, help="ID del proyecto de Google Cloud con Earth Engine")
    args = ap.parse_args()
    ee.Initialize(project=args.project)
    ee.data.setDeadline(300_000)
    print("Frecuencia de agua con OPERA DSWx-S1…")
    frec, caja, info = frecuencia()
    print(f"  {info['imagenes']} imágenes de radar, {info['desde']} → {info['hasta']}", flush=True)
    frec = guardado(frec, caja, ACTIVO.format(proyecto=args.project))
    exportar_png(frec, caja)
    total, seguido = lugares(frec)
    (DATOS / "inundacion_sula.json").write_text(json.dumps({
        "generado": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "fuente": "OPERA DSWx-S1 (NASA JPL, radar Sentinel-1) vía Google Earth Engine; agua permanente: JRC Global Surface Water 1.4",
        "periodo": [info["desde"], info["hasta"]], "imagenes": info["imagenes"],
        "limites": [[CAJA[1], CAJA[0]], [CAJA[3], CAJA[2]]],
        "clases": [["5–15 %", PALETA[0]], ["15–30 %", PALETA[1]], ["30–50 %", PALETA[2]], ["50 % o más", PALETA[3]]],
        "metodo": (f"Porcentaje de pasadas del radar con agua en cada píxel de {ESCALA_M} m (mínimo {MIN_PASADAS} pasadas válidas). "
                   f"Sin agua permanente (ocurrencia JRC ≥ {PERMANENTE_PCT} %). Lugares: frecuencia máxima a menos de {RADIO_LUGAR_M} m."),
        "lugares_revisados": total, "lugares": seguido,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("  → data/inundacion_sula.json")


if __name__ == "__main__":
    main()
