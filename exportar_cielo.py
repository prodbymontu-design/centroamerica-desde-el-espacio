"""
Centroamérica desde el espacio: el cielo que perdimos
=====================================================

Genera para cielo.html:
  data/cielo.json   estrellas a simple vista (catálogo de Yale, V ≤ 6,7) y, por municipio,
                    nombre, país, centro aproximado y luz media de 2014 y 2025

Fuentes:
  - Estrellas: Yale Bright Star Catalogue, 5.ª ed. (Hoffleit y Warren 1991), VizieR V/50.
    Posiciones J2000; la precesión hasta hoy (~0,3°) no se nota a simple vista.
  - Luz: data/noche_anual.json (NOAA VIIRS VCMSLCFG, mediana anual, media del municipio).
    2026 es parcial y no se usa. Generar antes con exportar_noche_anual.py.
  - Municipios: data/municipios.geojson (geoBoundaries ADM2), para el nombre y el centro.

La conversión luz → brillo del cielo → magnitud límite se hace en cielo.html, a la vista,
porque es una estimación y tiene que poder leerse junto a sus fuentes.

Uso:
  python exportar_cielo.py
"""

import json
import pathlib
import urllib.request

DATOS = pathlib.Path(__file__).parent / "data"
# El servidor principal de VizieR (Estrasburgo) a veces no responde; la réplica de Harvard es la misma base.
VIZIER = [
    "https://vizier.cds.unistra.fr/viz-bin/asu-tsv",
    "https://vizier.cfa.harvard.edu/viz-bin/asu-tsv",
]
CONSULTA = "?-source=V/50/catalog&-out=_RAJ2000,_DEJ2000,Vmag,B-V&-out.max=unlimited&-oc.form=d&Vmag=%3C6.7"
ANIO_ANTES, ANIO_HOY = 2014, 2025              # 2025: último año completo (2026 es parcial)


def estrellas():
    """[ra°, dec°, V, B−V] de cada estrella; B−V da el color (azul a rojo)."""
    for servidor in VIZIER:
        try:
            with urllib.request.urlopen(servidor + CONSULTA, timeout=60) as r:
                texto = r.read().decode("ascii")
            break
        except OSError as e:
            print(f"{servidor}: {e}")
    else:
        raise SystemExit("VizieR no respondió en ningún servidor")
    filas = []
    for linea in texto.splitlines():
        partes = linea.split("\t")
        if len(partes) != 4 or not partes[0].strip()[:1].isdigit():
            continue                                # cabeceras y comentarios
        ra, dec, v, bv = (p.strip() for p in partes)
        if not (ra and dec and v):
            continue
        filas.append([round(float(ra), 3), round(float(dec), 3), round(float(v), 2),
                      round(float(bv), 2) if bv else 0.6])
    filas.sort(key=lambda f: f[2])              # brillantes primero: se dibujan encima
    return filas


def centro(geometria):
    """Centroide del polígono más grande (por fórmula del área); basta para calcular el cielo."""
    poligonos = geometria["coordinates"] if geometria["type"] == "MultiPolygon" else [geometria["coordinates"]]
    mejor = (0, 0, 0)
    for anillos in poligonos:
        p = anillos[0]
        a = cx = cy = 0.0
        for (x0, y0), (x1, y1) in zip(p, p[1:]):
            k = x0 * y1 - x1 * y0
            a += k
            cx += (x0 + x1) * k
            cy += (y0 + y1) * k
        if abs(a) > abs(mejor[0]):
            mejor = (a, cx / (3 * a), cy / (3 * a))
    return round(mejor[2], 3), round(mejor[1], 3)


def municipios():
    noche = json.loads((DATOS / "noche_anual.json").read_text())
    i0, i1 = noche["anios"].index(ANIO_ANTES), noche["anios"].index(ANIO_HOY)
    geo = json.loads((DATOS / "municipios.geojson").read_text())
    salida = []
    for f in geo["features"]:
        if f["properties"]["n"] in ("Null", None, ""):   # cuerpos de agua sin nombre de geoBoundaries (SV)
            continue
        luz = noche["municipios"].get(f["id"], {}).get("luz")
        if not luz or luz[i0] is None or luz[i1] is None:
            continue
        lat, lon = centro(f["geometry"])
        salida.append([f["properties"]["n"], f["properties"]["p"], lat, lon, luz[i0], luz[i1]])
    salida.sort(key=lambda m: (m[0], m[1]))
    return salida


def main():
    e, m = estrellas(), municipios()
    datos = {
        "fuentes": {
            "estrellas": "Yale Bright Star Catalogue, 5.ª ed. (VizieR V/50), V ≤ 6,7",
            "luz": "NOAA VIIRS DNB VCMSLCFG, mediana anual, media del municipio (nW/cm²/sr)",
        },
        "anios": [ANIO_ANTES, ANIO_HOY],
        "columnas_municipio": ["nombre", "pais", "lat", "lon", f"luz{ANIO_ANTES}", f"luz{ANIO_HOY}"],
        "columnas_estrella": ["ra", "dec", "v", "bv"],
        "municipios": m,
        "estrellas": e,
    }
    (DATOS / "cielo.json").write_text(json.dumps(datos, ensure_ascii=False, separators=(",", ":")))
    print(f"data/cielo.json: {len(e)} estrellas, {len(m)} municipios")


if __name__ == "__main__":
    main()
