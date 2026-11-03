"""
Centroamérica desde el espacio: nivel de lagos y embalses con SWOT (NASA/CNES)
=============================================================================

Genera data/swot_lagos.json con la serie de nivel del agua (WSE, m) y área (km²) de
cada lago de LAGOS, medida por el satélite SWOT desde 2023. Lo usa plataforma.html.

Dos pasos:
  1. Buscar el código del lago (lake_id) en la base de lagos de SWOT (PLD). Se baja UN
     archivo LakeSP_Prior que cubra el lago: pide cuenta gratuita de NASA Earthdata
     guardada en ~/.netrc. Se hace una sola vez; los códigos quedan en data/swot_ids.json.
  2. Pedir la serie a Hydrocron (PO.DAAC), que no pide cuenta.

Uso:
  python exportar_swot.py            # busca códigos que falten y actualiza las series
  python exportar_swot.py --series   # solo series (con códigos ya guardados; sin cuenta)

Fuente: SWOT L2 HR LakeSP (NASA/CNES, PO.DAAC), datos abiertos. Productos todavía
provisionales: el nivel puede tener errores de decímetros y SWOT pasa cada ~21 días.
"""

import argparse
import json
import math
import netrc
import pathlib
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from http.cookiejar import CookieJar

DATOS = pathlib.Path(__file__).parent / "data"
CMR = "https://cmr.earthdata.nasa.gov/search/granules.json"
COLECCION = "SWOT_L2_HR_LakeSP_D"          # versión D (2025); si no responde, prueba la C
COLECCION_RESPALDO = "SWOT_L2_HR_LakeSP_2.0"
HYDROCRON = "https://soto.podaac.earthdatacloud.nasa.gov/hydrocron/v1/timeseries"
AGENTE = {"User-Agent": "centroamerica-desde-el-espacio (UNAH)"}

# Nombre, país, punto aproximado del centro del lago (verificar en el mapa).
LAGOS = {
    "yojoa": ("Lago de Yojoa", "HN", 14.87, -87.98),
    "cajon": ("Embalse El Cajón", "HN", 14.99, -87.67),
    "cerron": ("Embalse Cerrón Grande", "SV", 14.01, -89.03),
    "ilopango": ("Lago de Ilopango", "SV", 13.67, -89.05),
    "coatepeque": ("Lago de Coatepeque", "SV", 13.87, -89.55),
    "guija": ("Lago de Güija", "SV", 14.24, -89.50),
    "olomega": ("Laguna de Olomega", "SV", 13.31, -88.06),
}
DIST_MAX_KM = 10  # el centro del lago en PLD debe quedar a menos de esto del punto aproximado


def km(a, b):
    r = math.pi / 180
    h = math.sin((b[0] - a[0]) * r / 2) ** 2 + math.cos(a[0] * r) * math.cos(b[0] * r) * math.sin((b[1] - a[1]) * r / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def json_url(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENTE), timeout=60) as r:
        return json.load(r)


def abridor_earthdata():
    """Sesión con usuario de ~/.netrc; Earthdata redirige a urs.earthdata.nasa.gov para iniciar sesión."""
    try:
        login, _, clave = netrc.netrc().authenticators("urs.earthdata.nasa.gov")
    except (FileNotFoundError, TypeError, netrc.NetrcParseError):
        raise SystemExit("Falta la cuenta de NASA Earthdata en ~/.netrc (ver README, sección SWOT).")
    claves = urllib.request.HTTPPasswordMgrWithDefaultRealm()
    claves.add_password(None, "https://urs.earthdata.nasa.gov", login, clave)
    return urllib.request.build_opener(urllib.request.HTTPBasicAuthHandler(claves),
                                       urllib.request.HTTPCookieProcessor(CookieJar()))


