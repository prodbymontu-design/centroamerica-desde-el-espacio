"""
Centroamérica desde el espacio: lluvia pronosticada por municipio (Open-Meteo)
=============================================================================

Guarda en data/lluvia_municipios.json la lluvia de hoy, mañana y pasado mañana en el
centro aproximado de cada municipio de data/municipios.geojson. Lo usa municipios.html.

Lo corre .github/workflows/lluvia-municipios.yml cuatro veces al día; también a mano:
  python actualizar_lluvia.py

Sin claves. Open-Meteo es gratis para uso no comercial (CC BY 4.0) y cuenta cada
ubicación como una consulta: unas 570 por ejecución (2300 al día), dentro del límite de 10 000.
Nunca escribe datos dudosos: si la respuesta no tiene la forma esperada, conserva el
archivo anterior y termina con error.
"""

import json
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

DATOS = pathlib.Path(__file__).parent / "data"
URL = "https://api.open-meteo.com/v1/forecast"
POR_PEDIDO = 100   # ubicaciones por pedido (Open-Meteo acepta hasta 1000)
PAUSA_S = 2
DIAS = 3
AGENTE = {"User-Agent": "centroamerica-desde-el-espacio (UNAH)"}
ESPERAS_S = [15, 45, 120]          # entre reintentos de un mismo pedido
REINTENTABLES = {429, 500, 502, 503, 504}


def centro(geom):
    """Centroide del polígono más grande (fórmula del área): aproximado, basta para un pronóstico de 11 km."""
    mejor, area_max = None, -1.0
    for pol in geom["coordinates"]:
        anillo = pol[0]
        a = cx = cy = 0.0
        for (x1, y1), (x2, y2) in zip(anillo, anillo[1:] + anillo[:1]):
            k = x1 * y2 - x2 * y1
            a += k
            cx += (x1 + x2) * k
            cy += (y1 + y2) * k
        if abs(a) > area_max and a:
            area_max, mejor = abs(a), (round(cy / (3 * a), 3), round(cx / (3 * a), 3))
    return mejor


def pedir(lotes):
    params = {
        "latitude": ",".join(str(la) for _, (la, _) in lotes),
        "longitude": ",".join(str(lo) for _, (_, lo) in lotes),
        "daily": "precipitation_sum,precipitation_probability_max",
        "timezone": "America/Tegucigalpa", "forecast_days": DIAS,
    }
    req = urllib.request.Request(f"{URL}?{urllib.parse.urlencode(params)}", headers=AGENTE)
    # Desde GitHub Actions la conexión a Open-Meteo a veces se corta en el saludo TLS: se reintenta
    # con espera creciente antes de rendirse (un fallo deja la copia anterior, que caduca a las 18 h).
    for intento, espera in enumerate(ESPERAS_S + [None], 1):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                datos = json.load(r)
            break
        except urllib.error.HTTPError as e:
            if espera is None or e.code not in REINTENTABLES:
                raise
            print(f"Intento {intento}: Open-Meteo respondió {e.code}; reintento en {espera} s.")
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            if espera is None:
                raise
            print(f"Intento {intento}: sin conexión ({e}); reintento en {espera} s.")
        time.sleep(espera)
    datos = datos if isinstance(datos, list) else [datos]
    if len(datos) != len(lotes) or any("daily" not in d for d in datos):
        raise ValueError("Open-Meteo devolvió una cantidad o forma de datos inesperada")
    return datos


def main() -> int:
    geo = json.loads((DATOS / "municipios.geojson").read_text(encoding="utf-8"))
    puntos = [(f["id"], c) for f in geo["features"] for c in [centro(f["geometry"])] if c]
    salida, fechas = {}, None
    try:
        for i in range(0, len(puntos), POR_PEDIDO):
            if i:
                time.sleep(PAUSA_S)
            lote = puntos[i:i + POR_PEDIDO]
            for (mid, _), d in zip(lote, pedir(lote)):
                dia = d["daily"]
                fechas = fechas or dia["time"]
                salida[mid] = [[mm, pr] for mm, pr in zip(dia["precipitation_sum"], dia["precipitation_probability_max"])]
    except urllib.error.HTTPError as e:
        print(f"Open-Meteo respondió {e.code}. Se conserva la copia anterior.")
        return 1
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        print(f"No se pudo conectar con Open-Meteo ({e}). Se conserva la copia anterior.")
        return 1
    except (ValueError, KeyError, json.JSONDecodeError) as e:
        print(f"Respuesta inesperada ({e}). Se conserva la copia anterior.")
        return 1
    ruta = DATOS / "lluvia_municipios.json"
    ruta.write_text(json.dumps({
        "fuente": "Open-Meteo (CC BY 4.0), modelo de pronóstico; punto central aproximado de cada municipio",
        "copiado_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "fechas": fechas, "campos": ["lluvia_mm", "probabilidad_pct"], "municipios": salida,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(salida)} municipios → {ruta.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
