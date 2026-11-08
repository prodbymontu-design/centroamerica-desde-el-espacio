"""
Centroamérica desde el espacio: lluvia pronosticada hora por hora (Open-Meteo)
=============================================================================

Guarda en data/lluvia_horas.json la lluvia de cada hora de las próximas 48 en la misma cuadrícula
de 0,5° que el viento (actualizar_viento.py). La usa la capa «Lluvia de las próximas 48 horas» de
plataforma.html, que la anima con una barra de tiempo.

Lo corre la tarea «Actualizar datos» cada 3 horas, con los focos y el viento; también a mano:
  python actualizar_lluvia_horaria.py

Sin claves. 273 puntos por ejecución, unas 2200 consultas al día: con lluvia por municipio (2300),
viento (2200) y oleaje (1100) suman unas 7800 de las 10 000 gratuitas.
Nunca escribe datos dudosos: si la respuesta no tiene la forma esperada, conserva el archivo anterior.
"""

import json
import sys
import time
import urllib.error

from actualizar_viento import DATOS, NORTE, OESTE, PASO, PAUSA_S, POR_PEDIDO, cuadricula, pedir

HORAS = 48
VARIABLES = {"hourly": "precipitation", "forecast_hours": str(HORAS), "current": "precipitation"}


def main() -> int:
    columnas, filas, puntos = cuadricula()
    mm, inicio = [[] for _ in range(HORAS)], None
    try:
        for i in range(0, len(puntos), POR_PEDIDO):
            if i:
                time.sleep(PAUSA_S)
            for d in pedir(puntos[i:i + POR_PEDIDO], extra=VARIABLES):
                horas = d["hourly"]["time"][:HORAS]
                lluvia = d["hourly"]["precipitation"][:HORAS]
                if len(horas) != HORAS or len(lluvia) != HORAS:
                    raise ValueError(f"se esperaban {HORAS} horas y llegaron {len(horas)}")
                inicio = inicio or horas[0]
                for h, v in enumerate(lluvia):
                    mm[h].append(None if v is None else round(v, 1))
    except urllib.error.HTTPError as e:
        print(f"Open-Meteo respondió {e.code}. Se conserva la copia anterior.")
        return 1
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        print(f"No se pudo conectar con Open-Meteo ({e}). Se conserva la copia anterior.")
        return 1
    except (ValueError, KeyError, TypeError, json.JSONDecodeError) as e:
        print(f"Respuesta inesperada ({e}). Se conserva la copia anterior.")
        return 1
    ruta = DATOS / "lluvia_horas.json"
    ruta.write_text(json.dumps({
        "fuente": "Open-Meteo (CC BY 4.0), lluvia por hora del modelo de pronóstico",
        "copiado_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "inicio_utc": inicio, "horas": HORAS, "unidad": "mm por hora",
        "oeste": OESTE, "norte": NORTE, "paso": PASO, "columnas": columnas, "filas": filas, "mm": mm,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    maxima = max((v for hora in mm for v in hora if v is not None), default=0)
    print(f"{len(puntos)} puntos × {HORAS} h desde {inicio} UTC, máximo {maxima} mm/h → {ruta.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
