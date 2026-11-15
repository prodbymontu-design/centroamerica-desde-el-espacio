"""
Centroamérica desde el espacio: fallas activas y volcanes
========================================================

Genera data/fallas_volcanes.json para la herramienta «Fallas y volcanes» de plataforma.html:
  - Volcanes del Holoceno (últimos ~11 700 años) del Global Volcanism Program del Smithsonian
    (servicio WFS público). Se guardan solo nombre, tipo, última erupción, altura y el enlace a la
    ficha; los textos del Smithsonian no se copian.
  - Fallas activas de la base global de GEM (GEM Global Active Faults, que para Centroamérica incluye
    la base CCAF de Styron et al., 2020), recortadas a la región. Licencia CC BY-SA 4.0: este archivo
    derivado queda bajo la misma licencia.

Uso:
  python exportar_fallas_volcanes.py
"""

import json
import pathlib
import time
import urllib.parse
import urllib.request

DATOS = pathlib.Path(__file__).parent / "data"
CAJA = (-90.5, 12.5, -82.5, 17.5)
VOLCANES = ("https://webservices.volcano.si.edu/geoserver/GVP-VOTW/ows?" + urllib.parse.urlencode({
    "service": "WFS", "version": "1.0.0", "request": "GetFeature", "typeName": "GVP-VOTW:Smithsonian_VOTW_Holocene_Volcanoes",
    "outputFormat": "application/json", "bbox": f"{CAJA[0]},{CAJA[1]},{CAJA[2]},{CAJA[3]},EPSG:4326"}))
FALLAS = "https://raw.githubusercontent.com/GEMScienceTools/gem-global-active-faults/master/geojson/gem_active_faults_harmonized.geojson"
DECIMALES = 4
AGENTE = {"User-Agent": "centroamerica-desde-el-espacio (UNAH)"}


# El Smithsonian escribe los nombres sin tildes
TILDES = {"San Cristobal": "San Cristóbal", "Concepcion": "Concepción", "Cosiguina": "Cosigüina", "Atitlan": "Atitlán", "Toliman": "Tolimán", "Santa Maria": "Santa María", "Tacana": "Tacaná", "Poas": "Poás", "Irazu": "Irazú", "Rincon de la Vieja": "Rincón de la Vieja", "Usulutan": "Usulután"}


def bajar(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=AGENTE), timeout=300) as r:
        return json.load(r)


def en_caja(coords):
    return any(CAJA[0] <= x <= CAJA[2] and CAJA[1] <= y <= CAJA[3] for x, y, *_ in coords)


def lineas(geom):
    return [geom["coordinates"]] if geom["type"] == "LineString" else geom["coordinates"] if geom["type"] == "MultiLineString" else []


def main():
    print("Volcanes (Smithsonian GVP)…", flush=True)
    volcanes = []
    for f in bajar(VOLCANES)["features"]:
        p = f["properties"]
        volcanes.append({"n": TILDES.get(p["Volcano_Name"], p["Volcano_Name"]), "pais": p["Country"], "tipo": p["Primary_Volcano_Type"],
                         "ultima": p.get("Last_Eruption_Year"), "alt": p.get("Elevation"),
                         "lat": round(p["Latitude"], 3), "lon": round(p["Longitude"], 3), "id": p["Volcano_Number"]})
    print(f"  {len(volcanes)} volcanes", flush=True)
    print("Fallas activas (GEM)…", flush=True)
    fallas = []
    for f in bajar(FALLAS)["features"]:
        partes = [l for l in lineas(f.get("geometry") or {}) if en_caja(l)]
        if not partes:
            continue
        p = f["properties"]
        fallas.append({"type": "Feature", "properties": {
            "n": p.get("name") or "", "tipo": p.get("slip_type") or "", "fuente": p.get("catalog_name") or ""},
            "geometry": {"type": "MultiLineString", "coordinates": [[[round(x, DECIMALES), round(y, DECIMALES)] for x, y, *_ in l] for l in partes]}})
    print(f"  {len(fallas)} fallas", flush=True)
    (DATOS / "fallas_volcanes.json").write_text(json.dumps({
        "fuente": {"volcanes": "Global Volcanism Program (2024), Volcanoes of the World v5, Smithsonian Institution",
                   "fallas": "GEM Global Active Faults Database (Styron y Pagani, 2020), CC BY-SA 4.0; Centroamérica: CCAF-DB (Styron et al., 2020)"},
        "licencia_fallas": "CC BY-SA 4.0",
        "generado": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "volcanes": sorted(volcanes, key=lambda v: v["n"]),
        "fallas": {"type": "FeatureCollection", "features": fallas},
    }, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"→ data/fallas_volcanes.json ({(DATOS / 'fallas_volcanes.json').stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
