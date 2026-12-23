"""
Centroamérica desde el espacio: copia de datos que el navegador no puede leer directo
===================================================================================

Guarda en `data/` lo que plataforma.html prefiere leer del propio sitio:

  nhc  → data/nhc_current.json  Ciclones activos del NHC (su servidor no permite CORS).
  tle  → data/iss_tle.txt       Elementos orbitales de la Estación Espacial (CelesTrak).
  visibles → data/visual_tle.txt  Satélites más brillantes (grupo "visual" de CelesTrak).
  focos → data/focos.json       Focos de calor de las últimas 48 h (NASA FIRMS, VIIRS), uno por punto.
  volcanes → data/volcanes_semana.json  Reporte semanal de actividad volcánica (Smithsonian/USGS) en la región;
                                su RSS no permite lectura desde el navegador.
  historial → data/historial.json  Una fila por día con el resumen de riesgos (sale de las demás copias
                                y del USGS); se reemplaza la del mismo día y se guardan HISTORIAL_DIAS días.
  coral → data/coral.json y data/coral_<sur>.png  Estrés térmico en corales (NOAA Coral Reef Watch vía PacIOOS):
                                el certificado de ese servidor no lo aceptan todos los navegadores.
  gdacs → data/gdacs.json       Alertas de GDACS que tocan la región (su protección antibots corta
                                algunas lecturas desde el navegador).

Lo ejecuta la tarea de GitHub Actions (.github/workflows/actualizar-datos.yml), pero
también funciona a mano, sin claves ni dependencias:
  python actualizar_datos.py          # ambas
  python actualizar_datos.py nhc      # solo una (nhc, tle, visibles, focos, gdacs, volcanes, historial o coral)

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


VOLCANES_RSS = "https://volcano.si.edu/news/WeeklyVolcanoRSS.xml"
VOLCANES_ZONA = (-95.0, 8.0, -77.0, 20.0)   # oeste, sur, este, norte: Centroamérica y el sur de México


def volcanes() -> str:
    """Volcanes de la región en el reporte semanal del Smithsonian y el USGS (en inglés): nombre, país,
    periodo, si es actividad nueva o continua, texto sin HTML y punto. Sale vacío si esa semana no hubo."""
    import html as html_
    import re
    import xml.etree.ElementTree as ET
    # Se pasan los bytes tal cual: el RSS declara su propia codificación (no siempre UTF-8).
    # Un nodo de Cloudflare cerca de GitHub sirvió durante semanas una copia vieja del RSS: se pide con un
    # parámetro que cambia cada hora y sin caché, para que siempre llegue la versión del servidor.
    import time
    sin_cache = f"{VOLCANES_RSS}?v={int(time.time() // 3600)}"
    cab = {**AGENTE, "Cache-Control": "no-cache", "Pragma": "no-cache"}
    with urllib.request.urlopen(urllib.request.Request(sin_cache, headers=cab), timeout=60) as r:
        raiz = ET.fromstring(r.read())
    canal = raiz.find("channel")
    if canal is None:
        raise DatoInvalido("el RSS del Smithsonian no trae <channel>")
    oeste, sur, este, norte = VOLCANES_ZONA
    reportes = []
    for item in canal.findall("item"):
        punto = (item.findtext("{http://www.georss.org/georss}point") or "").split()
        titulo = item.findtext("title") or ""
        m = re.match(r"(.+?) \((.+?)\) - Report for (.+?) - (.+)$", titulo)
        if len(punto) != 2 or not m:
            continue
        lat, lon = float(punto[0]), float(punto[1])
        if not (sur <= lat <= norte and oeste <= lon <= este):
            continue
        texto = re.sub(r"\s+", " ", html_.unescape(re.sub(r"<[^>]+>", " ", item.findtext("description") or ""))).strip()
        guid = item.findtext("guid") or ""
        vn = re.search(r"vn_(\d+)", guid)
        reportes.append({"id": int(vn.group(1)) if vn else None, "nombre": m.group(1), "pais": m.group(2), "periodo": m.group(3),
                         "nueva": "New" in m.group(4), "texto": texto, "lat": lat, "lon": lon})
    publicado = canal.findtext("pubDate") or ""
    ruta = SALIDA / "volcanes_semana.json"
    try:
        previo = json.loads(ruta.read_text(encoding="utf-8"))
        if previo.get("publicado") == publicado and previo.get("reportes") == reportes:
            return f"sin cambios (reporte del {publicado}, {len(reportes)} volcán(es) en la región)"
        # Nunca se retrocede: si llega un reporte más viejo que el guardado (otra copia en caché), se conserva el guardado
        from email.utils import parsedate_to_datetime
        if previo.get("publicado") and publicado and parsedate_to_datetime(publicado) < parsedate_to_datetime(previo["publicado"]):
            return f"llegó un reporte más viejo ({publicado}) que el guardado ({previo['publicado']}); se conserva el guardado"
    except (OSError, ValueError, KeyError, TypeError):
        pass
    salida = {"fuente": "Smithsonian Institution y USGS, Weekly Volcanic Activity Report (texto en inglés)", "copiado_utc": ahora_utc(),
              "publicado": publicado, "reportes": reportes}
    ruta.write_text(json.dumps(salida, ensure_ascii=False, indent=1), encoding="utf-8")
    return f"{len(reportes)} volcán(es) en la región (reporte del {publicado}) → {ruta.name}"


CORAL_ERDDAP = "https://pae-paha.pacioos.hawaii.edu/erddap/griddap/dhw_5km"
CORAL_OESTE, CORAL_ESTE = -92, -82
CORAL_BANDAS = [(12, 14), (14, 16), (16, 18)]   # franjas de 2°: el error al estirarlas en Mercator queda bajo 0,3 km
CORAL_PUNTO = (16.3, -86.5)                      # arrecife cerca de Roatán
CORAL_NIVELES = ["sin estrés", "vigilancia", "aviso", "alerta 1", "alerta 2"]


def coral() -> str:
    """Las tres franjas del nivel de alerta (máximo de 7 días) como PNG transparentes y el valor cerca de Roatán."""
    import urllib.parse as up
    valor = f"CRW_BAA_7D_MAX[(last)][({CORAL_PUNTO[0]})][({CORAL_PUNTO[1]})]"
    fila = json.loads(bajar(f"{CORAL_ERDDAP}.json?{up.quote(valor)}"))["table"]["rows"][0]
    imagenes = {}
    for sur, norte in CORAL_BANDAS:
        q = up.quote(f"CRW_BAA_7D_MAX[(last)][({norte}):({sur})][({CORAL_OESTE}):({CORAL_ESTE})]") + "&.colorBar=Rainbow%7CD%7CLinear%7C-0.5%7C4.5%7C5"
        req = urllib.request.Request(f"{CORAL_ERDDAP}.transparentPng?{q}", headers=AGENTE)
        with urllib.request.urlopen(req, timeout=60) as r:
            png = r.read()
        if not png.startswith(b"\x89PNG"):
            raise DatoInvalido("Coral Reef Watch no devolvió una imagen PNG")
        imagenes[sur] = png
    for sur, png in imagenes.items():
        (SALIDA / f"coral_{sur}.png").write_bytes(png)
    nivel = fila[3]
    salida = {"fuente": "NOAA Coral Reef Watch 5 km (BAA, máximo de 7 días) vía ERDDAP de PacIOOS", "copiado_utc": ahora_utc(),
              "fecha": str(fila[0])[:10], "oeste": CORAL_OESTE, "este": CORAL_ESTE, "bandas": CORAL_BANDAS,
              "roatan": CORAL_NIVELES[int(nivel)] if nivel is not None and 0 <= int(nivel) < len(CORAL_NIVELES) else None}
    (SALIDA / "coral.json").write_text(json.dumps(salida, ensure_ascii=False), encoding="utf-8")
    return f"dato del {salida['fecha']}, cerca de Roatán: {salida['roatan']} → coral.json y {len(imagenes)} franjas"


HISTORIAL_DIAS = 400
LLUVIA_FUERTE_MM = 50      # el mismo nivel de referencia que «Riesgos de hoy» en la plataforma
CICLON_CERCA_KM = 1500
CENTRO_REGION = (14.65, -87.0)
USGS_SEMANA = ("https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=2.5"
               "&minlatitude=11.5&maxlatitude=17.8&minlongitude=-91.5&maxlongitude=-82.5&starttime={}")


def _leer(nombre: str, carpeta: pathlib.Path | None = None):
    try:
        return json.loads(((carpeta or SALIDA) / nombre).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _km(a, b) -> float:
    import math
    r = math.pi / 180
    h = math.sin((b[0] - a[0]) * r / 2) ** 2 + math.cos(a[0] * r) * math.cos(b[0] * r) * math.sin((b[1] - a[1]) * r / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def historial(ahora: float | None = None, origen: pathlib.Path | None = None) -> str:
    """Resumen del día con las copias de data/ (y el USGS). Un dato que falte queda en null: la página dibuja
    el hueco en vez de inventar un valor. `ahora` y `origen` permiten rehacer un día pasado con las copias que
    había ese día en el historial de git."""
    import math
    t = ahora or time.time()
    leer = (lambda n: _leer(n, origen)) if origen else _leer
    hoy = time.strftime("%Y-%m-%d", time.gmtime(t - 6 * 3600))   # fecha de Honduras (UTC-6)
    fila = {"fecha": hoy}
    focos = leer("focos.json")
    fila["focos_48h"] = len(focos["focos"]) if isinstance(focos, dict) and isinstance(focos.get("focos"), list) else None
    lluvia, geo, mun = leer("lluvia_municipios.json"), _leer("municipios.geojson"), _leer("municipios.json")
    fila.update(lluvia_max_mm=None, lluvia_max_municipio=None, municipios_50mm=None, personas_50mm=None)
    if isinstance(lluvia, dict) and hoy in (lluvia.get("fechas") or []) and isinstance(geo, dict):
        k, nombres = lluvia["fechas"].index(hoy), {f["id"]: f["properties"]["n"] for f in geo["features"]}
        valores = {i: v[k][0] for i, v in lluvia["municipios"].items() if v and v[k] and v[k][0] is not None}
        if valores:
            top = max(valores, key=valores.get)
            fuertes = [i for i, mm in valores.items() if mm >= LLUVIA_FUERTE_MM]
            pob = (mun or {}).get("municipios", {})
            fila.update(lluvia_max_mm=round(valores[top], 1), lluvia_max_municipio=nombres.get(top), municipios_50mm=len(fuertes),
                        personas_50mm=sum((pob.get(i) or {}).get("pob") or 0 for i in fuertes))
    viento = leer("viento.json")
    fila["viento_max_kmh"] = round(max(math.hypot(u, v) for u, v in zip(viento["u"], viento["v"])) * 3.6) if isinstance(viento, dict) and viento.get("u") else None
    olas = leer("olas.json")
    alturas = [h for h in (olas or {}).get("altura", []) if h is not None]
    fila["ola_max_m"] = round(max(alturas), 1) if alturas else None
    try:
        semana = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(t - 7 * 86400))
        hasta = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(t))
        sismos = json.loads(bajar(USGS_SEMANA.format(semana) + f"&endtime={hasta}"))["features"]
        fila["sismos_7d"] = len(sismos)
        fila["sismo_max"] = max((q["properties"]["mag"] for q in sismos if q["properties"]["mag"] is not None), default=None)
    except (urllib.error.URLError, TimeoutError, OSError, ValueError, KeyError):
        fila["sismos_7d"] = fila["sismo_max"] = None
    gd = leer("gdacs.json")
    fila["gdacs_naranja_roja"] = sum(e["properties"].get("alertlevel") in ("Orange", "Red") for e in gd["features"]) if isinstance(gd, dict) and isinstance(gd.get("features"), list) else None
    nhc_ = leer("nhc_current.json")
    fila["ciclones_cerca"] = sum(1 for t in nhc_["activeStorms"] if t.get("latitudeNumeric") is not None
                                 and _km(CENTRO_REGION, (t["latitudeNumeric"], t["longitudeNumeric"])) < CICLON_CERCA_KM) if isinstance(nhc_, dict) and isinstance(nhc_.get("activeStorms"), list) else None
    if all(v is None for k, v in fila.items() if k != "fecha"):
        raise DatoInvalido("no hubo ningún dato para el resumen del día")
    ruta = SALIDA / "historial.json"
    previo = _leer("historial.json") or {}
    dias = [d for d in previo.get("dias", []) if d.get("fecha") != hoy] + [fila]
    dias = sorted(dias, key=lambda d: d["fecha"])[-HISTORIAL_DIAS:]
    salida = {"fuente": "Resumen diario de las copias del sitio (FIRMS, Open-Meteo, GDACS, NHC) y del USGS",
              "copiado_utc": ahora_utc(), "nivel_lluvia_mm": LLUVIA_FUERTE_MM, "dias": dias}
    ruta.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return f"{hoy}: {len(dias)} día(s) en el historial → {ruta.name}"


TAREAS = {"nhc": nhc, "tle": tle, "visibles": visibles, "focos": focos, "gdacs": gdacs, "volcanes": volcanes, "historial": historial, "coral": coral}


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
