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
import io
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
    "cajon": ("Embalse El Cajón", "HN", 15.03, -87.73),
    "cerron": ("Embalse Cerrón Grande", "SV", 14.07, -89.07),
    "ilopango": ("Lago de Ilopango", "SV", 13.67, -89.05),
    "coatepeque": ("Lago de Coatepeque", "SV", 13.87, -89.55),
    "guija": ("Lago de Güija", "SV", 14.24, -89.50),
}
DIST_MAX_KM = 8  # el centro del lago en PLD debe quedar a menos de esto del punto aproximado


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


def buscar_ids(faltan):
    abrir = abridor_earthdata()
    ids = {}
    for clave in faltan:
        nombre, _, lat, lon = LAGOS[clave]
        caja = f"{lon - .05},{lat - .05},{lon + .05},{lat + .05}"
        granulos = []
        for col in (COLECCION, COLECCION_RESPALDO):
            q = urllib.parse.urlencode({"short_name": col, "bounding_box": caja, "page_size": 20, "sort_key": "-start_date"})
            granulos = [g for g in json_url(f"{CMR}?{q}")["feed"]["entry"] if "Prior" in g.get("title", "")]
            if granulos:
                break
        if not granulos:
            print(f"  {nombre}: no hay archivos LakeSP_Prior que lo cubran.")
            continue
        url = next(l["href"] for l in granulos[0]["links"] if l["href"].endswith(".zip") and l["href"].startswith("https"))
        print(f"  {nombre}: bajando {url.rsplit('/', 1)[-1]}…")
        with abrir.open(url, timeout=300) as r:
            z = zipfile.ZipFile(io.BytesIO(r.read()))
        filas = leer_dbf(z.read(next(n for n in z.namelist() if n.endswith(".dbf"))))
        candidatos = [(km((lat, lon), (float(f["p_lat"]), float(f["p_lon"]))), f) for f in filas
                      if f.get("p_lat") and f.get("p_lon") and f["p_lat"] not in ("-999999999999", "")]
        if not candidatos:
            print(f"  {nombre}: el archivo no trae p_lat/p_lon; revisar a mano.")
            continue
        d, f = min(candidatos, key=lambda c: c[0])
        if d > DIST_MAX_KM:
            print(f"  {nombre}: el lago más cercano en PLD está a {d:.1f} km; no se asigna (revisar coordenadas).")
            continue
        ids[clave] = {"lake_id": f["lake_id"], "pld_nombre": f.get("lake_name", ""), "dist_km": round(d, 1)}
        print(f"  {nombre}: lake_id {f['lake_id']} ({f.get('lake_name') or 'sin nombre en PLD'}, a {d:.1f} km)")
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
