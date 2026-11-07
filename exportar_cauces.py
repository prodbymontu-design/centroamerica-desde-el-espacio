"""
Centroamérica desde el espacio: cauces de los ríos principales
==============================================================

Genera data/cauces.json: el trazado de los ríos de Honduras y El Salvador con 15 m³/s o más de
caudal medio (WWF HydroSHEDS Free Flowing Rivers, derivado de HydroRIVERS). Lo usa la capa
«Caudal de ríos» de plataforma.html para dibujar el agua corriendo río abajo.

Cada tramo va de aguas arriba hacia aguas abajo (el script lo comprueba) y guarda su caudal medio
de largo plazo y el río principal al que pertenece, para que la página acelere el agua del río
según lo que GloFAS pronostica hoy.

Uso:
  python exportar_cauces.py --project maps-513613
"""

import argparse
import datetime as dt
import json
import pathlib

import ee

RIOS = "WWF/HydroSHEDS/v1/FreeFlowingRivers"
PAISES = ["Honduras", "El Salvador"]
CAUDAL_MIN = 15          # m³/s de caudal medio: deja los ríos que se ven a escala de país
SIMPLIFICAR_M = 250      # tolerancia al simplificar la línea
PLAZO_MS = 180_000
SALIDA = pathlib.Path(__file__).parent / "data" / "cauces.json"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    a = ap.parse_args()
    ee.Initialize(project=a.project)
    ee.data.setDeadline(PLAZO_MS)
    fc = (ee.FeatureCollection(RIOS)
          .filter(ee.Filter.inList("COUNTRY", PAISES))
          .filter(ee.Filter.gte("DIS_AV_CMS", CAUDAL_MIN))
          .map(lambda f: ee.Feature(f.geometry().simplify(SIMPLIFICAR_M),
                                    {"id": f.get("GOID"), "abajo": f.get("NDOID"), "q": f.get("DIS_AV_CMS"),
                                     "rio": f.get("BB_ID"), "nombre": f.get("BB_NAME")})))
    feats = fc.getInfo()["features"]
    tramos = []
    for f in feats:
        g = f["geometry"]
        lineas = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
        p = f["properties"]
        for linea in lineas:
            if len(linea) >= 2:
                tramos.append({"id": p["id"], "abajo": p["abajo"], "q": round(p["q"], 1), "rio": p["rio"],
                               "nombre": p["nombre"] or None, "c": [[round(x, 4), round(y, 4)] for x, y in linea]})
    # Comprobación del sentido: el final de un tramo debe tocar el inicio del tramo de abajo.
    inicio = {t["id"]: t["c"][0] for t in tramos}
    pares = [(t["c"][-1], inicio[t["abajo"]]) for t in tramos if t["abajo"] in inicio]
    bien = sum(abs(a[0] - b[0]) < 0.01 and abs(a[1] - b[1]) < 0.01 for a, b in pares)
    print(f"sentido río abajo: {bien}/{len(pares)} uniones coinciden")
    if pares and bien / len(pares) < 0.9:
        raise SystemExit("Los tramos no van río abajo: revisar antes de publicar.")
    # Formato compacto: [índice del tramo de abajo o -1, caudal medio, índice del río, x0, y0, x1, y1, ...]
    indice = {t["id"]: i for i, t in enumerate(tramos)}
    rios = sorted({t["rio"] for t in tramos})
    num_rio = {r: i for i, r in enumerate(rios)}
    salida = {
        "fuente": "WWF HydroSHEDS Free Flowing Rivers (HydroRIVERS), vía Google Earth Engine",
        "generado": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "caudal_min_m3s": CAUDAL_MIN,
        "campos": ["abajo", "caudal_medio_m3s", "rio", "coordenadas lon,lat en fila"],
        "tramos": [[indice.get(t["abajo"], -1), t["q"], num_rio[t["rio"]], *[v for xy in t["c"] for v in xy]] for t in tramos],
    }
    SALIDA.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"→ {SALIDA.relative_to(SALIDA.parent.parent)}: {len(tramos)} tramos, {SALIDA.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
