#!/usr/bin/env python3
"""Pendientes finales:
  1) «Modo crisis» pasa a «Aviso automático (no oficial)», en ámbar y con role="status" (no interrumpe como una alerta oficial).
  2) Poblaciones imposibles (menos de 100 personas en un municipio, como San Miguel Tepezontes con 49) se muestran «sin dato fiable».
  3) Tormentas en vivo: un Worker de Cloudflare trae data/nhc_current.json de NOAA al momento (5 min de caché);
     si NOAA falla, entrega la copia estática de siempre. No cambia ninguna página.
    python3 pendientes_finales.py            # vista previa
    python3 pendientes_finales.py --aplicar  # aplica (copias *.antes-pendientes)
"""
import json, pathlib, re, shutil, sys
R = pathlib.Path(__file__).resolve().parent; APLICAR = "--aplicar" in sys.argv
WORKER = '// Worker de Cloudflare: sirve el sitio estático y, solo para data/nhc_current.json, trae los ciclones\n// activos directamente del Centro Nacional de Huracanes (NOAA) en el momento, con 5 minutos de caché.\n// Así la información de tormentas no depende de que GitHub Actions corra a tiempo.\n// Si NOAA falla o responde algo raro, se entrega la copia estática que ya publica el sitio.\nconst NHC_URL = "https://www.nhc.noaa.gov/CurrentStorms.json";\nconst CACHE_S = 300;\n\nasync function tormentasEnVivo(request, env, ctx) {\n  const cache = caches.default, clave = new Request(new URL("/data/nhc_current.json", request.url).toString(), { method: "GET" });\n  const guardada = await cache.match(clave);\n  if (guardada) return guardada;\n  try {\n    const r = await fetch(NHC_URL, { headers: { "User-Agent": "centroamerica-desde-el-espacio (datos públicos de NOAA)" }, cf: { cacheTtl: CACHE_S } });\n    if (!r.ok) throw new Error("NHC respondió " + r.status);\n    const datos = await r.json();\n    if (!datos || !Array.isArray(datos.activeStorms)) throw new Error("NHC sin la lista activeStorms");\n    const cuerpo = JSON.stringify({\n      fuente: "NOAA National Hurricane Center, CurrentStorms.json (dominio público), en vivo",\n      copiado_utc: new Date().toISOString().replace(/\\.\\d{3}Z$/, "Z"),\n      activeStorms: datos.activeStorms,\n    });\n    const resp = new Response(cuerpo, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${CACHE_S}`, "x-origen": "nhc-en-vivo" } });\n    ctx.waitUntil(cache.put(clave, resp.clone()));\n    return resp;\n  } catch (e) {\n    // Respaldo: la copia estática que mantiene GitHub Actions (nunca queda peor que antes)\n    const estatica = await env.ASSETS.fetch(request);\n    const resp = new Response(estatica.body, estatica);\n    resp.headers.set("x-origen", "copia-estatica");\n    return resp;\n  }\n}\n\nexport default {\n  async fetch(request, env, ctx) {\n    const url = new URL(request.url);\n    if (url.pathname === "/data/nhc_current.json" && request.method === "GET") return tormentasEnVivo(request, env, ctx);\n    return env.ASSETS.fetch(request);\n  },\n};\n'
POB_MIN = 100
cambios, errores, escribir = [], [], {}

def reemplazar(nombre, pares, ya=None):
    p = R / nombre; t = escribir.get(nombre) or p.read_text()
    if ya and ya in t: cambios.append(f"{nombre}: ya estaba"); return
    for viejo, nuevo in pares:
        if t.count(viejo) != 1: errores.append(f"{nombre}: no encontré exactamente una vez «{viejo[:60]}»"); return
        t = t.replace(viejo, nuevo)
    escribir[nombre] = t; cambios.append(f"{nombre}: {len(pares)} cambio(s)")

