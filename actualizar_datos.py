"""
Centroamérica desde el espacio: copia de datos que el navegador no puede leer directo
===================================================================================

Guarda en `data/` lo que plataforma.html prefiere leer del propio sitio:

  nhc  → data/nhc_current.json  Ciclones activos del NHC (su servidor no permite CORS).
  tle  → data/iss_tle.txt       Elementos orbitales de la Estación Espacial (CelesTrak).
  visibles → data/visual_tle.txt  Satélites más brillantes (grupo "visual" de CelesTrak).
  focos → data/focos.json       Focos de calor de las últimas 48 h (NASA FIRMS, VIIRS), uno por punto.
  gdacs → data/gdacs.json       Alertas de GDACS que tocan la región (su protección antibots corta
                                algunas lecturas desde el navegador).

Lo ejecuta la tarea de GitHub Actions (.github/workflows/actualizar-datos.yml), pero
también funciona a mano, sin claves ni dependencias:
  python actualizar_datos.py          # ambas
  python actualizar_datos.py nhc      # solo una (nhc, tle, visibles, focos o gdacs)

Nunca escribe datos dudosos: si la respuesta no tiene la forma esperada, deja el
archivo anterior como estaba y termina con error, para que la tarea lo muestre.
"""

import calendar
import csv
import io
import json
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

NHC_URL = "https://www.nhc.noaa.gov/CurrentStorms.json"
TLE_URL = "https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE"
ISS_NORAD = "25544"
VISUAL_URL = "https://celestrak.org/NORAD/elements/gp.php?GROUP=visual&FORMAT=tle"
VISUAL_MIN = 20  # menos que esto es una respuesta rota, no un grupo real
# Si los ciclones no cambian, solo se reescribe la copia cada tanto, para que la
# página pueda distinguir "sin ciclones" de "la copia dejó de actualizarse".
NHC_REFRESCO_S = 6 * 3600
# Archivos regionales de FIRMS (sin clave): los tres satélites VIIRS, últimas 48 h.
FIRMS_URL = "https://firms.modaps.eosdis.nasa.gov/data/active_fire/{}/csv/{}_Central_America_48h.csv"
FIRMS_SATELITES = {"NOAA-20": ("noaa-20-viirs-c2", "J1_VIIRS_C2"), "NOAA-21": ("noaa-21-viirs-c2", "J2_VIIRS_C2"),
                   "Suomi NPP": ("suomi-npp-viirs-c2", "SUOMI_VIIRS_C2")}
FIRMS_COLUMNAS = {"latitude", "longitude", "frp", "acq_date", "acq_time", "confidence", "daynight"}
GDACS_API = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/"
GDACS_TIPOS = "EQ;TC;FL;VO;DR;WF"
GDACS_ZONA = (-93.0, 9.5, -80.5, 19.5)   # oeste, sur, este, norte: la región con margen para ciclones y sismos
GDACS_PAISES = ("Honduras", "El Salvador")
GDACS_VIGENCIA_S = 30 * 86400            # un evento que nombra a uno de los países y terminó hace menos de 30 días
CAJA = (-90.2, 12.9, -83.1, 17.5)  # Honduras y El Salvador con sus vecinos inmediatos
SALIDA = pathlib.Path(__file__).parent / "data"
AGENTE = {"User-Agent": "centroamerica-desde-el-espacio (UNAH)"}


class DatoInvalido(Exception):
    pass


def bajar(url: str) -> str:
    req = urllib.request.Request(url, headers=AGENTE)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8")


def ahora_utc() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def nhc() -> str:
    datos = json.loads(bajar(NHC_URL))
    tormentas = datos.get("activeStorms") if isinstance(datos, dict) else None
    if not isinstance(tormentas, list):
        raise DatoInvalido("CurrentStorms.json no trae la lista activeStorms")
    ruta = SALIDA / "nhc_current.json"
    try:
        previo = json.loads(ruta.read_text(encoding="utf-8"))
        edad = time.time() - calendar.timegm(time.strptime(previo["copiado_utc"], "%Y-%m-%dT%H:%M:%SZ"))
        if previo.get("activeStorms") == tormentas and edad < NHC_REFRESCO_S:
            return f"sin cambios ({len(tormentas)} ciclón(es) activo(s)); copia de hace {edad / 3600:.1f} h"
    except (OSError, ValueError, KeyError, TypeError):
        pass  # no hay copia previa válida: se escribe una nueva
    salida = {
        "fuente": "NOAA National Hurricane Center, CurrentStorms.json (dominio público)",
        "copiado_utc": ahora_utc(),
        "activeStorms": tormentas,
    }
    ruta.write_text(json.dumps(salida, ensure_ascii=False, indent=1), encoding="utf-8")
    return f"{len(tormentas)} ciclón(es) activo(s) → {ruta.name}"


