#!/usr/bin/env python3
"""Pendiente del terreno por ciudad (susceptibilidad INDICATIVA a deslizamientos), desde Copernicus DEM GLO-30.

Uso:  python3 exportar_pendiente.py [id_ciudad ...]      (requiere: pip install rasterio numpy)
Antes conviene haber corrido exportar_ciudades.py: así se agrega a cada colonia qué parte de su área es empinada.

Salida:
    data/ciudad-<id>-pendiente.png    capa de color (transparente donde la pendiente es baja)
    data/ciudad-<id>-pendiente.json   límites de la imagen, clases, fuente, licencia y nota
    data/ciudad-<id>-colonias.geojson se le agregan pend_media_pct y pend_alta_pct a cada colonia

Fuente: Copernicus DEM GLO-30 en AWS Open Data (s3://copernicus-dem-30m, sin clave).
Licencia: uso libre con atribución (licencia de Copernicus DEM GLO-30, ESA/Unión Europea).
Honestidad: el DEM es un modelo de SUPERFICIE (incluye edificios y árboles). Para reducir pendientes falsas por
edificios se promedia a ~90 m antes de calcular. Esto NO es una zona de riesgo oficial.
"""
import json, math, pathlib, sys, urllib.request
from datetime import datetime, timezone
import numpy as np
import rasterio
from rasterio.merge import merge
from rasterio.features import geometry_mask
from PIL import Image

RAIZ = pathlib.Path(__file__).resolve().parent
DATA = RAIZ / "data"
CACHE = RAIZ / ".cache_ciudades" / "dem"
BASE = "https://copernicus-dem-30m.s3.amazonaws.com"
FUENTE = "Copernicus DEM GLO-30 (ESA / Unión Europea), vía AWS Open Data"
ATRIBUCION = ("Contiene información modificada de Copernicus DEM GLO-30 © DLR e.V. 2010-2014 y © Airbus Defence and Space "
              "GmbH 2014-2018, provisto bajo COPERNICUS por la Unión Europea y la ESA")
CLASES = [{"clase": "media", "desde_grados": 15, "hasta_grados": 30, "color": "#F2B045"},
          {"clase": "alta", "desde_grados": 30, "hasta_grados": 90, "color": "#E8463A"}]
NOTA = ("Susceptibilidad indicativa por pendiente, no es una zona de riesgo oficial. Calculada de un modelo de superficie "
        "(incluye edificios y árboles) promediado a unos 90 m. Siga las indicaciones de COPECO.")
AGREGAR = 3   # 3 × 3 celdas de ~30 m ≈ 90 m

def nombre_tesela(lat, lon):
    ns, ew = ("N" if lat >= 0 else "S"), ("E" if lon >= 0 else "W")
    return f"Copernicus_DSM_COG_10_{ns}{abs(lat):02d}_00_{ew}{abs(lon):03d}_00_DEM"

def teselas(recuadro):
    s, w, n, e = recuadro
    return [nombre_tesela(la, lo) for la in range(math.floor(s), math.floor(n) + 1) for lo in range(math.floor(w), math.floor(e) + 1)]

def bajar(nombre):
    ruta = CACHE / f"{nombre}.tif"
    if not ruta.exists():
        ruta.parent.mkdir(parents=True, exist_ok=True)
        url = f"{BASE}/{nombre}/{nombre}.tif"
        print(f"   bajando {nombre}…")
        req = urllib.request.Request(url, headers={"User-Agent": "centroamerica-desde-el-espacio/1.0"})
        with urllib.request.urlopen(req, timeout=300) as r, open(ruta, "wb") as f:
            while True:
                b = r.read(1 << 20)
                if not b: break
                f.write(b)
    return ruta

