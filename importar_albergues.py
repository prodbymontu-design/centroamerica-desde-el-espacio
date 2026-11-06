"""
Centroamérica desde el espacio: albergues compartidos por COPECO
================================================================

Convierte la hoja de albergues que comparta COPECO (con las columnas de plantilla_albergues.csv)
en data/albergues.json, que usa la herramienta «Ayuda más cercana» de plataforma.html.
Revisa cada fila y se niega a publicar si algo no cuadra: un albergue mal ubicado en un mapa de
emergencias es peor que no tenerlo.

Columnas: nombre, departamento, municipio, lat, lon, capacidad, estado, telefono_publico.
lat y lon en grados decimales (14.0723, -87.1921). capacidad y telefono_publico pueden ir vacíos.
Solo teléfonos institucionales: nunca números personales.

Uso:
  python importar_albergues.py albergues_copeco.csv --fecha 2026-11-10 --fuente "COPECO"
"""

import argparse
import csv
import datetime as dt
import json
import pathlib
import sys

SALIDA = pathlib.Path(__file__).parent / "data" / "albergues.json"
COLUMNAS = ["nombre", "departamento", "municipio", "lat", "lon", "capacidad", "estado", "telefono_publico"]
CAJA = (-90.2, 12.9, -83.1, 17.5)   # Honduras y El Salvador, islas incluidas
EJEMPLO = "(borrar esta fila)"


def fila_valida(n, f):
    errores = []
    if not f["nombre"].strip():
        errores.append("falta el nombre")
    try:
        lat, lon = float(f["lat"]), float(f["lon"])
        if not (CAJA[1] <= lat <= CAJA[3] and CAJA[0] <= lon <= CAJA[2]):
            errores.append(f"lat/lon fuera de Honduras y El Salvador ({lat}, {lon}); ¿están invertidas o sin el signo menos?")
    except ValueError:
        errores.append(f"lat/lon no son números ({f['lat']!r}, {f['lon']!r})")
    if f["capacidad"].strip() and not f["capacidad"].strip().isdigit():
        errores.append(f"capacidad no es un número entero ({f['capacidad']!r})")
    return [f"fila {n}: {e}" for e in errores]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("archivo", type=pathlib.Path)
    ap.add_argument("--fecha", required=True, help="fecha de la lista (AAAA-MM-DD)")
    ap.add_argument("--fuente", default="COPECO")
    a = ap.parse_args()
    dt.date.fromisoformat(a.fecha)
    with a.archivo.open(encoding="utf-8-sig", newline="") as h:
        lector = csv.DictReader(h)
        faltan = [c for c in COLUMNAS if c not in (lector.fieldnames or [])]
        if faltan:
            sys.exit(f"Faltan columnas: {', '.join(faltan)}. Usa las de plantilla_albergues.csv.")
        filas = [f for f in lector if EJEMPLO not in f["nombre"]]
    errores = [e for n, f in enumerate(filas, start=2) for e in fila_valida(n, f)]
    if errores:
        sys.exit("No se publicó nada. Corrige la hoja:\n  " + "\n  ".join(errores))
    albergues = [{"nombre": f["nombre"].strip(), "departamento": f["departamento"].strip(), "municipio": f["municipio"].strip(),
                  "lat": round(float(f["lat"]), 5), "lon": round(float(f["lon"]), 5),
                  "capacidad": int(f["capacidad"]) if f["capacidad"].strip() else None,
                  "estado": f["estado"].strip(), "telefono": f["telefono_publico"].strip() or None} for f in filas]
    SALIDA.write_text(json.dumps({"fuente": a.fuente, "actualizado": a.fecha, "albergues": albergues},
                                 ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"→ {SALIDA.relative_to(SALIDA.parent.parent)}: {len(albergues)} albergues de {a.fuente} ({a.fecha})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
