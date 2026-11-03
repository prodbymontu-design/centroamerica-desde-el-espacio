"""
Honduras / El Salvador de noche: exportador de datos reales de contaminación lumínica (VIIRS)
============================================================================================

Genera `data/<pais>_viirs.json`. Si lo subes a la carpeta data/ del sitio, el mapa lo
carga solo; también puedes usar el botón “Cargar datos reales (JSON)”.

Qué calcula, por año:
  - Radiancia media de cada ciudad (zona urbana aproximada con un radio).
  - Radiancia media dentro de cada área protegida (polígonos reales de WDPA).
  - Radiancia en sitios candidatos para observación astronómica.

Requisitos:
  pip install earthengine-api
  earthengine authenticate          # una sola vez, con tu cuenta de Google
  Un proyecto de Google Cloud con Earth Engine habilitado (gratis para uso
  académico/no comercial: regístralo en https://earthengine.google.com).

Uso:
  python exportar_viirs.py --project TU-PROYECTO-GEE --pais honduras
  python exportar_viirs.py --project TU-PROYECTO-GEE --pais el_salvador --inicio 2014 --fin 2025

IMPORTANTE: antes de presentar, confirma en el catálogo de Earth Engine
(https://developers.google.com/earth-engine/datasets) que los IDs de colección
de abajo siguen vigentes y hasta qué fecha llegan. NOAA publica versiones
nuevas y a veces cambia los nombres.
"""

import argparse
import datetime as dt
import json
import math

import ee

# ---------------------------------------------------------------- Fuentes
VIIRS_MENSUAL = "NOAA/VIIRS/DNB/MONTHLY_V1/VCMSLCFG"  # banda avg_rad, corregida por luz difusa
BANDA = "avg_rad"
PAISES = "USDOS/LSIB_SIMPLE/2017"
WDPA = "WCMC/WDPA/current/polygons"
ESCALA_M = 463.83  # resolución nativa de VIIRS DNB (15 segundos de arco)

# ---------------------------------------------------------------- Países
# Ciudades: (id, nombre, lat, lon, radio urbano aproximado en km).
# Sitios: (id, nombre, lat, lon, nota). Coordenadas aproximadas: verifícalas
# con GPS o Google Maps antes de presentar.
PAISES_CONFIG = {
    "honduras": {
        "lsib": "Honduras", "iso3": "HND", "area_minima_km2": 50,
        "ciudades": [
            ("tgu", "Tegucigalpa", 14.08, -87.21, 9), ("sps", "San Pedro Sula", 15.50, -88.03, 8),
            ("cho", "Choloma", 15.61, -87.95, 4), ("lce", "La Ceiba", 15.76, -86.79, 4),
            ("pro", "El Progreso", 15.40, -87.80, 3.5), ("chl", "Choluteca", 13.30, -87.19, 3.5),
            ("com", "Comayagua", 14.45, -87.64, 3), ("pct", "Puerto Cortés", 15.85, -87.94, 3),
            ("dan", "Danlí", 14.03, -86.58, 3), ("sig", "Siguatepeque", 14.60, -87.83, 3),
            ("jut", "Juticalpa", 14.66, -86.22, 2.5), ("src", "Santa Rosa de Copán", 14.77, -88.78, 2.5),
            ("roa", "Roatán", 16.32, -86.54, 3), ("tel", "Tela", 15.78, -87.46, 2.5),
            ("cat", "Catacamas", 14.85, -85.89, 2.5), ("ple", "Puerto Lempira", 15.27, -83.77, 2),
        ],
        "sitios": [
            ("s0", "Observatorio de Suyapa (UNAH)", 14.085, -87.16, "Dentro de la mancha urbana de Tegucigalpa"),
            ("s1", "Cerro Las Minas, Celaque", 14.54, -88.67, "Punto más alto del país"),
            ("s2", "Interior de La Mosquitia", 15.2, -84.4, "Lejos de toda ciudad, acceso difícil"),
            ("s3", "Sierra de Agalta", 15.0, -85.9, "Montaña alta en Olancho"),
            ("s4", "Lago de Yojoa", 14.87, -87.98, "Turismo cercano, entre dos ciudades grandes"),
            ("s5", "La Tigra", 14.21, -87.10, "A 20 km de Tegucigalpa"),
        ],
    },
    "el_salvador": {
        # País pequeño: áreas protegidas más chicas, así que el umbral baja.
        "lsib": "El Salvador", "iso3": "SLV", "area_minima_km2": 5,
        "ciudades": [
            ("ssv", "San Salvador (AMSS)", 13.69, -89.19, 6), ("soy", "Soyapango", 13.71, -89.14, 3),
            ("stc", "Santa Tecla", 13.67, -89.29, 3), ("apo", "Apopa", 13.81, -89.18, 2.5),
            ("sta", "Santa Ana", 13.99, -89.56, 4), ("smi", "San Miguel", 13.48, -88.18, 4),
            ("son", "Sonsonate", 13.72, -89.72, 2.5), ("usu", "Usulután", 13.35, -88.44, 2),
            ("ahu", "Ahuachapán", 13.92, -89.85, 2), ("lib", "La Libertad (puerto)", 13.49, -89.32, 1.5),
            ("lun", "La Unión", 13.34, -87.84, 2), ("zac", "Zacatecoluca", 13.51, -88.87, 2),
            ("svi", "San Vicente", 13.64, -88.78, 2), ("coj", "Cojutepeque", 13.72, -88.93, 2),
            ("cha", "Chalatenango", 14.04, -88.94, 1.5), ("met", "Metapán", 14.33, -89.45, 1.5),
            ("sen", "Sensuntepeque", 13.88, -88.63, 1.5), ("got", "San Francisco Gotera", 13.70, -88.10, 1.5),
        ],
        "sitios": [
            ("s0", "Centro de San Salvador (referencia)", 13.70, -89.20, "Punto de comparación urbano"),
            ("s1", "Cerro El Pital", 14.39, -89.12, "Punto más alto del país, muy usado para observar"),
            ("s2", "Montecristo (Trifinio)", 14.40, -89.36, "Bosque nuboso en la frontera triple"),
            ("s3", "Perquín, Morazán", 13.96, -88.16, "Montaña al norte de Oriente"),
            ("s4", "Cerro Verde", 13.83, -89.62, "Entre volcanes, cerca de Santa Ana"),
            ("s5", "El Imposible", 13.83, -89.95, "Bosque en el occidente"),
            ("s6", "Lago de Coatepeque", 13.87, -89.55, "Turismo y casas en la orilla"),
        ],
    },
}
RADIO_SITIO_KM = 1.5