def pendiente(c):
    s, w, n, e = c["recuadro"]
    fuentes = [rasterio.open(bajar(t)) for t in teselas(c["recuadro"])]
    alto, tr = merge(fuentes, bounds=(w, s, e, n))
    for f in fuentes: f.close()
    z = alto[0].astype("float64")
    z[z < -100] = np.nan
    # Promedio a ~90 m (reduce los «escalones» de edificios y copas de árboles)
    h, wd = (z.shape[0] // AGREGAR) * AGREGAR, (z.shape[1] // AGREGAR) * AGREGAR
    z = np.nanmean(z[:h, :wd].reshape(h // AGREGAR, AGREGAR, wd // AGREGAR, AGREGAR), axis=(1, 3))
    lat_c = (s + n) / 2
    dy = abs(tr.e) * AGREGAR * 110540.0
    dx = tr.a * AGREGAR * 111320.0 * math.cos(math.radians(lat_c))
    gy, gx = np.gradient(z, dy, dx)
    grados = np.degrees(np.arctan(np.hypot(gx, gy)))
    # Filas de norte a sur, como en el mosaico original
    transformada = rasterio.Affine(tr.a * AGREGAR, 0, w, 0, tr.e * AGREGAR, n)
    return grados, transformada

def imagen(grados, ruta):
    rgba = np.zeros(grados.shape + (4,), dtype=np.uint8)
    media = (grados >= 15) & (grados < 30); alta = grados >= 30
    rgba[media] = (242, 176, 69, 150); rgba[alta] = (232, 70, 58, 190)
    Image.fromarray(rgba, "RGBA").save(ruta, optimize=True)
    return {"media": int(media.sum()), "alta": int(alta.sum()), "total": int(np.isfinite(grados).sum())}

def por_colonia(c, grados, transformada):
    ruta = DATA / f"ciudad-{c['id']}-colonias.geojson"
    if not ruta.exists():
        print("   (no hay colonias todavía: corre exportar_ciudades.py para el detalle por colonia)")
        return None
    doc = json.loads(ruta.read_text()); n_alta = 0
    for f in doc["features"]:
        dentro = ~geometry_mask([f["geometry"]], out_shape=grados.shape, transform=transformada, all_touched=True)
        celdas = grados[dentro & np.isfinite(grados)]
        if celdas.size == 0:
            f["properties"]["pend_media_pct"] = f["properties"]["pend_alta_pct"] = None; continue
        f["properties"]["pend_media_pct"] = round(float(((celdas >= 15) & (celdas < 30)).mean() * 100), 1)
        f["properties"]["pend_alta_pct"] = round(float((celdas >= 30).mean() * 100), 1)
        if f["properties"]["pend_alta_pct"] >= 25: n_alta += 1
    doc["pendiente"] = {"fuente": FUENTE, "nota": NOTA}
    ruta.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")))
    return n_alta

def main():
    conf = json.loads((RAIZ / "ciudades.json").read_text())
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    for c in [x for x in conf["ciudades"] if not args or x["id"] in args]:
        print(f"== {c['nombre']}")
        grados, transformada = pendiente(c)
        conteo = imagen(grados, DATA / f"ciudad-{c['id']}-pendiente.png")
        n_alta = por_colonia(c, grados, transformada)
        s, w, n, e = c["recuadro"]
        alto_img, ancho_img = grados.shape
        meta = {"fuente": FUENTE, "atribucion": ATRIBUCION, "licencia": "Licencia de Copernicus DEM GLO-30: uso libre con atribución",
                "generado": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "nota": NOTA, "clases": CLASES,
                "limites": [[transformada.f + transformada.e * alto_img, transformada.c], [transformada.f, transformada.c + transformada.a * ancho_img]],
                "celda_m": round(abs(transformada.e) * 110540), "pct_area": {k: round(conteo[k] / max(conteo["total"], 1) * 100, 1) for k in ("media", "alta")},
                "colonias_con_25pct_o_mas_alta": n_alta}
        (DATA / f"ciudad-{c['id']}-pendiente.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1))
        resumen = DATA / f"ciudad-{c['id']}-resumen.json"
        if resumen.exists():
            r = json.loads(resumen.read_text()); r["pendiente"] = {k: meta[k] for k in ("pct_area", "colonias_con_25pct_o_mas_alta", "fuente", "nota")}
            resumen.write_text(json.dumps(r, ensure_ascii=False, indent=1))
        indice = DATA / "ciudades.json"
        if indice.exists():
            i = json.loads(indice.read_text())
            if c["id"] in i.get("ciudades", {}):
                i["ciudades"][c["id"]]["capas"]["pendiente"] = {"archivo": f"data/ciudad-{c['id']}-pendiente.png", "meta": f"data/ciudad-{c['id']}-pendiente.json", "fuente": FUENTE, "actualizado": meta["generado"]}
                indice.write_text(json.dumps(i, ensure_ascii=False, indent=1))
        print(f"   pendiente media: {meta['pct_area']['media']} % del área · alta: {meta['pct_area']['alta']} % · colonias con ≥25 % de pendiente alta: {n_alta}")

if __name__ == "__main__":
    main()
