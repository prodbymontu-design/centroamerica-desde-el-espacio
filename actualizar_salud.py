"""Virus respiratorios en Honduras y El Salvador: vigilancia centinela de la OMS (FluNet), por semana.

Fuente: OMS, FluNet (Global Influenza Surveillance and Response System), API pública sin clave:
  https://xmart-api-public.who.int/FLUMART/VIW_FNT
Solo sitios centinela (ORIGIN_SOURCE = SENTINEL): son los que muestrean igual cada semana y se pueden comparar.
Escribe data/salud_respiratorias.json. Solo usa la biblioteca estándar de Python.
"""
import datetime as dt
import json
import pathlib
import sys
import time
import urllib.parse
import urllib.request

API = "https://xmart-api-public.who.int/FLUMART/VIW_FNT"
PAISES = {"HND": "Honduras", "SLV": "El Salvador"}
SEMANAS = 104                     # dos años para ver la temporada pasada
SALIDA = pathlib.Path("data/salud_respiratorias.json")
CAMPOS = ["ISO_YEAR", "ISO_WEEK", "ISO_WEEKSTARTDATE", "SPEC_PROCESSED_NB", "INF_A", "INF_B", "INF_ALL", "RSV", "RSV_PROCESSED"]


def bajar(url, intentos=3):
    for i in range(intentos):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "centroamerica-desde-el-espacio (UNAH)", "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except Exception as e:
            print(f"  intento {i + 1}: {e}", file=sys.stderr)
            time.sleep(5 * (i + 1))
    return None


def entero(x):
    return int(x) if isinstance(x, (int, float)) else None


def main():
    desde = (dt.date.today() - dt.timedelta(weeks=SEMANAS)).isoformat()
    salida = {
        "fuente": "OMS, FluNet (vigilancia centinela de influenza y otros virus respiratorios)",
        "enlace": "https://www.who.int/tools/flunet",
        "licencia": "Datos de la OMS; uso no comercial citando a la OMS (CC BY-NC-SA 3.0 IGO)",
        "nota": "Muestras de sitios centinela analizadas en laboratorio. No son todos los casos del país: sirven para ver la tendencia. La última semana suele estar incompleta.",
        "generado_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "paises": {},
    }
    for codigo, nombre in PAISES.items():
        filtro = f"COUNTRY_CODE eq '{codigo}' and ORIGIN_SOURCE eq 'SENTINEL' and ISO_WEEKSTARTDATE ge {desde}"
        url = API + "?" + urllib.parse.urlencode({"$select": ",".join(CAMPOS), "$filter": filtro, "$orderby": "ISO_WEEKSTARTDATE asc", "$top": "500"}, quote_via=urllib.parse.quote)
        datos = bajar(url)
        if not datos or not isinstance(datos.get("value"), list):
            sys.exit(f"FluNet no respondió para {nombre}; se deja el archivo anterior.")
        semanas = []
        for v in datos["value"]:
            muestras = entero(v.get("SPEC_PROCESSED_NB"))
            if not muestras:
                continue
            semanas.append({
                "semana": f"{v['ISO_YEAR']}-S{v['ISO_WEEK']:02d}",
                "inicio": (v.get("ISO_WEEKSTARTDATE") or "")[:10],
                "muestras": muestras,
                "influenza": entero(v.get("INF_ALL")) or 0,
                "a": entero(v.get("INF_A")),
                "b": entero(v.get("INF_B")),
                "vsr": entero(v.get("RSV")),
                "vsr_muestras": entero(v.get("RSV_PROCESSED")),
            })
        if not semanas:
            sys.exit(f"FluNet sin semanas para {nombre}; se deja el archivo anterior.")
        salida["paises"][codigo] = {"nombre": nombre, "semanas": semanas}
        u = semanas[-1]
        print(f"{nombre}: {len(semanas)} semanas; última {u['semana']} ({u['inicio']}): {u['influenza']}/{u['muestras']} influenza")
    SALIDA.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Escrito {SALIDA} ({SALIDA.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
