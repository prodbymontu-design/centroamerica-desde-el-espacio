#!/usr/bin/env python3
"""Rediseño de las herramientas del mapa (Tierra, Luz, Bosque, Agua):

  1) Sin círculos: L.glifo dibuja rombos (sismos) y cuadros de esquinas suaves (todo lo demás),
     con las mismas opciones, tooltips y rendimiento en canvas que L.circleMarker.
  2) «Antes y después»: la línea se arrastra con el dedo, el mouse o las flechas del teclado,
     con un tirador visible y etiquetas fijas a cada lado.
  3) De noche: «Luz de noche, año contra año» con data/noche_<año>.png (nítido, 2014 a hoy)
     en lugar del modo diario de Eta (borroso a escala de ciudad).

    python3 rediseno_herramientas.py            # vista previa: no cambia nada
    python3 rediseno_herramientas.py --aplicar  # aplica (guarda herramientas.js.antes-rediseno)
Si algún fragmento esperado no aparece, se detiene sin escribir nada.
"""
import json, pathlib, re, shutil, sys

R = pathlib.Path(__file__).resolve().parent
H = R / "herramientas.js"
APLICAR = "--aplicar" in sys.argv

GLIFO = r'''// L.glifo: igual que L.circleMarker (mismas opciones, tooltips, setStyle, setRadius, SVG o canvas),
// pero dibujado como cuadro de esquinas suaves o rombo: el lenguaje visual del sitio, sin círculos.
(function () {
  if (!window.L || L.glifo) return;
  L.Glifo = L.CircleMarker.extend({ options: { forma: "cuadro" }, _updatePath: function () { this._renderer._updateGlifo(this); } });
  L.glifo = function (latlng, opciones) { return new L.Glifo(latlng, opciones); };
  const medida = (layer) => { const r = Math.max(Math.round(layer._radius), 1); return layer.options.forma === "rombo" ? Math.max(r, 3) * 1.3 : r * 0.9; };
  L.SVG.include({ _updateGlifo: function (layer) {
    const p = layer._point, h = medida(layer); let d;
    if (layer.options.forma === "rombo") d = `M${p.x},${p.y - h}L${p.x + h},${p.y}L${p.x},${p.y + h}L${p.x - h},${p.y}Z`;
    else { const k = Math.min(h * 0.45, 4);
      d = `M${p.x - h + k},${p.y - h}H${p.x + h - k}Q${p.x + h},${p.y - h} ${p.x + h},${p.y - h + k}V${p.y + h - k}Q${p.x + h},${p.y + h} ${p.x + h - k},${p.y + h}`
        + `H${p.x - h + k}Q${p.x - h},${p.y + h} ${p.x - h},${p.y + h - k}V${p.y - h + k}Q${p.x - h},${p.y - h} ${p.x - h + k},${p.y - h}Z`; }
    this._setPath(layer, d); } });
  L.Canvas.include({ _updateGlifo: function (layer) {
    if (!this._drawing || (layer._empty && layer._empty())) return;
    const p = layer._point, ctx = this._ctx, h = medida(layer); ctx.beginPath();
    if (layer.options.forma === "rombo") { ctx.moveTo(p.x, p.y - h); ctx.lineTo(p.x + h, p.y); ctx.lineTo(p.x, p.y + h); ctx.lineTo(p.x - h, p.y); ctx.closePath(); }
    else if (ctx.roundRect) ctx.roundRect(p.x - h, p.y - h, 2 * h, 2 * h, Math.min(h * 0.45, 4));
    else ctx.rect(p.x - h, p.y - h, 2 * h, 2 * h);
    this._fillStroke(ctx, layer); } });
})();
'''