def imagen_anual(coleccion, anio):
    """Mediana de los compuestos mensuales del año (resiste meses ruidosos).
    Los valores negativos (ruido de fondo) se llevan a cero."""
    inicio = ee.Date.fromYMD(anio, 1, 1)
    return (coleccion.filterDate(inicio, inicio.advance(1, "year"))
            .median().max(0).rename(f"y{anio}"))


def apilar_anios(anios):
    col = ee.ImageCollection(VIIRS_MENSUAL).select(BANDA)
    imgs = [imagen_anual(col, a) for a in anios]
    pila = imgs[0]
    for img in imgs[1:]:
        pila = pila.addBands(img)
    return pila


def promedios(pila, fc, anios):
    """Radiancia media por elemento y por año, en una sola llamada al servidor."""
    res = pila.reduceRegions(collection=fc, reducer=ee.Reducer.mean(), scale=ESCALA_M, tileScale=4)
    salida = {}
    for f in res.getInfo()["features"]:
        p = f["properties"]
        salida[p["id"]] = {a: (round(p[f"y{a}"], 3) if p.get(f"y{a}") is not None else None) for a in anios}
    return salida


def circulos(lista, radio_fn):
    return ee.FeatureCollection([
        ee.Feature(ee.Geometry.Point([lon, lat]).buffer(radio_fn(item) * 1000), {"id": item[0]})
        for item in lista for (lat, lon) in [(item[2], item[3])]
    ])


