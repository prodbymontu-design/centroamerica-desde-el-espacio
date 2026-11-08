"""
Centroamérica desde el espacio: ciclones históricos que pasaron por la región (IBTrACS)
======================================================================================

Genera data/huracanes.json con la trayectoria de cada ciclón tropical del Atlántico Norte y del
Pacífico este que pasó por el recuadro de Honduras, El Salvador y sus vecinos, desde 1851. Lo usa la
capa «Huracanes históricos» de plataforma.html.

Fuente: NOAA NCEI, International Best Track Archive for Climate Stewardship (IBTrACS) v04r01, dominio
público. Viento y categoría son los de la agencia de EE. UU. (USA_WIND, USA_SSHS); antes de ~1950 el
viento es una estimación y muchas tormentas débiles no se registraron.

Uso (descarga ~105 MB; se corre una vez al año, cuando NOAA cierra la temporada):
  python exportar_huracanes.py
"""

import csv
import io
import json
import pathlib
import urllib.request

BASE = "https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/"
CUENCAS = ["ibtracs.NA.list.v04r01.csv", "ibtracs.EP.list.v04r01.csv"]
# Recuadro que tiene que tocar la trayectoria: Honduras y El Salvador con un margen de ~100 km.
SUR, NORTE, OESTE, ESTE = 12.0, 17.5, -90.5, -83.0
HORAS_ENTRE_PUNTOS = 6          # IBTrACS trae puntos cada 3 h; cada 6 h alcanza para dibujar
SALIDA = pathlib.Path(__file__).parent / "data" / "huracanes.json"
AGENTE = {"User-Agent": "centroamerica-desde-el-espacio (UNAH)"}


def numero(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def leer(cuenca: str):
    req = urllib.request.Request(BASE + cuenca, headers=AGENTE)
    with urllib.request.urlopen(req, timeout=300) as r:
        texto = io.TextIOWrapper(r, encoding="utf-8", newline="")
        filas = csv.DictReader(texto)
        next(filas)  # la segunda línea son las unidades
        yield from filas


def main():
    tormentas = {}
    for cuenca in CUENCAS:
        for f in leer(cuenca):
            lat, lon = numero(f["LAT"]), numero(f["LON"])
            if lat is None or lon is None:
                continue
            hora = int(f["ISO_TIME"][11:13])
            t = tormentas.setdefault(f["SID"], {"nombre": f["NAME"].title() if f["NAME"] not in ("NOT_NAMED", "UNNAMED") else None,
                                                 "anio": int(f["SEASON"]), "cuenca": f["BASIN"], "puntos": [], "toca": False})
            if SUR <= lat <= NORTE and OESTE <= lon <= ESTE:
                t["toca"] = True
            if hora % HORAS_ENTRE_PUNTOS == 0:
                viento = numero(f["USA_WIND"])
                cat = numero(f["USA_SSHS"])
                t["puntos"].append([round(lat, 2), round(lon, 2), None if viento is None else int(viento),
                                    None if cat is None else int(cat), f["ISO_TIME"][:13]])
    lista = []
    for sid, t in tormentas.items():
        if not t["toca"] or len(t["puntos"]) < 2:
            continue
        vientos = [p[2] for p in t["puntos"] if p[2] is not None]
        cats = [p[3] for p in t["puntos"] if p[3] is not None]
        lista.append({"id": sid, "nombre": t["nombre"], "anio": t["anio"], "cuenca": t["cuenca"],
                      "viento_max_kt": max(vientos) if vientos else None, "cat_max": max(cats) if cats else None,
                      "puntos": t["puntos"]})
    lista.sort(key=lambda x: (x["anio"], x["puntos"][0][4]))
    salida = {
        "fuente": "NOAA NCEI IBTrACS v04r01 (dominio público); viento y categoría de la agencia de EE. UU.",
        "recuadro": [SUR, NORTE, OESTE, ESTE],
        "campos_punto": ["lat", "lon", "viento_kt", "categoria_saffir_simpson", "fecha_hora_utc"],
        "nota_categoria": "-5 a -1: depresión, perturbación o extratropical; 0: tormenta tropical; 1 a 5: huracán",
        "tormentas": lista,
    }
    SALIDA.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    huracanes = sum(1 for x in lista if (x["cat_max"] or 0) >= 1)
    print(f"{len(lista)} ciclones ({huracanes} llegaron a huracán), {lista[0]['anio']}–{lista[-1]['anio']} → {SALIDA.name}, {SALIDA.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
