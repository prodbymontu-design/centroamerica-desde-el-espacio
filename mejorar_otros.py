#!/usr/bin/env python3
"""Mejora Lagos y ríos, Zonas que se inundan, Islas de calor y Casas en zonas inundables:
  · Lagos y ríos: ficha con nombre y tendencia desde la pasada anterior (en vez de un cuadro anónimo).
  · Inundación y calor: ícono por tipo (E escuela, + salud) coloreado por riesgo, con el dato a la vista.
  · Casas: superficie violeta (más brillante: más techos donde el radar vio agua) con leyenda.
Requiere haber aplicado antes superficies_herramientas.py (L.superficie).
    python3 mejorar_otros.py            # vista previa
    python3 mejorar_otros.py --aplicar  # aplica (copia: herramientas.js.antes-otros)
"""
import json, pathlib, re, shutil, sys
R = pathlib.Path(__file__).resolve().parent; H = R / "herramientas.js"; APLICAR = "--aplicar" in sys.argv

FICHAS = r'''// Fichas del mapa: lagos y ríos con nombre y tendencia; escuelas y centros de salud con su dato a la vista.
(function () {
  if (!window.L || window.fichaAgua) return;
  const css = document.createElement("style");
  css.textContent = `.ficha-cde{display:flex;align-items:center;gap:7px;width:max-content;max-width:230px;padding:4px 9px 4px 4px;border-radius:11px;color:#F4F5F7;
      font:600 12px/1.2 Inter,system-ui,sans-serif;background:rgba(8,11,18,.88);box-shadow:inset 0 0 0 1px rgba(255,255,255,.16),0 8px 20px -10px rgba(0,0,0,.9);
      animation:ficha-entra .45s cubic-bezier(.2,.8,.2,1) both;cursor:pointer}
    .ficha-cde .ico{flex:none;display:grid;place-items:center;width:20px;height:20px;border-radius:6px;color:#05070c;font:800 12px/1 Inter,system-ui,sans-serif}
    .ficha-cde .t{display:flex;flex-direction:column;min-width:0}.ficha-cde .t b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ficha-cde .t small{font-weight:600;font-size:11px;color:#C9CDD5;white-space:nowrap}
    .ficha-cde.solo{padding:3px 7px 3px 3px;gap:5px}
    .ficha-cde:hover{background:rgba(24,28,38,.95)}
    .ficha-cde.compacto{padding:2px;gap:0}.ficha-cde.compacto .t{display:none}
    @keyframes ficha-entra{from{opacity:0;transform:translateY(6px) scale(.96)}to{opacity:1;transform:none}}
    @media (prefers-reduced-motion:reduce){.ficha-cde{animation:none}}`;
  document.head.append(css);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const CRUZ = '<svg width="12" height="12" viewBox="0 0 24 24" fill="#05070c" aria-hidden="true"><path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/></svg>';   // cruz de salud dibujada: no se confunde con un «+» de los datos
  const ICONO_AGUA = '<svg width="12" height="12" viewBox="0 0 24 24" fill="#05070c" aria-hidden="true"><path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/></svg>';
  // Tendencia del nivel entre las dos últimas pasadas de buena calidad (SWOT pasa cada ~21 días)
  window.tendenciaSWOT = (buenos) => {
    if (!buenos || buenos.length < 2) return buenos && buenos.length === 1 ? "1 pasada de buena calidad" : "Sin pasadas de buena calidad";
    const cm = Math.round((buenos.at(-1)[1] - buenos.at(-2)[1]) * 100), flecha = cm > 2 ? "▲" : cm < -2 ? "▼" : "=";
    return `${flecha} ${Math.abs(cm).toLocaleString("es")} cm desde la pasada anterior`;
  };
  // Las fichas con más prioridad (más riesgo) muestran su dato; las que chocan con otra quedan compactas (solo el ícono).
  const grupos = new Set(); let escuchando = null;
  const ordenarTodo = () => grupos.forEach((g) => {
    if (!g.some((m) => m._map)) { grupos.delete(g); return; }
    const puestos = [];
    [...g].sort((a, b) => (b.options.prioridad || 0) - (a.options.prioridad || 0)).forEach((m) => {
      const el = m.getElement && m.getElement()?.firstElementChild; if (!el) return;
      el.classList.remove("compacto"); let r = el.getBoundingClientRect();
      const choca = (p) => !(r.right < p.left || p.right < r.left || r.bottom < p.top || p.bottom < r.top);
      if (puestos.some(choca)) { el.classList.add("compacto"); r = el.getBoundingClientRect(); }
      puestos.push(r);
    });
  });
  window.ordenarFichas = (map, marcas) => {
    grupos.add(marcas);
    if (escuchando !== map) { map.on("zoomend moveend", ordenarTodo); escuchando = map; }
    setTimeout(ordenarTodo, 60);
  };
  window.fichaAgua = (nombre, linea, tipo) => L.divIcon({ className: "", iconSize: null, iconAnchor: [12, 14],
    html: `<div class="ficha-cde"><span class="ico" style="background:${tipo === "rio" ? "#9ED8FF" : "#5AAEF5"}">${ICONO_AGUA}</span><span class="t"><b>${esc(nombre)}</b><small>${esc(linea)}</small></span></div>` });
  window.fichaLugar = (tipo, dato, color) => L.divIcon({ className: "", iconSize: null, iconAnchor: [12, 12],
    html: `<div class="ficha-cde solo"><span class="ico" style="background:${color}" aria-label="${tipo === "salud" ? "Centro de salud" : "Escuela"}">${tipo === "salud" ? CRUZ : "E"}</span><span class="t"><small>${esc(dato)}</small></span></div>` });
})();
'''

