"""
Centroamérica desde el espacio: datos por municipio (Earth Engine)
=================================================================

Genera tres archivos para valle-sula.html y municipios.html:

  data/municipios.geojson  Límites municipales simplificados de HN y SV (geoBoundaries).
  data/municipios.json     Por municipio: población 2025, luz 2014 y 2025, escuelas y
                           lugares de salud de OpenStreetMap (de data/osm_*.json).
  data/eta_iota.json       Honduras: luz diaria del 1 sep 2020 al 31 ene 2021 por
                           municipio (Black Marble VNP46A2, zonas iluminadas, solo noches
                           despejadas), días que el satélite estuvo ciego tras Eta y luz de
                           las noches despejadas de noviembre frente a su rango normal.

Uso (mismo entorno que exportar_viirs.py):
  python exportar_municipios.py --project TU-PROYECTO-GEE
  python exportar_municipios.py --project TU-PROYECTO-GEE --solo eta   # solo Eta e Iota

Fuentes: geoBoundaries 6.0 (HN: CC BY 4.0; SV: dominio público; SV usa la división
anterior a la reforma municipal de 2024), WorldPop R2025A (CC BY 4.0), NOAA VIIRS
VCMSLCFG y NASA Black Marble VNP46A2 (dominio público).
"""

import argparse
import datetime as dt
import json
import pathlib
import statistics
import time

import ee

from nombres_municipios import nombre

SALIDA = pathlib.Path(__file__).parent / "data"
MUNICIPIOS = "WM/geoLab/geoBoundaries/600/ADM2"
PAISES = {"HND": "HN", "SLV": "SV"}
POBLACION = "WorldPop/GP/100m/R2025A/v1/pop"
VIIRS_ANUAL = "NOAA/VIIRS/DNB/MONTHLY_V1/VCMSLCFG"
BLACK_MARBLE = "NASA/VIIRS/002/VNP46A2"

PLAZO_MS = 180_000           # plazo por consulta a Earth Engine
SIMPLIFICAR_M = 300          # tolerancia de simplificación de los límites
DECIMALES = 3                # ~100 m: suficiente para dibujar municipios
ESCALA_LUZ_M = 463.83
ESCALA_POB_M = 100

ETA_INICIO, ETA_FIN = "2020-09-01", "2021-02-01"
LINEA_BASE = ("2020-09-01", "2020-11-01")  # septiembre y octubre de 2020, antes de Eta
ANIO_ZONAS_LUZ = 2019                        # zonas iluminadas antes de Eta
UMBRAL_ZONA_LUZ = 1.0                        # nW/cm²/sr: píxel "iluminado" en la mediana anual
IMPACTO = "2020-11-04"                       # Eta llega a Honduras
FIN_NOVIEMBRE = "2020-12-01"
MIN_NOCHES_BASE = 5                          # noches despejadas mínimas antes de Eta
MIN_NOCHES_NOV = 3                           # noches despejadas mínimas en noviembre para comparar
MIN_VALIDO = 0.3                             # fracción mínima de zonas iluminadas sin nube por día
MIN_LUZ_BASE = 1.0                           # nW/cm²/sr: por debajo, la señal es ruido


def municipios():
    return (ee.FeatureCollection(MUNICIPIOS)
            .filter(ee.Filter.inList("shapeGroup", list(PAISES)))
            .map(lambda f: f.set("id", f.get("shapeID"))))


def propiedades(f):
    """geoBoundaries trae algunas islas y esteros de El Salvador sin nombre (shapeName nulo): quedan en el mapa
    como «Área sin nombre en la fuente» y marcadas, para que no salgan en rankings ni búsquedas como si fueran municipios."""
    n, p = f["properties"].get("n"), PAISES[f["properties"]["p"]]
    if n is None or str(n).strip().lower() in ("", "null", "none"):
        return {"n": "Área sin nombre en la fuente", "p": p, "sin_nombre": True}
    if n == "Lago de Yojoa" and p == "HN":   # es un lago, no un municipio: queda en el mapa, fuera de rankings
        return {"n": nombre(n, p), "p": p, "no_municipio": True}
    return {"n": nombre(n, p), "p": p}


