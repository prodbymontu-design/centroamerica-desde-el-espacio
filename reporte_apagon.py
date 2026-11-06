"""
Centroamérica desde el espacio: reporte satelital de apagones tras un desastre
=============================================================================

Genera data/reporte_apagon.json: para cada municipio de Honduras y El Salvador, cuánta luz se ve en
las noches despejadas DESPUÉS de una fecha (huracán, sismo, inundación) frente a las noches
despejadas de los 30 días ANTES. Es el método de Eta e Iota (exportar_municipios.py) para cualquier fecha.

Uso (cuando COPECO o la prensa lo pidan; Black Marble llega a Earth Engine con ~3 días de retraso):
  python reporte_apagon.py --project maps-513613 --fecha 2026-11-04 --nombre "Tormenta X"
  python reporte_apagon.py --project maps-513613 --fecha 2020-11-04 --nombre "Eta (ejemplo)" --dias 14

Fuente: NASA Black Marble VNP46A2 (DNB_BRDF_Corrected_NTL: corregida por ángulo, luna y nubes),
solo píxeles de alta calidad y solo zonas iluminadas el año anterior. Las nubes de un huracán tapan
las primeras noches: el reporte dice cuántas noches despejadas hubo y no inventa las que faltan.
"""

import argparse
import datetime as dt
import json
import statistics
import time

import ee

from exportar_municipios import (BLACK_MARBLE, ESCALA_LUZ_M, MIN_LUZ_BASE, MIN_VALIDO, PAISES, SALIDA, UMBRAL_ZONA_LUZ,
                                 anual, con_reintentos, municipios, redondo)
from nombres_municipios import nombre

DIAS_ANTES = 30
NOCHES_BASE_MIN = 5
PLAZO_MS = 180_000


def noches(fc, desde, hasta, zonas):
    """Luz media por municipio y noche (solo noches con ≥ MIN_VALIDO de las zonas iluminadas despejado)."""
    col = ee.ImageCollection(BLACK_MARBLE).filterDate(desde.isoformat(), hasta.isoformat())

    def diaria(img):
        bueno = img.select("Mandatory_Quality_Flag").lte(1)
        luz = img.select("DNB_BRDF_Corrected_NTL").updateMask(bueno.And(zonas)).rename("luz")
        valido = bueno.unmask(0).updateMask(zonas).rename("valido")
        return luz.addBands(valido).set("fecha", img.date().format("YYYY-MM-dd"))

    serie, d = {}, desde
    while d < hasta:                                    # por semanas: 570 municipios × 7 noches < 5000 resultados
        fin = min(d + dt.timedelta(days=7), hasta)
        consulta = (col.filterDate(d.isoformat(), fin.isoformat()).map(diaria)
                    .map(lambda img: img.reduceRegions(collection=fc, reducer=ee.Reducer.mean(), scale=ESCALA_LUZ_M, tileScale=4)
                         .map(lambda f: f.set("fecha", img.get("fecha"))))
                    .flatten())
        for f in con_reintentos(lambda: consulta.getInfo()["features"], d.isoformat()):
            p = f["properties"]
            if (p.get("valido") or 0) >= MIN_VALIDO and p.get("luz") is not None:
                serie.setdefault(p["id"], {})[p["fecha"]] = p["luz"]
        print(f"  {d} a {fin}", flush=True)
        d = fin
    return serie


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ap.add_argument("--fecha", required=True, help="día del impacto (AAAA-MM-DD)")
    ap.add_argument("--nombre", required=True, help="nombre del evento, tal como se mostrará")
    ap.add_argument("--dias", type=int, default=10, help="noches después del impacto a revisar")
    a = ap.parse_args()
    ee.Initialize(project=a.project)
    ee.data.setDeadline(PLAZO_MS)
    impacto = dt.date.fromisoformat(a.fecha)
    hasta = min(impacto + dt.timedelta(days=a.dias), dt.date.today())
    fc = municipios().select(["id", "shapeName", "shapeGroup"])
    zonas = anual(impacto.year - 1).gt(UMBRAL_ZONA_LUZ)
    ultima = ee.Date(ee.ImageCollection(BLACK_MARBLE).aggregate_max("system:time_start")).format("YYYY-MM-dd").getInfo()
    print(f"{a.nombre}: impacto {impacto}; Black Marble disponible hasta {ultima}", flush=True)
    serie = noches(fc, impacto - dt.timedelta(days=DIAS_ANTES), hasta, zonas)
    nombres = {f["properties"]["id"]: (f["properties"]["shapeName"], PAISES[f["properties"]["shapeGroup"]])
               for f in con_reintentos(lambda: fc.getInfo()["features"], "nombres")}
    salida = {}
    for i, s in serie.items():
        antes = sorted(v for d, v in s.items() if d < impacto.isoformat())
        despues = sorted((d, v) for d, v in s.items() if d >= impacto.isoformat())
        if len(antes) < NOCHES_BASE_MIN or statistics.median(antes) < MIN_LUZ_BASE or i not in nombres:
            continue
        base = statistics.median(antes)
        p10 = antes[int(.1 * (len(antes) - 1))]
        pct = lambda v: round(100 * v / base)
        n, pais = nombres[i]
        salida[i] = {"n": nombre(n, pais), "p": pais, "base": redondo(base), "rango_bajo": pct(p10), "noches_antes": len(antes),
                     "despues": [[d, pct(v)] for d, v in despues],
                     # La primera noche despejada muestra el golpe; la mediana, si duró (en Eta, La Lima: 40 % y luego 116 %).
                     "primera": [despues[0][0], pct(despues[0][1])] if despues else None,
                     "mediana_despues": pct(statistics.median([v for _, v in despues])) if despues else None}
    def peor(m):
        return min(m["primera"][1], m["mediana_despues"]) if m["primera"] else None
    afectados = sorted((m for m in salida.values() if peor(m) is not None and peor(m) < m["rango_bajo"]), key=peor)
    for m in salida.values():
        m["afectado"] = peor(m) is not None and peor(m) < m["rango_bajo"]
    (SALIDA / "reporte_apagon.json").write_text(json.dumps({
        "evento": a.nombre, "impacto": a.fecha, "hasta": hasta.isoformat(), "datos_hasta": ultima,
        "generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "fuente": "NASA Black Marble VNP46A2 (DNB_BRDF_Corrected_NTL) vía Google Earth Engine",
        "metodo": f"Luz de las noches despejadas desde el impacto frente a la mediana de las {DIAS_ANTES} noches anteriores (mínimo {NOCHES_BASE_MIN} despejadas), solo en zonas iluminadas el año anterior. 'Bajo lo normal': la primera noche despejada o la mediana de después por debajo del percentil 10 de antes.",
        "afectados": len(afectados), "municipios": salida,
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"→ data/reporte_apagon.json: {len(salida)} municipios con base; {len(afectados)} bajo lo normal")
    for m in afectados[:10]:
        print(f"   {m['n']} ({m['p']}): primera noche {m['primera'][1]} % ({m['primera'][0]}), mediana {m['mediana_despues']} % ({len(m['despues'])} noches)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