CAMBIOS = [
  ("ficha de lago", 'return L.glifo([L_.lat, L_.lon], { radius: 9, color: NOCHE, weight: 1, opacity: 0.5, fillColor: "#3B7DD8", fillOpacity: 0.9 })',
   'return L.marker([L_.lat, L_.lon], { icon: fichaAgua(L_.nombre, tendenciaSWOT(buenos), "lago"), title: L_.nombre, riseOnHover: true })'),
  ("ficha de río", 'capaLagos.addLayer(L.glifo([R.lat, R.lon], { radius: 7, color: NOCHE, weight: 1, opacity: 0.5, fillColor: "#7FB0F0", fillOpacity: 0.95 })',
   'capaLagos.addLayer(L.marker([R.lat, R.lon], { icon: fichaAgua(R.nombre, tendenciaSWOT(buenos), "rio"), title: R.nombre, riseOnHover: true })'),
  ("lugares inundables", 'L.glifo([p.lat, p.lon], { radius: p.tipo === "salud" ? 8 : 6, color: NOCHE, weight: 1, opacity: 0.5, fillColor: color(p.frec), fillOpacity: 0.95 })',
   'L.marker([p.lat, p.lon], { icon: fichaLugar(p.tipo, `${p.frec} %`, color(p.frec)), title: p.n, riseOnHover: true, prioridad: p.frec })'),
  ("lugares con calor", 'const marca = (p) => L.glifo([p.lat, p.lon], { radius: 4 })',
   'const marca = (p) => L.marker([p.lat, p.lon], { icon: fichaLugar(p.tipo, `+${num(p.anom, 1)} °C`, p.anom >= 4 ? "#FF6B5E" : p.anom >= 2 ? "#F2903A" : "#F2C45A"), title: p.n, riseOnHover: true, prioridad: p.anom })'),
]
CAMBIOS += [
  ("capa de inundación", "    capaInunda = L.layerGroup([img, ...marcas]).addTo(map);", "    capaInunda = L.layerGroup([img, ...marcas]).addTo(map); ordenarFichas(map, marcas);"),
  ("capa de calor", "    capaCalor = L.layerGroup([img, ...salud, ...escuelas]).addTo(map);", "    capaCalor = L.layerGroup([img, ...salud, ...escuelas]).addTo(map); ordenarFichas(map, [...salud, ...escuelas]);"),
]
CASAS_RE = re.compile(r"const puntos = casas\.celdas\.filter\(\(\[, , s_, a\]\) => s_ \+ a >= CASAS_MIN_CUADRO\)\.map\(.*?5–15 %\)`\)\);", re.S)
CASAS_NUEVO = """const puntos = [L.superficie(casas.celdas.filter(([, , s_, a]) => s_ + a >= CASAS_MIN_CUADRO).map(([la, lo, s_, a]) => [la, lo, s_ + a, s_, a]), {
      modo: "densidad", radioM: 900, radioMin: 10, aporte: 0.3, paleta: ["#1d0b2e", "#5b1f8a", "#a63ad1", "#e57ff0", "#ffe1fb"],
      texto: (v, q) => `Cuadro de 1 km: ${num(q[3])} techos donde el radar vio agua seguido (15 % o más de las pasadas) y ${num(q[4])} a veces (5–15 %)`,
      leyenda: { titulo: "Techos donde el radar vio agua", marcas: ["pocos", "", "muchos"], nota: "Cuadros de 1 km, sin edificios sueltos. Más brillante: más techos expuestos.", fuente: "Google Open Buildings y NASA OPERA" } })];"""