def exportar_limites(fc):
    print("Límites municipales…")
    feats = fc.map(lambda f: ee.Feature(f.geometry().simplify(SIMPLIFICAR_M), {
        "id": f.get("id"), "n": f.get("shapeName"), "p": f.get("shapeGroup")})).getInfo()["features"]

    def redondear(c):
        return [redondear(x) for x in c] if isinstance(c[0], list) else [round(c[0], DECIMALES), round(c[1], DECIMALES)]

    def solo_poligonos(g):
        """La simplificación puede dejar GeometryCollection (islas, líneas sueltas): se queda con los polígonos."""
        if g["type"] == "Polygon":
            return [g["coordinates"]]
        if g["type"] == "MultiPolygon":
            return g["coordinates"]
        if g["type"] == "GeometryCollection":
            return [p for sub in g["geometries"] for p in solo_poligonos(sub)]
        return []

    salida = {"type": "FeatureCollection",
              "fuente": "geoBoundaries 6.0 ADM2 (HN: CC BY 4.0; SV: dominio público, división anterior a 2024)",
              "features": [{"type": "Feature", "id": f["properties"]["id"],
                            "properties": propiedades(f),
                            "geometry": {"type": "MultiPolygon", "coordinates": redondear(pols)}}
                           for f in feats if f.get("geometry")
                           for pols in [solo_poligonos(f["geometry"])] if pols]}
    escribir("municipios.geojson", salida, compacto=True)
    return salida


def anual(anio):
    inicio = ee.Date.fromYMD(anio, 1, 1)
    return ee.ImageCollection(VIIRS_ANUAL).select("avg_rad").filterDate(inicio, inicio.advance(1, "year")).median().max(0)


def exportar_indicadores(fc, limites):
    print("Población y luz por municipio…")
    pob = (ee.ImageCollection(POBLACION).filter(ee.Filter.eq("year", 2025))
           .filter(ee.Filter.inList("country", list(PAISES))).mosaic().rename("pob"))
    r_pob = pob.reduceRegions(collection=fc.select(["id"]), reducer=ee.Reducer.sum(), scale=ESCALA_POB_M, tileScale=8)
    luz = anual(2014).rename("l2014").addBands(anual(2025).rename("l2025"))
    r_luz = luz.reduceRegions(collection=fc.select(["id"]), reducer=ee.Reducer.mean(), scale=ESCALA_LUZ_M, tileScale=4)
    poblacion = {f["properties"]["id"]: f["properties"].get("sum") for f in r_pob.getInfo()["features"]}
    luces = {f["properties"]["id"]: f["properties"] for f in r_luz.getInfo()["features"]}
    conteos = contar_osm(limites)

    datos = {}
    for f in limites["features"]:
        i = f["id"]
        p = poblacion.get(i)
        datos[i] = {
            "pob": round(p) if p is not None else None,
            "l2014": redondo(luces.get(i, {}).get("l2014")),
            "l2025": redondo(luces.get(i, {}).get("l2025")),
            **conteos.get(i, {"esc": 0, "sal": 0}),
        }
    escribir("municipios.json", {
        "meta": {"generado": ahora(),
                 "fuentes": {"pob": "WorldPop R2025A, 2025 (estimación por modelo, CC BY 4.0)",
                             "luz": "NOAA VIIRS VCMSLCFG, mediana anual de avg_rad (nW/cm²/sr)",
                             "esc_sal": "OpenStreetMap (ODbL), copia en data/osm_*.json; puede estar incompleto"}},
        "municipios": datos}, compacto=True)


