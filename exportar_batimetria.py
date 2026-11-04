"""
Centroamérica desde el espacio: profundidad del mar en las Islas de la Bahía (ICESat-2 ATL24)
===========================================================================================

Genera data/batimetria_islas.json: profundidad del fondo marino medida por el láser del
satélite ICESat-2 (producto ATL24 de la NASA) alrededor de Roatán, Utila y Guanaja,
agrupada en celdas de ~50 m (mediana de los fotones de cada celda).

Cómo:
  1. Pide a NASA Harmony (servicio trajectory-subsetter) que recorte todas las pasadas
     de ATL24 a la caja de las islas: se bajan pocos MB en vez de ~10 GB.
  2. De cada pasada toma los fotones clasificados como fondo (class_ph = 40), sin
     marca de baja confianza ni de profundidad excedida. Profundidad = superficie − fondo.

Necesita la cuenta gratuita de NASA Earthdata en ~/.netrc (crea un token por sí solo).
  python exportar_batimetria.py

Es una ayuda científica, NO una carta de navegación: el láser solo ve el fondo en agua
clara (hasta unos 30–40 m) y deja huecos entre pasadas.
"""

import base64
import concurrent.futures
import json
import netrc
import os
import pathlib
import statistics
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

import math

import h5py
import numpy as np

DATOS = pathlib.Path(__file__).parent / "data"
CACHE = pathlib.Path(__file__).parent / ".cache_icesat"   # en .gitignore
COLECCION = "C4085168939-NSIDC_CPRD"                      # ATL24 versión 002 (NSIDC)
HARMONY = "https://harmony.earthdata.nasa.gov"
# Zonas recortadas por separado (cada una con su trabajo de Harmony y su carpeta de caché).
ZONAS = {"roatan_guanaja": (-86.75, 16.0, -85.75, 16.55), "utila": (-87.05, 16.0, -86.75, 16.25)}
CAJA = (-87.05, 16.0, -85.75, 16.55)                      # caja total: Utila, Roatán y Guanaja
CELDA = 0.0005                                            # ~55 m
PROF_MIN, PROF_MAX = 0.5, 45.0                            # m; fuera de esto, ruido o fuera del alcance del láser
MIN_FOTONES = 5                                           # fotones mínimos por celda
# Filtro verificado el 3 nov 2026: a más de 4 km de la costa las celdas tienen pocos fotones
# (mediana 4) y "profundidades" de 14–23 m donde el mar tiene cientos de metros: ruido.
DIST_COSTA_KM = 3.0                                       # solo el arrecife y la plataforma cercana
ISLAS = ("Roatan", "Jose Santos Guardiola", "Utila", "Guanaja")  # municipios de geoBoundaries
PAUSA_S = 20
DESCARGAS_A_LA_VEZ = 6


def token():
    ruta = CACHE / "token"
    if ruta.exists():
        return ruta.read_text().strip()
    login, _, clave = netrc.netrc().authenticators("urs.earthdata.nasa.gov")
    basica = base64.b64encode(f"{login}:{clave}".encode()).decode()
    req = urllib.request.Request("https://urs.earthdata.nasa.gov/api/users/find_or_create_token", method="POST",
                                 headers={"Authorization": f"Basic {basica}"})
    t = json.load(urllib.request.urlopen(req, timeout=60))["access_token"]
    CACHE.mkdir(exist_ok=True)
    ruta.write_text(t)
    os.chmod(ruta, 0o600)
    return t


def pedir(url, tok, crudo=False):
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {tok}"})
    with urllib.request.urlopen(req, timeout=300) as r:
        return r.read() if crudo else json.load(r)


def trabajo(tok, caja, carpeta):
    """Lanza (o retoma) el recorte en Harmony y espera a que termine."""
    marca = carpeta / "trabajo.txt"
    if marca.exists():
        url = marca.read_text().strip()
        print(f"Retomando el trabajo de Harmony {url.rsplit('/', 1)[-1]}", flush=True)
    else:
        q = urllib.parse.urlencode([("subset", f"lat({caja[1]}:{caja[3]})"), ("subset", f"lon({caja[0]}:{caja[2]})")])
        job = pedir(f"{HARMONY}/{COLECCION}/ogc-api-coverages/1.0.0/collections/all/coverage/rangeset?{q}", tok)
        url = next(l["href"] for l in job["links"] if l.get("rel") == "self").split("?")[0]
        marca.write_text(url)
        print(f"Trabajo lanzado: {job.get('message', '')[:120]}", flush=True)
    while True:
        try:
            job = pedir(url, tok)
        except (urllib.error.URLError, TimeoutError) as e:
            print(f"  sin conexión ({e}); reintento…", flush=True)
            time.sleep(PAUSA_S)
            continue
        print(f"  {job['status']} {job.get('progress', 0)} %", flush=True)
        if job["status"] in ("successful", "complete_with_errors"):
            return job, url
        if job["status"] in ("failed", "canceled"):
            raise SystemExit(f"Harmony terminó en {job['status']}: {job.get('message')}")
        time.sleep(PAUSA_S)


def enlaces(job, url, tok):
    hrefs, pagina = [], job
    while True:
        hrefs += [l["href"] for l in pagina["links"] if l.get("rel") == "data" and l["href"].endswith(".h5")]
        siguiente = next((l["href"] for l in pagina["links"] if l.get("rel") == "next"), None)
        if not siguiente:
            return hrefs
        pagina = pedir(siguiente, tok)


