"""
Centroamérica desde el espacio: casas en zonas que se inundan del Valle de Sula
==============================================================================

Genera data/casas_inundables.json: cuántos edificios (techos detectados por satélite) quedan en
píxeles donde el radar vio agua seguido, por municipio y por cuadro de ~1 km.

Por privacidad NO se publica ningún edificio suelto: solo conteos por cuadro de 1 km y por municipio.

Cómo:
  1. Frecuencia de agua: el resultado guardado de exportar_inundacion.py
     (projects/<proyecto>/assets/inundacion_sula_frec; OPERA DSWx-S1, sin agua permanente).
  2. Edificios: Google Open Buildings v3 (polígonos detectados en imágenes de alta resolución),
     solo confianza ≥ 0,75 y área ≥ 15 m². Cada edificio cuenta en el píxel de 30 m de su centro.
  3. Clases: "a veces" = agua en 5–15 % de las pasadas; "seguido" = 15 % o más.
  4. Los conteos se calculan como tareas de Earth Engine (cientos de miles de edificios) y se
     guardan como tablas en el proyecto; después se leen.

Uso:
  python exportar_casas_inundables.py --project maps-513613

Es una estimación por satélite y un MÍNIMO: el radar casi no ve agua entre casas (doble rebote en
las paredes) y el periodo desde 2024 no tuvo un evento como Eta. Un techo puede ser casa, bodega o
galera. No es un mapa oficial de amenaza.
"""

import argparse
import json
import pathlib
import time

import ee

from nombres_municipios import nombre

DATOS = pathlib.Path(__file__).parent / "data"
EDIFICIOS = "GOOGLE/Research/open-buildings/v3/polygons"
MUNICIPIOS = "WM/geoLab/geoBoundaries/600/ADM2"
FRECUENCIA = "projects/{proyecto}/assets/inundacion_sula_frec"
TABLA = "projects/{proyecto}/assets/casas_inundables_{nombre}"
CAJA = [-88.25, 15.15, -87.55, 15.95]        # la misma de exportar_inundacion.py
ESCALA_M = 30
CONFIANZA_MIN = 0.75
AREA_MIN_M2 = 15
A_VECES, SEGUIDO = 0.05, 0.15
CELDA = 0.01                                  # ~1,1 km
PAUSA_S = 30
LOTE = 4000


def capas(proyecto):
    caja = ee.Geometry.Rectangle(CAJA)
    frec = ee.Image(FRECUENCIA.format(proyecto=proyecto))
    proj = frec.projection().atScale(ESCALA_M)
    edif = (ee.FeatureCollection(EDIFICIOS).filterBounds(caja)
            .filter(ee.Filter.gte("confidence", CONFIANZA_MIN)).filter(ee.Filter.gte("area_in_meters", AREA_MIN_M2))
            .map(lambda f: ee.Feature(f.geometry().centroid(1), {"u": 1})))
    n = edif.reduceToImage(["u"], ee.Reducer.sum()).reproject(proj).unmask(0).clip(caja)
    f = frec.unmask(0)
    # Bandas: todos los edificios con dato de radar, los de "a veces" y los de "seguido".
    con_dato = frec.mask().reduce(ee.Reducer.min()).gt(0)
    return ee.Image.cat([
        n.rename("todos"),
        n.updateMask(con_dato).rename("con_dato"),
        n.multiply(f.gte(A_VECES).And(f.lt(SEGUIDO))).rename("a_veces"),
        n.multiply(f.gte(SEGUIDO)).rename("seguido"),
    ]).toFloat(), caja


def cuadricula(caja_lista):
    x0, y0, x1, y1 = caja_lista
    cols, filas = round((x1 - x0) / CELDA), round((y1 - y0) / CELDA)
    return ee.FeatureCollection([
        ee.Feature(ee.Geometry.Rectangle([x0 + i * CELDA, y0 + j * CELDA, x0 + (i + 1) * CELDA, y0 + (j + 1) * CELDA]),
                   {"lat": round(y0 + (j + 0.5) * CELDA, 4), "lon": round(x0 + (i + 0.5) * CELDA, 4)})
        for i in range(cols) for j in range(filas)])


