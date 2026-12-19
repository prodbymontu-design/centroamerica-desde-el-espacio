"""Cosechas de maíz y frijol en Honduras y El Salvador: verdor de la zona agropecuaria comparado con lo normal,
por departamento, cada 10 días.

Verdor: anomalía de fAPAR (fracción de luz que absorbe la vegetación para crecer) del Observatorio Mundial de Sequía
de Copernicus (JRC GDO), satélite VIIRS, 1/12°, publicada en HDX con licencia CC BY 4.0, sin clave:
  https://data.humdata.org/dataset/hnd-anomalies-fapar-viirs  ·  .../slv-anomalies-fapar-viirs
La anomalía está estandarizada: 0 es lo normal para esa década del año; −1 es una desviación típica por debajo.

Zona agropecuaria: data/cultivos_celdas.json (ESA WorldCover 2021, cultivo + pasto/hierba; ver mascara_cultivos.py).
Cada celda pesa según cuánta zona agropecuaria tiene y su área. Escribe data/cosechas.json.
Requiere: numpy, rasterio.
"""
import datetime as dt
import io
import json
import math
import pathlib
import re
import sys
import time
import urllib.request
import zipfile

import numpy as np
import rasterio
from rasterio.io import MemoryFile

CKAN = "https://data.humdata.org/api/3/action/package_show?id={}-anomalies-fapar-viirs"
PAISES = {"HN": "hnd", "SV": "slv"}
CELDAS = pathlib.Path("data/cultivos_celdas.json")
SALIDA = pathlib.Path("data/cosechas.json")
DECADAS = 36                       # un año: se ve el ciclo de Primera, Postrera y Apante
ESTRES = -1.0                      # una desviación típica por debajo de lo normal
PASO = 1 / 12


def bajar(url, intentos=3, json_=False):
    for i in range(intentos):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "centroamerica-desde-el-espacio (UNAH)"})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r) if json_ else r.read()
        except Exception as e:
            print(f"  intento {i + 1}: {e}", file=sys.stderr)
            time.sleep(5 * (i + 1))
    return None


def rejillas(cod):
    """Devuelve {fecha: (matriz, fila0, col0, provisional)} de los dos últimos años publicados."""
    meta = bajar(CKAN.format(cod), json_=True)
    if not meta or not meta.get("success"):
        raise SystemExit(f"No se pudo leer HDX para {cod}")
    recursos = sorted((r for r in meta["result"]["resources"] if r["name"].endswith("_t.zip")), key=lambda r: r["name"], reverse=True)[:2]
    salida = {}
    for r in recursos:
        z = bajar(r["url"])
        if not z:
            continue
        with zipfile.ZipFile(io.BytesIO(z)) as zf:
            nombres = [n for n in zf.namelist() if n.endswith(".tif")]
            # Varias versiones de la misma década: la final (zNN) manda sobre la provisional (pNN); dentro de cada tipo, la más nueva.
            mejor = {}
            for n in nombres:
                m = re.search(r"_(\d{8})_t_\d+_([pz])(\d+)\.tif$", n)
                if not m:
                    continue
                clave = (m.group(2) == "z", int(m.group(3)))
                if m.group(1) not in mejor or clave > mejor[m.group(1)][0]:
                    mejor[m.group(1)] = (clave, n)
            for fecha, ((final, _), n) in mejor.items():
                with MemoryFile(zf.read(n)) as mf, mf.open() as d:
                    a = d.read(1).astype("float32")
                    if d.nodata is not None:
                        a[a == d.nodata] = np.nan
                    fila0 = round((90 - d.bounds.top) / PASO)
                    col0 = round((d.bounds.left + 180) / PASO)
                salida[f"{fecha[:4]}-{fecha[4:6]}-{fecha[6:]}"] = (a, fila0, col0, not final)
    return salida


def r1(x):
    return None if x is None or not math.isfinite(x) else round(float(x), 2)