# 1) aviso automático en ámbar
reemplazar("funciones.js", [
    ('el("b", { texto: T("Modo crisis: ", "Crisis mode: ") })', 'el("b", { texto: T("Aviso automático (no oficial): ", "Automatic notice (not official): ") })'),
    ('el("div", { id: "fn-crisis", role: "alert" }', 'el("div", { id: "fn-crisis", role: "status" }'),
    ('background:linear-gradient(160deg,rgba(255,90,95,.32),rgba(255,90,95,.10) 60%),rgba(20,10,12,.92);border:1px solid rgba(255,107,94,.6);box-shadow:0 18px 50px -18px rgba(255,90,95,.55);',
     'background:linear-gradient(160deg,rgba(242,176,69,.30),rgba(242,176,69,.08) 60%),rgba(20,16,8,.92);border:1px solid rgba(242,176,69,.6);box-shadow:0 18px 50px -18px rgba(242,176,69,.45);'),
    ('#fn-crisis .fn-punto{width:12px;height:12px;border-radius:3px;background:#FF5A5F;', '#fn-crisis .fn-punto{width:12px;height:12px;border-radius:3px;background:#F2B045;'),
    ('@keyframes fn-late{0%,100%{box-shadow:0 0 0 0 rgba(255,90,95,.6)}50%{box-shadow:0 0 0 10px rgba(255,90,95,0)}}', '@keyframes fn-late{0%,100%{box-shadow:0 0 0 0 rgba(242,176,69,.6)}50%{box-shadow:0 0 0 10px rgba(242,176,69,0)}}'),
], ya='Aviso automático (no oficial): ')

# 2) población imposible: en los datos y en la tabla de Mi municipio
m_ruta = R / "data" / "municipios.json"
if m_ruta.exists():
    m = json.loads(m_ruta.read_text()); dudosos = []
    for k, v in m.get("municipios", {}).items():
        if isinstance(v, dict) and isinstance(v.get("pob"), (int, float)) and 0 <= v["pob"] < POB_MIN:
            dudosos.append((k, v["pob"])); v["pob"] = None
    for k, p in dudosos: m["municipios"][k]["pob_nota"] = f"WorldPop estimó {p} personas, una cifra imposible para un municipio; se muestra sin dato"
    if dudosos:
        escribir["data/municipios.json"] = json.dumps(m, ensure_ascii=False, separators=(",", ":"))
        cambios.append(f"data/municipios.json: {len(dudosos)} población(es) imposible(s) → sin dato ({', '.join(str(p) for _, p in dudosos)})")
reemplazar("municipios.html", [('<td class="n">${num(r.pob)}</td></tr>', '<td class="n">${r.pob==null?\'<span class="muted small">sin dato fiable</span>\':num(r.pob)}</td></tr>')], ya="sin dato fiable")

# 3) Worker de tormentas en vivo y su configuración
wr = R / "wrangler.jsonc"
if wr.exists():
    t = wr.read_text()
    if '"main"' in t: cambios.append("wrangler.jsonc: ya tiene un Worker (main); revísalo a mano")
    else:
        if t.count('"assets": {') != 1 and t.count('"assets":{') != 1: errores.append("wrangler.jsonc: no encontré el bloque assets")
        else:
            t = re.sub(r'"assets":\s*\{', '"assets": {\n    "binding": "ASSETS",\n    "run_worker_first": ["/data/nhc_current.json"],', t, count=1)
            t = t.replace("{", '{\n  "main": "worker.js",', 1)
            if '"compatibility_date"' not in t: t = t.replace('"main": "worker.js",', '"main": "worker.js",\n  "compatibility_date": "2025-09-01",', 1)
            escribir["wrangler.jsonc"] = t; cambios.append("wrangler.jsonc: Worker para data/nhc_current.json")
            if not (R / "worker.js").exists(): escribir["worker.js"] = WORKER; cambios.append("worker.js: nuevo")
else: errores.append("no encontré wrangler.jsonc")

print("Cambios:"); [print("  ·", c) for c in cambios]
if errores: print("\nNo toco nada:"); [print("  !", e) for e in errores]; sys.exit(1)
if not APLICAR: print("\nVISTA PREVIA: no se cambió nada. Usa --aplicar."); sys.exit(0)
for nombre, texto in escribir.items():
    p = R / nombre
    if p.exists(): shutil.copy(p, str(p) + ".antes-pendientes")
    p.write_text(texto)
print("\nAPLICADO. Ahora: node build.mjs")
