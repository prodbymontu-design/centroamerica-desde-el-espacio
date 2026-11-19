#!/usr/bin/env python3
"""Datos de la Vista Ciudad, una ciudad a la vez, a partir de ciudades.json.

Uso:
    python3 exportar_ciudades.py                 # todas las ciudades
    python3 exportar_ciudades.py tegucigalpa     # una sola
    python3 exportar_ciudades.py --cache ...     # reutiliza las descargas guardadas en .cache_ciudades/

Salida (nombres planos para que build.mjs las publique sin cambios):
    data/ciudades.json                          índice: ciudades, capas, fuentes y fechas
    data/ciudad-<id>-colonias.geojson           límites de colonias y barrios (solo los que existen en OSM)
    data/ciudad-<id>-sin-limite.geojson         colonias con nombre en OSM pero sin límite dibujado
    data/ciudad-<id>-rios.geojson               ríos, quebradas y canales
    data/ciudad-<id>-vias.geojson               vías principales y puentes
    data/ciudad-<id>-servicios.geojson          salud, escuelas, bomberos, policía y albergues registrados en OSM
    data/ciudad-<id>-resumen.json               conteos por capa

Fuente: © colaboradores de OpenStreetMap, vía Overpass API. Los archivos derivados quedan bajo la
licencia ODbL 1.0 (https://opendatacommons.org/licenses/odbl/), con la misma atribución.
Reglas: nunca se inventan límites ni puntos; lo que falta en OSM se informa como faltante.
"""
import json, math, pathlib, sys, time, unicodedata, urllib.parse, urllib.request
from datetime import datetime, timezone

RAIZ = pathlib.Path(__file__).resolve().parent
DATA = RAIZ / "data"
CACHE = RAIZ / ".cache_ciudades"
SERVIDORES = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
UA = "centroamerica-desde-el-espacio/1.0 (datos abiertos para Honduras y El Salvador)"
FUENTE = "© colaboradores de OpenStreetMap, vía Overpass API"
LICENCIA = "ODbL 1.0 (opendatacommons.org/licenses/odbl): los archivos derivados conservan esta licencia y atribución"

CAPAS = {
    "colonias": ('way[place~"^(neighbourhood|suburb|quarter)$"];relation[place~"^(neighbourhood|suburb|quarter)$"];'
                 'relation[boundary=administrative][admin_level~"^(9|10)$"];', "geom"),
    "nombres": ('node[place~"^(neighbourhood|suburb|quarter)$"];', "body"),
    "rios": ('way[waterway~"^(river|stream|canal)$"];', "geom"),
    "vias": ('way[highway~"^(motorway|trunk|primary|secondary)$"];way[bridge=yes][highway];', "geom"),
    "servicios": ('nwr[amenity~"^(hospital|clinic|doctors|school|college|university|fire_station|police)$"];'
                  'nwr[healthcare~"^(hospital|clinic|centre)$"];nwr[amenity=shelter][shelter_type!~"^(public_transport|picnic_shelter)$"];'
                  'nwr[emergency=assembly_point];nwr[social_facility=shelter];', "center"),
}

# ---------------------------------------------------------------- descarga
def overpass(consulta, intentos=6):
    ultimo = None
    for i in range(intentos):
        url = SERVIDORES[i % len(SERVIDORES)]
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": consulta}).encode(), headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=200) as r:
                return json.load(r)
        except Exception as e:   # 429, 502, 504, tiempo agotado: esperar y probar el otro servidor
            ultimo = e
            espera = min(120, 10 * 2 ** i)
            print(f"   Overpass falló en {url.split('/')[2]} ({e}); reintento en {espera} s", file=sys.stderr)
            time.sleep(espera)
    raise RuntimeError(f"Overpass no respondió después de {intentos} intentos: {ultimo}")

def descargar(c, capa, usar_cache):
    destino = CACHE / c["id"] / f"{capa}.json"
    if usar_cache and destino.exists():
        return json.loads(destino.read_text())
    s, w, n, e = c["recuadro"]
    sel, salida = CAPAS[capa]
    bloques = "".join(f"{x}({s},{w},{n},{e});" for x in sel.split(";") if x.strip())
    d = overpass(f"[out:json][timeout:180];({bloques});out {salida};")
    destino.parent.mkdir(parents=True, exist_ok=True)
    destino.write_text(json.dumps(d))
    time.sleep(3)   # respeto a la política de uso de Overpass
    return d

# ---------------------------------------------------------------- geometría
def metros(lat0):
    return 111320.0 * math.cos(math.radians(lat0)), 110540.0