def tabla(img, zonas, nombre, proyecto, propiedades):
    """Suma por zona como tarea de Earth Engine; reutiliza la tabla si ya existe."""
    activo = TABLA.format(proyecto=proyecto, nombre=nombre)
    try:
        ee.data.getAsset(activo)
        print(f"  Usando la tabla ya guardada {activo}", flush=True)
    except ee.EEException:
        sumas = img.reduceRegions(collection=zonas, reducer=ee.Reducer.sum(), scale=ESCALA_M, tileScale=4)
        sumas = sumas.map(lambda f: ee.Feature(f.geometry().centroid(10), f.toDictionary(propiedades + ["todos", "con_dato", "a_veces", "seguido"])))
        tarea = ee.batch.Export.table.toAsset(collection=sumas, description=f"casas_inundables_{nombre}", assetId=activo)
        tarea.start()
        print(f"  Tarea {nombre} iniciada ({tarea.id})…", flush=True)
        while (estado := tarea.status())["state"] in ("READY", "RUNNING"):
            time.sleep(PAUSA_S)
        if estado["state"] != "COMPLETED":
            raise SystemExit(f"La tarea {nombre} terminó en {estado['state']}: {estado.get('error_message', 'sin detalle')}")
    # Earth Engine no devuelve más de 5000 elementos por consulta: se lee por partes.
    fc = ee.FeatureCollection(activo)
    total, filas = fc.size().getInfo(), []
    for desde in range(0, total, LOTE):
        filas += [f["properties"] for f in fc.toList(LOTE, desde).getInfo()]
    return filas


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    proyecto = ap.parse_args().project
    ee.Initialize(project=proyecto)
    img, caja = capas(proyecto)
    munis = (ee.FeatureCollection(MUNICIPIOS).filter(ee.Filter.eq("shapeGroup", "HND")).filterBounds(caja)
             .map(lambda f: ee.Feature(f.geometry().intersection(caja, 10), {"n": f.get("shapeName")})))
    print("Contando edificios por municipio…", flush=True)
    por_muni = tabla(img, munis, "municipios", proyecto, ["n"])
    print("Contando edificios por cuadro de 1 km…", flush=True)
    por_celda = tabla(img, cuadricula(CAJA), "celdas", proyecto, ["lat", "lon"])

    r = lambda x: int(round(x or 0))
    municipios = sorted(({"n": nombre(m["n"], "HN"), "todos": r(m["todos"]), "a_veces": r(m["a_veces"]), "seguido": r(m["seguido"])}
                         for m in por_muni if r(m["todos"]) > 0), key=lambda m: -(m["seguido"] + m["a_veces"]))
    celdas = sorted(([c["lat"], c["lon"], r(c["seguido"]), r(c["a_veces"])] for c in por_celda if r(c["seguido"]) + r(c["a_veces"]) > 0),
                    key=lambda c: c[2] + c[3])
    total = {k: sum(m[k] for m in municipios) for k in ("todos", "a_veces", "seguido")}
    meta = json.loads((DATOS / "inundacion_sula.json").read_text(encoding="utf-8"))
    (DATOS / "casas_inundables.json").write_text(json.dumps({
        "fuente": "Edificios: Google Open Buildings v3 (confianza ≥ 0,75). Agua: OPERA DSWx-S1 (NASA JPL), sin agua permanente (JRC).",
        "generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "periodo": meta.get("periodo"), "imagenes": meta.get("imagenes"),
        "limites": [[CAJA[1], CAJA[0]], [CAJA[3], CAJA[2]]], "celda_grados": CELDA,
        "clases": {"a_veces": "agua en 5–15 % de las pasadas", "seguido": "agua en 15 % o más de las pasadas"},
        "total": total, "municipios": municipios,
        "aviso": "Conteo de techos por satélite, no de viviendas: incluye bodegas y galeras. Solo conteos por cuadro de 1 km, por privacidad. No es un mapa oficial de amenaza.",
        "campos": ["lat", "lon", "edificios_seguido", "edificios_a_veces"], "celdas": celdas,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"→ data/casas_inundables.json: {total['seguido']:,} edificios en zonas que se inundan seguido y "
          f"{total['a_veces']:,} a veces, de {total['todos']:,} en el recuadro; {len(celdas)} cuadros")
    for m in municipios[:10]:
        print(f"   {m['n']}: seguido {m['seguido']:,}, a veces {m['a_veces']:,} de {m['todos']:,}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