def contar_osm(limites):
    """Cuenta escuelas y lugares de salud de las copias de OSM dentro de cada municipio."""
    puntos = {}
    for clave, archivo in (("esc", "osm_schools.json"), ("sal", "osm_health.json")):
        ruta = SALIDA / archivo
        puntos[clave] = [(e["lon"], e["lat"]) for e in json.loads(ruta.read_text())["elements"]] if ruta.exists() else []
        if not puntos[clave]:
            print(f"  Aviso: no hay {archivo}; {clave} queda en 0")
    resultado = {}
    for f in limites["features"]:
        poligonos = f["geometry"]["coordinates"] if f["geometry"]["type"] == "MultiPolygon" else [f["geometry"]["coordinates"]]
        caja = caja_de(poligonos)
        resultado[f["id"]] = {k: sum(1 for (x, y) in pts if en_caja(x, y, caja) and dentro(x, y, poligonos))
                              for k, pts in puntos.items()}
    return resultado


def exportar_eta_iota(fc):
    print("Eta e Iota: luz diaria por municipio (puede tardar unos minutos)…")
    hn = fc.filter(ee.Filter.eq("shapeGroup", "HND")).select(["id"])
    col = ee.ImageCollection(BLACK_MARBLE).filterDate(ETA_INICIO, ETA_FIN)

    # Solo zonas iluminadas antes de Eta: mide si la ciudad se apagó sin diluirla con montes oscuros.
    zonas = anual(ANIO_ZONAS_LUZ).gt(UMBRAL_ZONA_LUZ)

    def diaria(img):
        bueno = img.select("Mandatory_Quality_Flag").lte(1)  # 0-1: alta calidad, sin nube
        luz = img.select("DNB_BRDF_Corrected_NTL").updateMask(bueno.And(zonas)).rename("luz")
        valido = bueno.unmask(0).updateMask(zonas).rename("valido")  # fracción despejada de las zonas iluminadas
        return luz.addBands(valido).set("fecha", img.date().format("YYYY-MM-dd"))

    # Earth Engine entrega hasta 5000 resultados por consulta: 298 municipios × 7 días cabe.
    serie = {}
    inicio, final = dt.date.fromisoformat(ETA_INICIO), dt.date.fromisoformat(ETA_FIN)
    semanas = [(inicio + dt.timedelta(days=d), min(inicio + dt.timedelta(days=d + 7), final))
               for d in range(0, (final - inicio).days, 7)]
    for a, b in semanas:
        ini, fin = a.isoformat(), b.isoformat()
        print(f"  {ini}…", flush=True)
        consulta = (col.filterDate(ini, fin).map(diaria)
                    .map(lambda img: img.reduceRegions(collection=hn, reducer=ee.Reducer.mean(), scale=ESCALA_LUZ_M, tileScale=4)
                         .map(lambda f: f.set("fecha", img.get("fecha"))))
                    .flatten())
        res = con_reintentos(lambda: consulta.getInfo()["features"], ini)
        for f in res:
            p = f["properties"]
            luz = p.get("luz") if (p.get("valido") or 0) >= MIN_VALIDO else None
            serie.setdefault(p["id"], {})[p["fecha"]] = redondo(luz)

    fechas = sorted({d for s in serie.values() for d in s})
    salida = {}
    for i, s in serie.items():
        valores = [s.get(d) for d in fechas]
        base = [v for d, v in zip(fechas, valores) if LINEA_BASE[0] <= d < LINEA_BASE[1] and v is not None]
        b = statistics.median(base) if len(base) >= MIN_NOCHES_BASE else None
        salida[i] = {"base": redondo(b), "serie": valores, **metricas(fechas, valores, base, b)}
    escribir("eta_iota.json", {
        "meta": {"generado": ahora(), "fuente": "NASA Black Marble VNP46A2 (DNB_BRDF_Corrected_NTL), vía Google Earth Engine",
                 "nota": (f"Solo zonas iluminadas en {ANIO_ZONAS_LUZ} (más de {UMBRAL_ZONA_LUZ} nW/cm²/sr) y píxeles de alta calidad "
                          f"(Mandatory_Quality_Flag ≤ 1). Día sin dato si menos del {int(MIN_VALIDO * 100)} % de esas zonas estaba "
                          f"despejado. Base: mediana de las noches despejadas de septiembre y octubre de 2020 (mínimo "
                          f"{MIN_NOCHES_BASE}). Rango normal: percentiles 10 y 90 de esas noches. Noviembre: mediana de las noches "
                          f"despejadas del 4 al 30 (mínimo {MIN_NOCHES_NOV}). Base < {MIN_LUZ_BASE} nW/cm²/sr: sin clasificar."),
                 "fechas": fechas, "impacto": IMPACTO, "iota": "2020-11-17"},
        "municipios": salida}, compacto=True)