def leer_dbf(datos):
    """Lector mínimo de .dbf (tabla de atributos del shapefile): devuelve una lista de diccionarios."""
    n, cab, largo = struct.unpack("<xxxxIHH", datos[:12])
    campos, pos = [], 32
    while datos[pos] != 0x0D:
        nombre = datos[pos:pos + 11].split(b"\0")[0].decode()
        campos.append((nombre, datos[pos + 16]))
        pos += 32
    filas = []
    for i in range(n):
        reg, p = datos[cab + i * largo: cab + (i + 1) * largo], 1
        fila = {}
        for nombre, ancho in campos:
            fila[nombre] = reg[p:p + ancho].decode("latin-1").strip()
            p += ancho
        filas.append(fila)
    return filas


CACHE = pathlib.Path(__file__).parent / ".cache_swot"  # en .gitignore: archivos grandes de la NASA


def tabla_de(url, abrir, nombre):
    """Baja el .zip por partes a .cache_swot (una sola vez) y lee su tabla de atributos."""
    CACHE.mkdir(exist_ok=True)
    ruta = CACHE / url.rsplit("/", 1)[-1]
    if not ruta.exists():
        print(f"  {nombre}: bajando {ruta.name}…", flush=True)
        parcial = ruta.with_suffix(".parcial")
        with abrir.open(url, timeout=120) as r, open(parcial, "wb") as f:
            total = 0
            while bloque := r.read(1 << 20):
                f.write(bloque)
                total += len(bloque)
        parcial.rename(ruta)
        print(f"    {total / 1e6:.0f} MB", flush=True)
    return leer_zip(ruta)


def leer_zip(ruta):
    z = zipfile.ZipFile(ruta)
    return leer_dbf(z.read(next(n for n in z.namelist() if n.endswith(".dbf"))))


MAX_PASADAS = 6  # archivos de ~100 MB a probar por lago, como máximo


def pasadas(lat, lon):
    """Archivos LakeSP_Prior recientes cuyo recuadro cubre el punto, uno por pasada (cycle_pass)."""
    caja = f"{lon - .05},{lat - .05},{lon + .05},{lat + .05}"
    for col in (COLECCION, COLECCION_RESPALDO):
        q = urllib.parse.urlencode({"short_name": col, "bounding_box": caja, "page_size": 200, "sort_key": "-start_date"})
        vistos, salida = set(), []
        for g in json_url(f"{CMR}?{q}")["feed"]["entry"]:
            t = g.get("title", "")
            if "Prior" not in t:
                continue
            pasada = t.split("_")[6]  # SWOT_L2_HR_LakeSP_Prior_<ciclo>_<pasada>_NA_…
            if pasada in vistos:
                continue
            vistos.add(pasada)
            salida.append(next(l["href"] for l in g["links"] if l["href"].endswith(".zip") and l["href"].startswith("https")))
        if salida:
            return salida
    return []


def mas_cercano(filas, lat, lon):
    """El lago MÁS GRANDE a menos de DIST_MAX_KM: los embalses son alargados y una laguna
    pequeña puede quedar más cerca del punto que el centro del embalse."""
    cand = [(km((lat, lon), (float(f["p_lat"]), float(f["p_lon"]))), f) for f in filas
            if f.get("p_lat") and not f["p_lat"].startswith("-9999")]
    cerca = [c for c in cand if c[0] <= DIST_MAX_KM]
    if cerca:
        return max(cerca, key=lambda c: float(c[1]["p_ref_area"]))
    return min(cand, key=lambda c: c[0]) if cand else (float("inf"), None)


