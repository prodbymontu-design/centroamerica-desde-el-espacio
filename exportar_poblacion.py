#!/usr/bin/env python3
"""Población por colonia y capa de densidad, desde WorldPop (cuadrícula de 100 m, CC BY 4.0).

Uso:  python3 exportar_poblacion.py [id_ciudad ...]      (requiere: pip install rasterio numpy pillow)
Correr DESPUÉS de exportar_ciudades.py (necesita los límites de las colonias).

Salida:
    data/ciudad-<id>-colonias.geojson  se agrega «poblacion» (estimada) a cada colonia
    data/ciudad-<id>-poblacion.png     densidad (personas por km²) en 4 clases, transparente donde no vive nadie
    data/ciudad-<id>-poblacion.json    límites de la imagen, clases, fuente, año, licencia y nota
    data/ciudad-<id>-resumen.json      se agrega el total estimado del recuadro y de las colonias

Honestidad: WorldPop es una ESTIMACIÓN modelada (censo + imágenes de satélite), no un conteo. Se redondea a la
centena y se muestra como «aproximada». Si el archivo no se puede bajar, el script se detiene y lo dice.
"""
import json, os, pathlib, sys, urllib.request
from datetime import datetime, timezone
import numpy as np
import rasterio
from rasterio.windows import from_bounds
from rasterio.features import geometry_mask
from PIL import Image

RAIZ = pathlib.Path(__file__).resolve().parent
DATA = RAIZ / "data"
CACHE = RAIZ / ".cache_ciudades" / "worldpop"
# Archivo de WorldPop para Honduras (población 2020, versión «constrained», 100 m). Si WorldPop lo mueve,
# cambia esta dirección o define la variable de entorno WORLDPOP_HND con la nueva.
URL = os.environ.get("WORLDPOP_HND", "https://data.worldpop.org/GIS/Population/Global_2000_2020_Constrained/2020/BSGM/HND/hnd_ppp_2020_constrained.tif")
ANIO = os.environ.get("WORLDPOP_ANIO", "2020")
FUENTE = f"WorldPop (www.worldpop.org), población estimada {ANIO}, cuadrícula de 100 m"
LICENCIA = "CC BY 4.0: WorldPop, Universidad de Southampton"
NOTA = ("Población estimada por un modelo (censo e imágenes de satélite), no es un conteo. "
        "Úsese como orden de magnitud; los valores se redondean a la centena.")
CLASES = [(1, 2000, (255, 235, 170, 110)), (2000, 6000, (255, 196, 110, 150)), (6000, 15000, (240, 130, 70, 175)), (15000, 1e9, (200, 70, 60, 200))]

def bajar():
    ruta = CACHE / URL.rsplit("/", 1)[-1]
    if ruta.exists(): return ruta
    ruta.parent.mkdir(parents=True, exist_ok=True); tmp = ruta.with_suffix(".parcial")
    print(f"   bajando WorldPop ({URL})…")
    try:
        req = urllib.request.Request(URL, headers={"User-Agent": "centroamerica-desde-el-espacio/1.0"})
        with urllib.request.urlopen(req, timeout=600) as r, open(tmp, "wb") as f:
            while True:
                b = r.read(1 << 20)
                if not b: break
                f.write(b)
    except Exception as e:
        sys.exit(f"No pude bajar WorldPop ({e}).\nRevisa la dirección en https://hub.worldpop.org (Honduras, población, 100 m) y córrelo con:\n"
                 f"  WORLDPOP_HND=<nueva dirección> WORLDPOP_ANIO=<año> python3 exportar_poblacion.py")
    tmp.rename(ruta); return ruta

def redondear(n):
    return int(round(n / 100.0) * 100)

def ciudad(c, archivo):
    s, w, n, e = c["recuadro"]
    with rasterio.open(archivo) as src:
        ventana = from_bounds(w, s, e, n, src.transform).round_offsets().round_lengths()
        pob = src.read(1, window=ventana, masked=True).astype("float64").filled(0)
        tr = src.window_transform(ventana)
    pob[pob < 0] = 0
    # Densidad: personas por km² según el área real de cada celda (cambia con la latitud)
    filas = np.arange(pob.shape[0])
    lat = tr.f + (filas + 0.5) * tr.e
    area_km2 = (abs(tr.a) * 111.32 * np.cos(np.radians(lat)))[:, None] * (abs(tr.e) * 110.54)
    dens = pob / area_km2
    rgba = np.zeros(pob.shape + (4,), dtype=np.uint8)
    for lo, hi, color in CLASES: rgba[(dens >= lo) & (dens < hi)] = color
    Image.fromarray(rgba, "RGBA").save(DATA / f"ciudad-{c['id']}-poblacion.png", optimize=True)
    total = float(pob.sum()); en_colonias = 0.0
    ruta = DATA / f"ciudad-{c['id']}-colonias.geojson"
    if ruta.exists():
        doc = json.loads(ruta.read_text())
        for f in doc["features"]:
            dentro = ~geometry_mask([f["geometry"]], out_shape=pob.shape, transform=tr, all_touched=False)
            p = float(pob[dentro].sum()); en_colonias += p
            f["properties"]["poblacion"] = redondear(p)
        doc["poblacion"] = {"fuente": FUENTE, "licencia": LICENCIA, "anio": ANIO, "nota": NOTA}
        ruta.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
    else:
        print("   (no hay colonias: corre exportar_ciudades.py primero para la población por colonia)")
    alto, ancho = pob.shape
    meta = {"fuente": FUENTE, "licencia": LICENCIA, "anio": ANIO, "nota": NOTA, "generado": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "limites": [[tr.f + tr.e * alto, tr.c], [tr.f, tr.c + tr.a * ancho]],
            "clases": [{"desde": lo, "hasta": None if hi >= 1e9 else hi, "unidad": "personas por km²"} for lo, hi, _ in CLASES],
            "total_recuadro": redondear(total), "total_colonias": redondear(en_colonias)}
    (DATA / f"ciudad-{c['id']}-poblacion.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1))
    for nombre, clave in ((f"ciudad-{c['id']}-resumen.json", None), ("ciudades.json", c["id"])):
        r_ruta = DATA / nombre
        if not r_ruta.exists(): continue
        r = json.loads(r_ruta.read_text())
        if clave is None:
            r["poblacion"] = {k: meta[k] for k in ("total_recuadro", "total_colonias", "anio", "fuente", "nota")}
        elif clave in r.get("ciudades", {}):
            r["ciudades"][clave]["capas"]["poblacion"] = {"archivo": f"data/ciudad-{c['id']}-poblacion.png", "meta": f"data/ciudad-{c['id']}-poblacion.json", "fuente": FUENTE, "actualizado": meta["generado"]}
            r["ciudades"][clave].setdefault("conteos", {})["poblacion_estimada"] = meta["total_recuadro"]
        r_ruta.write_text(json.dumps(r, ensure_ascii=False, indent=1))
    print(f"   población estimada en el recuadro: {meta['total_recuadro']:,} · dentro de colonias con límite: {meta['total_colonias']:,}".replace(",", "."))

def main():
    conf = json.loads((RAIZ / "ciudades.json").read_text())
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    elegidas = [c for c in conf["ciudades"] if (not args or c["id"] in args) and c.get("pais", "HN") == "HN"]
    if not elegidas: sys.exit("No hay ciudades de Honduras que procesar.")
    archivo = bajar()
    for c in elegidas:
        print(f"== {c['nombre']}"); ciudad(c, archivo)

if __name__ == "__main__":
    main()
