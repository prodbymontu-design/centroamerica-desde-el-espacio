"""
Centroamérica desde el espacio: copia propia de hospitales y escuelas (OpenStreetMap)
===================================================================================

Genera `data/osm_health.json` y `data/osm_schools.json` con todos los hospitales,
clínicas, consultorios, escuelas y universidades de Honduras y El Salvador según
OpenStreetMap. Si esos archivos existen, plataforma.html los usa en lugar de
consultar Overpass en vivo (más rápido y no depende de que Overpass esté libre).

Uso (sin claves, sin instalar nada aparte de Python 3):
  python exportar_osm.py              # ambas capas
  python exportar_osm.py schools      # solo una (health o schools)

Respeta el uso justo de Overpass: hace dos consultas, una tras otra. Si responde
"at capacity" (502/504), espera unos minutos y vuelve a intentarlo.
Datos © colaboradores de OpenStreetMap, licencia ODbL: hay que citarlo.
"""

import json
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

OVERPASS = "https://overpass-api.de/api/interpreter"
PAISES = ("HN", "SV")  # códigos ISO 3166-1 de Honduras y El Salvador
CONSULTAS = {
    "health": '"amenity"~"^(hospital|clinic|doctors)$"',
    "schools": '"amenity"~"^(school|college|university)$"',
}
PAUSA_S = 10  # pausa entre consultas para no saturar el servicio
SALIDA = pathlib.Path(__file__).parent / "data"


def consulta(filtro: str) -> str:
    areas = "".join(f'area["ISO3166-1"="{p}"][admin_level=2]->.p{p};' for p in PAISES)
    cuerpo = "".join(f"nwr[{filtro}](area.p{p});" for p in PAISES)
    return f"[out:json][timeout:180];{areas}({cuerpo});out center tags;"


def descargar(q: str) -> dict:
    datos = urllib.parse.urlencode({"data": q}).encode()
    req = urllib.request.Request(OVERPASS, data=datos, headers={"User-Agent": "centroamerica-desde-el-espacio (UNAH)"})
    with urllib.request.urlopen(req, timeout=240) as r:
        return json.load(r)


def main() -> int:
    SALIDA.mkdir(exist_ok=True)
    pedidas = sys.argv[1:] or list(CONSULTAS)
    if any(p not in CONSULTAS for p in pedidas):
        print(f"Capas válidas: {', '.join(CONSULTAS)}")
        return 2
    for i, (nombre, filtro) in enumerate((n, CONSULTAS[n]) for n in pedidas):
        if i:
            time.sleep(PAUSA_S)
        print(f"Descargando {nombre}…")
        try:
            d = descargar(consulta(filtro))
        except urllib.error.HTTPError as e:
            print(f"  Overpass respondió {e.code}. Si es 429, 502 o 504, está saturado: reintenta en unos minutos.")
            return 1
        except urllib.error.URLError as e:
            print(f"  No se pudo conectar con Overpass: {e.reason}")
            return 1
        except (TimeoutError, OSError):
            print(f"  Overpass tardó demasiado. Reintenta más tarde solo esta capa: python exportar_osm.py {nombre}")
            return 1
        # Solo lo que usa el mapa: posición y algunas etiquetas.
        elementos = [
            {"type": e["type"], "id": e["id"],
             "lat": e.get("lat", e.get("center", {}).get("lat")),
             "lon": e.get("lon", e.get("center", {}).get("lon")),
             "tags": {k: v for k, v in e.get("tags", {}).items() if k in ("name", "amenity", "addr:city", "healthcare", "emergency")}}
            for e in d.get("elements", [])
        ]
        salida = {
            "fuente": "© colaboradores de OpenStreetMap (ODbL), vía Overpass API",
            "generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "osm_base": d.get("osm3s", {}).get("timestamp_osm_base"),
            "elements": [e for e in elementos if e["lat"] is not None],
        }
        ruta = SALIDA / f"osm_{nombre}.json"
        ruta.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"  {len(salida['elements'])} lugares → {ruta}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