def suma_tle(linea: str) -> int:
    return sum(int(c) if c.isdigit() else c == "-" for c in linea[:68]) % 10


def tle() -> str:
    lineas = [l.rstrip() for l in bajar(TLE_URL).splitlines() if l.strip()]
    if len(lineas) != 3:
        raise DatoInvalido(f"CelesTrak devolvió {len(lineas)} líneas en vez de 3: {lineas[:1]}")
    _, l1, l2 = lineas
    if not (l1.startswith(f"1 {ISS_NORAD}") and l2.startswith(f"2 {ISS_NORAD}")):
        raise DatoInvalido("las líneas no corresponden a la Estación Espacial (NORAD 25544)")
    for l in (l1, l2):
        if len(l) != 69 or suma_tle(l) != int(l[68]):
            raise DatoInvalido(f"suma de control incorrecta en la línea {l[0]}")
    ruta = SALIDA / "iss_tle.txt"
    texto = "\n".join(lineas) + "\n"
    if ruta.exists() and ruta.read_text(encoding="utf-8") == texto:
        return "sin cambios"
    ruta.write_text(texto, encoding="utf-8")
    return f"época {l1[18:32].strip()} → {ruta.name}"


def visibles() -> str:
    lineas = [l.rstrip() for l in bajar(VISUAL_URL).splitlines() if l.strip()]
    if len(lineas) % 3:
        raise DatoInvalido(f"CelesTrak devolvió {len(lineas)} líneas, que no son grupos de 3")
    sats = []
    for i in range(0, len(lineas), 3):
        nombre, l1, l2 = lineas[i:i + 3]
        if not (l1.startswith("1 ") and l2.startswith("2 ")) or l1[2:7] != l2[2:7]:
            raise DatoInvalido(f"el satélite {nombre.strip()!r} no tiene dos líneas TLE coherentes")
        for l in (l1, l2):
            if len(l) != 69 or suma_tle(l) != int(l[68]):
                raise DatoInvalido(f"suma de control incorrecta en {nombre.strip()!r}")
        sats.append(f"{nombre.strip()}\n{l1}\n{l2}")
    if len(sats) < VISUAL_MIN:
        raise DatoInvalido(f"solo {len(sats)} satélites; se esperaban al menos {VISUAL_MIN}")
    ruta = SALIDA / "visual_tle.txt"
    texto = "\n".join(sats) + "\n"
    if ruta.exists() and ruta.read_text(encoding="utf-8") == texto:
        return "sin cambios"
    ruta.write_text(texto, encoding="utf-8")
    return f"{len(sats)} satélites → {ruta.name}"


def focos() -> str:
    filas, usados = set(), []
    for nombre, (carpeta, archivo) in FIRMS_SATELITES.items():
        try:
            texto = bajar(FIRMS_URL.format(carpeta, archivo))
        except (urllib.error.URLError, TimeoutError, OSError):
            continue  # un satélite caído no debe borrar los otros dos
        lector = csv.DictReader(io.StringIO(texto))
        if not FIRMS_COLUMNAS <= set(lector.fieldnames or []):
            raise DatoInvalido(f"el CSV de {nombre} no trae las columnas esperadas")
        usados.append(nombre)
        for f in lector:
            lat, lon = float(f["latitude"]), float(f["longitude"])
            if not (CAJA[1] <= lat <= CAJA[3] and CAJA[0] <= lon <= CAJA[2]):
                continue
            hora = f["acq_time"].zfill(4)
            filas.add((round(lat, 4), round(lon, 4), round(float(f["frp"]), 1), f"{f['acq_date']}T{hora[:2]}:{hora[2:]}Z",
                       nombre, f["confidence"][:1].lower(), f["daynight"]))
    if not usados:
        raise DatoInvalido("ningún satélite respondió")
    salida = {
        "fuente": f"NASA FIRMS, VIIRS 375 m ({', '.join(usados)}), últimas 48 h",
        "copiado_utc": ahora_utc(),
        "campos": ["lat", "lon", "frp_mw", "hora_utc", "satelite", "confianza", "dia_noche"],
        "focos": sorted(filas, key=lambda f: f[3]),
    }
    ruta = SALIDA / "focos.json"
    ruta.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return f"{len(filas)} focos de {len(usados)} satélite(s) → {ruta.name}"