def con_reintentos(pedir, etiqueta, intentos=3):
    """Earth Engine a veces deja una consulta colgada: con el plazo de ee.data.setDeadline falla y se reintenta."""
    for n in range(1, intentos + 1):
        try:
            return pedir()
        except ee.EEException as e:
            if n == intentos:
                raise
            print(f"    {etiqueta}: falló ({str(e)[:80]}); reintento {n + 1} de {intentos}…", flush=True)
            time.sleep(10 * n)


def metricas(fechas, valores, noches_base, base):
    """Lo que el satélite sí puede decir: cuántos días estuvo ciego tras Eta, la luz de las
    noches despejadas de noviembre y el rango normal de este municipio antes de Eta."""
    despues = [(d, v) for d, v in zip(fechas, valores) if d >= IMPACTO and v is not None]
    ciego = (dt.date.fromisoformat(despues[0][0]) - dt.date.fromisoformat(IMPACTO)).days if despues else None
    if base is None or base < MIN_LUZ_BASE:
        return {"ciego": ciego, "primera": None, "nov_pct": None, "rango": None, "noches_nov": 0}
    pct = lambda v: round(100 * v / base)
    nov = [v for d, v in despues if d < FIN_NOVIEMBRE]
    orden = sorted(noches_base)
    p10, p90 = orden[int(.1 * (len(orden) - 1))], orden[int(.9 * (len(orden) - 1))]
    return {"ciego": ciego,
            "primera": [despues[0][0], pct(despues[0][1])] if despues else None,
            "nov_pct": pct(statistics.median(nov)) if len(nov) >= MIN_NOCHES_NOV else None,
            "rango": [pct(p10), pct(p90)], "noches_nov": len(nov)}


# ---------------------------------------------------------------- utilidades
def caja_de(poligonos):
    xs = [p[0] for pol in poligonos for anillo in pol for p in anillo]
    ys = [p[1] for pol in poligonos for anillo in pol for p in anillo]
    return min(xs), min(ys), max(xs), max(ys)


def en_caja(x, y, c):
    return c[0] <= x <= c[2] and c[1] <= y <= c[3]


def dentro(x, y, poligonos):
    """Punto en polígono (par-impar), respetando huecos."""
    for pol in poligonos:
        adentro = False
        for anillo in pol:
            for (x1, y1), (x2, y2) in zip(anillo, anillo[1:] + anillo[:1]):
                if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                    adentro = not adentro
        if adentro:
            return True
    return False


def redondo(v):
    return round(v, 3) if isinstance(v, (int, float)) else None


def ahora():
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def escribir(nombre, datos, compacto=False):
    ruta = SALIDA / nombre
    ruta.write_text(json.dumps(datos, ensure_ascii=False, separators=(",", ":") if compacto else None), encoding="utf-8")
    print(f"  → data/{nombre} ({ruta.stat().st_size // 1024} KB)")


def main():
    ap = argparse.ArgumentParser(description="Exporta datos por municipio para el sitio.")
    ap.add_argument("--project", required=True, help="ID del proyecto de Google Cloud con Earth Engine")
    ap.add_argument("--solo", choices=["limites", "eta"], help="hacer solo una parte")
    args = ap.parse_args()
    ee.Initialize(project=args.project)
    ee.data.setDeadline(PLAZO_MS)
    fc = municipios()
    if args.solo != "eta":
        limites = exportar_limites(fc)
        if args.solo != "limites":
            exportar_indicadores(fc, limites)
    if args.solo in (None, "eta"):
        exportar_eta_iota(fc)


if __name__ == "__main__":
    main()
