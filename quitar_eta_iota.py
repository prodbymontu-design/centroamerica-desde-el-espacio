#!/usr/bin/env python3
"""Quita el módulo Eta/Iota (valle-sula) y pone la Vista Ciudad en su lugar.

    python3 quitar_eta_iota.py            # SOLO muestra lo que haría (no cambia nada)
    python3 quitar_eta_iota.py --aplicar  # aplica los cambios

Cambios automáticos (reemplazos exactos; si un texto no aparece, se avisa y no se toca nada de ese archivo):
  · menú de las páginas:   «Eta e Iota» → «Mi ciudad» (ciudad);  en inglés «Eta and Iota» → «My city» (ciudad, en español)
  · nav-liquida.js:        ícono de valle-sula → ícono de ciudad
  · sw.js:                 página guardada valle-sula → ciudad
  · build.mjs:             valle-sula.html → ciudad.html en la lista de páginas
  · borra valle-sula.html y data/eta_iota.json (con git rm, se pueden recuperar del historial)
  · _redirects:            /valle-sula y /valle-sula.html llevan a /ciudad (para enlaces viejos)
Lo que NO toca: scripts de Python, la portada y los textos de hallazgos. Los lista con su línea para revisarlos a mano,
porque exportar_municipios.py también sirve a municipios.html y los hallazgos son contenido editorial.
"""
import pathlib, re, subprocess, sys

R = pathlib.Path(__file__).resolve().parent
APLICAR = "--aplicar" in sys.argv
cambios, avisos = [], []

def reemplazar(ruta, pares, obligatorio=True, ya=None):
    p = R / ruta
    if not p.exists(): avisos.append(f"{ruta}: no existe"); return
    t = p.read_text(); nuevo = t; hechos = 0
    for viejo, bueno in pares:
        if isinstance(viejo, re.Pattern):
            nuevo, k = viejo.subn(bueno, nuevo)
        else:
            k = nuevo.count(viejo); nuevo = nuevo.replace(viejo, bueno)
        hechos += k
    if hechos == 0:
        if ya and ya in t: return   # ya estaba hecho: nada que avisar
        (avisos if obligatorio else []).append(f"{ruta}: no encontré el texto esperado; revísalo a mano")
        return
    cambios.append(f"{ruta}: {hechos} cambio(s)")
    if APLICAR: p.write_text(nuevo)

Q = '"'
MENU_ES = re.compile(r'<a href="valle-sula(?:\.html)?"(?P<resto>[^>]*)>Eta e Iota</a>')
MENU_EN = re.compile(r'<a href="valle-sula(?:\.html)?"(?P<resto>[^>]*)>Eta and Iota</a>')
for pagina in sorted(R.glob("*.html")):
    if pagina.name == "valle-sula.html": continue
    en_ingles = lambda m: '<a href="ciudad"' + m.group("resto") + ('' if "hreflang" in m.group("resto") else ' hreflang="es"') + '>My city</a>'
    reemplazar(pagina.name, [(MENU_ES, r'<a href="ciudad"\g<resto>>Mi ciudad</a>'), (MENU_EN, en_ingles)], obligatorio=False)

# El ícono de olas de Eta/Iota pasa a ser un edificio (Mi ciudad)
EDIFICIO = """"ciudad": [svg('<path d="M3 21h18"/><path d="M5 21V10l5-3v14"/><path d="M10 21V4l9 4v13"/><path d="M13 10h3M13 13h3M13 16h3"/>'), "pop"]"""
reemplazar("nav-liquida.js", [(re.compile(r'"valle-sula"\s*:\s*\[svg\(\'[^\']*\'\),\s*"[^"]*"\]'), EDIFICIO)], ya='"ciudad": [svg(')
reemplazar("sw.js", [(Q + "valle-sula" + Q, Q + "ciudad" + Q)], ya=Q + "ciudad" + Q)
reemplazar("build.mjs", [(Q + "valle-sula.html" + Q, Q + "ciudad.html" + Q)], ya=Q + "ciudad.html" + Q)

b = R / "build.mjs"
if b.exists() and "_redirects" not in b.read_text():
    cambios.append("build.mjs: copia _redirects a dist/ (enlaces viejos a /valle-sula)")
    if APLICAR: b.write_text(b.read_text().rstrip("\n") + '\n\n// Redirecciones de páginas retiradas (Cloudflare las lee de dist/_redirects)\nawait cp("_redirects", `${SALIDA}/_redirects`);\n')
redir = R / "_redirects"; linea = "/valle-sula /ciudad 301\n/valle-sula.html /ciudad 301\n"
if not redir.exists() or "/valle-sula" not in redir.read_text():
    cambios.append("_redirects: /valle-sula → /ciudad (301)")
    if APLICAR: redir.write_text((redir.read_text() if redir.exists() else "") + linea)

for borrar in ("valle-sula.html", "data/eta_iota.json"):
    if not (R / borrar).exists(): continue
    if not APLICAR: cambios.append(f"{borrar}: se borraría (git rm; queda en el historial)"); continue
    r = subprocess.run(["git", "rm", "-q", borrar], cwd=R, capture_output=True, text=True)
    if (R / borrar).exists(): avisos.append(f"{borrar}: NO se pudo borrar ({r.stderr.strip()[:120]}); bórralo a mano con git rm")
    else: cambios.append(f"{borrar}: borrado (git rm; queda en el historial)")

# Para revisar a mano: todo lo que todavía mencione Eta/Iota o valle-sula
revisar = []
for p in sorted(list(R.glob("*.py")) + list(R.glob("*.html")) + list(R.glob("*.js")) + list(R.glob("*.md")) + list(R.glob("i18n/*.json")) + list(R.glob(".github/workflows/*.yml"))):
    if p.name in ("quitar_eta_iota.py", "valle-sula.html"): continue
    for n, l in enumerate(p.read_text(errors="ignore").splitlines(), 1):
        if re.search(r"valle-sula|eta_iota|Eta e Iota|Eta and Iota|Eta/Iota", l):
            revisar.append(f"{p.relative_to(R)}:{n}: {l.strip()[:110]}")

print(("APLICADO" if APLICAR else "VISTA PREVIA (no se cambió nada; usa --aplicar)") + "\n")
print("Cambios:"); [print("  ·", c) for c in cambios] or print("  (ninguno)")
if avisos: print("\nAvisos:"); [print("  !", a) for a in avisos]
print(f"\nPara revisar a mano ({len(revisar)} línea(s) que aún mencionan Eta/Iota o valle-sula):")
[print("  ", r) for r in revisar[:60]]
if len(revisar) > 60: print(f"   … y {len(revisar) - 60} más")
if APLICAR: print("\nDespués: agrega ciudad.html a la carpeta y corre node build.mjs; revisa que dist/_redirects y dist/ciudad.html existan.")
