"""
Centroamérica desde el espacio: «Lo que ya no se ve» (para cielo.html)
=====================================================================

Genera:
  data/cielo_grupos.json   magnitudes V de las estrellas de seis constelaciones y de las Pléyades,
                           para contar cuántas quedan visibles con cada magnitud límite

Fuentes:
  - Estrellas: data/cielo.json (catálogo de Yale, generado por exportar_cielo.py).
  - Fronteras de las constelaciones: insumos/constelaciones_vi42.json, la tabla oficial de Delporte
    (1930) en el formato de Roman (1987), VizieR VI/42. Copiada de AstroMap, donde está verificada con
    145 estrellas; así los dos proyectos cuentan exactamente lo mismo.

Las fronteras se trazaron sobre el equinoccio de 1875: cada estrella (J2000) se precesa a B1875 con la
rutina de Herget del programa de Roman, sin cambiar una constante.

Uso:
  python exportar_cielo_grupos.py
"""

import json
import math
import pathlib

RAIZ = pathlib.Path(__file__).parent
CONSTELACIONES = ["Ori", "UMa", "Cru", "Sco", "Cas", "Leo"]   # reconocibles desde 13–16° N
PLEYADES = (56.75, 24.12, 1.0)                                  # centro (ra°, dec°) y radio (°) de M45
SEG_ARCO = math.pi / (180 * 3600)


def precesar(ra, dec, desde, hasta):
    """Precesión de Herget (Publ. Cincinnati Obs. 24, p. 9), como en VI/42 program.c. Radianes."""
    t = 0.001 * (hasta - desde)
    st = 0.001 * (desde - 1900)
    a = SEG_ARCO * t * (23042.53 + st * (139.75 + 0.06 * st) + t * (30.23 - 0.27 * st + 18.0 * t))
    b = SEG_ARCO * t * t * (79.27 + 0.66 * st + 0.32 * t) + a
    c = SEG_ARCO * t * (20046.85 - st * (85.33 + 0.37 * st) + t * (-42.67 - 0.37 * st - 41.8 * t))
    sa, sb, sc = math.sin(a), math.sin(b), math.sin(c)
    ca, cb, cc = math.cos(a), math.cos(b), math.cos(c)
    x = [math.cos(dec) * math.cos(ra), math.cos(dec) * math.sin(ra), math.sin(dec)]
    r = [
        [ca * cb * cc - sa * sb, -ca * sb - sa * cb * cc, -cb * sc],
        [sa * cb + ca * sb * cc, ca * cb - sa * sb * cc, -sb * sc],
        [ca * sc, -sa * sc, cc],
    ]
    y = [fila[0] * x[0] + fila[1] * x[1] + fila[2] * x[2] for fila in r]
    ra2 = math.atan2(y[1], y[0]) % (2 * math.pi)
    return ra2, math.asin(max(-1.0, min(1.0, y[2])))


def constelacion(franjas, ra_deg, dec_deg):
    """La primera franja que contiene el punto, en el orden del archivo (incluye borde sur y RA mínima)."""
    ra, dec = precesar(math.radians(ra_deg), math.radians(dec_deg), 2000, 1875)
    ra_h, dec_d = ra / (2 * math.pi) * 24, math.degrees(dec)
    for ra_min, ra_max, dec_min, abrev in franjas:
        if dec_min <= dec_d and ra_min <= ra_h < ra_max:
            return abrev
    return None


def separacion(ra1, dec1, ra2, dec2):
    d1, d2 = math.radians(dec1), math.radians(dec2)
    c = math.sin(d1) * math.sin(d2) + math.cos(d1) * math.cos(d2) * math.cos(math.radians(ra1 - ra2))
    return math.degrees(math.acos(max(-1.0, min(1.0, c))))


def main():
    franjas = json.loads((RAIZ / "insumos" / "constelaciones_vi42.json").read_text())["franjas"]
    estrellas = json.loads((RAIZ / "data" / "cielo.json").read_text())["estrellas"]
    grupos = {a: [] for a in CONSTELACIONES}
    pleyades = []
    for ra, dec, v, _ in estrellas:
        abrev = constelacion(franjas, ra, dec)
        if abrev in grupos:
            grupos[abrev].append(v)
        if separacion(ra, dec, PLEYADES[0], PLEYADES[1]) <= PLEYADES[2]:
            pleyades.append(v)
    salida = {
        "fuentes": {
            "estrellas": "Yale Bright Star Catalogue, 5.ª ed. (VizieR V/50)",
            "fronteras": "Delporte 1930 / Roman 1987, VizieR VI/42",
        },
        "constelaciones": {a: sorted(m) for a, m in grupos.items()},
        "pleyades": sorted(pleyades),
    }
    (RAIZ / "data" / "cielo_grupos.json").write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")))
    print("data/cielo_grupos.json:", {a: len(m) for a, m in grupos.items()}, "Pléyades", len(pleyades))


if __name__ == "__main__":
    main()