def simplificar(puntos, tolerancia_m, lat0):
    """Douglas–Peucker en metros; puntos = [[lon, lat], ...]. Los anillos cerrados se parten en el punto
    más lejano del inicio (si no, el primer y el último punto coinciden y se borraría todo el contorno)."""
    if len(puntos) < 3:
        return puntos
    if puntos[0] == puntos[-1] and len(puntos) >= 4:
        kx, ky = metros(lat0)
        lejos = max(range(1, len(puntos) - 1), key=lambda i: (puntos[i][0] - puntos[0][0]) ** 2 * kx * kx + (puntos[i][1] - puntos[0][1]) ** 2 * ky * ky)
        mitad_a = simplificar(puntos[:lejos + 1], tolerancia_m, lat0)
        mitad_b = simplificar(puntos[lejos:], tolerancia_m, lat0)
        anillo = mitad_a + mitad_b[1:]
        return anillo if len(anillo) >= 4 else puntos
    kx, ky = metros(lat0)
    P = [(x * kx, y * ky) for x, y in puntos]
    guardar = [False] * len(P); guardar[0] = guardar[-1] = True
    pila = [(0, len(P) - 1)]
    while pila:
        a, b = pila.pop()
        (x1, y1), (x2, y2) = P[a], P[b]
        dx, dy = x2 - x1, y2 - y1; L = math.hypot(dx, dy) or 1e-9
        mejor, idx = -1, -1
        for i in range(a + 1, b):
            d = abs(dy * P[i][0] - dx * P[i][1] + x2 * y1 - y2 * x1) / L
            if d > mejor: mejor, idx = d, i
        if mejor > tolerancia_m:
            guardar[idx] = True; pila += [(a, idx), (idx, b)]
    return [p for p, g in zip(puntos, guardar) if g]

def redondear(c):
    return [round(c[0], 5), round(c[1], 5)]   # ~1 m

def unir_anillos(segmentos):
    """Une trozos de borde (listas de [lon, lat]) en anillos cerrados; descarta lo que no cierra."""
    seg = [s[:] for s in segmentos if len(s) >= 2]
    anillos = []
    while seg:
        anillo = seg.pop(0)
        cambio = True
        while anillo[0] != anillo[-1] and cambio:
            cambio = False
            for i, s in enumerate(seg):
                if s[0] == anillo[-1]: anillo += s[1:]
                elif s[-1] == anillo[-1]: anillo += s[-2::-1]
                elif s[-1] == anillo[0]: anillo = s[:-1] + anillo
                elif s[0] == anillo[0]: anillo = s[:0:-1] + anillo
                else: continue
                seg.pop(i); cambio = True; break
        if anillo[0] == anillo[-1] and len(anillo) >= 4:
            anillos.append(anillo)
    return anillos

def area(anillo, lat0):
    kx, ky = metros(lat0)
    return abs(sum((a[0] * kx) * (b[1] * ky) - (b[0] * kx) * (a[1] * ky) for a, b in zip(anillo, anillo[1:]))) / 2

def centroide(anillo):
    n = len(anillo) - 1 or 1
    return [sum(p[0] for p in anillo[:-1]) / n, sum(p[1] for p in anillo[:-1]) / n]

