"""
Centroamérica desde el espacio: nivel de ríos con SWOT (NASA/CNES)
=================================================================

Genera data/swot_rios.json con la serie de nivel del agua (WSE, m) y ancho (m) de un tramo de
cada río de RIOS, medido por SWOT desde 2023. Lo usa la herramienta «Nivel de ríos (SWOT)».

Dos pasos (como exportar_swot.py, que hace lo mismo con lagos):
  1. Buscar el código del tramo (reach_id de SWORD) en un archivo RiverSP Reach que cubra el punto
     (~8 MB; pide la cuenta de NASA Earthdata en ~/.netrc). Una sola vez: quedan en data/swot_rios_ids.json.
  2. Pedir la serie a Hydrocron (PO.DAAC), sin cuenta.

Uso:
  python exportar_swot_rios.py            # busca códigos que falten y actualiza las series
  python exportar_swot_rios.py --series   # solo series

SWOT ve bien ríos de más de ~100 m de ancho; los angostos salen con mucho error o sin dato.
Producto provisional: el nivel puede tener errores de decímetros; pasa cada ~21 días.
"""

import argparse
import json
import sys
import time
import urllib.parse

from exportar_swot import CACHE, CMR, DATOS, HYDROCRON, abridor_earthdata, json_url, km, leer_zip, tabla_de

COLECCIONES = ("SWOT_L2_HR_RiverSP_reach_D", "SWOT_L2_HR_RiverSP_2.0")
# Nombre, país, punto sobre el cauce (verificar en el mapa).
RIOS = {
    "ulua": ("Río Ulúa en El Progreso", "HN", 15.385, -87.815),
    "chamelecon": ("Río Chamelecón en La Lima", "HN", 15.433, -87.905),
    "lempa": ("Río Lempa en San Marcos Lempa", "SV", 13.425, -88.715),
    "choluteca": ("Río Choluteca en Choluteca", "HN", 13.305, -87.190),
}
DIST_MAX_KM = 4
ANCHO_MIN_M = 60          # tramos más angostos: SWOT no los mide bien
MAX_PASADAS = 4


def pasadas(lat, lon):
    caja = f"{lon - .02},{lat - .02},{lon + .02},{lat + .02}"
    for col in COLECCIONES:
        q = urllib.parse.urlencode({"short_name": col, "bounding_box": caja, "page_size": 100, "sort_key": "-start_date"})
        vistos, salida = set(), []
        for g in json_url(f"{CMR}?{q}")["feed"]["entry"]:
            t = g.get("title", "")
            if "_Reach_" not in t:
                continue
            pasada = t.split("_")[6]                       # SWOT_L2_HR_RiverSP_Reach_<ciclo>_<pasada>_NA_…
            if pasada in vistos:
                continue
            vistos.add(pasada)
            salida.append(next(l["href"] for l in g["links"] if l["href"].endswith(".zip") and l["href"].startswith("https")))
        if salida:
            return salida
    return []


def tramo_cercano(filas, lat, lon):
    """El tramo más cercano al punto, entre los de ancho suficiente."""
    cand = []
    for f in filas:
        try:
            plat, plon, ancho = float(f["p_lat"]), float(f["p_lon"]), float(f.get("p_width") or 0)
        except (KeyError, ValueError):
            continue
        if plat < -90 or ancho < ANCHO_MIN_M:
            continue
        cand.append((km((lat, lon), (plat, plon)), f))
    return min(cand, key=lambda c: c[0]) if cand else (float("inf"), None)


def buscar_ids(faltan):
    abrir = abridor_earthdata()
    ids = {}
    for clave in faltan:
        nombre, _, lat, lon = RIOS[clave]
        mejor = (float("inf"), None)
        for url in pasadas(lat, lon)[:MAX_PASADAS]:
            mejor = min(mejor, tramo_cercano(tabla_de(url, abrir, nombre), lat, lon), key=lambda x: x[0])
            if mejor[0] <= DIST_MAX_KM:
                break
        d, f = mejor
        if f is None or d > DIST_MAX_KM:
            print(f"  {nombre}: ningún tramo de SWORD de {ANCHO_MIN_M} m o más a menos de {DIST_MAX_KM} km; SWOT no lo mide bien.")
            continue
        ids[clave] = {"reach_id": f["reach_id"], "sword_nombre": "" if f.get("river_name") in ("no_data", None) else f["river_name"],
                      "dist_km": round(d, 1), "ancho_ref_m": round(float(f["p_width"])), "lat": float(f["p_lat"]), "lon": float(f["p_lon"])}
        print(f"  {nombre}: reach_id {f['reach_id']} ({f.get('river_name')}, a {d:.1f} km, {float(f['p_width']):.0f} m de ancho)")
    return ids


def serie(reach_id):
    q = urllib.parse.urlencode({"feature": "Reach", "feature_id": reach_id, "start_time": "2023-01-01T00:00:00Z",
                                "end_time": time.strftime("%Y-%m-%dT00:00:00Z", time.gmtime()), "output": "csv",
                                "fields": "reach_id,time_str,wse,width,reach_q"})
    lineas = json_url(f"{HYDROCRON}?{q}")["results"]["csv"].strip().splitlines()
    cab, puntos = lineas[0].split(","), []
    for l in lineas[1:]:
        f = dict(zip(cab, l.split(",")))
        try:
            wse, ancho = float(f["wse"]), float(f["width"])
        except (KeyError, ValueError):
            continue
        if wse < -1e9 or f.get("time_str", "no_data") == "no_data":
            continue
        puntos.append([f["time_str"][:10], round(wse, 2), round(ancho), int(float(f.get("reach_q") or 3))])
    return sorted(puntos)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--series", action="store_true")
    solo_series = ap.parse_args().series
    ruta_ids = DATOS / "swot_rios_ids.json"       # aparte de swot_ids.json, que es solo de lagos
    ids = json.loads(ruta_ids.read_text(encoding="utf-8")) if ruta_ids.exists() else {}
    faltan = [k for k in RIOS if k not in ids]
    if faltan and not solo_series:
        print("Buscando tramos de río en SWORD…", flush=True)
        ids.update(buscar_ids(faltan))
        ruta_ids.write_text(json.dumps(ids, ensure_ascii=False, indent=1), encoding="utf-8")
    rios = {}
    for clave, info in ids.items():
        nombre, pais, _, _ = RIOS[clave]
        puntos = serie(info["reach_id"])
        buenos = [p for p in puntos if p[3] <= 1]
        print(f"  {nombre}: {len(puntos)} pasadas, {len(buenos)} de buena calidad", flush=True)
        rios[clave] = {"nombre": nombre, "pais": pais, "lat": info["lat"], "lon": info["lon"], "reach_id": info["reach_id"],
                       "ancho_ref_m": info["ancho_ref_m"], "puntos": puntos}
    (DATOS / "swot_rios.json").write_text(json.dumps({
        "fuente": "SWOT L2 HR RiverSP (NASA/CNES, PO.DAAC) vía Hydrocron; tramos de SWORD",
        "generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "campos": ["fecha", "nivel_m (WSE)", "ancho_m", "calidad 0–3"], "rios": rios,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"→ data/swot_rios.json: {len(rios)} ríos")
    return 0


if __name__ == "__main__":
    sys.exit(main())