def main():
    ap = argparse.ArgumentParser(description="Exporta radiancia VIIRS de un país para el mapa.")
    ap.add_argument("--project", required=True, help="ID del proyecto de Google Cloud con Earth Engine")
    ap.add_argument("--inicio", type=int, default=2014)
    ap.add_argument("--fin", type=int, default=dt.date.today().year - 1, help="último año completo")
    ap.add_argument("--pais", choices=sorted(PAISES_CONFIG), default="honduras")
    ap.add_argument("--salida", default=None, help="por defecto data/<pais>_viirs.json")
    ap.add_argument("--poligonos", action="store_true",
                    help="incluir polígonos WDPA en el JSON; solo con permiso de UNEP-WCMC, "
                         "porque su licencia no permite redistribuirlos (sin esto, se dibujan como puntos)")
    args = ap.parse_args()
    cfg = PAISES_CONFIG[args.pais]
    CIUDADES, SITIOS = cfg["ciudades"], cfg["sitios"]
    salida = args.salida or f"data/{args.pais}_viirs.json"
    import os; os.makedirs(os.path.dirname(salida) or ".", exist_ok=True)

    ee.Initialize(project=args.project)
    anios = list(range(args.inicio, args.fin + 1))

    # Verifica hasta dónde llega el dataset para no exportar años vacíos.
    ultimo = ee.Date(ee.ImageCollection(VIIRS_MENSUAL).aggregate_max("system:time_start")).format("YYYY-MM").getInfo()
    print(f"Último mes disponible en {VIIRS_MENSUAL}: {ultimo}")
    anio_max = int(ultimo[:4]) - (0 if ultimo.endswith("-12") else 1)
    if args.fin > anio_max:
        print(f"Aviso: {args.fin} no está completo. Se exporta hasta {anio_max}.")
        anios = [a for a in anios if a <= anio_max]

    pila = apilar_anios(anios)
    pais = ee.FeatureCollection(PAISES).filter(ee.Filter.eq("country_na", cfg["lsib"]))

    # Ciudades
    print("Calculando ciudades…")
    r_c = promedios(pila, circulos(CIUDADES, lambda c: c[4]), anios)
    ciudades = [{"id": i, "name": n, "lat": la, "lon": lo, "radius_km": r, "radiance": r_c[i]}
                for (i, n, la, lo, r) in CIUDADES]

    # Áreas protegidas reales (WDPA)
    print("Calculando áreas protegidas (WDPA)…")
    wdpa = (ee.FeatureCollection(WDPA)
            .filter(ee.Filter.eq("ISO3", cfg["iso3"]))
            .filter(ee.Filter.gte("GIS_AREA", cfg["area_minima_km2"]))
            .filterBounds(pais.geometry()))
    # WDPA renombró WDPAID → SITE_ID / SITE_PID (verificado 2026-11-03); se acepta cualquiera.
    wdpa = wdpa.map(lambda f: f.set("id", ee.String("p").cat(ee.String(ee.Algorithms.If(
        f.get("SITE_PID"), f.get("SITE_PID"), ee.Number(f.get("WDPAID")).format("%d"))))))
    info = wdpa.map(lambda f: ee.Feature(None, {
        "id": f.get("id"), "name": f.get("NAME"), "desig": f.get("DESIG"), "area": f.get("GIS_AREA"),
        "c": f.geometry().centroid(100).coordinates(),
        # Polígono simplificado (~250 m): solo si hay permiso para redistribuir WDPA
        "g": f.geometry().simplify(250) if args.poligonos else None})).getInfo()["features"]
    r_p = promedios(pila, wdpa.select(["id"]), anios)
    protegidas = []
    for f in info:
        p = f["properties"]
        protegidas.append({"id": p["id"], "name": f'{p["name"]} ({p["desig"]})',
                           "lat": p["c"][1], "lon": p["c"][0],
                           "radius_km": round(math.sqrt(p["area"] / math.pi), 1),
                           **({"geometry": p["g"]} if args.poligonos else {}),
                           "radiance": r_p.get(p["id"], {})})

    # Sitios astronómicos
    print("Calculando sitios de observación…")
    r_s = promedios(pila, circulos(SITIOS, lambda s: RADIO_SITIO_KM), anios)
    sitios = [{"id": i, "name": n, "lat": la, "lon": lo, "note": nota, "radiance": r_s[i]}
              for (i, n, la, lo, nota) in SITIOS]

    datos = {
        "meta": {
            "source": VIIRS_MENSUAL,
            "country": cfg["lsib"],
            "label": f"VIIRS DNB (NOAA/EOG vía Google Earth Engine), mediana anual de {BANDA}, nW/cm²/sr",
            "years": anios,
            "generated": dt.datetime.now().isoformat(timespec="seconds"),
            "notes": "Áreas protegidas: WDPA (UNEP-WCMC); radiancia calculada sobre sus polígonos, que no se redistribuyen. Radios urbanos y puntos de áreas aproximados.",
        },
        "cities": ciudades,
        "protected": protegidas,
        "sites": sitios,
    }
    with open(salida, "w", encoding="utf-8") as fh:
        json.dump(datos, fh, ensure_ascii=False, indent=1)
    print(f"Listo: {salida} ({len(ciudades)} ciudades, {len(protegidas)} áreas, {len(sitios)} sitios)")


if __name__ == "__main__":
    main()
