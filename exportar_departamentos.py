#!/usr/bin/env python3
"""Departamentos de Honduras y El Salvador, y a qué departamento pertenece cada municipio.

Uso:  python3 exportar_departamentos.py [--cache]

Salida:
    data/departamentos.geojson            límites simplificados (nombre, código ISO 3166-2, país)
    data/municipio_departamento.json      {id del municipio en data/municipios.geojson: código ISO del departamento}

Fuente: © colaboradores de OpenStreetMap (ODbL), límites administrativos de nivel 4.
Cada municipio se asigna por su punto central (prueba punto en polígono). Los que no caen en ningún
departamento se listan al final: no se adivina nada.
"""
import json, pathlib, sys
from datetime import datetime, timezone
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from exportar_ciudades import overpass, unir_anillos, simplificar, redondear, area, dentro, FUENTE, LICENCIA, DATA, CACHE

PAISES = {"HN": "Honduras", "SV": "El Salvador"}

def bajar(pais, usar_cache):
    ruta = CACHE / "departamentos" / f"{pais}.json"
    if usar_cache and ruta.exists(): return json.loads(ruta.read_text())
    q = (f'[out:json][timeout:300];area["ISO3166-1"="{pais}"][admin_level=2]->.p;'
         f'relation(area.p)[boundary=administrative][admin_level=4];out geom;')
    d = overpass(q)
    ruta.parent.mkdir(parents=True, exist_ok=True); ruta.write_text(json.dumps(d))
    return d

def departamentos(pais, d):
    out = []
    for el in d.get("elements", []):
        t = el.get("tags", {}); codigo = t.get("ISO3166-2", "")
        if not codigo.startswith(pais + "-"): continue   # solo departamentos con su código oficial
        anillos = unir_anillos([[[g["lon"], g["lat"]] for g in m.get("geometry", [])] for m in el.get("members", []) if m.get("type") == "way" and m.get("role") in ("outer", "")])
        if not anillos: print(f"   aviso: {t.get('name')} ({codigo}) no tiene un límite cerrado en OSM; se omite"); continue
        lat0 = sum(p[1] for p in anillos[0]) / len(anillos[0])
        anillos = sorted(anillos, key=lambda r: -area(r, lat0))
        out.append({"codigo": codigo, "nombre": t.get("name:es") or t.get("name", ""), "pais": pais, "anillos": anillos, "lat0": lat0})
    return out

def main():
    usar_cache = "--cache" in sys.argv
    deps = []
    for p in PAISES:
        print(f"== {PAISES[p]}"); ds = departamentos(p, bajar(p, usar_cache)); deps += ds
        print(f"   {len(ds)} departamentos: " + ", ".join(sorted(x["nombre"] for x in ds)))
    geo = json.loads((DATA / "municipios.geojson").read_text())
    asignacion, sin = {}, []
    for f in geo["features"]:
        g = f["geometry"]; ring = (g["coordinates"][0][0] if g["type"] == "MultiPolygon" else g["coordinates"][0])
        c = [sum(x[0] for x in ring[:-1]) / max(len(ring) - 1, 1), sum(x[1] for x in ring[:-1]) / max(len(ring) - 1, 1)]
        pais = f.get("properties", {}).get("p", "")
        hit = next((dd for dd in deps if dd["pais"] == pais and any(dentro(c, r) for r in dd["anillos"])), None)
        mid = str(f.get("id", f.get("properties", {}).get("id", "")))
        if hit: asignacion[mid] = hit["codigo"]
        else: sin.append(f"{f['properties'].get('n', mid)} ({pais})")
    ahora = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    feats = [{"type": "Feature", "properties": {"codigo": d["codigo"], "nombre": d["nombre"], "pais": d["pais"]},
              "geometry": {"type": "MultiPolygon", "coordinates": [[[redondear(p) for p in simplificar(r, 250, d["lat0"])]] for r in d["anillos"]]}} for d in deps]
    (DATA / "departamentos.geojson").write_text(json.dumps({"type": "FeatureCollection", "fuente": FUENTE, "licencia": LICENCIA, "generado": ahora, "features": feats}, ensure_ascii=False, separators=(",", ":")))
    (DATA / "municipio_departamento.json").write_text(json.dumps({"fuente": FUENTE, "generado": ahora, "metodo": "punto central del municipio dentro del límite del departamento",
        "departamentos": {d["codigo"]: d["nombre"] for d in deps}, "municipios": asignacion, "sin_asignar": sin}, ensure_ascii=False, indent=1))
    print(f"\nMunicipios asignados: {len(asignacion)} de {len(geo['features'])}")
    if sin: print(f"Sin asignar ({len(sin)}): " + ", ".join(sin[:20]) + (" …" if len(sin) > 20 else ""))

if __name__ == "__main__":
    main()