def gdacs() -> str:
    """Eventos en curso (EVENTS4APP) más los que nombran a Honduras o El Salvador: las sequías largas no salen
    en la lista de en curso. Se quedan los que caen en la región o nombran a uno de los dos países."""
    def lista(url: str) -> list:
        texto = bajar(url)
        if not texto.strip():
            return []   # GDACS responde 204 sin cuerpo cuando no hay eventos
        datos = json.loads(texto)
        if not isinstance(datos, dict) or not isinstance(datos.get("features"), list):
            raise DatoInvalido("GDACS no devolvió una colección de eventos")
        return datos["features"]
    urls = [GDACS_API + "EVENTS4APP"] + [f"{GDACS_API}SEARCH?eventlist={GDACS_TIPOS}&country={urllib.parse.quote(p)}" for p in GDACS_PAISES]
    eventos, vistos = [], set()
    oeste, sur, este, norte = GDACS_ZONA
    for e in (e for u in urls for e in lista(u)):
        p, g = e.get("properties") or {}, e.get("geometry") or {}
        clave = f"{p.get('eventtype')}{p.get('eventid')}"
        if clave in vistos or g.get("type") != "Point":
            continue
        vistos.add(clave)
        b = e.get("bbox") or [*g["coordinates"][:2], *g["coordinates"][:2]]
        toca = not (b[3] < sur or b[1] > norte or b[2] < oeste or b[0] > este)
        nombra = any(pais in (p.get("country") or "") for pais in GDACS_PAISES)
        hasta = p.get("todate") or ""
        reciente = bool(hasta) and time.time() - calendar.timegm(time.strptime(hasta[:19], "%Y-%m-%dT%H:%M:%S")) < GDACS_VIGENCIA_S
        if (toca or nombra) and (p.get("iscurrent") == "true" or (nombra and reciente)):
            eventos.append({"type": "Feature", "bbox": b, "geometry": {"type": "Point", "coordinates": g["coordinates"][:2]},
                            "properties": {k: p.get(k) for k in ("eventtype", "eventid", "name", "alertlevel", "iscurrent", "country", "fromdate", "todate", "url")}})
    ruta = SALIDA / "gdacs.json"
    try:
        previo = json.loads(ruta.read_text(encoding="utf-8"))
        edad = time.time() - calendar.timegm(time.strptime(previo["copiado_utc"], "%Y-%m-%dT%H:%M:%SZ"))
        if previo.get("features") == eventos and edad < NHC_REFRESCO_S:
            return f"sin cambios ({len(eventos)} evento(s)); copia de hace {edad / 3600:.1f} h"
    except (OSError, ValueError, KeyError, TypeError):
        pass
    salida = {"fuente": "GDACS (Naciones Unidas y Comisión Europea), alertas automáticas", "copiado_utc": ahora_utc(),
              "type": "FeatureCollection", "features": eventos}
    ruta.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return f"{len(eventos)} evento(s) en la región → {ruta.name}"


TAREAS = {"nhc": nhc, "tle": tle, "visibles": visibles, "focos": focos, "gdacs": gdacs}


def main() -> int:
    SALIDA.mkdir(exist_ok=True)
    pedidas = sys.argv[1:] or list(TAREAS)
    if any(p not in TAREAS for p in pedidas):
        print(f"Tareas válidas: {', '.join(TAREAS)}")
        return 2
    fallos = 0
    for nombre in pedidas:
        try:
            print(f"{nombre}: {TAREAS[nombre]()}")
        except urllib.error.HTTPError as e:
            print(f"{nombre}: el servidor respondió {e.code}. Se conserva la copia anterior.")
            fallos += 1
        except urllib.error.URLError as e:
            print(f"{nombre}: no se pudo conectar ({e.reason}). Se conserva la copia anterior.")
            fallos += 1
        except (TimeoutError, OSError):
            print(f"{nombre}: el servidor tardó demasiado. Se conserva la copia anterior.")
            fallos += 1
        except (DatoInvalido, json.JSONDecodeError, UnicodeDecodeError) as e:
            print(f"{nombre}: respuesta inesperada ({e}). Se conserva la copia anterior.")
            fallos += 1
    return 1 if fallos else 0


if __name__ == "__main__":
    sys.exit(main())