def dentro(p, anillo):
    x, y, c = p[0], p[1], False
    for (x1, y1), (x2, y2) in zip(anillo, anillo[1:]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c

def norm(s):
    s = unicodedata.normalize("NFD", s or "").encode("ascii", "ignore").decode().lower()
    for p in ("colonia ", "col. ", "barrio ", "residencial ", "res. ", "aldea "):
        if s.startswith(p): s = s[len(p):]
    return " ".join(s.split())

# ---------------------------------------------------------------- capas
def capa_colonias(c, d, nombres_d):
    lat0 = c["centro"][0]; feats = []
    for el in d.get("elements", []):
        t = el.get("tags", {}); nombre = t.get("name")
        if not nombre: continue
        if el["type"] == "way" and el.get("geometry"):
            anillos = unir_anillos([[[g["lon"], g["lat"]] for g in el["geometry"]]])
        elif el["type"] == "relation":
            anillos = unir_anillos([[[g["lon"], g["lat"]] for g in m.get("geometry", [])] for m in el.get("members", []) if m.get("role") in ("outer", "") and m.get("type") == "way"])
        else: continue
        if not anillos: continue
        anillo = max(anillos, key=lambda r: area(r, lat0))
        a = area(anillo, lat0)
        if a < 2000 or a > 60e6: continue   # menos de 0,2 ha o más de 60 km²: no es una colonia
        tipo = "admin" if t.get("boundary") == "administrative" else t.get("place", "")
        feats.append({"nombre": nombre, "tipo": tipo, "osm": f"{el['type']}/{el['id']}", "anillo": anillo, "area": a})
    # Quitar duplicados: mismo nombre con el centro a menos de 400 m (se queda el límite de «place», si no el más chico)
    feats.sort(key=lambda f: (f["tipo"] == "admin", f["area"]))
    kx, ky = metros(lat0); unicas = []
    for f in feats:
        cf = centroide(f["anillo"])
        if any(norm(u["nombre"]) == norm(f["nombre"]) and math.hypot((cf[0] - u["c"][0]) * kx, (cf[1] - u["c"][1]) * ky) < 400 for u in unicas): continue
        f["c"] = cf; unicas.append(f)
    salida = [{"type": "Feature", "properties": {"nombre": f["nombre"], "tipo": f["tipo"], "osm": f["osm"], "area_ha": round(f["area"] / 1e4, 1)},
               "geometry": {"type": "Polygon", "coordinates": [[redondear(p) for p in simplificar(f["anillo"], 8, lat0)]]}} for f in unicas]
    # Colonias con nombre (punto) que no caen dentro de ningún límite: se reportan como faltantes, sin dibujar nada
    sin = []
    for el in nombres_d.get("elements", []):
        nombre = el.get("tags", {}).get("name")
        if not nombre: continue
        p = [el["lon"], el["lat"]]
        if any(norm(u["nombre"]) == norm(nombre) for u in unicas) or any(dentro(p, u["anillo"]) and norm(u["nombre"]) == norm(nombre) for u in unicas): continue
        sin.append({"type": "Feature", "properties": {"nombre": nombre, "limite": "no existe en OSM"}, "geometry": {"type": "Point", "coordinates": redondear(p)}})
    return salida, sin

def capa_lineas(c, d, clasificar, tolerancia):
    lat0 = c["centro"][0]; feats = []
    for el in d.get("elements", []):
        if el["type"] != "way" or not el.get("geometry"): continue
        props = clasificar(el.get("tags", {}))
        if not props: continue
        linea = simplificar([[g["lon"], g["lat"]] for g in el["geometry"]], tolerancia, lat0)
        feats.append({"type": "Feature", "properties": props, "geometry": {"type": "LineString", "coordinates": [redondear(p) for p in linea]}})
    return feats

def clas_rio(t):
    w = t.get("waterway")
    return {"nombre": t.get("name", ""), "tipo": {"river": "río", "stream": "quebrada", "canal": "canal"}.get(w, w)}

def clas_via(t):
    if t.get("bridge") == "yes":
        return {"nombre": t.get("name", ""), "tipo": "puente"}
    return {"nombre": t.get("name") or t.get("ref", ""), "tipo": {"motorway": "autopista", "trunk": "troncal", "primary": "principal", "secondary": "secundaria"}.get(t.get("highway"), "vía")}

def tipo_servicio(t):
    a, h = t.get("amenity"), t.get("healthcare")
    if a == "hospital" or h == "hospital": return "hospital"
    if a in ("clinic", "doctors") or h in ("clinic", "centre"): return "salud"
    if a in ("school", "college", "university"): return "escuela"
    if a == "fire_station": return "bomberos"
    if a == "police": return "policia"
    if a == "shelter" or t.get("emergency") == "assembly_point" or t.get("social_facility") == "shelter": return "albergue"
    return None

def capa_servicios(d):
    feats, vistos = [], set()
    for el in d.get("elements", []):
        t = el.get("tags", {}); tipo = tipo_servicio(t)
        if not tipo: continue
        lat, lon = (el.get("lat"), el.get("lon")) if el["type"] == "node" else (el.get("center", {}).get("lat"), el.get("center", {}).get("lon"))
        if lat is None: continue
        k = (tipo, norm(t.get("name", "")), round(lat, 3), round(lon, 3))
        if k in vistos: continue
        vistos.add(k)
        feats.append({"type": "Feature", "properties": {"tipo": tipo, "nombre": t.get("name", ""), "osm": f"{el['type']}/{el['id']}"}, "geometry": {"type": "Point", "coordinates": redondear([lon, lat])}})
    return feats

# ---------------------------------------------------------------- principal
def escribir(nombre, feats, base, extra=None):
    doc = {"type": "FeatureCollection", "fuente": FUENTE, "licencia": LICENCIA, "generado": base["generado"], "osm_base": base.get("osm_base", ""), **(extra or {}), "features": feats}
    ruta = DATA / nombre; ruta.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
    return ruta.stat().st_size

def exportar(c, usar_cache):
    print(f"== {c['nombre']}")
    crudo = {k: descargar(c, k, usar_cache) for k in CAPAS}
    base = {"generado": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "osm_base": crudo["colonias"].get("osm3s", {}).get("timestamp_osm_base", "")}
    colonias, sin = capa_colonias(c, crudo["colonias"], crudo["nombres"])
    rios = capa_lineas(c, crudo["rios"], clas_rio, 15)
    vias = capa_lineas(c, crudo["vias"], clas_via, 12)
    serv = capa_servicios(crudo["servicios"])
    p = c["id"]; tam = {}
    tam["colonias"] = escribir(f"ciudad-{p}-colonias.geojson", colonias, base)
    tam["sin-limite"] = escribir(f"ciudad-{p}-sin-limite.geojson", sin, base, {"nota": "Colonias con nombre en OSM pero sin límite dibujado. No se inventa ningún límite."})
    tam["rios"] = escribir(f"ciudad-{p}-rios.geojson", rios, base)
    tam["vias"] = escribir(f"ciudad-{p}-vias.geojson", vias, base)
    tam["servicios"] = escribir(f"ciudad-{p}-servicios.geojson", serv, base, {"nota": "Lo que está registrado en OSM; puede estar incompleto."})
    cuenta = lambda t: sum(1 for f in serv if f["properties"]["tipo"] == t)
    resumen = {"id": p, "nombre": c["nombre"], "generado": base["generado"], "fuente": FUENTE, "licencia": LICENCIA,
               "conteos": {"colonias_con_limite": len(colonias), "colonias_sin_limite": len(sin), "rios_tramos": len(rios),
                           "vias_tramos": sum(1 for f in vias if f["properties"]["tipo"] != "puente"), "puentes": sum(1 for f in vias if f["properties"]["tipo"] == "puente"),
                           "hospitales": cuenta("hospital"), "salud": cuenta("salud"), "escuelas": cuenta("escuela"), "bomberos": cuenta("bomberos"),
                           "policia": cuenta("policia"), "albergues_osm": cuenta("albergue")},
               "bytes": tam}
    (DATA / f"ciudad-{p}-resumen.json").write_text(json.dumps(resumen, ensure_ascii=False, indent=1))
    for k, v in resumen["conteos"].items(): print(f"   {k}: {v}")
    print(f"   tamaño total: {sum(tam.values()) / 1024:.0f} KB")
    return resumen

def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    usar_cache = "--cache" in sys.argv
    conf = json.loads((RAIZ / "ciudades.json").read_text())
    elegidas = [c for c in conf["ciudades"] if not args or c["id"] in args]
    if not elegidas: sys.exit(f"No encontré {args} en ciudades.json")
    indice_ruta = DATA / "ciudades.json"
    indice = json.loads(indice_ruta.read_text()) if indice_ruta.exists() else {"ciudades": {}}
    # El id del municipio de cada ciudad (para la lluvia por municipio y los focos), buscado por nombre en el mapa de municipios
    ids = {}
    geo = DATA / "municipios.geojson"
    if geo.exists():
        for f in json.loads(geo.read_text()).get("features", []):
            p = f.get("properties", {}); ids[(norm(p.get("n", "")), p.get("p", ""))] = str(f.get("id", p.get("id", "")))
    for c in elegidas:
        r = exportar(c, usar_cache)
        c["municipio_id"] = ids.get((norm(c["municipio"]), c["pais"]))
        if not c["municipio_id"]: print(f"   aviso: no encontré «{c['municipio']}» en data/municipios.geojson; la lluvia por municipio no se mostrará")
        indice["ciudades"][c["id"]] = {"nombre": c["nombre"], "municipio": c["municipio"], "municipio_id": c.get("municipio_id"), "pais": c["pais"], "recuadro": c["recuadro"], "centro": c["centro"],
                                       "zoom": c.get("zoom", 13), "agua_satelite": c.get("agua_satelite"),
                                       "capas": {k: {"archivo": f"data/ciudad-{c['id']}-{k}.geojson", "fuente": FUENTE, "actualizado": r["generado"]} for k in ("colonias", "sin-limite", "rios", "vias", "servicios")},
                                       "conteos": r["conteos"]}
    indice["generado"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    indice_ruta.write_text(json.dumps(indice, ensure_ascii=False, indent=1))
    print(f"Índice: {indice_ruta}")

if __name__ == "__main__":
    main()
