"""
Centroamérica desde el espacio: viento actual en una cuadrícula (Open-Meteo)
===========================================================================

Guarda en data/viento.json el viento a 10 m de altura en una cuadrícula de 0,5° que cubre
Honduras, El Salvador y sus vecinos. Lo usa la capa «Viento» de plataforma.html para mover
partículas con la dirección y la fuerza del viento.

Lo corre la tarea «Actualizar datos» cada 3 horas; también a mano:
  python actualizar_viento.py

Sin claves. Open-Meteo cuenta cada punto como una consulta: 273 por ejecución, unas 2200 al
día, que con la lluvia por municipio (2300) quedan dentro del límite gratuito de 10 000.
Nunca escribe datos dudosos: si la respuesta no tiene la forma esperada, conserva el archivo
anterior y termina con error.
"""

import json
import math
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

DATOS = pathlib.Path(__file__).parent / "data"
URL = "https://api.open-meteo.com/v1/forecast"
OESTE, SUR, ESTE, NORTE, PASO = -92.0, 12.0, -82.0, 18.0, 0.5
POR_PEDIDO = 100
PAUSA_S = 2
AGENTE = {"User-Agent": "centroamerica-desde-el-espacio (UNAH)"}
ESPERAS_S = [15, 45, 120]
REINTENTABLES = {429, 500, 502, 503, 504}


def cuadricula():
    """Puntos de norte a sur y de oeste a este, como una imagen."""
    columnas = round((ESTE - OESTE) / PASO) + 1
    filas = round((NORTE - SUR) / PASO) + 1
    puntos = [(NORTE - f * PASO, OESTE + c * PASO) for f in range(filas) for c in range(columnas)]
    return columnas, filas, puntos


def pedir(puntos, url=URL, extra=None):
    params = {
        "latitude": ",".join(f"{la:.2f}" for la, _ in puntos),
        "longitude": ",".join(f"{lo:.2f}" for _, lo in puntos),
        "current": "wind_speed_10m,wind_direction_10m",
        "wind_speed_unit": "ms", "timezone": "UTC",
        **(extra or {}),
    }
    req = urllib.request.Request(f"{url}?{urllib.parse.urlencode(params)}", headers=AGENTE)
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
    if len(datos) != len(puntos) or any("current" not in d for d in datos):
        raise ValueError("Open-Meteo devolvió una cantidad o forma de datos inesperada")
    return datos


def main() -> int:
    columnas, filas, puntos = cuadricula()
    u, v, hora = [], [], None
    try:
        for i in range(0, len(puntos), POR_PEDIDO):
            if i:
                time.sleep(PAUSA_S)
            for d in pedir(puntos[i:i + POR_PEDIDO]):
                act = d["current"]
                hora = hora or act["time"]
                vel, dire = act["wind_speed_10m"], act["wind_direction_10m"]
                # La dirección dice de dónde VIENE el viento: el vector apunta al lado contrario.
                rad = math.radians(dire)
                u.append(round(-vel * math.sin(rad), 2))
                v.append(round(-vel * math.cos(rad), 2))
    except urllib.error.HTTPError as e:
        print(f"Open-Meteo respondió {e.code}. Se conserva la copia anterior.")
        return 1
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        print(f"No se pudo conectar con Open-Meteo ({e}). Se conserva la copia anterior.")
        return 1
    except (ValueError, KeyError, TypeError, json.JSONDecodeError) as e:
        print(f"Respuesta inesperada ({e}). Se conserva la copia anterior.")
        return 1
    ruta = DATOS / "viento.json"
    ruta.write_text(json.dumps({
        "fuente": "Open-Meteo (CC BY 4.0), viento a 10 m del modelo de pronóstico",
        "copiado_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "hora_utc": hora, "oeste": OESTE, "norte": NORTE, "paso": PASO, "columnas": columnas, "filas": filas,
        "unidad": "m/s", "u": u, "v": v,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    vel_max = max(math.hypot(a, b) for a, b in zip(u, v))
    print(f"{len(u)} puntos, viento máximo {vel_max:.1f} m/s ({hora} UTC) → {ruta.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