TRADUCCIONES = {
  "1 pasada de buena calidad": "1 good-quality pass",
  "{0} {1} cm desde la pasada anterior": "{0} {1} cm since the previous pass",
  "Techos donde el radar vio agua": "Roofs where the radar saw water", "pocos": "few", "muchos": "many",
  "Cuadros de 1 km, sin edificios sueltos. Más brillante: más techos expuestos.": "1 km squares, no single buildings. Brighter: more exposed roofs.",
  "Google Open Buildings y NASA OPERA": "Google Open Buildings and NASA OPERA",
}

def main():
    t = H.read_text()
    if "window.fichaAgua" in t: sys.exit("Ya estaba aplicado.")
    if "L.superficie" not in t: sys.exit("Primero aplica superficies_herramientas.py (falta L.superficie).")
    faltan = [n for n, viejo, _ in CAMBIOS if t.count(viejo) != 1]
    if len(CASAS_RE.findall(t)) != 1: faltan.append("puntos de casas")
    if faltan: sys.exit("No toco nada: no encontré exactamente una vez " + ", ".join(faltan) + ".")
    n = FICHAS + "\n" + t
    for _, viejo, nuevo in CAMBIOS: n = n.replace(viejo, nuevo, 1)
    n = CASAS_RE.sub(lambda m: CASAS_NUEVO, n, count=1)
    e = R / "i18n" / "en.json"; nuevo_en = None
    if e.exists():
        x = e.read_text(); E = json.loads(x); nuevas = [(k, v) for k, v in TRADUCCIONES.items() if k not in E]
        if nuevas:
            L = x.split("\n"); cierres = [k for k, l in enumerate(L) if l.strip() == "}"]
            if cierres and len(L) > 2:
                i = max(cierres); j = max(k for k in range(i) if L[k].strip()); sp = re.match(r"^(\s*)", L[j]).group(1)
                if not L[j].rstrip().endswith(","): L[j] = L[j].rstrip() + ","
                for k, (a, b) in enumerate(nuevas): L.insert(j + 1 + k, sp + json.dumps(a, ensure_ascii=False) + ": " + json.dumps(b) + ("," if k < len(nuevas) - 1 else ""))
                nuevo_en = "\n".join(L)
            else: E.update(dict(nuevas)); nuevo_en = json.dumps(E, ensure_ascii=False, indent=1)
            json.loads(nuevo_en)
    print("Lagos y ríos: fichas con nombre y tendencia · Inundación y calor: íconos con su dato · Casas: superficie con leyenda")
    if not APLICAR: print("\nVISTA PREVIA: no se cambió nada. Usa --aplicar."); return
    shutil.copy(H, R / "herramientas.js.antes-otros"); H.write_text(n)
    if nuevo_en: e.write_text(nuevo_en)
    print("\nAPLICADO. Copia: herramientas.js.antes-otros. Ahora: node build.mjs")

if __name__ == "__main__": main()