def main():
    celdas = json.loads(CELDAS.read_text())
    por_pais = {p: rejillas(c) for p, c in PAISES.items()}
    fechas = sorted(set.intersection(*(set(v) for v in por_pais.values())))[-DECADAS:]
    if not fechas:
        raise SystemExit("Sin décadas en común entre los dos países")
    deps, nacional = {}, {p: {"a": [], "e": []} for p in PAISES}
    acum = {p: [[0.0, 0.0, 0.0] for _ in fechas] for p in PAISES}   # suma w·a, suma w, suma w en estrés
    for cod, d in celdas["departamentos"].items():
        c = np.array(d["celdas"], dtype=float)
        i, j, fcul, fagro, ftierra = c.T
        area = (PASO * 111.32) ** 2 * np.cos(np.radians(90 - (i + 0.5) * PASO)) * ftierra
        wa, wc = fagro * area, fcul * area
        fila = {"n": d["nombre"], "p": d["pais"], "agro_km2": round(float(wa.sum())), "cult_km2": round(float(wc.sum())),
                "aprox": d["aprox"], "a": [], "e": [], "c": [], "cob": []}
        for k, f in enumerate(fechas):
            a, f0, c0, _ = por_pais[d["pais"]][f]
            ii, jj = i.astype(int) - f0, j.astype(int) - c0
            ok = (ii >= 0) & (ii < a.shape[0]) & (jj >= 0) & (jj < a.shape[1])
            v = np.full(len(i), np.nan, dtype="float32")
            v[ok] = a[ii[ok], jj[ok]]
            m = np.isfinite(v)
            sa, sc = wa[m].sum(), wc[m].sum()
            fila["a"].append(r1((wa[m] * v[m]).sum() / sa) if sa > 0 else None)
            fila["e"].append(round(100 * wa[m][v[m] <= ESTRES].sum() / sa) if sa > 0 else None)
            fila["c"].append(r1((wc[m] * v[m]).sum() / sc) if sc > 1 else None)
            fila["cob"].append(round(100 * sa / wa.sum()) if wa.sum() > 0 else 0)
            if sa > 0:
                t = acum[d["pais"]][k]
                t[0] += (wa[m] * v[m]).sum(); t[1] += sa; t[2] += wa[m][v[m] <= ESTRES].sum()
        deps[cod] = fila
    for p in PAISES:
        for s, w, e in acum[p]:
            nacional[p]["a"].append(r1(s / w) if w else None)
            nacional[p]["e"].append(round(100 * e / w) if w else None)
    salida = {
        "fuente": "Copernicus, Observatorio Mundial de Sequía (JRC GDO): anomalía de fAPAR, VIIRS, cada 10 días",
        "enlace": "https://data.humdata.org/dataset/hnd-anomalies-fapar-viirs",
        "enlace_sv": "https://data.humdata.org/dataset/slv-anomalies-fapar-viirs",
        "licencia": "CC BY 4.0",
        "mascara": celdas["fuente"],
        "nota": "Anomalía estandarizada: 0 es lo normal para esa época del año; −1 es una desviación típica por debajo (estrés). "
                "Mide el verdor, no la cosecha: un cultivo verde puede rendir poco y uno seco puede estar ya cosechado.",
        "umbral_estres": ESTRES,
        "generado_utc": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "decadas": fechas,
        "provisional": [any(por_pais[p][f][3] for p in PAISES) for f in fechas],
        "pais": nacional,
        "departamentos": deps,
    }
    SALIDA.write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")))
    u = fechas[-1]
    print(f"{len(fechas)} décadas, última {u}{' (provisional)' if salida['provisional'][-1] else ''}; {len(deps)} departamentos")
    for p in PAISES:
        print(f"  {p}: anomalía {nacional[p]['a'][-1]} · {nacional[p]['e'][-1]} % de la zona agropecuaria en estrés")
    peores = sorted((f for f in deps.values() if f["a"][-1] is not None), key=lambda f: f["a"][-1])[:6]
    for f in peores:
        print(f"  {f['p']} {f['n']:22s} {f['a'][-1]:+.2f}  estrés {f['e'][-1]} %  cobertura {f['cob'][-1]} %")


if __name__ == "__main__":
    main()
