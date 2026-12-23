"""Recorta los límites de departamentos (OSM, incluyen mar) con la costa de los municipios (geoBoundaries).
Solo para dibujar: data/departamentos.geojson sigue siendo la fuente de los cálculos.
Uso: pip install shapely; python3 recortar_departamentos.py [carpeta data]"""
import json, math, pathlib, sys
from shapely.geometry import shape, mapping, MultiPolygon
from shapely.ops import unary_union
from shapely.validation import make_valid
D = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "data")
dep = json.loads((D / "departamentos.geojson").read_text(encoding="utf-8"))
mun = json.loads((D / "municipios.geojson").read_text(encoding="utf-8"))
def partes(g): return [p for p in getattr(g, "geoms", [g]) for p in (getattr(p, "geoms", [p])) if p.geom_type == "Polygon"]
tierra = {}
for pais in ("HN", "SV"):
    u = unary_union([make_valid(shape(f["geometry"])).buffer(.0015) for f in mun["features"] if f["properties"]["p"] == pais])
    tierra[pais] = u.buffer(-.0015)
sal, km = [], 111.32 ** 2 * math.cos(math.radians(14.5))
for f in dep["features"]:
    p = f["properties"]; g = make_valid(shape(f["geometry"])); r = g.intersection(tierra[p["pais"]]).simplify(.0025)
    ps = [q for q in partes(make_valid(r)) if q.area * km > .4]
    r = MultiPolygon(ps); print(p["codigo"], round(g.area * km), "→", round(r.area * km), "km²", len(ps))
    m = mapping(r); m["coordinates"] = [[[[round(x, 4), round(y, 4)] for x, y in a] for a in q] for q in m["coordinates"]]
    sal.append({"type": "Feature", "properties": p, "geometry": m})
out = {"type": "FeatureCollection", "fuente": dep["fuente"] + "; costa recortada con geoBoundaries (" + str(mun.get("fuente", ""))[:120] + ")", "licencia": dep["licencia"], "generado": dep["generado"], "features": sal}
(D / "departamentos_tierra.geojson").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print((D / "departamentos_tierra.geojson").stat().st_size, "bytes")
