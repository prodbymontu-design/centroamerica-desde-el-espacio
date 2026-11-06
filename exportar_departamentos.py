"""
Centroamérica desde el espacio: departamento de cada municipio
=============================================================

Genera data/departamentos.json: a qué departamento pertenece cada municipio de data/municipios.geojson.
Lo usa la herramienta «Personas con lluvia fuerte» de plataforma.html para sumar por departamento.
Cada municipio va al departamento que contiene su punto interior (geoBoundaries 6.0 ADM1, la misma
versión que los límites municipales).

Uso:
  python exportar_departamentos.py --project maps-513613
"""

import argparse
import json
import time

import ee

from exportar_municipios import PAISES, SALIDA, con_reintentos, municipios

DEPARTAMENTOS = "WM/geoLab/geoBoundaries/600/ADM1"
PLAZO_MS = 180_000
NOMBRES = {"Bay Islands": "Islas de la Bahía"}


def limpio(nombre):
    """geoBoundaries escribe «Departamento de Santa Ana» en SV y algunos nombres en inglés."""
    nombre = NOMBRES.get(nombre, nombre)
    return nombre.removeprefix("Departamento de ")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    a = ap.parse_args()
    ee.Initialize(project=a.project)
    ee.data.setDeadline(PLAZO_MS)
    deptos = ee.FeatureCollection(DEPARTAMENTOS).filter(ee.Filter.inList("shapeGroup", list(PAISES)))
    # El centroide puede caer fuera de un municipio con forma de media luna: se usa un punto interior.
    puntos = municipios().map(lambda f: ee.Feature(f.geometry().centroid(100), {"id": f.get("id"), "g": f.get("shapeGroup"), "n": f.get("shapeName")}))
    unidos = ee.Join.saveFirst("d").apply(puntos, deptos, ee.Filter.intersects(leftField=".geo", rightField=".geo"))
    filas = con_reintentos(lambda: unidos.map(lambda f: ee.Feature(None, {
        "id": f.get("id"), "g": f.get("g"), "n": f.get("n"), "d": ee.Feature(f.get("d")).get("shapeName")})).getInfo()["features"], "departamentos")
    filas = [f for f in filas if f["properties"]["n"] != "Null"]   # 10 cuerpos de agua de SV, no municipios
    salida = {f["properties"]["id"]: [limpio(f["properties"]["d"]), PAISES[f["properties"]["g"]]] for f in filas if f["properties"].get("d")}
    sin = len(filas) - len(salida)
    (SALIDA / "departamentos.json").write_text(json.dumps({
        "fuente": "geoBoundaries 6.0 ADM1 (HN: CC BY 4.0; SV: dominio público, división anterior a 2024)",
        "generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "municipios": salida,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"→ data/departamentos.json: {len(salida)} municipios, {len({tuple(v) for v in salida.values()})} departamentos; {sin} sin departamento")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