def buscar_ids(faltan):
    abrir = abridor_earthdata()
    ids = {}
    for clave in faltan:
        nombre, _, lat, lon = LAGOS[clave]
        # Primero los archivos ya bajados (una pasada puede cubrir varios lagos).
        candidatos = [f"cache:{z.name}" for z in sorted(CACHE.glob("*.zip"))] if CACHE.exists() else []
        candidatos += [u for u in pasadas(lat, lon)[:MAX_PASADAS] if f"cache:{u.rsplit('/', 1)[-1]}" not in candidatos]
        mejor = (float("inf"), None)
        for c in candidatos:
            filas = leer_zip(CACHE / c[6:]) if c.startswith("cache:") else tabla_de(c, abrir, nombre)
            mejor = min(mejor, mas_cercano(filas, lat, lon), key=lambda x: x[0])
            if mejor[0] <= DIST_MAX_KM:
                break
        d, f = mejor
        if f is None or d > DIST_MAX_KM:
            print(f"  {nombre}: ningún lago de PLD a menos de {DIST_MAX_KM} km en {len(candidatos)} pasadas; revisar coordenadas.")
            continue
        ids[clave] = {"lake_id": f["lake_id"], "pld_nombre": "" if f["lake_name"] == "no_data" else f["lake_name"],
                      "dist_km": round(d, 1), "area_ref_km2": float(f["p_ref_area"])}
        print(f"  {nombre}: lake_id {f['lake_id']} ({f['lake_name']}, a {d:.1f} km, {float(f['p_ref_area']):.1f} km²)")
    return ids


def serie(lake_id):
    q = urllib.parse.urlencode({"feature": "PriorLake", "feature_id": lake_id, "start_time": "2023-01-01T00:00:00Z",
                                "end_time": time.strftime("%Y-%m-%dT00:00:00Z", time.gmtime()), "output": "csv",
                                "fields": "lake_id,time_str,wse,area_total,quality_f"})
    datos = json_url(f"{HYDROCRON}?{q}")
    lineas = datos["results"]["csv"].strip().splitlines()
    cab = lineas[0].split(",")
    puntos = []
    for l in lineas[1:]:
        f = dict(zip(cab, l.split(",")))
        try:
            wse, area = float(f["wse"]), float(f["area_total"])
        except (KeyError, ValueError):
            continue
        if wse < -1e9 or f.get("time_str", "no_data") == "no_data":
            continue
        puntos.append([f["time_str"][:10], round(wse, 2), round(area, 2), int(float(f.get("quality_f") or 3))])
    return sorted(puntos)


def main():
    ap = argparse.ArgumentParser(description="Nivel de lagos con SWOT.")
    ap.add_argument("--series", action="store_true", help="solo actualizar series (no busca códigos; sin cuenta)")
    args = ap.parse_args()
    ruta_ids = DATOS / "swot_ids.json"
    ids = json.loads(ruta_ids.read_text()) if ruta_ids.exists() else {}
    faltan = [k for k in LAGOS if k not in ids]
    if faltan and not args.series:
        print("Buscando códigos de lago en la base de SWOT…")
        ids.update(buscar_ids(faltan))
        ruta_ids.write_text(json.dumps(ids, ensure_ascii=False, indent=1))
    salida = {}
    for clave, info in ids.items():
        nombre, pais, lat, lon = LAGOS[clave]
        try:
            pts = serie(info["lake_id"])
        except (urllib.error.URLError, KeyError, ValueError) as e:
            print(f"  {nombre}: Hydrocron no respondió bien ({e}); se omite.")
            continue
        salida[clave] = {"nombre": nombre, "pais": pais, "lat": lat, "lon": lon, "lake_id": info["lake_id"], "puntos": pts}
        print(f"  {nombre}: {len(pts)} pasadas")
    if not salida:
        print("Sin series que guardar.")
        return 1
    (DATOS / "swot_lagos.json").write_text(json.dumps({
        "fuente": "SWOT L2 HR LakeSP (NASA/CNES) vía Hydrocron de PO.DAAC; producto provisional",
        "generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "campos": ["fecha", "nivel_m", "area_km2", "calidad (0 buena … 3 mala)"], "lagos": salida},
        ensure_ascii=False, separators=(",", ":")))
    print(f"→ data/swot_lagos.json ({len(salida)} lagos)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
