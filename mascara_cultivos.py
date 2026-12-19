"""Se corre una sola vez (o cuando cambien los límites): cuánta tierra de cultivo hay en cada celda de 1/12°
de la cuadrícula del índice de vegetación de Copernicus (fAPAR, VIIRS) y a qué departamento pertenece.

Zona agropecuaria: ESA WorldCover 2021 v200, clases 40 (cultivo) y 30 (pasto/hierba) (CC BY 4.0), leída a ~150 m desde sus vistas reducidas,
sin bajar los mosaicos completos. Salida: data/cultivos_celdas.json (pequeño; se guarda en el repositorio).
Requiere: numpy, rasterio.
"""
import json
import math
import pathlib

import numpy as np
import rasterio

DEPARTAMENTOS = pathlib.Path("data/departamentos.geojson")
SALIDA = pathlib.Path("data/cultivos_celdas.json")
PASO = 1 / 12                      # cuadrícula del fAPAR de Copernicus (Global Drought Observatory)
WC = "/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{}_Map.tif"
MUESTRAS = 2250                    # 3° / 2250 ≈ 150 m: unas 3.900 muestras por celda de 9 km
CULTIVO, PASTO, AGUA, SIN_DATO = 40, 30, 80, 0
# En las laderas de Honduras y El Salvador la milpa y el guamil casi nunca salen como «cultivo» en WorldCover
# (en Lempira, a 10 m, solo 0,4 %): salen como pasto o hierba. Por eso la zona agropecuaria es cultivo + pasto.


def mosaicos():
    for lat in (12, 15):
        for lon in (93, 90, 87, 84):
            yield f"N{lat:02d}W{lon:03d}", lat + 3, -lon


def celda(lat, lon):
    return int(math.floor((90 - lat) / PASO)), int(math.floor((lon + 180) / PASO))


def dentro(x, y, anillo):
    """Punto en polígono (rayo), vectorizado sobre x, y."""
    a = np.asarray(anillo, dtype=float)
    xi, yi, xj, yj = a[:, 0], a[:, 1], np.roll(a[:, 0], 1), np.roll(a[:, 1], 1)
    r = np.zeros(x.shape, bool)
    for k in range(len(a)):
        cruza = (yi[k] > y) != (yj[k] > y)
        if not cruza.any():
            continue
        xc = (xj[k] - xi[k]) * (y - yi[k]) / ((yj[k] - yi[k]) or 1e-12) + xi[k]
        r ^= cruza & (x < xc)
    return r


def main():
    tot, cul, agro = {}, {}, {}
    env = rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_TIMEOUT="30", GDAL_HTTP_MAX_RETRY="3")
    with env:
        for nombre, techo, oeste in mosaicos():
            try:
                with rasterio.open(WC.format(nombre)) as d:
                    a = d.read(1, out_shape=(MUESTRAS, MUESTRAS))
            except rasterio.errors.RasterioIOError:
                print("sin mosaico", nombre)            # solo mar: ESA no lo publica
                continue
            k = (np.arange(MUESTRAS) + 0.5) * 3 / MUESTRAS
            lat = techo - k[:, None] + 0 * k[None, :]
            lon = oeste + k[None, :] + 0 * k[:, None]
            tierra = (a != SIN_DATO) & (a != AGUA)
            ii = np.floor((90 - lat) / PASO).astype(int)[tierra]
            jj = np.floor((lon + 180) / PASO).astype(int)[tierra]
            clave = ii * 100000 + jj
            for peso, dic in ((None, tot), (a[tierra] == CULTIVO, cul), ((a[tierra] == CULTIVO) | (a[tierra] == PASTO), agro)):
                u, n = np.unique(clave if peso is None else clave[peso], return_counts=True)
                for k, c in zip(u.tolist(), n.tolist()):
                    dic[(k // 100000, k % 100000)] = dic.get((k // 100000, k % 100000), 0) + c
            print(nombre, int(tierra.sum()), "muestras de tierra,", int((a == CULTIVO).sum()), "de cultivo,", int((a == PASTO).sum()), "de pasto")
    claves = sorted(tot)
    ci = np.array([k[0] for k in claves]); cj = np.array([k[1] for k in claves])
    clat = 90 - (ci + 0.5) * PASO
    clon = -180 + (cj + 0.5) * PASO
    # Muestras por celda llena (tierra + mar) para saber qué parte de la celda es tierra
    llena = (3 / MUESTRAS / PASO) ** -2
    deps = json.loads(DEPARTAMENTOS.read_text())["features"]
    salida = {}
    for f in deps:
        p, g = f["properties"], f["geometry"]
        pols = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        en = np.zeros(len(claves), bool)
        for pol in pols:
            ext = np.asarray(pol[0])
            caja = (clon >= ext[:, 0].min() - PASO) & (clon <= ext[:, 0].max() + PASO) & (clat >= ext[:, 1].min() - PASO) & (clat <= ext[:, 1].max() + PASO)
            if not caja.any():
                continue
            d = np.zeros(len(claves), bool)
            d[caja] = dentro(clon[caja], clat[caja], pol[0])
            for hueco in pol[1:]:
                d[caja] &= ~dentro(clon[caja], clat[caja], hueco)
            en |= d
        aprox = False
        if not en.any():
            # Departamentos chicos o islas: la celda con tierra más cercana al centro del polígono
            ext = np.concatenate([np.asarray(pol[0]) for pol in pols])
            cx, cy = ext[:, 0].mean(), ext[:, 1].mean()
            en[int(np.argmin((clon - cx) ** 2 + (clat - cy) ** 2))] = True
            aprox = True
        celdas = [[int(ci[n]), int(cj[n]), round(cul.get(claves[n], 0) / tot[claves[n]], 4), round(agro.get(claves[n], 0) / tot[claves[n]], 4),
                   round(min(1, tot[claves[n]] / llena), 4)] for n in np.flatnonzero(en)]
        salida[p["codigo"]] = {"nombre": p["nombre"], "pais": p["pais"], "aprox": aprox, "celdas": celdas}
        km2 = lambda k: sum(c[k] * c[4] * (PASO * 111.32) ** 2 * math.cos(math.radians(90 - (c[0] + 0.5) * PASO)) for c in celdas)
        print(f'{p["codigo"]:7s} {p["nombre"][:22]:22s} celdas {len(celdas):4d}  cultivo ≈ {km2(2):6.0f} km²  agropecuaria ≈ {km2(3):6.0f} km²{"  (aprox)" if aprox else ""}')
    SALIDA.write_text(json.dumps({
        "fuente": "ESA WorldCover 10 m 2021 v200: clase 40 (cultivo) y 30 (pasto y hierba, donde cae la milpa de ladera), leída a ~150 m",
        "enlace": "https://esa-worldcover.org/",
        "licencia": "CC BY 4.0",
        "cuadricula": "1/12°, la del fAPAR de Copernicus (GDO); i = fila desde 90°N, j = columna desde 180°O",
        "campos": ["i", "j", "fraccion_cultivo", "fraccion_agropecuaria", "fraccion_tierra"],
        "departamentos": salida,
    }, ensure_ascii=False, separators=(",", ":")))
    print("listo:", SALIDA, SALIDA.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