CORTINA_VIEJA = 'barraAntes.style.cssText = "position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:#EEF1F5;z-index:450;pointer-events:none;display:none";'
CORTINA_NUEVA = r'''barraAntes.style.cssText = "position:absolute;top:0;bottom:0;width:4px;margin-left:-2px;background:#EEF1F5;z-index:650;cursor:ew-resize;touch-action:none;display:none;box-shadow:0 0 0 1px rgba(4,6,10,.45)";
  // La línea se arrastra (dedo, mouse o flechas) y lleva sus etiquetas: «Antes» a la izquierda, «Después» a la derecha
  barraAntes.innerHTML = '<span data-ab="a" style="position:absolute;top:14px;right:14px;white-space:nowrap;padding:6px 10px;border-radius:10px;background:rgba(8,11,18,.88);color:#F4F5F7;font:600 13px/1.2 Inter,system-ui,sans-serif;pointer-events:none;box-shadow:0 6px 18px -8px rgba(0,0,0,.8)"></span>'
    + '<span data-ab="d" style="position:absolute;top:14px;left:14px;white-space:nowrap;padding:6px 10px;border-radius:10px;background:rgba(8,11,18,.88);color:#F4F5F7;font:600 13px/1.2 Inter,system-ui,sans-serif;pointer-events:none;box-shadow:0 6px 18px -8px rgba(0,0,0,.8)"></span>'
    + '<span aria-hidden="true" style="position:absolute;top:50%;left:50%;width:30px;height:46px;transform:translate(-50%,-50%);border-radius:10px;background:#EEF1F5;box-shadow:0 8px 22px -6px rgba(0,0,0,.7);display:grid;place-items:center">'
    + '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0b0e14" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l-6 6 6 6M15 6l6 6-6 6"/></svg></span>';
  barraAntes.setAttribute("role", "slider"); barraAntes.setAttribute("aria-label", "Cortina entre antes y después"); barraAntes.tabIndex = 0;
  barraAntes.removeAttribute("aria-hidden");
  L.DomEvent.disableClickPropagation(barraAntes); L.DomEvent.disableScrollPropagation(barraAntes);
  let arrastrandoAntes = false;
  const moverCortina = (t) => { const c = $("t-antes-c"); if (!c) return; c.value = Math.min(98, Math.max(2, t)); recortarAntes(); };
  barraAntes.addEventListener("pointerdown", (e) => { e.preventDefault(); arrastrandoAntes = true; barraAntes.setPointerCapture(e.pointerId); map.dragging.disable(); });
  barraAntes.addEventListener("pointermove", (e) => { if (!arrastrandoAntes) return; const r = map.getContainer().getBoundingClientRect(); moverCortina((e.clientX - r.left) / r.width * 100); });
  const soltarCortina = () => { if (!arrastrandoAntes) return; arrastrandoAntes = false; map.dragging.enable(); };
  barraAntes.addEventListener("pointerup", soltarCortina); barraAntes.addEventListener("pointercancel", soltarCortina);
  barraAntes.addEventListener("keydown", (e) => { const c = $("t-antes-c"); if (!c) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); moverCortina(+c.value + (e.key === "ArrowLeft" ? -5 : 5)); } });'''

RECORTE_VIEJO = '    barraAntes.style.left = `${t * 100}%`;'
RECORTE_NUEVO = r'''    barraAntes.style.left = `${t * 100}%`;
    barraAntes.setAttribute("aria-valuenow", String(Math.round(t * 100)));
    const ea = barraAntes.querySelector('[data-ab="a"]'), ed = barraAntes.querySelector('[data-ab="d"]'), sa = $("t-antes-a"), sd = $("t-antes-d");
    const texto = (s) => !s ? "" : s.options ? s.options[s.selectedIndex]?.text || "" : (s.value ? new Date(`${s.value}T12:00:00`).toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" }) : "");
    if (ea && ed) { ea.textContent = `◀ Antes: ${texto(sa)}`; ed.textContent = `Después: ${texto(sd)} ▶`;
      ea.style.display = t < .18 ? "none" : ""; ed.style.display = t > .82 ? "none" : ""; }   // si la línea está muy al borde, la etiqueta de ese lado no cabe'''

OPCION_VIEJA = '<option value="eta">Luz de noche, antes y después de Eta (2020)</option>'
OPCION_NUEVA = '<option value="noche">Luz de noche, año contra año</option>'

MODO_VIEJO = '      : m === "eta" ? [opciones(ETA_ANTES, "2020-10-28", fechaCorta), opciones(ETA_DESPUES, "2020-11-08", fechaCorta)]'
MODO_NUEVO = '      : m === "noche" ? [opciones(aniosNoche(), aniosNoche()[0], String), opciones(aniosNoche(), aniosNoche().slice(-1)[0], String)]\n' + MODO_VIEJO

VISTA_VIEJA = '    else if (m === "eta" && (mover || map.getZoom() > 11)) map.setView(ETA_VISTA.slice(0, 2), ETA_VISTA[2], { animate: !reducido });'
VISTA_NUEVA = '    else if (m === "noche" && (mover || map.getZoom() > 9)) map.setView([14.6, -87.0], 7, { animate: !reducido });\n' + VISTA_VIEJA

CAPAS_VIEJO = '    if (m === "eta") {'
CAPAS_NUEVO = r'''    if (m === "noche" && NOCHE_ANUAL) {   // mapas anuales propios (mediana anual de VIIRS), nítidos y comparables entre sí
      const img = (anio, pane) => L.imageOverlay(`data/noche_${anio}.png`, NOCHE_ANUAL.limites, { pane, opacity: 1, interactive: false, attribution: "Luz de noche: NOAA VIIRS DNB (mediana anual)" }).addTo(map);
      capaAntes = img(a, "antes"); capaDespues = img(d, "despues");
      recortarAntes();
      avisar(`Izquierda: la noche de ${a}. Derecha: la de ${d}. Arrastra la línea para comparar: donde a la derecha hay más luz, creció la ciudad o llegó la electricidad; donde hay menos, se apagó.`);
      return;
    }
''' + CAPAS_VIEJO

