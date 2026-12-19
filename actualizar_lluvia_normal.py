"""Lluvia comparada con lo normal por departamento (Honduras y El Salvador), cada 10 días.

Fuente: PMA (WFP), indicadores de lluvia por subregión a partir de CHIRPS v2 (satélite + estaciones), en HDX con
licencia CC BY 4.0, sin clave:
  https://data.humdata.org/dataset/hnd-rainfall-subnational  ·  https://data.humdata.org/dataset/slv-rainfall-subnational
Solo se usan mediciones (version = final o prelim); nunca pronósticos.

Los códigos del PMA (HN01…, SV01…) se verificaron contra el área oficial de OCHA (COD-AB): coinciden a ~5 %.
Si un departamento llega con muchos menos píxeles de los que su área exige (en dic. 2026: Atlántida y San Vicente,
con 4 píxeles), se descarta: mejor sin dato que con uno equivocado.
Escribe data/lluvia_normal.json. Solo usa la biblioteca estándar de Python.
"""
import csv
import datetime as dt
import io
import json
import math
import pathlib
import sys
import time
import urllib.request

CKAN = "https://data.humdata.org/api/3/action/package_show?id={}-rainfall-subnational"
SALIDA = pathlib.Path("data/lluvia_normal.json")
DECADAS = 18                       # medio año de historia para la mini serie
PIXEL_KM2 = (0.05 * 111.32) ** 2 * math.cos(math.radians(14))   # CHIRPS 0,05° a la latitud de la región
# PCODE del PMA → (código del sitio, área oficial en km² según OCHA COD-AB)
DEPS = {
    "HN01": ("HN-AT", 4366), "HN02": ("HN-CL", 8279), "HN03": ("HN-CM", 5127), "HN04": ("HN-CP", 3240), "HN05": ("HN-CR", 3955),
    "HN06": ("HN-CH", 4400), "HN07": ("HN-EP", 7391), "HN08": ("HN-FM", 8588), "HN09": ("HN-GD", 15858), "HN10": ("HN-IN", 3127),
    "HN11": ("HN-IB", 230), "HN12": ("HN-LP", 2540), "HN13": ("HN-LE", 4275), "HN14": ("HN-OC", 1639), "HN15": ("HN-OL", 24048),
    "HN16": ("HN-SB", 5048), "HN17": ("HN-VA", 1618), "HN18": ("HN-YO", 7793),
    "SV01": ("SV-AH", 1229), "SV02": ("SV-CA", 1102), "SV03": ("SV-CH", 2063), "SV04": ("SV-CU", 678), "SV05": ("SV-LI", 1631),
    "SV06": ("SV-PA", 1175), "SV07": ("SV-UN", 2009), "SV08": ("SV-MO", 1306), "SV09": ("SV-SM", 2101), "SV10": ("SV-SS", 924),
    "SV11": ("SV-SV", 1209), "SV12": ("SV-SA", 2084), "SV13": ("SV-SO", 1196), "SV14": ("SV-US", 1977),
}


def bajar(url, intentos=3, json_=False):
    for i in range(intentos):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "centroamerica-desde-el-espacio (UNAH)"})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r) if json_ else r.read().decode("utf-8")
        except Exception as e:
            print(f"  intento {i + 1}: {e}", file=sys.stderr)
            time.sleep(5 * (i + 1))
    return None


def num(x):
    try:
        v = float(x)
        return v if math.isfinite(v) else None
    except (TypeError, ValueError):
        return None


def r1(x):
    return None if x is None else round(x, 1)


def main():
    filas = {}
    for pais in ("hnd", "slv"):
        meta = bajar(CKAN.format(pais), json_=True)
        if not meta or not meta.get("success"):
            raise SystemExit(f"No se pudo leer HDX para {pais}")
        rec = next(r for r in meta["result"]["resources"] if r["name"].endswith("-5ytd.csv"))
        texto = bajar(rec["url"])
        if not texto:
            raise SystemExit(f"No se pudo bajar {rec['name']}")
        for x in csv.DictReader(io.StringIO(texto)):
            if x.get("adm_level") != "1" or x.get("version") not in ("final", "prelim") or x.get("PCODE") not in DEPS:
                continue
            filas.setdefault(x["PCODE"], []).append(x)
    salida, descartados = {}, []
    for pcode, (cod, km2) in DEPS.items():
        serie = sorted(filas.get(pcode, []), key=lambda x: x["date"])
        if not serie:
            descartados.append(f"{cod}: sin filas")
            continue
        u = serie[-1]
        cubierto = (num(u["n_pixels"]) or 0) * PIXEL_KM2 / km2
        if cubierto < 0.6:
            descartados.append(f"{cod}: {u['n_pixels']} píxeles cubren {round(100 * cubierto)} % de su área")
            continue
        salida[cod] = {
            "fecha": u["date"], "version": u["version"],
            "r1h": r1(num(u["r1h"])), "r1h_avg": r1(num(u["r1h_avg"])), "r1q": r1(num(u["r1q"])),
            "r3h": r1(num(u["r3h"])), "r3h_avg": r1(num(u["r3h_avg"])), "r3q": r1(num(u["r3q"])),
            "serie_r1q": [[x["date"], r1(num(x["r1q"]))] for x in serie[-DECADAS:]],
        }
    if len(salida) < 20:
        raise SystemExit(f"Solo {len(salida)} departamentos válidos: no se sobrescribe la copia")
    fechas = sorted({d["fecha"] for d in salida.values()})
    SALIDA.write_text(json.dumps({
        "fuente": "PMA (WFP), indicadores de lluvia por subregión con CHIRPS v2 (satélite y estaciones), cada 10 días",
        "enlace": "https://data.humdata.org/dataset/hnd-rainfall-subnational",
        "enlace_sv": "https://data.humdata.org/dataset/slv-rainfall-subnational",
        "licencia": "CC BY 4.0",
        "nota": "r1h: lluvia del último mes (mm); r1h_avg: lo normal para ese mes; r1q: % de lo normal (100 = normal). "
                "r3h/r3q: lo mismo para tres meses. Solo mediciones, no pronósticos; «prelim» puede corregirse.",
        "descartados": descartados,
        "generado_utc": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "ultima_decada": fechas[-1],
        "departamentos": salida,
    }, ensure_ascii=False, separators=(",", ":")))
    print(f"{len(salida)} departamentos, década {fechas[-1]}; descartados: {descartados or 'ninguno'}")
    for cod, d in sorted(salida.items(), key=lambda kv: kv[1]["r1q"] or 0):
        print(f"  {cod}  mes {d['r1h']} mm  normal {d['r1h_avg']} mm  = {d['r1q']} %   3 meses {d['r3q']} %  ({d['version']})")


if __name__ == "__main__":
    main()