def fotones(ruta):
    """(lat, lon, profundidad) de los fotones de fondo confiables dentro de la caja."""
    salida = []
    with h5py.File(ruta) as h:
        for gt in (k for k in h if k.startswith("gt")):
            g = h[gt]
            if "class_ph" not in g:
                continue
            lat, lon = g["lat_ph"][:], g["lon_ph"][:]
            ok = ((g["class_ph"][:] == 40) & (g["low_confidence_flag"][:] == 0) & (g["sensor_depth_exceeded"][:] == 0)
                  & (lon >= CAJA[0]) & (lon <= CAJA[2]) & (lat >= CAJA[1]) & (lat <= CAJA[3]))
            prof = (g["surface_h"][:] - g["ortho_h"][:])
            ok &= (prof >= PROF_MIN) & (prof <= PROF_MAX)
            salida.append(np.column_stack([lat[ok], lon[ok], prof[ok]]))
    return np.concatenate(salida) if salida else np.empty((0, 3))


def main():
    tok = token()
    rutas_todas = []
    for nombre, caja in ZONAS.items():
        # La primera zona usa la carpeta raíz de la caché (compatibilidad con lo ya bajado).
        carpeta = CACHE if nombre == "roatan_guanaja" else CACHE / nombre
        carpeta.mkdir(parents=True, exist_ok=True)
        print(f"Zona {nombre}:", flush=True)
        rutas_todas += bajar_zona(tok, caja, carpeta)
    return procesar(rutas_todas)


def bajar_zona(tok, caja, carpeta):
    job, url = trabajo(tok, caja, carpeta)
    hrefs = enlaces(job, url, tok)
    print(f"{len(hrefs)} pasadas recortadas para bajar", flush=True)
    def bajar(par):
        i, href = par
        ruta = carpeta / f"sub_{i:03d}.h5"
        if ruta.exists():
            return ruta
        try:
            parcial = ruta.with_suffix(".parcial")
            parcial.write_bytes(pedir(href, tok, crudo=True))
            parcial.rename(ruta)
            return ruta
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            print(f"  {i}: no se pudo bajar ({e}); se omite", flush=True)
            return None
    with concurrent.futures.ThreadPoolExecutor(DESCARGAS_A_LA_VEZ) as hilos:
        rutas = list(hilos.map(bajar, enumerate(hrefs, 1)))
    print(f"  bajadas {sum(r is not None for r in rutas)} de {len(hrefs)}", flush=True)
    return rutas


def costa_y_tierra():
    """Polígonos de las islas (data/municipios.geojson) para quitar tierra y medir distancia a la costa."""
    geo = json.loads((DATOS / "municipios.geojson").read_text(encoding="utf-8"))
    pols = [pol for f in geo["features"] if f["properties"]["n"] in ISLAS for pol in f["geometry"]["coordinates"]]
    costa = np.array([pt for pol in pols for pt in pol[0]])
    return pols, costa


def en_tierra(lon, lat, pols):
    for pol in pols:
        adentro = False
        for anillo in pol:
            for (x1, y1), (x2, y2) in zip(anillo, anillo[1:] + anillo[:1]):
                if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
                    adentro = not adentro
        if adentro:
            return True
    return False


def procesar(rutas):
    celdas, pasadas_con_fondo = {}, 0
    for i, ruta in enumerate(rutas, 1):
        if ruta is None:
            continue
        try:
            f = fotones(ruta)
        except OSError as e:
            print(f"  {i}: archivo ilegible ({e}); se omite", flush=True)
            continue
        if len(f):
            pasadas_con_fondo += 1
        for la, lo, p in f:
            k = (round(la / CELDA), round(lo / CELDA))
            celdas.setdefault(k, []).append(float(p))
        if i % 50 == 0:
            print(f"  {i}/{len(rutas)} pasadas, {len(celdas)} celdas con fondo", flush=True)
    pols, costa = costa_y_tierra()
    coslat = math.cos(math.radians(16.3))
    def junto_a_costa(la, lo):
        return np.min(np.hypot((costa[:, 1] - la) * 111, (costa[:, 0] - lo) * 111 * coslat)) <= DIST_COSTA_KM
    candidatas = [[round(k[0] * CELDA, 5), round(k[1] * CELDA, 5), round(statistics.median(v), 1), len(v)]
                  for k, v in celdas.items() if len(v) >= MIN_FOTONES]
    puntos = [p for p in candidatas if not en_tierra(p[1], p[0], pols) and junto_a_costa(p[0], p[1])]
    print(f"  {len(candidatas)} celdas con {MIN_FOTONES}+ fotones; {len(puntos)} en el mar a menos de {DIST_COSTA_KM:g} km de la costa", flush=True)
    if not puntos:
        print("No se encontraron puntos de fondo confiables.")
        return 1
    profundidades = [p[2] for p in puntos]
    (DATOS / "batimetria_islas.json").write_text(json.dumps({
        "fuente": "NASA ICESat-2 ATL24 v002 (batimetría costera), recortado con NASA Harmony",
        "generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "caja": CAJA, "celda_grados": CELDA, "pasadas": len(rutas), "pasadas_con_fondo": pasadas_con_fondo,
        "aviso": "Ayuda científica, no carta de navegación. Solo agua clara; huecos entre pasadas.",
        "filtro": f"Celdas con al menos {MIN_FOTONES} fotones, en el mar y a menos de {DIST_COSTA_KM:g} km de la costa; más lejos el mar es profundo y los pocos fotones son ruido.",
        "campos": ["lat", "lon", "profundidad_m (mediana)", "fotones"], "puntos": puntos,
    }, separators=(",", ":")), encoding="utf-8")
    print(f"→ data/batimetria_islas.json: {len(puntos)} celdas de {pasadas_con_fondo} pasadas con fondo; "
          f"profundidad mediana {statistics.median(profundidades):.1f} m, máx {max(profundidades):.1f} m")
    return 0


if __name__ == "__main__":
    sys.exit(main())