CLIC_VIEJO = '  $("t-antes").onclick = () => {'
CLIC_NUEVO = r'''  let NOCHE_ANUAL = null;
  const aniosNoche = () => NOCHE_ANUAL ? NOCHE_ANUAL.anios.filter((a, i) => NOCHE_ANUAL.meses[i] === 12) : [];   // solo años completos
  $("t-antes").onclick = async () => {
    if (!NOCHE_ANUAL) NOCHE_ANUAL = await fetch("data/noche_anual.json").then((r) => r.ok ? r.json() : null).catch(() => null);'''

TRADUCCIONES = {
    "Luz de noche, año contra año": "Night light, year against year",
    "Cortina entre antes y después": "Curtain between before and after",
}

def main():
    t = H.read_text()
    if "L.glifo" in t:
        sys.exit("Ya estaba aplicado (herramientas.js ya usa L.glifo).")
    faltan = [n for n, v in [("cortina", CORTINA_VIEJA), ("recorte", RECORTE_VIEJO), ("opción Eta", OPCION_VIEJA), ("modo Eta", MODO_VIEJO),
                             ("vista Eta", VISTA_VIEJA), ("capas Eta", CAPAS_VIEJO), ("clic antes", CLIC_VIEJO)] if t.count(v) != 1]
    circulos = t.count("L.circleMarker(")
    sismos = 'L.circleMarker([lat, lon], { radius: 3 + (M - 5.5) * 6,'
    if t.count(sismos) != 1: faltan.append("círculo de sismos")
    if faltan:
        sys.exit("No toco nada: no encontré exactamente una vez " + ", ".join(faltan) + ". herramientas.js cambió desde la revisión.")
    n = GLIFO + t
    n = n.replace(sismos, 'L.glifo([lat, lon], { forma: "rombo", radius: 3 + (M - 5.5) * 6,')
    n = n.replace("L.circleMarker(", "L.glifo(")
    for viejo, nuevo in [(CORTINA_VIEJA, CORTINA_NUEVA), (RECORTE_VIEJO, RECORTE_NUEVO), (OPCION_VIEJA, OPCION_NUEVA), (MODO_VIEJO, MODO_NUEVO),
                         (VISTA_VIEJA, VISTA_NUEVA), (CAPAS_VIEJO, CAPAS_NUEVO), (CLIC_VIEJO, CLIC_NUEVO)]:
        n = n.replace(viejo, nuevo, 1)
    print(f"Círculos reemplazados por glifos: {circulos} (1 rombo para los sismos, el resto cuadros)")
    print("Antes y después: línea arrastrable con tirador y etiquetas; modo «Luz de noche, año contra año»")
    # Las traducciones se preparan ANTES de escribir nada: así el cambio nunca queda a medias
    e = R / "i18n" / "en.json"; nuevo_en = None
    if e.exists():
        x = e.read_text(); E = json.loads(x); nuevas = [(k, v) for k, v in TRADUCCIONES.items() if k not in E]
        if nuevas:
            L = x.split("\n"); cierres = [k for k, l in enumerate(L) if l.strip() == "}"]
            if cierres and len(L) > 2:   # una entrada por línea: se agregan al final sin reformatear el archivo
                i = max(cierres); j = max(k for k in range(i) if L[k].strip())
                sp = re.match(r"^(\s*)", L[j]).group(1)
                if not L[j].rstrip().endswith(","): L[j] = L[j].rstrip() + ","
                for k, (a, b) in enumerate(nuevas):
                    L.insert(j + 1 + k, sp + json.dumps(a, ensure_ascii=False) + ": " + json.dumps(b) + ("," if k < len(nuevas) - 1 else ""))
                nuevo_en = "\n".join(L)
            else:                         # otro formato: se agregan al diccionario
                E.update(dict(nuevas)); nuevo_en = json.dumps(E, ensure_ascii=False, indent=1)
            json.loads(nuevo_en)
    if not APLICAR:
        print("\nVISTA PREVIA: no se cambió nada. Usa --aplicar."); return
    shutil.copy(H, R / "herramientas.js.antes-rediseno")
    H.write_text(n)
    if nuevo_en: e.write_text(nuevo_en)
    print("\nAPLICADO. Copia de seguridad: herramientas.js.antes-rediseno. Ahora: node build.mjs")

if __name__ == "__main__":
    main()
