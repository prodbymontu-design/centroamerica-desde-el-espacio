"""
Centroamérica desde el espacio: oleaje actual en el mar (Open-Meteo Marine)
==========================================================================

Guarda en data/olas.json la altura, la dirección y el periodo de las olas, y la corriente marina
de superficie, en la misma cuadrícula de 0,5° que el viento. Lo usan las capas «Oleaje» (frentes de
ola) y «Corrientes del mar» (partículas que siguen la corriente) de plataforma.html. Las dos variables
de corriente van en el mismo pedido: no suman consultas.

Lo corre la tarea «Actualizar datos» cada 6 horas; también a mano:
  python actualizar_olas.py

Sin claves. 273 puntos por ejecución, unas 1100 consultas al día; con la lluvia (2300) y el
viento (2200) quedan dentro del límite gratuito de 10 000. En tierra el modelo devuelve vacío:
esas celdas quedan en null. Si la respuesta no tiene la forma esperada, conserva el archivo
anterior y termina con error.
"""

import json
import math
import sys
import time
import urllib.error

from actualizar_viento import DATOS, NORTE, OESTE, PASO, PAUSA_S, POR_PEDIDO, cuadricula, pedir

URL = "https://marine-api.open-meteo.com/v1/marine"
VARIABLES = {"current": "wave_height,wave_direction,wave_period,ocean_current_velocity,ocean_current_direction"}
KMH_A_MS = 1 / 3.6


def main() -> int:
    columnas, filas, puntos = cuadricula()
    altura, u, v, periodo, cu, cv, hora = [], [], [], [], [], [], None
    try:
        for i in range(0, len(puntos), POR_PEDIDO):
            if i:
                time.sleep(PAUSA_S)
            for d in pedir(puntos[i:i + POR_PEDIDO], URL, VARIABLES):
                act = d["current"]
                hora = hora or act["time"]
                h, dire, per = act["wave_height"], act["wave_direction"], act["wave_period"]
                # La corriente sí va hacia donde indica su dirección (convención oceanográfica); llega en km/h.
                vel, cdir = act.get("ocean_current_velocity"), act.get("ocean_current_direction")
                if vel is None or cdir is None:
                    cu.append(None); cv.append(None)
                else:
                    crad = math.radians(cdir)
                    cu.append(round(vel * KMH_A_MS * math.sin(crad), 3))
                    cv.append(round(vel * KMH_A_MS * math.cos(crad), 3))
                if h is None or dire is None:
                    altura.append(None); u.append(None); v.append(None); periodo.append(None)
                    continue
                # La dirección dice de dónde VIENEN las olas: el vector unitario apunta hacia donde van.
                rad = math.radians(dire)
                altura.append(round(h, 2))
                u.append(round(-math.sin(rad), 3))
                v.append(round(-math.cos(rad), 3))
                periodo.append(round(per, 1) if per is not None else None)
    except urllib.error.HTTPError as e:
        print(f"Open-Meteo Marine respondió {e.code}. Se conserva la copia anterior.")
        return 1
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        print(f"No se pudo conectar con Open-Meteo Marine ({e}). Se conserva la copia anterior.")
        return 1
    except (ValueError, KeyError, TypeError, json.JSONDecodeError) as e:
        print(f"Respuesta inesperada ({e}). Se conserva la copia anterior.")
        return 1
    mar = [h for h in altura if h is not None]
    if not mar:
        print("Ninguna celda con oleaje: respuesta dudosa. Se conserva la copia anterior.")
        return 1
    ruta = DATOS / "olas.json"
    ruta.write_text(json.dumps({
        "fuente": "Open-Meteo Marine (CC BY 4.0), oleaje medio del modelo de pronóstico",
        "copiado_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "hora_utc": hora, "oeste": OESTE, "norte": NORTE, "paso": PASO, "columnas": columnas, "filas": filas,
        "campos": {"altura": "m", "u": "dirección hacia donde van (unitario)", "v": "ídem", "periodo": "s",
                   "corriente_u": "m/s hacia el este", "corriente_v": "m/s hacia el norte"},
        "altura": altura, "u": u, "v": v, "periodo": periodo, "corriente_u": cu, "corriente_v": cv,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(mar)} celdas de mar de {len(altura)}, ola máxima {max(mar):.1f} m ({hora} UTC) → {ruta.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
