// Fichas del mapa: lagos y ríos con nombre y tendencia; escuelas y centros de salud con su dato a la vista.
(function () {
  if (!window.L || window.fichaAgua) return;
  L.Popup.mergeOptions({ autoPanPaddingTopLeft: [84, 152], autoPanPaddingBottomRight: [24, 24] });   // que la barra de arriba y el riel no tapen la ventana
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
    setTimeout(ordenarTodo, 60); setTimeout(ordenarTodo, 700);   // otra vez al terminar la animación de entrada
  };
  window.fichaAgua = (nombre, linea, tipo) => L.divIcon({ className: "", iconSize: null, iconAnchor: [12, 14],
    html: `<div class="ficha-cde"><span class="ico" style="background:${tipo === "rio" ? "#9ED8FF" : "#5AAEF5"}">${ICONO_AGUA}</span><span class="t"><b>${esc(nombre)}</b><small>${esc(linea)}</small></span></div>` });
  window.fichaLugar = (tipo, dato, color) => L.divIcon({ className: "", iconSize: null, iconAnchor: [12, 12],
    html: `<div class="ficha-cde solo"><span class="ico" style="background:${color}" aria-label="${tipo === "salud" ? "Centro de salud" : "Escuela"}">${tipo === "salud" ? CRUZ : "E"}</span><span class="t"><small>${esc(dato)}</small></span></div>` });
})();

// L.superficie: convierte miles de puntos en una superficie suave y continua (como un producto satelital),
// en vez de una nube de puntitos. Al pasar el cursor muestra el valor del punto más cercano.
// leyenda(): una sola leyenda para todas las herramientas (barra de color con valores en texto, título y fuente).
(function () {
  if (!window.L || L.superficie) return;

  const rampa = (colores) => {   // 256 colores interpolados a partir de una lista
    const c = document.createElement("canvas"); c.width = 256; c.height = 1;
    const g = c.getContext("2d"), grad = g.createLinearGradient(0, 0, 256, 0);
    colores.forEach((col, i) => grad.addColorStop(i / (colores.length - 1), col));
    g.fillStyle = grad; g.fillRect(0, 0, 256, 1);
    return g.getImageData(0, 0, 256, 1).data;
  };

  // Distancia típica (mediana) entre una medición y su vecina más cercana, en metros: el radio «auto»
  // cierra los huecos a lo largo de una pasada pero no rellena entre pasadas.
  const espaciado = (puntos) => {
    if (puntos.length < 2) return 500;
    const paso = Math.max(1, Math.floor(puntos.length / 300)), d = [];
    for (let i = 0; i < puntos.length; i += paso) {
      const a = puntos[i], kx = 111320 * Math.cos(a[0] * Math.PI / 180); let m = Infinity;
      for (const b of puntos) { if (b === a) continue; const dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * 110540, dd = dx * dx + dy * dy; if (dd > 0 && dd < m) m = dd; }
      if (isFinite(m)) d.push(Math.sqrt(m));
    }
    d.sort((x, y) => x - y); return Math.max(50, d[Math.floor(d.length / 2)] * 0.9);
  };
  L.Superficie = L.Layer.extend({
    options: { modo: "densidad", rango: null, radioM: 1500, radioMin: 14, radioMax: 70, aporte: 0.22, max: null, paleta: ["#0b1a2a", "#1d6fa3", "#4cc3ff", "#eafcff"], opacidad: 0.85,
               pane: "overlayPane", texto: (v) => String(v), umbral: 0.02 },
    initialize: function (puntos, opciones) { L.setOptions(this, opciones); this._puntos = puntos; },
    setPuntos: function (puntos) { this._puntos = puntos; this._calcMax(); if (this._map) this._redibujar(); return this; },
    _calcMax: function () {   // percentil 90: un valor extremo no deja todo lo demás apagado
      if (this.options.max) { this._max = this.options.max; return; }
      const v = this._puntos.map((p) => p[2] || 0).filter((x) => x > 0).sort((a, b) => a - b);
      this._max = v.length ? v[Math.floor(v.length * 0.9)] || v[v.length - 1] : 1;
    },
    onAdd: function (map) {
      this._map = map;
      const c = this._lienzo = L.DomUtil.create("canvas", "leaflet-zoom-animated superficie");
      c.style.pointerEvents = "none"; c.style.opacity = this.options.opacidad;
      map.getPane(this.options.pane).appendChild(c);
      this._paleta = rampa(this.options.paleta);
      if (this.options.radioM === "auto") this.options.radioM = espaciado(this._puntos);
      this._calcMax();
      if (this.options.leyenda) {   // la leyenda vive con la capa: aparece y desaparece con ella
        this._ctl = L.control({ position: "bottomright" });
        this._ctl.onAdd = () => { const el = leyendaCDE({ ...this.options.leyenda, paleta: this.options.paleta }); L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); return el; };
        this._ctl.addTo(map);
      }
      map.on("moveend", this._redibujar, this);
      if (map.options.zoomAnimation && L.Browser.any3d) map.on("zoomanim", this._animarZoom, this);
      map.on("mousemove", this._mover, this); map.on("mouseout", this._salir, this);
      this._redibujar();
    },
    onRemove: function (map) {
      this._lienzo.remove(); this._tip && this._tip.remove(); this._ctl && this._ctl.remove();
      map.off("moveend", this._redibujar, this); map.off("zoomanim", this._animarZoom, this);
      map.off("mousemove", this._mover, this); map.off("mouseout", this._salir, this);
    },
    _radioPx: function () {   // el radio sigue al terreno: al acercar, la superficie crece como el mapa
      const map = this._map, c = map.getCenter(), p1 = map.latLngToContainerPoint(c);
      const p2 = map.latLngToContainerPoint([c.lat, c.lng + this.options.radioM / (111320 * Math.cos(c.lat * Math.PI / 180))]);
      return Math.max(this.options.radioMin, Math.min(this.options.radioMax, Math.abs(p2.x - p1.x)));
    },
    _redibujar: function () {
      const map = this._map, tam = map.getSize(), c = this._lienzo, esq = map.containerPointToLayerPoint([0, 0]);
      L.DomUtil.setPosition(c, esq); c.width = tam.x; c.height = tam.y;
      if (this.options.modo === "valor") return this._redibujarValor(map, tam, c);
      const g = c.getContext("2d"), r = this._radioPx(), max = this._max;
      // 1) intensidad: cada punto suma un brillo radial (solo el canal alfa)
      const sello = document.createElement("canvas"), d = Math.ceil(r * 2); sello.width = sello.height = d;
      const s = sello.getContext("2d"), grad = s.createRadialGradient(r, r, 0, r, r, r);
      grad.addColorStop(0, "rgba(0,0,0,1)"); grad.addColorStop(1, "rgba(0,0,0,0)"); s.fillStyle = grad; s.fillRect(0, 0, d, d);
      const visibles = []; g.clearRect(0, 0, tam.x, tam.y);
      for (const p of this._puntos) {
        const q = map.latLngToContainerPoint([p[0], p[1]]);
        if (q.x < -r || q.y < -r || q.x > tam.x + r || q.y > tam.y + r) continue;
        g.globalAlpha = this.options.aporte * Math.max(0.15, Math.min(1, (p[2] || 1) / max)); g.drawImage(sello, q.x - r, q.y - r);   // cada punto aporta poco: el color nace de la acumulación
        visibles.push([q.x, q.y, p]);
      }
      this._visibles = visibles; this._r = r;
      // 2) color: el alfa acumulado se traduce a la paleta
      const img = g.getImageData(0, 0, tam.x, tam.y), px = img.data, pal = this._paleta, umbral = this.options.umbral * 255;
      for (let i = 3; i < px.length; i += 4) {
        const a = px[i]; if (a <= umbral) { px[i] = 0; continue; }
        const k = a * 4; px[i - 3] = pal[k]; px[i - 2] = pal[k + 1]; px[i - 1] = pal[k + 2]; px[i] = Math.min(255, 40 + a * 1.4);
      }
      g.putImageData(img, 0, 0);
    },
    // Modo «valor»: promedio ponderado (alturas, profundidades). Nunca suma valores y no rellena lejos de las mediciones:
    // el radio es pequeño y fijo en metros, así que entre pasadas del láser queda vacío, como en los datos.
    _redibujarValor: function (map, tam, c) {
      const g = c.getContext("2d"), r = this._radioPx(), k = 2, W = Math.ceil(tam.x / k), H = Math.ceil(tam.y / k);
      const suma = new Float32Array(W * H), peso = new Float32Array(W * H), rr = r / k, visibles = [];
      for (const p of this._puntos) {
        const q = map.latLngToContainerPoint([p[0], p[1]]);
        if (q.x < -r || q.y < -r || q.x > tam.x + r || q.y > tam.y + r) continue;
        visibles.push([q.x, q.y, p]);
        const cx = q.x / k, cy = q.y / k, x0 = Math.max(0, Math.floor(cx - rr)), x1 = Math.min(W - 1, Math.ceil(cx + rr)), y0 = Math.max(0, Math.floor(cy - rr)), y1 = Math.min(H - 1, Math.ceil(cy + rr));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const d2 = ((x - cx) ** 2 + (y - cy) ** 2) / (rr * rr); if (d2 >= 1) continue;
          const w = (1 - d2) ** 2, i = y * W + x; suma[i] += w * p[2]; peso[i] += w;
        }
      }
      this._visibles = visibles; this._r = r;
      const [lo, hi] = this.options.rango || [Math.min(...this._puntos.map((p) => p[2])), Math.max(...this._puntos.map((p) => p[2]))];
      const img = g.createImageData(W, H), px = img.data, pal = this._paleta;
      for (let i = 0; i < W * H; i++) {
        if (peso[i] < 0.02) continue;
        const v = Math.max(0, Math.min(1, (suma[i] / peso[i] - lo) / (hi - lo || 1))), j = Math.round(v * 255) * 4, o = i * 4;
        px[o] = pal[j]; px[o + 1] = pal[j + 1]; px[o + 2] = pal[j + 2]; px[o + 3] = Math.round(255 * Math.min(1, peso[i] * 1.6));
      }
      const tmp = document.createElement("canvas"); tmp.width = W; tmp.height = H; tmp.getContext("2d").putImageData(img, 0, 0);
      g.clearRect(0, 0, tam.x, tam.y); g.imageSmoothingEnabled = true;
      // resplandor suave: la misma imagen achicada y vuelta a agrandar (funciona en Safari sin filtros), debajo de la nítida
      const brillo = document.createElement("canvas"); brillo.width = Math.max(1, W >> 2); brillo.height = Math.max(1, H >> 2);
      brillo.getContext("2d").drawImage(tmp, 0, 0, brillo.width, brillo.height);
      g.globalAlpha = 0.7; g.drawImage(brillo, 0, 0, tam.x, tam.y); g.globalAlpha = 1;
      g.drawImage(tmp, 0, 0, tam.x, tam.y);
    },
    _animarZoom: function (e) {
      const escala = this._map.getZoomScale(e.zoom), desp = this._map._getCenterOffset(e.center)._multiplyBy(-escala).subtract(this._map._getMapPanePos());
      L.DomUtil.setTransform(this._lienzo, desp, escala);
    },
    _mover: function (e) {   // valor del punto más cercano bajo el cursor
      if (!this._visibles) return;
      const { x, y } = e.containerPoint; let mejor = null, dmin = this._r * this._r;
      for (const v of this._visibles) { const d = (v[0] - x) ** 2 + (v[1] - y) ** 2; if (d < dmin) { dmin = d; mejor = v; } }
      if (!mejor) return this._salir();
      if (!this._tip) this._tip = L.tooltip({ direction: "top", offset: [0, -6], className: "superficie-tip" });
      this._tip.setLatLng([mejor[2][0], mejor[2][1]]).setContent(this.options.texto(mejor[2][2], mejor[2]));
      if (!this._map.hasLayer(this._tip)) this._tip.addTo(this._map);
    },
    _salir: function () { this._tip && this._map && this._map.removeLayer(this._tip); },
  });
  L.superficie = (puntos, opciones) => new L.Superficie(puntos, opciones);

  // ---------------- leyenda única
  const css = document.createElement("style");
  css.textContent = `.leyenda-cde{min-width:230px;max-width:300px;padding:12px 14px;border-radius:14px;color:#F4F5F7;font:500 13px/1.35 Inter,system-ui,sans-serif;
      background:rgba(8,11,18,.86);box-shadow:inset 0 0 0 1px rgba(255,255,255,.14),0 14px 36px -16px rgba(0,0,0,.9);-webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px)}
    .leyenda-cde b{display:block;font:700 14px/1.25 Inter,system-ui,sans-serif;margin-bottom:8px}
    .leyenda-cde .barra{height:12px;border-radius:6px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.12)}
    .leyenda-cde .marcas{display:flex;justify-content:space-between;margin-top:5px;font:600 12px/1 Inter,system-ui,sans-serif;color:#C9CDD5;font-variant-numeric:tabular-nums}
    .leyenda-cde .nota{margin-top:8px;color:#AEB3BD;font-size:12px}
    .leyenda-cde .fuente{margin-top:6px;color:#8C929C;font-size:11px}
    .superficie-tip{background:rgba(8,11,18,.92);color:#F4F5F7;border:0;border-radius:10px;font:600 13px Inter,system-ui,sans-serif;box-shadow:0 8px 20px -8px rgba(0,0,0,.8)}
    .superficie-tip::before{display:none}`;
  document.head.append(css);
  window.leyendaCDE = function ({ titulo, paleta, marcas, nota, fuente }) {
    const d = document.createElement("div"); d.className = "leyenda-cde";
    d.innerHTML = `<b></b><div class="barra" style="background:linear-gradient(90deg,${paleta.join(",")})"></div><div class="marcas"></div>${nota ? '<div class="nota"></div>' : ""}${fuente ? '<div class="fuente"></div>' : ""}`;
    d.querySelector("b").textContent = titulo;
    d.querySelector(".marcas").append(...marcas.map((m) => Object.assign(document.createElement("span"), { textContent: m })));
    if (nota) d.querySelector(".nota").textContent = nota;
    if (fuente) d.querySelector(".fuente").textContent = "Fuente: " + fuente;
    return d;
  };
})();

// L.glifo: igual que L.circleMarker (mismas opciones, tooltips, setStyle, setRadius, SVG o canvas),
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
// Nombres de lugares de USGS y GDACS en español (solo en la página en español; la inglesa los deja igual)
window.lugarES = (s) => {
  if (!s || !/^es/i.test(document.documentElement.lang)) return s || "";
  const R = { N: "norte", S: "sur", E: "este", W: "oeste", NE: "noreste", NW: "noroeste", SE: "sureste", SW: "suroeste", NNE: "nor-noreste", ENE: "este-noreste", ESE: "este-sureste", SSE: "sur-sureste", SSW: "sur-suroeste", WSW: "oeste-suroeste", WNW: "oeste-noroeste", NNW: "nor-noroeste" };
  const P = { "Mexico": "México", "Belize": "Belice", "Panama": "Panamá", "Dominican Republic": "República Dominicana", "Haiti": "Haití", "Cayman Islands": "Islas Caimán" };
  let t = String(s)
    .replace(/^(\d+(?:\.\d+)?) km ([NSEW]{1,3}) of /, (_, k, d) => `a ${k.replace(".", ",")} km al ${R[d] || d} de `)
    .replace(/^offshore /i, "frente a la costa de ").replace(/^near the coast of /i, "cerca de la costa de ")
    .replace(/^(Drought|Flood|Earthquake|Tropical Cyclone|Volcano|Forest fires?|Wildfire) in /i, "");
  for (const k in P) t = t.replace(new RegExp(`\\b${k}\\b`, "g"), P[k]);
  return t;
};

// Herramientas de plataforma.html: compartir esta vista, ¿qué hay aquí?, sismos fuertes
// desde 1900, descargar las capas visibles e imprimir. Usa window.PLATAFORMA, que la
// página define al final de su script (mapa, registro de capas y toggle).
(() => {
  const P = window.PLATAFORMA;
  if (!P) return;
  const { map, REG, esc } = P;
  const $ = (id) => document.getElementById(id);
  const reducido = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const hoy = () => new Date().toISOString().slice(0, 10);
  const num = (n, d = 0) => (n == null ? "sin dato" : Number(n).toLocaleString("es", { maximumFractionDigits: d }));

  // ================= Símbolos y movimiento del mapa (DESIGN.md, anexo del mapa) =================
  // La forma dice el tipo de dato: observación = círculo relleno, infraestructura = círculo hueco,
  // en movimiento = punto brillante. Al encender una capa, sus puntos entran en el orden del dato.
  const NOCHE = "#04060A";
  const FAMILIA = {
    quakes: "obs", storms: "obs", rivers: "agua", historicos: "obs", lagos: "agua", lugares: "obs",
    health: "salud", schools: "escuela", vissat: "movil",
  };
  const ESTILO = {
    obs: { color: NOCHE, weight: 1, opacity: 0.5 },
    agua: { color: NOCHE, weight: 1, opacity: 0.5, dashArray: null, fillColor: "#3B7DD8", fillOpacity: 0.9 },
    salud: { color: "#FF8A7A", weight: 2, opacity: 1, fill: false, radius: 4 },
    escuela: { color: "#EEF1F5", weight: 2, opacity: 0.9, fill: false, radius: 3.5 },
    movil: { color: NOCHE, weight: 1, fillColor: "#EEF1F5", fillOpacity: 1, radius: 3 },
  };
  const ENTRADA_MS = 700, PUNTO_MS = 220, NUMEROS_MS = 500;
  const animar = () => !reducido && document.visibilityState === "visible";
  const animCss = document.createElement("style");
  animCss.textContent = `
    @keyframes crece{from{transform:scale(0);opacity:0}to{transform:scale(1);opacity:1}}
    @keyframes sube{from{transform:translateY(4px);opacity:0}to{transform:none;opacity:1}}
    @keyframes late{from{transform:scale(.4);opacity:.9}to{transform:scale(2.2);opacity:0}}
    path.entra{transform-box:fill-box;transform-origin:center;animation:crece ${PUNTO_MS}ms cubic-bezier(.2,.7,.3,1) both}
    .leaflet-marker-icon.entra > *{animation:sube 300ms ease-out both;animation-delay:inherit}
    .volcan{width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-bottom:12px solid var(--v);filter:drop-shadow(0 0 1px #04060A)}
    .anillo{width:44px;height:44px;border-radius:5px;-webkit-mask:linear-gradient(#000 0 0) 0 0/14px 14px no-repeat,linear-gradient(#000 0 0) 100% 0/14px 14px no-repeat,linear-gradient(#000 0 0) 0 100%/14px 14px no-repeat,linear-gradient(#000 0 0) 100% 100%/14px 14px no-repeat;mask:linear-gradient(#000 0 0) 0 0/14px 14px no-repeat,linear-gradient(#000 0 0) 100% 0/14px 14px no-repeat,linear-gradient(#000 0 0) 0 100%/14px 14px no-repeat,linear-gradient(#000 0 0) 100% 100%/14px 14px no-repeat;border:2px solid #EEF1F5;animation:late 700ms ease-out both}
    .leaflet-labels-pane{opacity:.55}
    @media (prefers-reduced-motion:reduce){path.entra,.leaflet-marker-icon.entra > *,.anillo{animation:none}}`;
  document.head.appendChild(animCss);

  // Una capa de imagen es su propio dueño; un punto pertenece al grupo de su capa.
  const duenoDe = (capa) => Object.keys(REG).find((id) => REG[id].layer && (REG[id].layer === capa || REG[id].layer.hasLayer?.(capa)));
  let rafaga = [];
  map.on("layeradd", ({ layer }) => {
    if (layer instanceof L.LayerGroup) return; // solo lo que se dibuja
    if (!rafaga.length) queueMicrotask(procesarRafaga); // todos los hijos de una capa llegan en el mismo turno
    rafaga.push(layer);
  });
  function procesarRafaga() {
    const lote = rafaga; rafaga = [];
    const porDueno = new Map();
    for (const capa of lote) {
      const id = duenoDe(capa);
      if (!id) continue;
      if (!porDueno.has(id)) porDueno.set(id, []);
      porDueno.get(id).push(capa);
    }
    for (const [id, capas] of porDueno) entrar(id, capas);
  }
  function entrar(id, capas) {
    const fam = FAMILIA[id];
    const puntos = capas.filter((c) => c instanceof L.CircleMarker);
    const numeros = capas.filter((c) => c instanceof L.Marker && c.getElement()?.querySelector(".val-icon, .vivo"));
    const imagenes = capas.filter((c) => c instanceof L.TileLayer || c instanceof L.ImageOverlay);
    if (fam) puntos.forEach((c) => c.setStyle(ESTILO[fam]) && ESTILO[fam].radius && c.setRadius(ESTILO[fam].radius));
    else puntos.forEach((c) => c.setStyle({ color: NOCHE, weight: 1, opacity: 0.5 })); // sin borde blanco
    if (!animar()) return;
    // Orden del dato: sismos del más viejo al más reciente; lo demás, del mayor al menor.
    const tiempo = (c) => c.feature?.properties?.time;
    const orden = puntos.every((c) => tiempo(c) != null)
      ? [...puntos].sort((a, b) => tiempo(a) - tiempo(b))
      : [...puntos].sort((a, b) => b.getRadius() - a.getRadius());
    const paso = orden.length > 1 ? (ENTRADA_MS - PUNTO_MS) / (orden.length - 1) : 0;
    orden.forEach((c, i) => { const el = c.getElement?.(); if (!el) return; el.classList.remove("entra"); void el.getBoundingClientRect(); el.style.animationDelay = `${Math.round(i * paso)}ms`; el.classList.add("entra"); });
    const valor = (c) => parseFloat(c.getElement().textContent.replace(",", ".")) || 0;
    const nums = [...numeros].sort((a, b) => valor(b) - valor(a));
    const pasoN = nums.length > 1 ? (NUMEROS_MS - 300) / (nums.length - 1) : 0;
    nums.forEach((c, i) => { const el = c.getElement(); el.style.animationDelay = `${Math.round(i * pasoN)}ms`; el.classList.add("entra"); });
    imagenes.forEach((c) => {
      const el = c.getContainer?.() || c.getElement?.(); if (!el) return;
      const final = c.options.opacity ?? 1;
      el.style.transition = "none"; el.style.opacity = 0;
      requestAnimationFrame(() => { el.style.transition = "opacity 250ms ease-out"; el.style.opacity = final; });
    });
  }
  // Apagar una capa del menú: se desvanece 180 ms y después se quita (sus puntos, de una vez).
  const SALIDA_MS = 180;
  const quitar = map.removeLayer.bind(map);
  map.removeLayer = (capa) => {
    const esDelMenu = Object.values(REG).some((R) => R.layer === capa);
    if (!esDelMenu || !animar() || !map.hasLayer(capa)) return quitar(capa);
    const elementos = [];
    const juntar = (c) => { const el = c.getContainer?.() || c.getElement?.(); if (el) elementos.push(el); c.eachLayer?.(juntar); };
    juntar(capa);
    elementos.forEach((el) => { el.style.transition = `opacity ${SALIDA_MS}ms ease-in`; el.style.opacity = 0; });
    setTimeout(() => { if (map.hasLayer(capa)) quitar(capa); }, SALIDA_MS);
    return map;
  };
  // Elegir un lugar (listas, búsqueda): el mapa vuela y un anillo late una vez donde aterriza.
  const volar = map.flyTo.bind(map);
  map.flyTo = (destino, zoom, opciones) => {
    const r = volar(destino, zoom, opciones);
    if (animar()) map.once("moveend", () => {
      const anillo = L.marker(destino, { icon: L.divIcon({ className: "", html: '<div class="anillo"></div>', iconSize: [44, 44], iconAnchor: [22, 22] }), interactive: false, keyboard: false }).addTo(map);
      setTimeout(() => anillo.remove(), 800);
    });
    return r;
  };

  // ================= Barra de herramientas =================
  const css = document.createElement("style");
  css.textContent = `
    /* Visor (DESIGN.md, anexo 2): riel de íconos, cajón y hoja de resultados sobre el mapa. */
    .riel{position:absolute;z-index:1100;left:10px;top:10px;max-height:calc(100% - 20px);overflow-y:auto;width:68px;display:flex;flex-direction:column;gap:2px;padding:6px;box-sizing:border-box;background:rgba(4,6,10,.92);border:1px solid #262D36;border-radius:12px}
    .riel button{all:unset;box-sizing:border-box;position:relative;width:100%;min-height:56px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border-radius:8px;color:var(--sobre-noche-tenue);font:600 .75rem/1 var(--familia);cursor:pointer;text-align:center}
    .riel button:hover{color:var(--sobre-noche);background:rgba(238,241,245,.08)}
    .riel button[aria-expanded="true"],.riel button[aria-pressed="true"]{color:#04060A;background:var(--sodio)}
    .riel button:focus-visible{outline:3px solid var(--sodio);outline-offset:2px}
    .riel svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
    .riel button[data-activo]::after{content:"";position:absolute;top:7px;right:9px;width:8px;height:8px;border-radius:1.5px;transform:rotate(45deg);background:var(--sodio);box-shadow:0 0 0 2px #04060A}
    .cajon,.hoja{--tinta:var(--sobre-noche);--tenue:var(--sobre-noche-tenue);--linea:#262D36;--sodio-texto:var(--sodio);--ink:var(--sobre-noche);--muted:var(--sobre-noche-tenue);--line:#262D36;--accent:var(--sodio);--sodium:var(--sodio);
      position:absolute;box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain;background:rgba(4,6,10,.95);color:var(--sobre-noche);border:1px solid #262D36;border-radius:12px;box-shadow:0 10px 30px rgba(0,0,0,.45)}
    .cajon{z-index:1090;left:88px;top:10px;width:min(330px,calc(100% - 100px));max-height:calc(100% - 20px);padding:4px 14px 14px}
    .cajon-cab,.hoja-cab{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:48px}
    .cajon-cab h2{font-size:1.0625rem;margin:0;color:var(--sobre-noche)}
    .hoja-cab{padding:0 6px 0 14px;position:sticky;top:0;background:rgba(4,6,10,.98);z-index:1}
    .hoja-cab b{font-size:.8125rem;color:var(--sobre-noche-tenue);font-weight:600}
    .cerrar{all:unset;cursor:pointer;min-width:44px;min-height:44px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;color:var(--sobre-noche-tenue);font:600 .875rem var(--familia);padding:0 8px}
    .cerrar:hover{color:var(--sobre-noche);background:rgba(238,241,245,.08)}
    .cerrar:focus-visible{outline:3px solid var(--sodio);outline-offset:2px}
    .hoja{z-index:1080;left:88px;bottom:10px;width:min(470px,calc(100% - 100px));max-height:46%;padding:0 0 6px}
    .hoja.min{overflow:hidden}
    .hoja.min .hoja-cuerpo{display:none}
    .tools .grupo[hidden]{display:none}
    .tools .grupo-btns{display:flex;flex-direction:column}
    .tools .btn{all:unset;box-sizing:border-box;cursor:pointer;min-height:44px;display:flex;align-items:center;padding:0 10px;border-radius:8px;color:var(--sobre-noche);font-size:.9375rem;border-left:3px solid transparent}
    .tools .btn:hover{background:rgba(238,241,245,.08)}
    .tools .btn:focus-visible{outline:3px solid var(--sodio);outline-offset:-3px}
    .tools .btn[aria-pressed="true"]{border-left-color:var(--sodio);background:rgba(242,176,69,.12);font-weight:700}
    .cajon .mapnote{color:var(--sobre-noche-tenue)}
    @media (min-width:1180px){.visor.con-cajon .hoja{left:430px;width:min(470px,calc(100% - 440px))}}
    @media (min-width:701px){.visor.con-cajon .aviso-mapa{left:calc(428px + (100% - 492px) / 2);width:max-content;max-width:calc(100% - 492px);white-space:normal;text-align:center}}
    @media (max-width:700px){
      .riel{top:auto;left:0;right:0;bottom:0;width:auto;max-height:none;flex-direction:row;gap:0;padding:4px 2px calc(4px + env(safe-area-inset-bottom));border-radius:0;border-width:1px 0 0}
      .riel button{flex:1;min-width:0;min-height:56px;font-size:.6875rem}
      .cajon,.hoja{left:0;right:0;width:auto;bottom:var(--alto-riel,66px);border-radius:12px 12px 0 0}
      .cajon{top:auto;max-height:62%}
      .hoja{max-height:44%}
      .visor.con-cajon .hoja{display:none}
      .visor .leaflet-bottom{bottom:var(--alto-riel,66px)}
    }
    .lupa{all:unset;box-sizing:border-box;display:none;width:44px;height:44px;align-items:center;justify-content:center;border-radius:6px;color:var(--sobre-noche);cursor:pointer}
    .lupa svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}
    .lupa:focus-visible{outline:3px solid var(--sodio);outline-offset:2px}
    @media (max-width:700px){
      .search .lupa{display:inline-flex}
      .search.plegado{padding:0}
      .search.plegado form,.search.plegado .search-msg{display:none}
      .search:not(.plegado){display:flex;flex-wrap:wrap;align-items:flex-start;gap:4px;max-width:calc(100vw - 20px)}
      .search:not(.plegado) form{flex:1;min-width:0}
      .search:not(.plegado) input{width:auto;flex:1;min-width:0}
      .search:not(.plegado) .search-msg{flex-basis:100%}
    }
    .tools-msg{padding:0 14px 12px;margin:0;font-size:.875rem;color:var(--sobre-noche-tenue)}
    .tools-msg:empty{display:none}
    .quake-panel{display:none;align-items:center;gap:10px;padding:0 14px 12px;font-size:.875rem;color:var(--sobre-noche);background:var(--noche)}
    .quake-panel output{font-weight:800;color:var(--sodio);min-width:3em}
    .quake-panel.on{display:flex}
    .bosque-panel{display:none;padding:0 14px 14px;background:var(--noche);color:var(--sobre-noche);font-size:.875rem}
    .bosque-panel.on{display:block}
    .bosque-panel svg{display:block;max-width:100%;height:auto}
    .bosque-panel table{border-collapse:collapse;margin-top:8px}
    .bosque-panel td,.bosque-panel th{padding:3px 14px 3px 0;text-align:left;font-weight:400;color:var(--sobre-noche-tenue)}
    .calor-panel{display:none;padding:0 14px 14px;background:var(--noche);color:var(--sobre-noche);font-size:.875rem}
    .calor-panel.on{display:block}
    .calor-panel .ciudades{display:flex;flex-wrap:wrap;gap:2px 18px}
    .calor-panel .ciudades button{all:unset;cursor:pointer;min-height:44px;display:inline-flex;align-items:center;color:var(--sobre-noche-tenue);text-decoration:underline;text-decoration-color:transparent;text-decoration-thickness:2px;text-underline-offset:.35em}
    .calor-panel .ciudades button:disabled{opacity:.4;cursor:default}
    .calor-panel .ciudades button[aria-pressed="true"]{color:var(--sobre-noche);text-decoration-color:var(--sodio)}
    .calor-panel .ciudades button:focus-visible{outline:3px solid var(--sodio);outline-offset:2px}
    .resumen{list-style:none;padding:0;margin:4px 0 0;display:grid;gap:2px}
    .resumen button{all:unset;box-sizing:border-box;width:100%;cursor:pointer;min-height:44px;padding:6px 0;display:grid;grid-template-columns:8.5em 1fr;gap:0 12px;align-items:baseline}
    .resumen button:focus-visible{outline:3px solid var(--sodio);outline-offset:2px}
    .resumen button:hover b{text-decoration:underline;text-underline-offset:.25em}
    .resumen span{color:var(--sobre-noche-tenue)}
    .resumen b{color:var(--sobre-noche);font-weight:700}
    .resumen small{grid-column:2;color:var(--sobre-noche-tenue)}
    .resumen .alto b{color:var(--sodio)}
    @media (prefers-reduced-motion:no-preference){.resumen li{animation:sube .35s cubic-bezier(.2,.7,.3,1) both;animation-delay:calc(var(--i) * 70ms)}}
    body.proyector header.sitio{display:none}
    body.proyector .visor{height:100svh}
    .qr-vista{background:#fff;color:#04060A;padding:8px 8px 6px;border-radius:var(--r-sm);text-align:center;font:600 12px/1.3 var(--familia);box-shadow:0 0 0 1px #262D36}
    .qr-vista svg{display:block;width:132px;height:132px}
    .rec-barra{height:3px;margin-top:10px;background:#262D36;border-radius:2px;overflow:hidden}
    .rec-barra i{display:block;height:100%;width:0;background:var(--sodio)}
    .calor-panel ul{list-style:none;display:flex;flex-wrap:wrap;gap:4px 16px;padding:0;margin:6px 0 0;color:var(--sobre-noche-tenue)}
    .calor-panel table{border-collapse:collapse;margin-top:10px}
    .calor-panel td,.calor-panel th{padding:3px 14px 3px 0;text-align:left;font-weight:400;color:var(--sobre-noche-tenue)}
    .calor-panel td.n{text-align:right;color:var(--sobre-noche);font-variant-numeric:tabular-nums}
    .calor-panel li::before{content:"";display:inline-block;width:12px;height:12px;margin-right:6px;vertical-align:-1px;background:var(--c)}
    .noche-panel{display:none;padding:0 14px 14px;background:var(--noche);color:var(--sobre-noche);font-size:.875rem}
    .noche-panel.on{display:block}
    .noche-panel .fila{display:flex;align-items:center;gap:12px}
    .noche-panel input{flex:1;accent-color:var(--sodio);min-height:44px}
    .noche-panel output{font-weight:800;color:var(--sodio);min-width:4.5em;font-variant-numeric:tabular-nums}
    .noche-panel input[type="date"]{min-height:44px;background:var(--noche);color:var(--sobre-noche);border:1px solid var(--sobre-noche-tenue);border-radius:6px;padding:0 8px;color-scheme:dark}
    .noche-panel select{min-height:44px;background:var(--noche);color:var(--sobre-noche);border:1px solid var(--sobre-noche-tenue);border-radius:6px;padding:0 8px}
    .noche-diaria{filter:contrast(1.8)}   /* apaga el grano gris de nubes y deja las luces */
    .noche-panel .rampa{height:10px;max-width:320px;margin:4px 0 2px;background:linear-gradient(90deg,var(--r))}
    .noche-panel .escala{display:flex;justify-content:space-between;max-width:320px;color:var(--sobre-noche-tenue)}
    .noche-panel ol{margin:10px 0 0;padding-left:1.4em;color:var(--sobre-noche-tenue)}
    .noche-panel ol button{all:unset;cursor:pointer;min-height:44px;color:var(--sobre-noche);text-decoration:underline;text-underline-offset:.25em}
    .noche-panel button:focus-visible{outline:3px solid var(--sodio);outline-offset:2px}
    .noche-panel .reproducir{all:unset;cursor:pointer;min-height:44px;color:var(--sobre-noche);text-decoration:underline;text-underline-offset:.35em}
    .bosque-panel td.n{text-align:right;color:var(--sobre-noche);font-variant-numeric:tabular-nums}
    .quake-panel input{flex:1;accent-color:var(--sodio);min-height:44px}
    .ficha-punto dl{display:grid;grid-template-columns:auto auto;gap:2px 12px;margin:6px 0}
    .ficha-punto dt{color:#A9B4C4}.ficha-punto dd{margin:0;font-weight:600;text-align:right}
    .print-only{display:none}
    @media print{
      .top .btn,#nav,.riel,.cajon,.hoja-cab,.aviso-mapa,.sections,#lists,.leaflet-control-zoom{display:none!important}
      .visor{height:640px!important;break-inside:avoid}
      .hoja{position:static!important;width:auto!important;max-height:none!important;background:#fff!important;color:#000!important;border:0!important;box-shadow:none!important}
      .print-only{display:block;font-size:.85rem;margin:8px 0}
      body{background:#fff!important}
    }`;
  document.head.appendChild(css);

  const nota = $("mapnote");
  const barra = document.createElement("div");
  barra.className = "tools";
  barra.setAttribute("role", "group");
  barra.setAttribute("aria-label", "Herramientas del mapa");
  // Herramientas agrupadas por tema: cada grupo es un ícono del riel (el 0, el recorrido, es un ícono directo).
  const GRUPOS = [
    ["Para presentar", [["t-recorrido", "Recorrido guiado", 1]]],
    ["Agua", [["t-inunda", "Zonas que se inundan", 1], ["t-casas", "Casas en zonas inundables", 1], ["t-lagos", "Lagos y ríos (SWOT)", 1],
      ["t-fonseca", "Golfo de Fonseca", 1], ["t-fondo", "Profundidad del arrecife", 1]]],
    ["Bosque y clima", [["t-bosque", "Pérdida de bosque", 1], ["t-altura", "Altura del bosque", 1], ["t-seco", "Corredor Seco", 1], ["t-calor", "Islas de calor", 1]]],
    ["Luz y cambios", [["t-noche", "La noche año por año", 1], ["t-apagon", "Apagones tras un desastre", 1], ["t-antes", "Antes y después", 1]]],
    ["Tierra", [["t-sismos", "Sismos fuertes desde 1900", 1], ["t-fallas", "Fallas y volcanes", 1]]],
    ["Emergencias", [["t-resumen", "Riesgos de hoy", 1], ["t-expuestos", "Personas con lluvia fuerte", 1], ["t-laderas", "Deslizamientos con lluvia de hoy", 1], ["t-cercana", "Ayuda más cercana", 1], ["t-salud", "Salud: virus y dengue"]]],
    ["Herramientas", [["t-proyector", "Modo proyector con QR", 1], ["t-aqui", "¿Qué hay aquí?", 1], ["t-medir", "Medir distancia y área", 1], ["t-preguntas", "Preguntas al mapa", 1],
      ["t-instalar", "Instalar en el celular"], ["t-compartir", "Copiar enlace de esta vista"], ["t-bajar", "Descargar capas visibles"], ["t-imprimir", "Imprimir mapa"], ["t-offline", "Guardar para usar sin internet"], ["t-liviano", "Modo liviano (conexión lenta)", 1]]],
  ];
  // Cada grupo se muestra solo en el cajón, cuando se toca su ícono del riel.
  barra.innerHTML = GRUPOS.map(([titulo, botones], g) => `<div class="grupo" data-g="${g}" hidden role="group" aria-label="${titulo}"><div class="grupo-btns">
    ${botones.map(([id, texto, conmuta]) => `<button class="btn" type="button" id="${id}"${conmuta ? ' aria-pressed="false"' : ""}>${texto}</button>`).join("")}</div></div>`).join("");
  // Una línea por herramienta: qué pregunta responde (el dibujo vive en controles.css)
  const QUE_HACE = {
    "t-inunda": "Agua que el radar vio fuera de su cauce",
    "t-casas": "Cuántos edificios hay donde llega el agua",
    "t-lagos": "Si su nivel sube o baja, medido desde el espacio",
    "t-fonseca": "El color del agua del golfo, en lluvias y en seca",
    "t-fondo": "Qué tan hondo está el mar junto a las islas",
    "t-bosque": "Dónde se perdió vegetación y hace cuánto",
    "t-altura": "Cuántos metros miden los árboles, con láser",
    "t-seco": "Qué tan sedienta está la vegetación",
    "t-calor": "Los barrios donde el suelo se calienta más",
    "t-noche": "Cómo cambió la luz de cada lugar desde 2014",
    "t-apagon": "Qué lugares bajaron su luz varias noches",
    "t-antes": "Compara dos fechas arrastrando una cortina",
    "t-sismos": "Más de un siglo de temblores, año por año",
    "t-fallas": "Dónde se rompe el suelo y qué volcanes hay",
    "t-resumen": "Lluvia, fuego, sismos y alertas en una lista",
    "t-expuestos": "Cuánta gente vive donde lloverá más",
    "t-laderas": "Laderas frágiles donde hoy se espera lluvia",
    "t-cercana": "Toca un punto y mira el centro de salud más cercano",
    "t-salud": "Abre la página de salud con sus señales",
    "t-proyector": "Pantalla completa para una clase o reunión",
    "t-aqui": "Toca el mapa y lee todo lo de ese lugar",
    "t-medir": "Marca puntos y mide kilómetros o hectáreas",
    "t-preguntas": "Respuestas que cruzan varias capas",
    "t-instalar": "Ponlo en tu pantalla de inicio",
    "t-compartir": "El mismo encuadre y las mismas capas",
    "t-bajar": "Los datos que ves, en un archivo",
    "t-imprimir": "Una hoja con el mapa y su leyenda",
    "t-offline": "Guarda los datos en este aparato",
    "t-liviano": "Menos animaciones y menos descarga",
    "fn-vivo": "Fuegos, sismos y tormentas recién reportados",
    "fn-tarjeta": "Una tarjeta con los datos de tu municipio",
    "fn-historia": "El pasado de un lugar, en fechas",
    "fn-repetir": "Una película corta de lo que acaba de pasar",
  };
  const describir = () => barra.querySelectorAll(".btn:not([data-d])").forEach((x) => { if (QUE_HACE[x.id]) x.dataset.d = QUE_HACE[x.id]; });
  describir();
  new MutationObserver(describir).observe(barra, { childList: true, subtree: true });   // funciones.js agrega las suyas después
  const msg = document.createElement("p");
  msg.className = "tools-msg";
  msg.setAttribute("aria-live", "polite");
  const panelSismos = document.createElement("div");
  panelSismos.className = "quake-panel";
  panelSismos.innerHTML = `<label for="t-anio">Hasta</label><input type="range" id="t-anio" min="1900" max="${new Date().getFullYear()}" step="1"><output id="t-anio-v"></output>`;
  const panelBosque = document.createElement("div");
  panelBosque.className = "bosque-panel";
  const panelCalor = document.createElement("div");
  panelCalor.className = "calor-panel";
  const panelCasas = document.createElement("div");
  panelCasas.className = "bosque-panel";
  const panelNoche = document.createElement("div");
  panelNoche.className = "noche-panel";
  const panelAltura = document.createElement("div");
  panelAltura.className = "calor-panel";
  const panelSeco = document.createElement("div");
  panelSeco.className = "calor-panel";
  const panelFonseca = document.createElement("div");
  panelFonseca.className = "calor-panel";
  const panelAntes = document.createElement("div");
  panelAntes.className = "noche-panel";
  const panelPreguntas = document.createElement("div");
  panelPreguntas.className = "calor-panel";
  const panelExpuestos = document.createElement("div");
  panelExpuestos.className = "noche-panel calor-panel";
  const panelCercana = document.createElement("div");
  panelCercana.className = "calor-panel";
  const panelLaderas = document.createElement("div");
  panelLaderas.className = "noche-panel calor-panel";
  const panelResumen = document.createElement("div");
  panelResumen.className = "calor-panel";
  panelResumen.setAttribute("aria-live", "polite");
  const panelRecorrido = document.createElement("div");
  panelRecorrido.className = "calor-panel";
  panelRecorrido.setAttribute("role", "region");
  panelRecorrido.setAttribute("aria-label", "Recorrido guiado");

  // ================= Visor: riel de íconos, cajón y hoja de resultados (DESIGN.md, anexo 2) =================
  const visor = $("visor");
  const ICONO = {
    capas: '<path d="M12 3 3 8l9 5 9-5-9-5Z"/><path d="m3 12.5 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
    recorrido: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l6-3.5-6-3.5Z"/>',
    agua: '<path d="M12 3c3.5 4.5 6 7.6 6 10.5a6 6 0 0 1-12 0C6 10.6 8.5 7.5 12 3Z"/>',
    bosque: '<path d="M12 3 6.5 11h3L6 16h12l-3.5-5h3L12 3Z"/><path d="M12 16v5"/>',
    noche: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>',
    tierra: '<path d="M3 20 9.5 8l3.5 6 2-3 6 9H3Z"/>',
    riesgo: '<path d="M12 3.5 2.5 20h19L12 3.5Z"/><path d="M12 10v4.5"/><path d="M12 17.2v.1"/>',
    mas: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  };
  // [clave, texto, título del cajón, grupo de GRUPOS (null = capas del mapa; "t-…" = acción directa)]
  const RIEL = [["capas", "Capas", "Capas del mapa", null], ["recorrido", "Guía", "", "t-recorrido"], ["riesgo", "Riesgo", "Emergencias", 5],
    ["agua", "Agua", "Agua", 1], ["bosque", "Bosque", "Bosque y clima", 2], ["noche", "Noche", "Luz y cambios", 3], ["tierra", "Tierra", "Tierra", 4], ["mas", "Más", "Herramientas", 6]];
  const riel = document.createElement("nav");
  riel.className = "riel";
  riel.setAttribute("aria-label", "Herramientas del mapa");
  riel.innerHTML = RIEL.map(([k, t, , g]) => `<button type="button" data-k="${k}" ${typeof g === "string" ? 'aria-pressed="false"' : 'aria-expanded="false" aria-controls="cajon"'}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONO[k]}</svg>${t}</button>`).join("");
  const cajon = document.createElement("section");
  cajon.className = "cajon"; cajon.id = "cajon"; cajon.hidden = true;
  cajon.setAttribute("aria-labelledby", "cajon-tit");
  cajon.innerHTML = `<div class="cajon-cab"><h2 id="cajon-tit">Capas</h2><button type="button" class="cerrar" id="cajon-cerrar" aria-label="Cerrar el panel">Cerrar</button></div><div id="cajon-capas"></div>`;
  cajon.querySelector("#cajon-capas").append(nota, $("menu"));
  cajon.append(barra);
  const hoja = document.createElement("section");
  hoja.className = "hoja"; hoja.hidden = true;
  hoja.setAttribute("aria-label", "Resultado de la herramienta");
  hoja.innerHTML = `<div class="hoja-cab"><b>Resultado</b><button type="button" class="cerrar" id="hoja-min" aria-expanded="true">Ocultar</button></div><div class="hoja-cuerpo"></div>`;
  hoja.querySelector(".hoja-cuerpo").append(panelRecorrido, panelResumen, panelLaderas, msg, panelPreguntas, panelAntes, panelNoche, panelSismos, panelBosque, panelCalor, panelCasas, panelAltura, panelSeco, panelFonseca, panelExpuestos, panelCercana);
  visor.append(riel, cajon, hoja);
  const enCelular = () => matchMedia("(max-width: 700px)").matches;
  let abierto = null;
  function abrirCajon(k) {
    const [, , titulo, g] = RIEL.find((r) => r[0] === k);
    abierto = k;
    riel.querySelectorAll("[aria-expanded]").forEach((b) => b.setAttribute("aria-expanded", String(b.dataset.k === k)));
    $("cajon-tit").textContent = titulo;
    cajon.querySelector("#cajon-capas").hidden = g !== null;
    barra.hidden = g === null;
    barra.querySelectorAll(".grupo").forEach((d) => { d.hidden = +d.dataset.g !== g; });
    cajon.hidden = false; visor.classList.add("con-cajon");
    cajon.scrollTop = 0;
    // En pantallas tactiles no enfocar el buscador de capas: abria el teclado sin pedirlo
    const tactil = matchMedia("(pointer: coarse)").matches, tit = $("cajon-tit");
    if (tactil && g === null) { tit.setAttribute("tabindex", "-1"); tit.focus({ preventScroll: true }); }
    else (cajon.querySelector(g === null ? "#menu input, #menu button" : `.grupo[data-g="${g}"] .btn`) || $("cajon-cerrar")).focus({ preventScroll: true });
  }
  function cerrarCajon(devolverFoco) {
    if (!abierto) return;
    const k = abierto; abierto = null;
    cajon.hidden = true; visor.classList.remove("con-cajon");
    riel.querySelectorAll("[aria-expanded]").forEach((b) => b.setAttribute("aria-expanded", "false"));
    if (devolverFoco) riel.querySelector(`[data-k="${k}"]`).focus();
  }
  riel.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    const [, , , g] = RIEL.find((r) => r[0] === b.dataset.k);
    if (typeof g === "string") { cerrarCajon(); $(g).click(); return; }
    abierto === b.dataset.k ? cerrarCajon() : abrirCajon(b.dataset.k);
  });
  $("cajon-cerrar").onclick = () => cerrarCajon(true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && abierto) cerrarCajon(true); });
  // Una herramienta de datos a la vez (DESIGN.md, anexo 2): encender una apaga la anterior.
  const EXCLUSIVAS = ["t-resumen", "t-laderas", "t-inunda", "t-casas", "t-lagos", "t-fonseca", "t-fondo", "t-bosque", "t-altura", "t-seco", "t-calor", "t-noche", "t-apagon", "t-antes", "t-fallas", "t-preguntas", "t-expuestos", "t-sismos", "t-recorrido", "t-medir", "t-aqui", "t-cercana"];
  // Para la busqueda de lugares: apaga la herramienta activa con su propia limpieza
  window.cerrarHerramientas = () => EXCLUSIVAS.forEach((id) => { const x = $(id); if (x && x.getAttribute("aria-pressed") === "true") x.click(); });
  barra.addEventListener("click", (e) => {
    const b = e.target.closest(".btn"); if (!b) return;
    if (EXCLUSIVAS.includes(b.id) && b.getAttribute("aria-pressed") !== "true")
      EXCLUSIVAS.forEach((id) => { if (id !== b.id && $(id).getAttribute("aria-pressed") === "true") $(id).click(); });
    // El titulo de la hoja es el nombre de la herramienta, y el resultado empieza arriba
    const cab = hoja.querySelector(".hoja-cab b");
    if (cab && b.hasAttribute("aria-pressed")) { const on = b.getAttribute("aria-pressed") !== "true"; cab.textContent = on ? b.textContent.trim() : "Resultado"; hoja.querySelector(".hoja-cuerpo").scrollTop = 0; }
    if (enCelular()) setTimeout(() => cerrarCajon(), 0); // en el celular, el resultado necesita la pantalla
  }, true);
  // Hoja: visible cuando hay un texto o un panel encendido; el punto del riel marca el grupo activo.
  const hojaCuerpo = hoja.querySelector(".hoja-cuerpo");
  // Solo escribe si el valor cambia, y no observa el riel: si no, el observador se dispararía a sí mismo.
  function actualizar() {
    const vacia = !msg.textContent.trim() && !hojaCuerpo.querySelector(":scope > .on");
    if (hoja.hidden !== vacia) hoja.hidden = vacia;
    RIEL.forEach(([k, , , g]) => {
      const b = riel.querySelector(`[data-k="${k}"]`);
      if (typeof g === "string") {
        const v = $(g).getAttribute("aria-pressed") || "false";
        if (b.getAttribute("aria-pressed") !== v) b.setAttribute("aria-pressed", v);
        return;
      }
      const activo = g !== null && !!barra.querySelector(`.grupo[data-g="${g}"] [aria-pressed="true"]`);
      if (activo !== b.hasAttribute("data-activo")) b.toggleAttribute("data-activo", activo);
    });
  }
  const observador = new MutationObserver(actualizar);
  observador.observe(hojaCuerpo, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class"] });
  observador.observe(barra, { subtree: true, attributes: true, attributeFilter: ["aria-pressed"] });
  $("hoja-min").onclick = () => {
    const min = hoja.classList.toggle("min");
    $("hoja-min").textContent = min ? "Mostrar" : "Ocultar";
    $("hoja-min").setAttribute("aria-expanded", String(!min));
  };
  // El mapa llena la pantalla bajo la barra del sitio; el zoom va a la derecha, lejos del riel.
  const medir_ = () => {
    document.documentElement.style.setProperty("--alto-barra", `${document.querySelector("header.placa")?.offsetHeight || 64}px`);
    document.documentElement.style.setProperty("--alto-riel", enCelular() ? `${riel.offsetHeight}px` : "0px");
    map.invalidateSize();
  };
  map.zoomControl?.setPosition("topright");
  // Celular: el buscador se pliega en un botón de lupa (como Google Earth) para no tapar medio mapa.
  const buscador = document.querySelector(".search");
  if (buscador) {
    const lupa = document.createElement("button");
    lupa.type = "button"; lupa.className = "lupa";
    lupa.setAttribute("aria-label", "Buscar un lugar"); lupa.setAttribute("aria-expanded", "false");
    lupa.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/></svg>';
    buscador.prepend(lupa);
    const plegar = (si) => { buscador.classList.toggle("plegado", si); lupa.setAttribute("aria-expanded", String(!si)); if (!si) $("q")?.focus(); };
    if (enCelular()) plegar(true);
    lupa.onclick = () => plegar(!buscador.classList.contains("plegado"));
    buscador.addEventListener("keydown", (e) => { if (e.key === "Escape" && enCelular()) { plegar(true); lupa.focus(); } });
    // Tras buscar, en el celular se pliega solo para dejar ver el mapa (el resultado queda en la ficha del lugar).
    buscador.querySelector("form")?.addEventListener("submit", () => { if (enCelular()) setTimeout(() => { if ($("q-msg")?.textContent.includes(":")) plegar(true); }, 1200); });
  }
  medir_();
  addEventListener("resize", medir_);
  // La barra crece cuando nav-liquida.js arma la píldora (después de medir): sin esto, el aviso «No es un sistema
  // oficial de alerta» y los controles quedaban tapados por el menú en el celular.
  if (window.ResizeObserver) { const cab = document.querySelector("header.placa"); if (cab) new ResizeObserver(() => medir_()).observe(cab); }
  const avisar = (t) => { msg.textContent = t; };

  // ================= Compartir esta vista =================
  // #v=lat,lon,zoom&c=capa1,capa2: abre el mismo encuadre con las mismas capas.
  const capasActivas = () => Object.keys(REG).filter((id) => $("chk-" + id)?.checked);
  function escribirHash() {
    const c = map.getCenter();
    const abierto = $("t-antes")?.getAttribute("aria-pressed") === "true" && $("t-antes-m");
    const ab = abierto ? "&ab=" + [$("t-antes-m").value, $("t-antes-a")?.value || "", $("t-antes-d")?.value || "", Math.round(+($("t-antes-c")?.value ?? 50))].map(encodeURIComponent).join("~") : "";
    const h = `#v=${c.lat.toFixed(4)},${c.lng.toFixed(4)},${+map.getZoom().toFixed(2)}&c=${capasActivas().join(",")}${ab}`;
    history.replaceState(null, "", h);
    try { localStorage.setItem("cde-ultima-vista", h.replace(/&ab=[^&]*/, "")); } catch {}
  }
  // «Antes y después» compartido: se guarda aquí y se aplica cuando la herramienta ya está armada (más abajo).
  let abPendiente = null;
  let antesListo = false, abrirAntesSolo = null;
  function leerHash() {
    const q = new URLSearchParams(location.hash.slice(1));
    if (q.get("ab")) { abPendiente = [q.get("ab"), (q.get("v") || "").split(",").map(Number)]; if (antesListo) restaurarAntes(); }
    const v = (q.get("v") || "").split(",").map(Number);
    // Sin animación: en una pestaña en segundo plano la animación se pausa y el mapa no se movería.
    if (v.length === 3 && v.every(Number.isFinite)) map.setView([v[0], v[1]], v[2], { animate: false });
    if (!q.has("c")) return;
    const quiero = new Set(q.get("c").split(",").filter((id) => REG[id]));
    for (const id of Object.keys(REG)) {
      const chk = $("chk-" + id);
      if (chk && chk.checked !== quiero.has(id)) { chk.checked = quiero.has(id); chk.dispatchEvent(new Event("change", { bubbles: true })); }
    }
  }
  // Sin enlace compartido: vuelve al último encuadre y capas de este navegador (se guarda solo aquí, nunca se envía).
  let volvio = false;
  if (!/(^|[#&])v=/.test(location.hash)) {
    try { const u = localStorage.getItem("cde-ultima-vista");
      if (u && /^#v=[-\d.]+,[-\d.]+,[\d.]+&c=[\w,-]*$/.test(u)) { history.replaceState(null, "", u); volvio = true; } } catch {}
  }
  leerHash();
  if (volvio) avisar("Volviste a tu última vista. Se guarda solo en este celular.");
  // Pegar otro enlace en la misma pestaña solo cambia lo que va después de "#": no recarga la página.
  addEventListener("hashchange", leerHash);
  map.on("moveend", escribirHash);
  $("menu").addEventListener("change", (e) => { if (e.target.id?.startsWith("chk-")) escribirHash(); });
  escribirHash();
  $("t-compartir").onclick = async () => {
    escribirHash();
    try { await navigator.clipboard.writeText(location.href); avisar("Enlace copiado: abre este mismo encuadre con las mismas capas."); }
    catch { avisar(`No se pudo copiar solo. Copia esta dirección: ${location.href}`); }
  };

  // El enlace «No es un sistema oficial de alerta» lleva al aviso sin tocar la dirección: con href="#aviso"
  // se perdía el #v=…&c=… y un enlace copiado justo después ya no abría el mismo mapa.
  document.querySelectorAll('a[href="#aviso"]').forEach((a) => a.addEventListener("click", (e) => {
    const av = $("aviso"); if (!av) return;
    e.preventDefault(); av.scrollIntoView({ behavior: reducido ? "auto" : "smooth", block: "center" }); av.focus({ preventScroll: true });
  }));

  // Salud vive en su propia página (salud.html): virus respiratorios de la OMS, dengue de la OPS y lluvia por departamento.
  $("t-salud").onclick = () => { location.href = "salud"; };

  // ================= Modo liviano (conexión lenta) =================
  {
    const liv = window.CDE_LIVIANO || { on: false };
    $("t-liviano").setAttribute("aria-pressed", String(!!liv.on));
    $("t-liviano").onclick = () => {
      try { localStorage.setItem("cde-liviano", liv.on ? "0" : "1"); } catch {}
      avisar(liv.on ? "Modo normal. Recargando…" : "Modo liviano: sin animaciones y con menos imágenes. Recargando…");
      setTimeout(() => location.reload(), 700);
    };
    if (liv.auto && !volvio) avisar("Tu conexión es lenta o tienes el ahorro de datos activado: el mapa abrió en modo liviano, sin animaciones. Puedes quitarlo en Herramientas.");
  }

  // ================= ¿Qué hay aquí? =================
  // Carga una sola vez municipios, lluvia y las copias de OSM; todo sale de archivos del sitio.
  let datos = null;
  // Si tarda, dice que está bajando; si no hay red, lo recuerda para que el aviso no culpe a los datos.
  const BAJANDO = "Bajando los datos…", ESPERA_MS = 400;
  let sinRed = false;
  const cargar = (u) => {
    const t = setTimeout(() => avisar(BAJANDO), ESPERA_MS);
    return fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => { sinRed = true; return null; })
      .finally(() => { clearTimeout(t); if (msg.textContent === BAJANDO) avisar(""); });
  };
  const sinDatos = (t) => {
    avisar(sinRed ? "No se pudieron bajar los datos: revisa la conexión a internet y vuelve a pulsar el botón." : t);
    sinRed = false;
  };
  async function datosPunto() {
    if (!datos) {
      const [geo, mun, lluvia, esc_, sal] = await Promise.all(["data/municipios.geojson", "data/municipios.json",
        "data/lluvia_municipios.json", "data/osm_schools.json", "data/osm_health.json"].map(cargar));
      datos = { geo, mun: mun?.municipios || {}, lluvia, escuelas: esc_?.elements || [], salud: sal?.elements || [] };
    }
    return datos;
  }
  const dentro = (x, y, pols) => pols.some((pol) => {
    let adentro = false;
    for (const anillo of pol) for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
      const [xi, yi] = anillo[i], [xj, yj] = anillo[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) adentro = !adentro;
    }
    return adentro;
  });
  const km = (a, b) => {
    const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  };
  function cercano(lista, punto) {
    let mejor = null, d = Infinity;
    for (const e of lista) { const k = km(punto, [e.lat, e.lon]); if (k < d) { d = k; mejor = e; } }
    return mejor ? { e: mejor, d } : null;
  }
  let modoAqui = false;
  $("t-aqui").onclick = () => {
    modoAqui = !modoAqui;
    $("t-aqui").setAttribute("aria-pressed", String(modoAqui));
    if (modoAqui && modoMedir) $("t-medir").click();
    if (modoAqui && modoCercana) $("t-cercana").click();
    map.getContainer().style.cursor = modoAqui ? "crosshair" : "";
    avisar(modoAqui ? "Toca un punto del mapa para ver su municipio, la lluvia y la escuela y el centro de salud más cercanos." : "");
  };
  map.on("click", async (e) => {
    if (!modoAqui) return;
    const pop = L.popup({ maxWidth: 300 }).setLatLng(e.latlng).setContent("Buscando…").openOn(map);
    const d = await datosPunto();
    const p = [e.latlng.lat, e.latlng.lng];
    const f = d.geo?.features.find((f) => dentro(p[1], p[0], f.geometry.coordinates));
    const m = f ? d.mun[f.id] || {} : null;
    const ll = f && d.lluvia?.municipios?.[f.id];
    const fila = (t, v) => `<dt>${t}</dt><dd>${v}</dd>`;
    const lugar = (c, t) => (c ? `${esc(c.e.tags?.name || t)}, a ${num(c.d, 1)} km` : "sin dato");
    pop.setContent(`<div class="ficha-punto">
      <b>${f ? esc(f.properties.n) : "Fuera de Honduras y El Salvador"}</b>${f ? `<span style="color:#A9B4C4">, ${f.properties.p === "SV" ? "distrito" : "municipio"}</span>` : ""}
      <dl>${f ? fila("Lluvia de mañana (modelo)", ll ? `${num(ll[1]?.[0], 1)} mm` : "sin dato") + fila("Población 2025 (modelo)", num(m.pob)) : ""}
        ${fila("Escuela más cercana (OpenStreetMap)", lugar(cercano(d.escuelas, p), "Escuela sin nombre"))}
        ${fila("Salud más cercana (OpenStreetMap)", lugar(cercano(d.salud, p), "Centro sin nombre"))}</dl>
      <small style="color:#A9B4C4">Distancia en línea recta. OSM puede estar incompleto. No indica si la zona se inunda.</small>
      ${f ? `<br><a href="municipios.html">Ver la ficha completa del municipio</a>` : ""}</div>`);
  });

  // ================= Antes y después (Sentinel-2 cloudless de EOX) =================
  // Dos capas en paneles propios recortados por una cortina (como en valle-sula.html).
  // 2016: CC BY 4.0. 2018 en adelante: CC BY-NC-SA 4.0 (solo uso no comercial).
  const EOX = (capa) => `https://tiles.maps.eox.at/wmts/1.0.0/${capa}/default/g/{z}/{y}/{x}.jpg`;
  const ANIOS_EOX = { 2016: "s2cloudless_3857", ...Object.fromEntries([2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025].map((a) => [a, `s2cloudless-${a}_3857`])) };
  const ATRIB_EOX = (a) => `Sentinel-2 cloudless ${a} de <a href="https://s2maps.eu">EOX</a> (Copernicus Sentinel)`;
  // Luz de noche día a día (NASA Black Marble VNP46A2, con huecos de nube rellenados) para ver el apagón de Eta.
  // Eta tocó Honduras el 4 de noviembre de 2020; las primeras noches despejadas fueron del 7 al 9.
  const NOCHE_DIARIA = (f) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_GapFilled_BRDF_Corrected_DayNightBand_Radiance/default/${f}/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png`;
  const ETA_ANTES = ["2020-10-20", "2020-10-28", "2020-11-01"], ETA_DESPUES = ["2020-11-06", "2020-11-07", "2020-11-08", "2020-11-09", "2020-11-12", "2020-11-18"];
  const ETA_VISTA = [15.45, -87.95, 9];
  const fechaCorta = (f) => new Date(`${f}T12:00:00`).toLocaleDateString("es", { day: "numeric", month: "short" });
  let capaAntes = null, capaDespues = null;
  const barraAntes = Object.assign(document.createElement("div"), { ariaHidden: "true" });
  barraAntes.style.cssText = "position:absolute;top:0;bottom:0;width:4px;margin-left:-2px;background:#EEF1F5;z-index:650;cursor:ew-resize;touch-action:none;display:none;box-shadow:0 0 0 1px rgba(4,6,10,.45)";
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
  const soltarCortina = () => { if (!arrastrandoAntes) return; arrastrandoAntes = false; map.dragging.enable(); escribirHash(); };
  barraAntes.addEventListener("pointerup", soltarCortina); barraAntes.addEventListener("pointercancel", soltarCortina);
  barraAntes.addEventListener("keydown", (e) => { const c = $("t-antes-c"); if (!c) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); moverCortina(+c.value + (e.key === "ArrowLeft" ? -5 : 5)); escribirHash(); } });
  map.getContainer().appendChild(barraAntes);
  ["antes", "despues"].forEach((p, i) => { if (!map.getPane(p)) map.createPane(p).style.zIndex = 250 + i; });
  // Imágenes de datos (agua, calor, sequía, noche): se mezclan con el mapa base oscuro («screen»)
  // para que el relieve, las calles y los límites se vean a través y no parezcan pegadas encima.
  if (!map.getPane("imagenes")) Object.assign(map.createPane("imagenes").style, { zIndex: 350, mixBlendMode: "screen", pointerEvents: "none" });
  function recortarAntes() {
    if (!capaAntes) return;
    const t = $("t-antes-c").value / 100, size = map.getSize();
    const nw = map.containerPointToLayerPoint([0, 0]), se = map.containerPointToLayerPoint(size), x = nw.x + size.x * t;
    map.getPane("antes").style.clip = `rect(${nw.y}px,${x}px,${se.y}px,${nw.x}px)`;
    map.getPane("despues").style.clip = `rect(${nw.y}px,${se.x}px,${se.y}px,${x}px)`;
    barraAntes.style.left = `${t * 100}%`;
    barraAntes.setAttribute("aria-valuenow", String(Math.round(t * 100)));
    const ea = barraAntes.querySelector('[data-ab="a"]'), ed = barraAntes.querySelector('[data-ab="d"]'), sa = $("t-antes-a"), sd = $("t-antes-d");
    const texto = (s) => !s ? "" : s.options ? s.options[s.selectedIndex]?.text || "" : (s.value ? new Date(`${s.value}T12:00:00`).toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" }) : "");
    if (ea && ed) { ea.textContent = `◀ Antes: ${texto(sa)}`; ed.textContent = `Después: ${texto(sd)} ▶`;
      ea.style.display = t < .18 ? "none" : ""; ed.style.display = t > .82 ? "none" : ""; }   // si la línea está muy al borde, la etiqueta de ese lado no cabe
  }
  // Comparar dos días cualesquiera con imágenes diarias de GIBS: la foto del satélite, la lluvia medida o el gas
  // de los volcanes. Las fechas son UTC, como las publica la NASA; el día de hoy aún no está completo.
  const POR_DIA = {
    foto: { capa: "VIIRS_NOAA20_CorrectedReflectance_TrueColor", matriz: "GoogleMapsCompatible_Level9", z: 9, ext: "jpg", min: "2018-01-05",
      atrib: "Foto: VIIRS NOAA-20 (NASA) vía GIBS", vista: [14.6, -87.2, 7], antes: 8, despues: 1,
      texto: "Foto en color real del satélite NOAA-20 hacia el mediodía, a 375 m: se ven nubes, humo de incendios, ríos crecidos y lodo en el mar. Acércate hasta zoom 9 para el mejor detalle." },
    lluvia: { capa: "IMERG_Precipitation_Rate", matriz: "GoogleMapsCompatible_Level6", z: 6, ext: "png", min: "2000-06-01",
      atrib: "Lluvia: NASA GPM IMERG vía GIBS", vista: [14.6, -86.5, 6], fijo: ["2020-11-04", "2020-11-17"],
      texto: "Lluvia medida por satélite (NASA IMERG) en todo el día, a unos 10 km. Vienen puestos el 4 de noviembre de 2020 (Eta) y el 17 (Iota); cambia las fechas para comparar cualquier día desde el año 2000." },
    gas: { capa: "OMPS_NOAA20_SO2_Lower_Troposphere", matriz: "GoogleMapsCompatible_Level6", z: 6, ext: "png", min: "2024-10-31",
      atrib: "Gas: OMPS NOAA-20 SO₂ (NASA) vía GIBS", vista: [13.6, -88.8, 7], antes: 8, despues: 1,
      texto: "Dióxido de azufre (SO₂) en la parte baja de la atmósfera, medido una vez al día por el satélite NOAA-20, en celdas de unos 50 km. Los volcanes San Miguel, Santa Ana e Izalco lo sueltan; una nube grande puede indicar actividad, pero las nubes y la pasada del satélite cambian la medida de un día a otro. La red oficial de vigilancia es la del MARN (El Salvador)." },
  };
  const diaUTC = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const URL_DIA = (c, f) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${c.capa}/default/${f}/${c.matriz}/{z}/{y}/{x}.${c.ext}`;
  function capasAntes() {
    capaAntes?.remove(); capaDespues?.remove();
    const m = $("t-antes-m").value, a = $("t-antes-a").value, d = $("t-antes-d").value;
    if (!a || !d) return;
    if (POR_DIA[m]) {
      const c = POR_DIA[m], capa = (f, pane) => L.tileLayer(URL_DIA(c, f), { pane, maxNativeZoom: c.z, maxZoom: 17, opacity: c.ext === "png" ? 0.85 : 1, attribution: c.atrib }).addTo(map);
      capaAntes = capa(a, "antes"); capaDespues = capa(d, "despues");
      recortarAntes();
      avisar(`Izquierda: ${fechaLarga(a)}. Derecha: ${fechaLarga(d)}. ${c.texto}`);
      return;
    }
    if (m === "noche" && NOCHE_ANUAL) {   // mapas anuales propios (mediana anual de VIIRS), nítidos y comparables entre sí
      const img = (anio, pane) => L.imageOverlay(`data/noche_${anio}.png`, NOCHE_ANUAL.limites, { pane, opacity: 1, interactive: false, attribution: "Luz de noche: NOAA VIIRS DNB (mediana anual)" }).addTo(map);
      capaAntes = img(a, "antes"); capaDespues = img(d, "despues");
      recortarAntes();
      avisar(`Izquierda: la noche de ${a}. Derecha: la de ${d}. Arrastra la línea para comparar: donde a la derecha hay más luz, creció la ciudad o llegó la electricidad; donde hay menos, se apagó.`);
      return;
    }
    if (m === "eta") {
      const capa = (f, pane) => L.tileLayer(NOCHE_DIARIA(f), { pane, maxNativeZoom: 8, maxZoom: 12, className: "noche-diaria", attribution: "Luz de noche: NASA Black Marble (VNP46A2) vía GIBS" }).addTo(map);
      capaAntes = capa(a, "antes"); capaDespues = capa(d, "despues");
      recortarAntes();
      avisar(`Izquierda: noche del ${fechaCorta(a)} de 2020, antes de Eta. Derecha: noche del ${fechaCorta(d)}, después de que tocó Honduras el 4 de noviembre. Donde a la derecha falta luz, hubo apagón (o una nube que el satélite no filtró). El grano gris son nubes y reflejos. Las cifras por municipio están en «Apagones tras un desastre».`);
      return;
    }
    capaAntes = L.tileLayer(EOX(ANIOS_EOX[a]), { pane: "antes", maxNativeZoom: 15, maxZoom: 18, attribution: ATRIB_EOX(a) }).addTo(map);
    capaDespues = L.tileLayer(EOX(ANIOS_EOX[d]), { pane: "despues", maxNativeZoom: 15, maxZoom: 18, attribution: ATRIB_EOX(d) }).addTo(map);
    recortarAntes();
    avisar(`Izquierda: ${a}. Derecha: ${d}. Arrastra la línea para pasar de un año al otro. Escribe tu colonia en el buscador y acércate bastante con el botón +. Cada imagen junta las fotos sin nubes de todo el año del satélite Sentinel-2, donde cada punto mide 10 m: se ven calles y colonias nuevas, cultivos, ríos que cambiaron de cauce y bosque que desapareció, pero no casas sueltas.`);
  }
  let NOCHE_ANUAL = null;
  const aniosNoche = () => NOCHE_ANUAL ? NOCHE_ANUAL.anios.filter((a, i) => NOCHE_ANUAL.meses[i] === 12) : [];   // solo años completos
  $("t-antes").onclick = async () => {
    if (!NOCHE_ANUAL) NOCHE_ANUAL = await fetch("data/noche_anual.json").then((r) => r.ok ? r.json() : null).catch(() => null);
    const on = $("t-antes").getAttribute("aria-pressed") !== "true";
    $("t-antes").setAttribute("aria-pressed", String(on));
    panelAntes.classList.toggle("on", on);
    barraAntes.style.display = on ? "block" : "none";
    if (!on) { capaAntes?.remove(); capaDespues?.remove(); capaAntes = capaDespues = null; panelAntes.innerHTML = ""; avisar(""); return; }
    panelAntes.innerHTML = `<div class="fila"><label for="t-antes-m">Comparar</label><select id="t-antes-m"><option value="dia">Foto de día, año contra año</option><option value="foto">Foto del satélite, un día contra otro</option><option value="lluvia">Lluvia medida, un día contra otro</option><option value="gas">Gas de volcanes (SO₂), un día contra otro</option><option value="noche">Luz de noche, año contra año</option></select></div>
      <div class="fila"><label for="t-antes-c">Cortina</label><input type="range" id="t-antes-c" min="0" max="100" value="50"></div>
      <div class="fila" id="t-antes-f" style="flex-wrap:wrap"></div>`;
    $("t-antes-c").addEventListener("input", recortarAntes);
    $("t-antes-m").addEventListener("change", () => modoAntes(true));
    modoAntes(false);
  };
  {
    const abrirAntes = $("t-antes").onclick;
    abrirAntesSolo = abrirAntes;
    $("t-antes").onclick = async () => { await abrirAntes(); escribirHash(); };
  }
  // «change» y no «input»: la cortina avisa al soltarla, no 60 veces por segundo (Safari limita replaceState).
  panelAntes.addEventListener("change", escribirHash);
  async function restaurarAntes() {
    if (!abPendiente) return;
    const [ab, v] = abPendiente; abPendiente = null;
    const [m, a, d, c] = ab.split("~").map((x) => { try { return decodeURIComponent(x); } catch { return ""; } });
    if ($("t-antes").getAttribute("aria-pressed") !== "true") await abrirAntesBase();
    const sm = $("t-antes-m");
    if (!sm || ![...sm.options].some((o) => o.value === m)) { escribirHash(); return; }
    sm.value = m; modoAntes(false);
    const poner = (id, val) => { const e = $(id); if (!e || !val) return;
      const vale = e.matches("select") ? [...e.options].some((o) => o.value === val) : /^\d{4}-\d{2}-\d{2}$/.test(val) && (!e.min || val >= e.min) && (!e.max || val <= e.max);
      if (vale) e.value = val; };
    poner("t-antes-a", a); poner("t-antes-d", d);
    capasAntes();
    if (c !== "" && Number.isFinite(+c)) { $("t-antes-c").value = Math.min(98, Math.max(2, +c)); recortarAntes(); }
    if (v.length === 3 && v.every(Number.isFinite)) map.setView([v[0], v[1]], v[2], { animate: false });
    escribirHash();
  }
  const abrirAntesBase = async () => { await abrirAntesSolo(); };
  antesListo = true;
  if (abPendiente) restaurarAntes();
  // Arma los selectores según lo que se compara (años, noches de Eta o fechas libres) y lleva el mapa a una
  // escala donde se lea la imagen.
  function modoAntes(mover) {
    const m = $("t-antes-m").value, c = POR_DIA[m];
    const opciones = (lista, sel, texto) => lista.map((a) => `<option value="${a}" ${a == sel ? "selected" : ""}>${texto(a)}</option>`).join("");
    const campo = (id, html) => (c ? `<input type="date" id="${id}" min="${c.min}" max="${diaUTC(0)}" value="${html}">` : `<select id="${id}">${html}</select>`);
    const [va, vd] = c ? c.fijo || [diaUTC(c.antes), diaUTC(c.despues)]
      : m === "noche" ? [opciones(aniosNoche(), aniosNoche()[0], String), opciones(aniosNoche(), aniosNoche().slice(-1)[0], String)]
      : m === "eta" ? [opciones(ETA_ANTES, "2020-10-28", fechaCorta), opciones(ETA_DESPUES, "2020-11-08", fechaCorta)]
      : [opciones(Object.keys(ANIOS_EOX), 2016, String), opciones(Object.keys(ANIOS_EOX), 2025, String)];
    $("t-antes-f").innerHTML = `<label for="t-antes-a">${c ? "Izquierda" : "Antes"}</label>${campo("t-antes-a", va)}<label for="t-antes-d">${c ? "Derecha" : "Después"}</label>${campo("t-antes-d", vd)}`;
    $("t-antes-a").addEventListener("change", capasAntes);
    $("t-antes-d").addEventListener("change", capasAntes);
    if (c && mover) map.setView(c.vista.slice(0, 2), c.vista[2], { animate: !reducido });
    else if (m === "noche" && (mover || map.getZoom() > 9)) map.setView([14.6, -87.0], 7, { animate: !reducido });
    else if (m === "eta" && (mover || map.getZoom() > 11)) map.setView(ETA_VISTA.slice(0, 2), ETA_VISTA[2], { animate: !reducido });
    else if (m === "dia" && map.getZoom() < 12) map.setView([14.08, -87.2], 13, { animate: !reducido });
    capasAntes();
  }
  map.on("move zoom resize", recortarAntes);
  if (!document.querySelector("#sources [data-antes]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-antes><td>Antes y después (herramienta)</td><td><a href="https://s2maps.eu">Sentinel-2 cloudless</a> de EOX IT Services (Copernicus Sentinel); de noche, NASA Black Marble VNP46A2 vía GIBS</td><td>Imagen</td><td>Servicio de EOX y de NASA</td><td>2016: CC BY 4.0; 2018–2025: CC BY-NC-SA 4.0 (no comercial). Black Marble: datos abiertos de NASA</td><td>Mosaicos anuales a 10 m: no sirven para ver casas sueltas. La noche diaria es de ~500 m y con nubes deja grano o huecos rellenados con noches anteriores.</td></tr>`);

  // ================= La noche año por año (VIIRS, 2014 a hoy) =================
  // data/noche_anual.json y data/noche_<año>.png los genera exportar_noche_anual.py.
  const PASO_NOCHE_MS = 900, FUNDIDO_MS = 250;
  let noche = null, capaNoche = null, imgsNoche = {}, anioNoche = 0, timerNoche = null, centros = null;
  const completos = () => noche.anios.filter((a, i) => noche.meses[i] === 12);
  const kmTotal = (i) => Object.values(noche.municipios).reduce((s, m) => s + (m.km2[i] || 0), 0);
  function verAnio(i) {
    anioNoche = i;
    const a = noche.anios[i], parcial = noche.meses[i] < 12;
    $("t-noche-v").textContent = parcial ? `${a}*` : a;
    $("t-noche-a").value = i;
    const img = imgsNoche[a] ||= L.imageOverlay(`data/noche_${a}.png`, noche.limites, { pane: "imagenes", opacity: 0, interactive: false, attribution: "Luz: NOAA VIIRS (Earth Engine)" }).addTo(capaNoche);
    for (const [k, o] of Object.entries(imgsNoche)) {
      const el = o.getElement(); if (!el) continue;
      el.style.transition = animar() ? `opacity ${FUNDIDO_MS}ms linear` : "none";
      requestAnimationFrame(() => o.setOpacity(+k === a ? 0.95 : 0)); // un cuadro después, para que el fundido se vea
    }
    const i0 = 0, km = kmTotal(i), km0 = kmTotal(i0);
    avisar(`${a}${parcial ? ` (solo ${noche.meses[i]} meses: no comparable, pesan más la estación seca y los incendios)` : ""}: ${num(km)} km² con luz nocturna en Honduras y El Salvador${i ? `, ${km >= km0 ? "+" : ""}${num((km / km0 - 1) * 100)} % frente a ${noche.anios[0]}` : ""}. Brillo de ${noche.escala[0]} nW (apenas) a ${noche.escala[1]} nW o más (centro de ciudad). Luz medida por el satélite VIIRS, mediana del año: no ve bien la luz blanca de los LED, así que subestima el crecimiento reciente.`);
  }
  function pararNoche() { clearInterval(timerNoche); timerNoche = null; const b = $("t-noche-play"); if (b) { b.textContent = "Reproducir los años"; b.setAttribute("aria-pressed", "false"); } }
  // Centro aproximado (del recuadro) de cada municipio, calculado una vez.
  async function centrosMunicipios() {
    if (centros) return centros;
    const geo = (await datosPunto()).geo;
    // geoBoundaries trae en El Salvador un polígono sin nombre ("Null", un cuerpo de agua): no es municipio.
    centros = Object.fromEntries((geo?.features || []).filter((f) => f.properties.n && f.properties.n !== "Null").map((f) => {
      const xs = [], ys = []; f.geometry.coordinates.forEach((p) => p[0].forEach(([x, y]) => { xs.push(x); ys.push(y); }));
      return [f.id, { n: f.properties.n, p: f.properties.p, c: [(Math.min(...ys) + Math.max(...ys)) / 2, (Math.min(...xs) + Math.max(...xs)) / 2] }];
    }));
    return centros;
  }
  async function rankingNoche() {
    await centrosMunicipios();
    const ult = noche.anios.indexOf(completos().at(-1));
    const top = Object.entries(noche.municipios).filter(([id]) => centros[id])
      .map(([id, m]) => [id, (m.km2[ult] || 0) - (m.km2[0] || 0), m]).sort((a, b) => b[1] - a[1]).slice(0, 10);
    $("t-noche-top").innerHTML = top.map(([id, d, m]) => `<li><button type="button" data-id="${id}">${esc(centros[id].n)}</button> (${centros[id].p === "SV" ? "SV" : "HN"}): +${num(d)} km² iluminados, de ${num(m.km2[0])} a ${num(m.km2[ult])}</li>`).join("");
    $("t-noche-top").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => map.flyTo(centros[b.dataset.id].c, 10, { animate: !reducido })));
    $("t-noche-tit").textContent = `Municipios que más luz ganaron, ${noche.anios[0]} a ${noche.anios[ult]}`;
    indiceOscuridad(ult);
  }
  // Índice anual de oscuridad: todos los municipios ordenados por luz media del último año completo.
  function indiceOscuridad(ult) {
    const anio = noche.anios[ult];
    const filas = Object.entries(noche.municipios).filter(([id, m]) => centros[id] && m.luz[ult] != null)
      .map(([id, m]) => ({ id, ...centros[id], luz: m.luz[ult], luz0: m.luz[0], km2: m.km2[ult] })).sort((a, b) => a.luz - b.luz);
    const item = (f) => `<li><button type="button" data-id="${f.id}">${esc(f.n)}</button> (${f.p}): ${num(f.luz, 2)} nW</li>`;
    $("t-noche-indice").innerHTML = `<p style="margin:12px 0 0;color:var(--sobre-noche)">Índice de oscuridad ${anio}: de ${filas.length} municipios, los más oscuros y los más iluminados (luz media del municipio)</p>
      <div style="display:flex;flex-wrap:wrap;gap:0 32px"><ol>${filas.slice(0, 5).map(item).join("")}</ol><ol start="${filas.length - 4}">${filas.slice(-5).reverse().map(item).join("")}</ol></div>
      <button type="button" class="reproducir" id="t-noche-csv">Descargar el índice completo (CSV)</button>`;
    $("t-noche-indice").querySelectorAll("ol button").forEach((b) => b.addEventListener("click", () => map.flyTo(centros[b.dataset.id].c, 10, { animate: !reducido })));
    $("t-noche-csv").onclick = () => {
      const cab = ["puesto", "municipio", "pais", "id_geoboundaries", ...noche.anios.map((a, i) => `luz_${a}${noche.meses[i] < 12 ? "_parcial" : ""}`), `km2_iluminados_${anio}`];
      const q = (t) => `"${String(t).replace(/"/g, '""')}"`;
      const lineas = filas.map((f, i) => [i + 1, q(f.n), f.p, f.id, ...noche.municipios[f.id].luz.map((v) => v ?? ""), f.km2 ?? ""].join(","));
      const nota = `# Índice de oscuridad ${anio}. Fuente: NOAA VIIRS DNB VCMSLCFG (mediana anual, nW/cm²/sr), límites geoBoundaries 6.0. Generado ${noche.generado.slice(0, 10)} por Centroamérica desde el espacio. Puesto 1 = el más oscuro.`;
      const blob = new Blob([`${nota}\n${cab.join(",")}\n${lineas.join("\n")}\n`], { type: "text/csv;charset=utf-8" });
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `indice-oscuridad-${anio}.csv` });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      avisar(`Descargado el índice de oscuridad ${anio}: ${filas.length} municipios, con la luz de cada año desde ${noche.anios[0]}.`);
    };
  }
  $("t-noche").onclick = async () => {
    const on = $("t-noche").getAttribute("aria-pressed") !== "true";
    $("t-noche").setAttribute("aria-pressed", String(on));
    panelNoche.classList.toggle("on", on);
    pararNoche();
    if (!on) { capaNoche?.remove(); capaNoche = null; imgsNoche = {}; panelNoche.innerHTML = ""; avisar(""); return; }
    noche = noche || (await cargar("data/noche_anual.json"));
    if (!noche?.anios?.length) { sinDatos("Todavía no hay imágenes por año en el sitio (falta correr exportar_noche_anual.py)."); $("t-noche").setAttribute("aria-pressed", "false"); panelNoche.classList.remove("on"); return; }
    const n = noche.anios.length;
    panelNoche.innerHTML = `<div class="fila"><label for="t-noche-a">Año</label><input type="range" id="t-noche-a" min="0" max="${n - 1}" step="1" value="${n - 1}"><output id="t-noche-v" for="t-noche-a"></output></div>
      <button type="button" class="reproducir" id="t-noche-play" aria-pressed="false">Reproducir los años</button>
      <div class="rampa" style="--r:${noche.paleta.join(",")}" aria-hidden="true"></div><div class="escala"><span>${noche.escala[0]} nW</span><span>${noche.escala[1]} nW o más</span></div>
      <p id="t-noche-tit" style="margin:12px 0 0;color:var(--sobre-noche)"></p><ol id="t-noche-top"></ol><div id="t-noche-indice"></div>
      ${noche.meses.at(-1) < 12 ? `<p style="margin:8px 0 0;color:var(--sobre-noche-tenue)">* ${noche.anios.at(-1)}: año en curso, solo ${noche.meses.at(-1)} meses.</p>` : ""}`;
    capaNoche = L.layerGroup().addTo(map);
    map.fitBounds(noche.limites, { animate: !reducido });
    // Abre en el último año completo; el deslizador llega hasta el año en curso.
    verAnio(noche.anios.indexOf(completos().at(-1)));
    $("t-noche-a").addEventListener("input", (e) => { pararNoche(); verAnio(+e.target.value); });
    $("t-noche-play").onclick = () => {
      if (timerNoche) return pararNoche();
      $("t-noche-play").textContent = "Pausar"; $("t-noche-play").setAttribute("aria-pressed", "true");
      let i = anioNoche >= n - 1 ? 0 : anioNoche;
      verAnio(i);
      timerNoche = setInterval(() => { i += 1; if (i >= n) return pararNoche(); verAnio(i); }, reducido ? PASO_NOCHE_MS * 2 : PASO_NOCHE_MS);
    };
    rankingNoche();
  };
  if (!document.querySelector("#sources [data-noche]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-noche><td>La noche año por año (herramienta)</td><td>NOAA VIIRS DNB VCMSLCFG vía Google Earth Engine</td><td>Medido</td><td>Archivo del sitio</td><td>Datos abiertos de NOAA/EOG</td><td>Mediana anual desde 2014; el año en curso es parcial y no comparable. VIIRS subestima la luz LED blanca.</td></tr>`);

  // ================= Medir distancia y área =================
  // Cada toque agrega un punto; con 3 o más se calcula también el área encerrada (fórmula esférica).
  const R_TIERRA_M = 6371008.8;
  let modoMedir = false, puntosMedir = [], capaMedir = null;
  const areaHa = (pts) => {
    if (pts.length < 3) return 0;
    const r = Math.PI / 180;
    let s = 0;
    pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; s += (q.lng - p.lng) * r * (2 + Math.sin(p.lat * r) + Math.sin(q.lat * r)); });
    return Math.abs((s * R_TIERRA_M * R_TIERRA_M) / 2) / 1e4;
  };
  function dibujarMedida() {
    capaMedir?.remove();
    const estilo = { color: "#F2B045", weight: 3, opacity: 0.95 };
    const partes = [L.polyline(puntosMedir, estilo), ...puntosMedir.map((p) => L.glifo(p, { forma: "mira", radius: 5, color: "#04060A", weight: 1, fillColor: "#F2B045", fillOpacity: 1 }))];
    if (puntosMedir.length >= 3) partes.unshift(L.polygon(puntosMedir, { ...estilo, weight: 0, fillOpacity: 0.12, fillColor: "#F2B045" }));
    capaMedir = L.layerGroup(partes).addTo(map);
    const total = puntosMedir.reduce((s, p, i) => (i ? s + km([puntosMedir[i - 1].lat, puntosMedir[i - 1].lng], [p.lat, p.lng]) : 0), 0);
    const ha = areaHa(puntosMedir);
    avisar(puntosMedir.length < 2 ? "Toca otro punto del mapa para medir." :
      `Distancia: ${num(total, total < 10 ? 2 : 1)} km en línea recta entre ${puntosMedir.length} puntos.${ha ? ` Área encerrada: ${num(ha, ha < 100 ? 1 : 0)} ha (${num(ha / 100, 2)} km²).` : " Con un tercer punto se calcula el área."} Vuelve a pulsar «Medir distancia y área» para borrar.`);
  }
  $("t-medir").onclick = () => {
    modoMedir = !modoMedir;
    $("t-medir").setAttribute("aria-pressed", String(modoMedir));
    if (modoMedir && modoAqui) $("t-aqui").click(); // las herramientas que usan el toque en el mapa se excluyen
    if (modoMedir && modoCercana) $("t-cercana").click();
    puntosMedir = []; capaMedir?.remove(); capaMedir = null;
    map.getContainer().style.cursor = modoMedir ? "crosshair" : "";
    avisar(modoMedir ? "Toca puntos en el mapa: se suma la distancia y, con 3 o más, el área." : "");
  };
  map.on("click", (e) => { if (!modoMedir) return; puntosMedir = [...puntosMedir, e.latlng]; dibujarMedida(); });

  // ================= Sismos fuertes desde 1900 =================
  const USGS = "https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=1900-01-01&minmagnitude=6&minlatitude=11.5&maxlatitude=17.8&minlongitude=-92.5&maxlongitude=-82.5&orderby=time-asc";
  let sismos = null, capaSismos = null;
  const anio = $("t-anio"), anioV = $("t-anio-v");
  let primeraVez = true;
  function dibujarSismos() {
    const hasta = +anio.value;
    anioV.textContent = hasta;
    capaSismos?.remove();
    const visibles = sismos.features.filter((f) => new Date(f.properties.time).getFullYear() <= hasta);
    capaSismos = L.layerGroup(visibles.map((f) => {
      const [lon, lat, prof] = f.geometry.coordinates, M = f.properties.mag, y = new Date(f.properties.time).getFullYear();
      const c = L.glifo([lat, lon], { forma: "sismo", radius: 2.6 + (M - 5.5) * 5, color: NOCHE, weight: 1, opacity: 0.5, fillColor: y >= 2000 ? "#FF4D4D" : y >= 1950 ? "#F5A623" : "#9AA8C0", fillOpacity: 0.8 });
      c.feature = { properties: { time: f.properties.time } };
      return c.bindTooltip(`M ${M.toFixed(1)}, ${y}, ${Math.round(prof)} km de profundidad<br>${esc(lugarES(f.properties.place || ""))}`);
    })).addTo(map);
    // Solo la primera vez entran en orden de fecha; mover la barra de años redibuja sin animar.
    if (primeraVez) { entrar("historicos", capaSismos.getLayers()); primeraVez = false; }
    avisar(`${visibles.length} sismos de magnitud 6 o más entre 1900 y ${hasta} (USGS) en Honduras, El Salvador y alrededores, incluida la fosa del Pacífico. Gris: antes de 1950. Ámbar: de 1950 a 1999. Rojo: desde 2000. Los registros antiguos son menos completos.`);
  }
  // Desde muy cerca (una ciudad) no se vería casi nada: se abre el encuadre a los dos países
  const verRegion = () => { if (map.getZoom() > 8) map.fitBounds([[12.9, -90.3], [16.6, -83]], { animate: !reducido }); };
  $("t-sismos").onclick = async () => {
    const on = $("t-sismos").getAttribute("aria-pressed") !== "true";
    $("t-sismos").setAttribute("aria-pressed", String(on));
    panelSismos.classList.toggle("on", on);
    if (!on) { capaSismos?.remove(); capaSismos = null; avisar(""); return; }
    verRegion();
    try {
      avisar("Consultando el catálogo de USGS…");
      if (!sismos) { const r = await fetch(USGS); if (!r.ok) throw new Error(`USGS respondió ${r.status}`); sismos = await r.json(); }
      anio.value = anio.max;
      dibujarSismos();
    } catch (e) {
      avisar(`No se pudo cargar el catálogo de USGS (${e.message}). Reintenta en un momento.`);
      $("t-sismos").setAttribute("aria-pressed", "false"); panelSismos.classList.remove("on");
    }
  };
  anio.addEventListener("input", () => sismos && dibujarSismos());

  // ================= Reporte de apagones tras un desastre (Black Marble) =================
  // data/reporte_apagon.json lo genera reporte_apagon.py --fecha … --nombre …
  // Rojo: bajó varias noches (mediana bajo su rango normal). Ámbar: solo la primera noche despejada (revisar).
  let apagon = null, capaApagon = null;
  $("t-apagon").onclick = async () => {
    const on = $("t-apagon").getAttribute("aria-pressed") !== "true";
    $("t-apagon").setAttribute("aria-pressed", String(on));
    if (!on) { capaApagon?.remove(); capaApagon = null; avisar(""); return; }
    apagon = apagon || (await cargar("data/reporte_apagon.json"));
    if (!apagon?.municipios) { sinDatos("Todavía no hay un reporte de apagones (se genera con reporte_apagon.py cuando ocurre un desastre)."); $("t-apagon").setAttribute("aria-pressed", "false"); return; }
    const C = await centrosMunicipios();
    const varias = [], una = [];
    for (const [id, m] of Object.entries(apagon.municipios)) {
      if (!C[id] || !m.primera) continue;
      if (m.mediana_despues < m.rango_bajo) varias.push([id, m]);
      else if (m.primera[1] < m.rango_bajo) una.push([id, m]);
    }
    const marca = ([id, m], color) => L.glifo(C[id].c, { forma: "bombilla", radius: 10.5, color: NOCHE, weight: 1, opacity: 0.6, fillColor: color, fillOpacity: 0.9 })
      .bindTooltip(`${esc(m.n)}: primera noche despejada ${m.primera[1]} % de su luz normal (${m.primera[0]})`)
      .bindPopup(`<b>${esc(m.n)}</b> (${m.p})<br>Primera noche despejada después de ${esc(apagon.evento)}: <b>${m.primera[1]} %</b> de su luz normal (${m.primera[0]}).<br>Valor típico de ${m.despues.length} noches sin nubes: <b>${m.mediana_despues} %</b>. En una noche normal no baja de ${m.rango_bajo} %.<br>Noche por noche: ${m.despues.map(([d, v]) => `${d.slice(5)} ${v} %`).join(", ")}<br><small style="color:#A9B4C4">Una sola noche baja puede ser una nube que el filtro no vio. Confirmar con la empresa eléctrica (ENEE, distribuidoras) y COPECO.</small>`, { maxWidth: 300 });
    capaApagon = L.layerGroup([...una.map((x) => marca(x, "#F5A623")), ...varias.map((x) => marca(x, "#FF4D4D"))]).addTo(map);
    entrar("lugares", capaApagon.getLayers());
    avisar(`${apagon.evento}, impacto el ${apagon.impacto}: luz de noche medida por la NASA (Black Marble) en las noches despejadas hasta el ${apagon.hasta}, frente a los 30 días anteriores. Rojo: ${varias.length} municipios con menos luz que lo normal durante varias noches. Ámbar: ${una.length} con la primera noche despejada muy baja y luego recuperada (revisar). ${Object.keys(apagon.municipios).length} municipios tenían luz suficiente para medir. Los datos de la NASA llegan con unos 3 días de retraso y las nubes del evento tapan las primeras noches. Es una señal desde el espacio, no el reporte de la empresa eléctrica.`);
  };
  if (!document.querySelector("#sources [data-apagon]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-apagon><td>Reporte de apagones (herramienta)</td><td>NASA Black Marble VNP46A2 vía Earth Engine</td><td>Medido</td><td>Archivo del sitio, a pedido</td><td>Datos abiertos de la NASA</td><td>~3 días de retraso; solo noches despejadas. Una noche baja aislada puede ser nube no detectada.</td></tr>`);

  // ================= Fallas activas y volcanes =================
  // data/fallas_volcanes.json lo genera exportar_fallas_volcanes.py (Smithsonian GVP + GEM, CC BY-SA 4.0).
  // Triángulo = volcán (rojo si hizo erupción desde 1900). Línea = falla, color por cómo se mueve.
  const COLOR_FALLA = (t) => (/Subduction/.test(t) ? "#FF4D4D" : /Dextral|Sinistral/.test(t) && !/Normal/.test(t) ? "#F5A623" : "#C9B27A");
  // Smithsonian nombra «Negro, Cerro»: se lee «Cerro Negro»
  const nombreVolcan = (n) => n.replace(/^(.+), (Cerro|Volcán|Laguna)$/, "$2 $1");
  const MOV = (t) => (/Subduction/.test(t) ? "subducción (una placa se mete bajo otra)" : /Dextral|Sinistral/.test(t) && !/Normal/.test(t) ? "de rumbo (los bloques se deslizan de lado)" : "normal (un bloque baja respecto del otro)");
  const erupcion = (a) => (a == null ? "sin erupción registrada en tiempos históricos" : a < 0 ? `última erupción hacia el ${num(-a)} a. C.` : `última erupción en ${a}`);
  let fallas = null, capaFallas = null;
  $("t-fallas").onclick = async () => {
    const on = $("t-fallas").getAttribute("aria-pressed") !== "true";
    $("t-fallas").setAttribute("aria-pressed", String(on));
    if (!on) { capaFallas?.remove(); capaFallas = null; avisar(""); return; }
    verRegion();
    fallas = fallas || (await cargar("data/fallas_volcanes.json"));
    if (!fallas?.volcanes) { sinDatos("Todavía no hay datos de fallas y volcanes en el sitio (falta correr exportar_fallas_volcanes.py)."); $("t-fallas").setAttribute("aria-pressed", "false"); return; }
    const lineas = L.geoJSON(fallas.fallas, { style: (f) => ({ color: COLOR_FALLA(f.properties.tipo), weight: 2, opacity: 0.85, dashArray: /Subduction/.test(f.properties.tipo) ? "6 4" : null }) })
      .bindTooltip((l) => `${l.feature.properties.n ? esc(l.feature.properties.n) + ": " : ""}falla ${MOV(l.feature.properties.tipo)}`);
    const volcanes = fallas.volcanes.map((v) => L.marker([v.lat, v.lon], { keyboard: false, icon: L.divIcon({ className: "", iconSize: [18, 18], iconAnchor: [9, 13], html: L.glifoSVG("volcan", 18, v.ultima >= 1900 ? "#FF4D4D" : "#9AA8C0", "#04060A", 1.2) }) })
      .bindTooltip(`${esc(nombreVolcan(v.n))} (${esc(v.pais)}): ${erupcion(v.ultima)}`)
      .bindPopup(`<b>${esc(nombreVolcan(v.n))}</b>, ${esc(v.pais)}<br>${esc(v.tipo)}${v.alt ? `, ${num(v.alt)} m` : ""}<br>${erupcion(v.ultima)}<br><a href="https://volcano.si.edu/volcano.cfm?vn=${v.id}" rel="noopener">Ficha del Smithsonian</a>`));
    capaFallas = L.layerGroup([lineas, ...volcanes]).addTo(map);
    const recientes = fallas.volcanes.filter((v) => v.ultima >= 1900).map((v) => `${nombreVolcan(v.n)} (${v.ultima})`);
    avisar(`${fallas.volcanes.length} volcanes activos en los últimos ~11 700 años (Smithsonian) y ${fallas.fallas.features.length} fallas activas (GEM). Rojo: volcanes con erupción desde 1900: ${recientes.join(", ")}. Líneas: fallas donde un bloque baja respecto del otro (beige), fallas donde los bloques se deslizan de lado (ámbar) y la zona de subducción del Pacífico (rojo, discontinua), donde nacen los sismos más grandes. Enciende «Sismos fuertes desde 1900» para verlos juntos. No es un mapa oficial de amenaza: para eso, COPECO y el MARN.`);
  };
  if (!document.querySelector("#sources [data-fallas]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-fallas><td>Fallas y volcanes (herramienta)</td><td><a href="https://volcano.si.edu/">Global Volcanism Program</a> (Smithsonian) y <a href="https://github.com/GEMScienceTools/gem-global-active-faults">GEM Global Active Faults</a> (Styron y Pagani, 2020; CCAF-DB)</td><td>Referencia</td><td>Archivo del sitio</td><td>GVP: con cita; GEM: CC BY-SA 4.0</td><td>Fallas a escala regional: la ubicación exacta puede diferir cientos de metros. No es un mapa oficial de amenaza.</td></tr>`);

  // ================= Nivel de lagos (SWOT) =================
  // data/swot_lagos.json lo genera exportar_swot.py: [fecha, nivel_m, area_km2, calidad 0–3] por pasada.
  let lagos = null, rios = null, capaLagos = null;
  function grafLago(L_) {
    const p = L_.puntos.filter((x) => x[3] <= 1), W = 260, H = 110, P = 26;
    if (p.length < 2) return "<p>Muy pocas pasadas de buena calidad para graficar.</p>";
    const t = p.map((x) => Date.parse(x[0])), v = p.map((x) => x[1]);
    const t0 = Math.min(...t), t1 = Math.max(...t), v0 = Math.min(...v), v1 = Math.max(...v), rv = v1 - v0 || 1;
    const X = (x) => P + ((W - P - 6) * (x - t0)) / (t1 - t0 || 1), Y = (y) => 6 + (H - 30) * (1 - (y - v0) / rv);
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" role="img" aria-label="Nivel del agua de ${esc(L_.nombre)} medido por SWOT">
      <polyline fill="none" stroke="#F2B045" stroke-width="1.5" points="${p.map((x, i) => `${X(t[i]).toFixed(1)},${Y(v[i]).toFixed(1)}`).join(" ")}"/>
      ${p.map((x, i) => `<path d="M${X(t[i]).toFixed(1)} ${(Y(v[i]) - 2.6).toFixed(1)}l2.6 2.6-2.6 2.6-2.6-2.6z" fill="#F2B045"/>`).join("")}
      <text x="2" y="12" font-size="10" fill="#A9B4C4">${v1.toFixed(1)} m</text><text x="2" y="${H - 24}" font-size="10" fill="#A9B4C4">${v0.toFixed(1)} m</text>
      <text x="${P}" y="${H - 6}" font-size="10" fill="#A9B4C4">${p[0][0].slice(0, 7)}</text><text x="${W - 50}" y="${H - 6}" font-size="10" fill="#A9B4C4">${p.at(-1)[0].slice(0, 7)}</text></svg>`;
  }
  $("t-lagos").onclick = async () => {
    const on = $("t-lagos").getAttribute("aria-pressed") !== "true";
    $("t-lagos").setAttribute("aria-pressed", String(on));
    if (!on) { capaLagos?.remove(); capaLagos = null; avisar(""); return; }
    lagos = lagos || (await cargar("data/swot_lagos.json"));
    rios = rios || (await cargar("data/swot_rios.json"));
    if (!lagos?.lagos) { sinDatos("Todavía no hay datos de SWOT en el sitio (falta correr exportar_swot.py)."); $("t-lagos").setAttribute("aria-pressed", "false"); return; }
    capaLagos = L.layerGroup(Object.values(lagos.lagos).map((L_) => {
      const buenos = L_.puntos.filter((x) => x[3] <= 1), ult = buenos.at(-1);
      return L.marker([L_.lat, L_.lon], { icon: fichaAgua(L_.nombre, tendenciaSWOT(buenos), "lago"), title: L_.nombre, riseOnHover: true })
        .bindTooltip(L_.nombre)
        .bindPopup(`<b>${esc(L_.nombre)}</b><br>${ult ? `Último nivel de buena calidad: <b>${ult[1].toFixed(2)} m</b> (${ult[0]})` : "Sin pasadas de buena calidad"}
          <br>${buenos.length} pasadas buenas de ${L_.puntos.length} desde 2023${grafLago(L_)}
          <small style="color:#A9B4C4">Nivel sobre el geoide (m). Producto provisional de SWOT (NASA/CNES): puede tener errores de decímetros; pasa cada ~21 días. No usar para operar embalses.</small>`, { maxWidth: 300 });
    }));
    // Ríos: mismo gráfico; el tercer dato es el ancho (m) en vez del área. Punto más chico y celeste, como la capa de caudal.
    Object.values(rios?.rios || {}).forEach((R) => {
      const buenos = R.puntos.filter((x) => x[3] <= 1), ult = buenos.at(-1);
      capaLagos.addLayer(L.marker([R.lat, R.lon], { icon: fichaAgua(R.nombre, tendenciaSWOT(buenos), "rio"), title: R.nombre, riseOnHover: true })
        .bindTooltip(R.nombre)
        .bindPopup(`<b>${esc(R.nombre)}</b><br>${ult ? `Último nivel de buena calidad: <b>${ult[1].toFixed(2)} m</b>, ${ult[2]} m de ancho (${ult[0]})` : "Sin pasadas de buena calidad"}
          <br>${buenos.length} pasadas buenas de ${R.puntos.length} desde 2023${grafLago(R)}
          <small style="color:#A9B4C4">Tramo de río de SWORD (${R.reach_id}). Nivel sobre el geoide; SWOT pasa cada ~21 días: no avisa de crecidas a tiempo. Para alertas, COPECO y el SNET.</small>`, { maxWidth: 300 }));
    });
    capaLagos.addTo(map);
    entrar("lagos", capaLagos.getLayers()); ordenarFichas(map, capaLagos.getLayers());
    const nr = Object.keys(rios?.rios || {}).length;
    avisar(`${Object.keys(lagos.lagos).length} lagos y embalses (azul) y ${nr} ríos (celeste) medidos por el satélite SWOT (NASA/CNES). Toca uno para ver su nivel desde 2023. El Chamelecón y el Choluteca no salen: son más angostos de lo que SWOT mide bien (unos 60 m).`);
  };
  if (!document.querySelector("#sources [data-swot]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-swot><td>Nivel de lagos (herramienta)</td><td><a href="https://podaac.jpl.nasa.gov/SWOT">SWOT</a> (NASA/CNES) vía Hydrocron</td><td>Medido</td><td>Archivo del sitio</td><td>Datos abiertos de la NASA</td><td>Producto provisional; una pasada cada ~21 días; nivel sobre el geoide.</td></tr>`);

  // ================= Zonas que se inundan (OPERA DSWx-S1) =================
  // data/inundacion_sula.{png,json} los genera exportar_inundacion.py.
  let inunda = null, capaInunda = null;
  $("t-inunda").onclick = async () => {
    const on = $("t-inunda").getAttribute("aria-pressed") !== "true";
    $("t-inunda").setAttribute("aria-pressed", String(on));
    if (!on) { capaInunda?.remove(); capaInunda = null; avisar(""); return; }
    inunda = inunda || (await cargar("data/inundacion_sula.json"));
    if (!inunda?.limites) { sinDatos("Todavía no hay datos de inundación en el sitio (falta correr exportar_inundacion.py)."); $("t-inunda").setAttribute("aria-pressed", "false"); return; }
    const img = L.imageOverlay("data/inundacion_sula.png", inunda.limites, { pane: "imagenes", opacity: 0.8, attribution: "Agua: OPERA DSWx-S1 (NASA JPL)" });
    const color = (f) => (f >= 15 ? "#A3271A" : f >= 5 ? "#D9661F" : "#F5A623");
    const marcas = inunda.lugares.map((p) => L.marker([p.lat, p.lon], { icon: fichaLugar(p.tipo, `${p.frec} %`, color(p.frec)), title: p.n, riseOnHover: true, prioridad: p.frec })
      .bindTooltip(`${esc(p.n)}: agua cerca en ${p.frec} % de las pasadas`)
      .bindPopup(`<b>${esc(p.n)}</b><br>${p.tipo === "salud" ? "Centro de salud" : "Escuela"} (OpenStreetMap)<br>El radar vio agua a menos de 100 m en <b>${p.frec} %</b> de sus pasadas${p.frec < 5 ? " (probablemente una crecida en el periodo)" : ""} (${inunda.periodo[0]} a ${inunda.periodo[1]}).<br><small style="color:#A9B4C4">Estimación por satélite: no es un mapa oficial de amenaza. Confirmar en el sitio y con COPECO.</small>`));
    capaInunda = L.layerGroup([img, ...marcas]).addTo(map); ordenarFichas(map, marcas);
    entrar("lugares", [img, ...marcas]);
    map.fitBounds(inunda.limites, { animate: !reducido });
    const n = (a, b) => inunda.lugares.filter((p) => p.frec >= a && p.frec < b).length;
    avisar(`El azul muestra qué tan seguido hubo agua en cada lugar: el radar del satélite pasó ${inunda.imagenes} veces entre el ${fechaLarga(inunda.periodo[0])} y el ${fechaLarga(inunda.periodo[1])}. Azul claro: hubo agua en ${inunda.clases[0][0]} de las pasadas; azul oscuro: en ${inunda.clases.at(-1)[0]}. Los rectángulos muy azules suelen ser cultivos que se inundan a propósito o estanques, no inundaciones. Escuelas y centros de salud con agua a menos de 100 m: ${n(15, 101)} se inundan seguido (rojo, 15 % de las pasadas o más), ${n(5, 15)} a veces (naranja) y ${n(0, 5)} al menos una vez (ámbar), de ${inunda.lugares_revisados} que tiene OpenStreetMap en el valle (le faltan algunos). Es una estimación por satélite, no un mapa oficial de amenaza.`);
  };
  if (!document.querySelector("#sources [data-inunda]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-inunda><td>Zonas que se inundan (herramienta)</td><td><a href="https://www.jpl.nasa.gov/go/opera">OPERA DSWx-S1</a> (NASA JPL) y JRC Global Surface Water</td><td>Medido</td><td>Archivo del sitio</td><td>Datos abiertos de la NASA; JRC CC BY 4.0</td><td>Solo Valle de Sula, desde agosto de 2024. Radar: puede confundir pavimento mojado o sombras. No es un mapa oficial de amenaza.</td></tr>`);

  // ================= Altura del bosque (GEDI) =================
  // data/bosque_altura.json lo genera exportar_gedi.py: [lat, lon, altura m (mediana rh98), disparos] por celda.
  const ALTURAS = [[10, "#D9E3B0"], [20, "#A7C47A"], [30, "#6E9F4E"], [40, "#3C7A3A"], [Infinity, "#1E5230"]];
  const colorAltura = (m) => ALTURAS.find(([h]) => m < h)[1];
  let altura = null, capaAltura = null, zonaAltura = "mosquitia";
  function dibujarAltura() {
    capaAltura?.remove();
    const Z = altura.zonas[zonaAltura], lienzo = L.canvas({ padding: 0.2 });
    panelAltura.querySelectorAll(".ciudades button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.z === zonaAltura)));
    const radio = zonaAltura === "celaque" ? 3 : 2.5;
    capaAltura = L.superficie(Z.puntos, { modo: "valor", radioM: "auto", radioMin: 3, radioMax: 40, rango: [0, 45],
      paleta: ["#FFF3B0", "#D4EE7A", "#8BDB5E", "#3CC46B", "#14A36A"],
      texto: (h, p) => `Bosque de ${num(h)} m de alto (valor típico de ${p[3]} mediciones del láser)`,
      leyenda: { titulo: "Altura del bosque", marcas: ["0 m", "15", "30", "45 m o más"], nota: "Cada cuadro es la altura típica que midió el láser GEDI en esa celda. Donde no hay color, no hubo mediciones válidas.", fuente: "NASA GEDI, 2019–2025" } }).addTo(map);
    map.fitBounds(Z.limites, { animate: !reducido });
    const D = Z.dentro, F = Z.fuera;
    $("t-altura-tabla").innerHTML = `<thead><tr><th scope="col"></th><th scope="col">Altura típica</th><th scope="col">${altura.alto_m} m o más</th><th scope="col">Mediciones</th></tr></thead>
      <tbody><tr><td>Dentro de ${esc(Z.area)}</td><td class="n">${num(D.mediana_m)} m</td><td class="n">${num(D.pct_alto, 1)} %</td><td class="n">${num(D.disparos)}</td></tr>
      <tr><td>Fuera, en el mismo recuadro</td><td class="n">${num(F.mediana_m)} m</td><td class="n">${num(F.pct_alto, 1)} %</td><td class="n">${num(F.disparos)}</td></tr></tbody>`;
    avisar(`${Z.nombre}: altura del bosque medida por el láser GEDI de la NASA desde la Estación Espacial (2019–2025). Dentro de ${Z.area}, el ${num(D.pct_alto, 1)} % de las mediciones del láser encontró bosque de ${altura.alto_m} m o más; fuera, en el mismo recuadro, el ${num(F.pct_alto, 1)} %. El láser mide en franjas, por eso el mapa tiene huecos. En laderas empinadas la altura puede salir unos metros más alta de lo real.`);
  }
  $("t-altura").onclick = async () => {
    const on = $("t-altura").getAttribute("aria-pressed") !== "true";
    $("t-altura").setAttribute("aria-pressed", String(on));
    panelAltura.classList.toggle("on", on);
    if (!on) { capaAltura?.remove(); capaAltura = null; panelAltura.innerHTML = ""; avisar(""); return; }
    altura = altura || (await cargar("data/bosque_altura.json"));
    if (!altura?.zonas) { sinDatos("Todavía no hay datos de altura del bosque en el sitio (falta correr exportar_gedi.py)."); $("t-altura").setAttribute("aria-pressed", "false"); panelAltura.classList.remove("on"); return; }
    panelAltura.innerHTML = `<div class="ciudades" role="group" aria-label="Zona">${Object.entries(altura.zonas).map(([k, Z]) => `<button type="button" data-z="${k}" aria-pressed="false">${esc(Z.nombre)}</button>`).join("")}</div>
      <ul aria-label="Leyenda">${ALTURAS.map(([h, c], i) => `<li style="--c:${c}">${i === 0 ? `menos de ${h} m` : h === Infinity ? `${ALTURAS[i - 1][0]} m o más` : `${ALTURAS[i - 1][0]} a ${h} m`}</li>`).join("")}</ul>
      <table class="tabla-altura" id="t-altura-tabla" aria-label="Bosque dentro y fuera del área protegida"></table>`;
    panelAltura.querySelectorAll(".ciudades button").forEach((b) => b.addEventListener("click", () => { zonaAltura = b.dataset.z; dibujarAltura(); }));
    dibujarAltura();
  };
  if (!document.querySelector("#sources [data-altura]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-altura><td>Altura del bosque (herramienta)</td><td><a href="https://gedi.umd.edu/">GEDI</a> L2A (NASA, Universidad de Maryland) vía Earth Engine; áreas protegidas de WDPA (solo para el cálculo)</td><td>Medido</td><td>Archivo del sitio</td><td>Datos abiertos de la NASA</td><td>Muestras en franjas (2019–2025), no un mapa continuo. En laderas empinadas la altura puede salir más alta.</td></tr>`);

  // ================= Estrés de la vegetación en el Corredor Seco (ECOSTRESS ESI) =================
  // data/corredor_seco.{png,json} los genera exportar_corredor_seco.py.
  let seco = null, capaSeco = null;
  const COBERTURA_MIN = 0.5; // municipios con menos de la mitad de su área vista: no entran al ranking
  $("t-seco").onclick = async () => {
    const on = $("t-seco").getAttribute("aria-pressed") !== "true";
    $("t-seco").setAttribute("aria-pressed", String(on));
    panelSeco.classList.toggle("on", on);
    if (!on) { capaSeco?.remove(); capaSeco = null; panelSeco.innerHTML = ""; avisar(""); return; }
    seco = seco || (await cargar("data/corredor_seco.json"));
    if (!seco?.municipios) { sinDatos("Todavía no hay datos del Corredor Seco en el sitio (falta correr exportar_corredor_seco.py)."); $("t-seco").setAttribute("aria-pressed", "false"); panelSeco.classList.remove("on"); return; }
    capaSeco = L.layerGroup([L.imageOverlay("data/corredor_seco.png", seco.limites, { pane: "imagenes", opacity: 0.85, attribution: "Estrés: ECOSTRESS ESI (NASA JPL)" })]).addTo(map);
    entrar("lugares", capaSeco.getLayers());
    map.fitBounds(seco.limites, { animate: !reducido });
    const M = Object.values(seco.municipios).filter((m) => m.cobertura >= COBERTURA_MIN && m.n !== "Null").sort((a, b) => a.anom - b.anom);
    const c = seco.clases;
    const rango = (i) => (i === 0 ? `menos de ${c[0][0]}` : i === c.length - 1 ? `más de ${c[i - 1][0]}` : `${c[i - 1][0]} a ${c[i][0]}`);
    panelSeco.innerHTML = `<ul aria-label="Leyenda: diferencia del índice de estrés frente a lo normal">${c.map(([h, col], i) => col ? `<li style="--c:${col}">${rango(i)}${i < 3 ? " (más estrés)" : " (menos estrés)"}</li>` : "").join("")}</ul>
      <p style="margin:12px 0 0">Municipios con más estrés que lo normal (de ${M.length} con buena cobertura)</p>
      <ol style="margin:6px 0 0;padding-left:1.4em;color:var(--sobre-noche-tenue)">${M.slice(0, 10).map((m) => `<li><button type="button" class="ir-seco" data-lat="${m.lat}" data-lon="${m.lon}" style="all:unset;cursor:pointer;min-height:44px;color:var(--sobre-noche);text-decoration:underline">${esc(m.n)}</button> (${m.p}): índice ${num(m.esi, 2)}, lo normal es ${num(m.normal, 2)}</li>`).join("")}</ol>`;
    panelSeco.querySelectorAll(".ir-seco").forEach((b) => b.addEventListener("click", () => map.flyTo([+b.dataset.lat, +b.dataset.lon], 10, { animate: !reducido })));
    const anios = seco.anios_normal.map((x) => x[0]);
    avisar(`Qué tan sedientas están las plantas, medido desde la Estación Espacial por el sensor ECOSTRESS de la NASA (índice ESI) del ${fechaLarga(seco.ventana[0])} al ${fechaLarga(seco.ventana[1])} (${seco.pasadas_recientes} pasadas), comparado con la misma época de ${anios[0]} a ${anios.at(-1)}. Una planta con agua suficiente transpira mucho; una con sed cierra sus poros y transpira menos. Marrón: plantas con más sed que lo normal (${num(seco.pct_mas_estres)} % de la zona vista). Verde azulado: con menos sed (${num(seco.pct_menos_estres)} %).${seco.ventana[1].startsWith("2026") && seco.pct_mas_estres > seco.pct_menos_estres ? " Concuerda con la sequía de 2026 que reportaron Cenaos y COPECO." : ""} Por las nubes, cada punto se vio pocas veces (unas 3): sirve para ver la región, no cada parcela, y mezcla bosque, potrero y cultivo. No es un pronóstico de cosecha.`);
  };
  if (!document.querySelector("#sources [data-seco]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-seco><td>Estrés de la vegetación (herramienta)</td><td><a href="https://ecostress.jpl.nasa.gov/">ECOSTRESS</a> ESI v002 (NASA JPL, LP DAAC)</td><td>Medido</td><td>Archivo del sitio</td><td>Datos abiertos de la NASA</td><td>Últimos 60 días frente a 2019–2025, a ~500 m. Pocas pasadas despejadas en lluvias. Toda la vegetación, no solo cultivos.</td></tr>`);

  // ================= Personas con lluvia fuerte (pronóstico × población) =================
  // Suma la lluvia pronosticada de los próximos días en cada municipio (Open-Meteo, data/lluvia_municipios.json),
  // cuenta su población 2025 (WorldPop) si pasa el umbral y agrupa por departamento (data/departamentos.json).
  // El umbral lo decide quien mira: el sitio no define qué es «lluvia fuerte» para una alerta.
  let deptos = null, capaExpuestos = null, filasExpuestos = [], umbralLluvia = 100;
  const UMBRAL_MIN = 25, UMBRAL_MAX = 300, UMBRAL_PASO = 25, PRONOSTICO_VIEJO_H = 36;
  const AGUA = "#3B7DD8";
  const redondeo = (n, a) => Math.round(n / a) * a;   // la población es un modelo: no se muestran unidades
  // En el celular la hoja de resultados tapa la mitad de abajo del mapa: se encuadra en lo que queda visible.
  const encuadre = () => ({ animate: !reducido, paddingTopLeft: [20, 20],
    paddingBottomRight: [20, enCelular() && !hoja.hidden ? hoja.getBoundingClientRect().height + 20 : 20] });
  function porDepartamento(sobre) {
    const grupos = new Map();
    for (const x of sobre) {
      const k = x.dep.join("|"), g = grupos.get(k) || { dep: x.dep, munis: [], pob: 0, mm: 0 };
      grupos.set(k, { ...g, munis: [...g.munis, x], pob: g.pob + (x.pob || 0), mm: Math.max(g.mm, x.mm) });
    }
    return [...grupos.values()].sort((a, b) => b.pob - a.pob);
  }
  function dibujarExpuestos() {
    capaExpuestos?.remove();
    const d = datos, dias = d.lluvia.fechas.length;
    const sobre = filasExpuestos.filter((x) => x.mm != null && x.mm >= umbralLluvia);
    const mmDe = new Map(sobre.map((x) => [x.f.id, x]));
    capaExpuestos = L.geoJSON({ type: "FeatureCollection", features: sobre.map((x) => x.f) }, {
      style: (f) => ({ color: AGUA, weight: 1, opacity: 0.9, fillColor: AGUA, fillOpacity: Math.min(0.7, 0.25 + 0.15 * (mmDe.get(f.id).mm / umbralLluvia - 1)) }),
      onEachFeature: (f, l) => { const x = mmDe.get(f.id); l.bindTooltip(`${esc(f.properties.n)} (${esc(x.dep[0])}): ${num(x.mm)} mm en ${dias} días · ${num(x.pob)} personas`); },
    }).addTo(map);
    const grupos = porDepartamento(sobre), total = sobre.reduce((s, x) => s + (x.pob || 0), 0);
    $("t-umbral-v").value = `${umbralLluvia} mm`;
    $("t-expuestos-res").innerHTML = sobre.length
      ? `<p style="margin:10px 0 0;color:var(--sobre-noche)">Unas <b>${num(redondeo(total, 1000))}</b> personas viven en ${sobre.length === 1 ? "1 municipio" : `${sobre.length} municipios`} donde el modelo pronostica ${umbralLluvia} mm o más.</p>
        <table aria-label="Personas por departamento"><thead><tr><th scope="col">Departamento</th><th scope="col">Municipios</th><th scope="col">Personas</th><th scope="col">Lluvia máx.</th></tr></thead>
        <tbody>${grupos.map((g, i) => `<tr><td><button type="button" class="ir-depto" data-i="${i}" style="all:unset;cursor:pointer;min-height:44px;display:inline-flex;align-items:center;color:var(--sobre-noche);text-decoration:underline">${esc(g.dep[0])}</button> (${g.dep[1]})</td><td class="n">${g.munis.length}</td><td class="n">${num(redondeo(g.pob, 100))}</td><td class="n">${num(g.mm)} mm</td></tr>`).join("")}</tbody></table>
        <p style="margin:8px 0 0"><button type="button" class="btn" id="t-expuestos-csv">Descargar tabla por municipio (CSV)</button></p>`
      : `<p style="margin:10px 0 0;color:var(--sobre-noche)">Ningún municipio llega a ${umbralLluvia} mm en el pronóstico de estos ${dias} días. Baja el umbral para ver dónde llueve más.</p>`;
    $("t-expuestos-res").querySelectorAll(".ir-depto").forEach((b) => b.addEventListener("click", () =>
      map.fitBounds(L.geoJSON({ type: "FeatureCollection", features: grupos[+b.dataset.i].munis.map((x) => x.f) }).getBounds(), encuadre())));
    $("t-expuestos-csv")?.addEventListener("click", () => descargarExpuestos(sobre, dias));
  }
  function descargarExpuestos(sobre, dias) {
    const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [`# Municipios con ${umbralLluvia} mm o más de lluvia pronosticada en ${dias} días (${datos.lluvia.fechas[0]} a ${datos.lluvia.fechas.at(-1)}). Pronóstico Open-Meteo copiado ${datos.lluvia.copiado_utc}; población WorldPop 2025 (modelo). Centroamérica desde el espacio, ${hoy()}. No es una alerta oficial.`,
      ["Municipio", "Departamento", "País", "Lluvia (mm)", "Personas"].map(q).join(","),
      ...[...sobre].sort((a, b) => b.mm - a.mm).map((x) => [x.f.properties.n, x.dep[0], x.dep[1], Math.round(x.mm), x.pob].map(q).join(","))].join("\n");
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })), download: `lluvia-fuerte-${umbralLluvia}mm-${hoy()}.csv` });
    a.click();
    URL.revokeObjectURL(a.href);
  }
  $("t-expuestos").onclick = async () => {
    const on = $("t-expuestos").getAttribute("aria-pressed") !== "true";
    $("t-expuestos").setAttribute("aria-pressed", String(on));
    panelExpuestos.classList.toggle("on", on);
    if (!on) { capaExpuestos?.remove(); capaExpuestos = null; panelExpuestos.innerHTML = ""; avisar(""); return; }
    const d = await datosPunto();
    deptos = deptos || (await cargar("data/departamentos.json"));
    if (!d.geo || !d.lluvia?.municipios || !deptos?.municipios) { sinDatos("Todavía no hay pronóstico de lluvia o departamentos en el sitio (faltan actualizar_lluvia.py o exportar_departamentos.py)."); $("t-expuestos").setAttribute("aria-pressed", "false"); panelExpuestos.classList.remove("on"); return; }
    filasExpuestos = d.geo.features.filter((f) => deptos.municipios[f.id]).map((f) => {
      const ll = d.lluvia.municipios[f.id];
      return { f, dep: deptos.municipios[f.id], pob: d.mun[f.id]?.pob ?? null, mm: ll ? ll.reduce((s, x) => s + (x?.[0] || 0), 0) : null };
    });
    const F = d.lluvia.fechas, horas = (Date.now() - Date.parse(d.lluvia.copiado_utc)) / 3.6e6;
    panelExpuestos.innerHTML = `<div class="fila"><label for="t-umbral">Lluvia fuerte desde</label><input type="range" id="t-umbral" min="${UMBRAL_MIN}" max="${UMBRAL_MAX}" step="${UMBRAL_PASO}" value="${umbralLluvia}"><output id="t-umbral-v" for="t-umbral"></output></div>
      <div id="t-expuestos-res" aria-live="polite"></div>
      <p style="margin:12px 0 0;color:var(--sobre-noche-tenue);max-width:62ch">Lluvia sumada del ${fechaLarga(F[0])} al ${fechaLarga(F.at(-1))} según el modelo de pronóstico de Open-Meteo, en un punto central de cada municipio, cruzada con la población 2025 de WorldPop (también un modelo). Son órdenes de magnitud para priorizar, no un conteo de afectados.${horas > PRONOSTICO_VIEJO_H ? ` Ojo: este pronóstico se copió hace ${num(horas / 24, 1)} días; puede haber cambiado.` : ""}</p>`;
    $("t-umbral").addEventListener("input", (e) => { umbralLluvia = +e.target.value; dibujarExpuestos(); });
    dibujarExpuestos();
    requestAnimationFrame(() => map.fitBounds(L.geoJSON(d.geo).getBounds(), encuadre()));   // después de que se abre la hoja
    avisar("Mueve el umbral para decidir qué cuenta como lluvia fuerte. Las alertas oficiales son de COPECO (Honduras) y Protección Civil (El Salvador).");
  };
  // ================= Riesgos de hoy: un vistazo a todas las copias del sitio y al USGS =================
  // Cada fila sale de una fuente distinta y falla sola: si una no llega, dice «sin dato» y las demás siguen.
  // Tocar una fila enciende su capa y lleva el mapa al lugar del valor más alto.
  const LLUVIA_FUERTE_HOY_MM = 50, SISMOS_DIAS = 7, CICLON_CERCA_KM = 1500, VIENTO_FUERTE_KMH = 50, OLA_ALTA_M = 2.5;
  const haceH = (iso) => (Date.now() - Date.parse(iso)) / 36e5;
  const cuandoFue = (iso) => { const h = haceH(iso); return h < 1 ? "hace menos de 1 h" : h < 48 ? `hace ${Math.round(h)} h` : `hace ${Math.round(h / 24)} días`; };
  const { BBOX } = P;
  async function filasResumen() {
    const hoyHN = new Date().toLocaleDateString("en-CA", { timeZone: "America/Tegucigalpa" });
    const usgs = `https://earthquake.usgs.gov/fdsnws/event/1/query?${new URLSearchParams({ format: "geojson", starttime: new Date(Date.now() - SISMOS_DIAS * 864e5).toISOString().slice(0, 10), minmagnitude: "2.5", minlatitude: BBOX.s, maxlatitude: BBOX.n, minlongitude: BBOX.w, maxlongitude: BBOX.e, orderby: "magnitude" })}`;
    const [focos, lluvia, geo, mun, viento, olas, sis, nhc] = await Promise.all(["data/focos.json", "data/lluvia_municipios.json",
      "data/municipios.geojson", "data/municipios.json", "data/viento.json", "data/olas.json", usgs, "data/nhc_current.json"].map((u, i) =>
      (i === 2 || i === 3) && datos ? Promise.resolve(i === 2 ? datos.geo : { municipios: datos.mun }) : cargar(u)));
    const filas = [];
    // Focos de calor
    if (Array.isArray(focos?.focos)) {
      const f = [...focos.focos].sort((a, b) => b[2] - a[2])[0];
      filas.push({ capa: "fires", t: "Focos de calor", v: `${num(focos.focos.length)} en 48 h`, alto: focos.focos.some((x) => x[2] >= 20),
        d: f ? `El más fuerte: ${num(f[2])} MW. Copia de NASA FIRMS ${cuandoFue(focos.copiado_utc)}.` : `Copia de NASA FIRMS ${cuandoFue(focos.copiado_utc)}.`, en: f && [f[0], f[1]] });
    } else filas.push({ capa: "fires", t: "Focos de calor", v: "sin dato" });
    // Lluvia de hoy por municipio (modelo) y personas que viven donde pasa de 50 mm
    const k = lluvia?.fechas?.indexOf(hoyHN);
    if (k >= 0 && geo?.features) {
      let max = null, pob = 0, n = 0;
      for (const f of geo.features) {
        const mm = lluvia.municipios[f.id]?.[k]?.[0]; if (mm == null) continue;
        if (!max || mm > max.mm) max = { mm, f };
        if (mm >= LLUVIA_FUERTE_HOY_MM) { n++; pob += mun?.municipios?.[f.id]?.pob || 0; }
      }
      const c = max && L.geoJSON(max.f).getBounds().getCenter();
      filas.push({ capa: "meteo", t: "Lluvia de hoy", v: max ? `${num(max.mm)} mm en ${max.f.properties.n}` : "sin dato", alto: max?.mm >= LLUVIA_FUERTE_HOY_MM,
        d: `${n ? `${n} municipio(s) con ${LLUVIA_FUERTE_HOY_MM} mm o más, donde viven unas ${num(Math.round(pob / 1000) * 1000)} personas.` : `Ningún municipio llega a ${LLUVIA_FUERTE_HOY_MM} mm.`} Pronóstico de modelo (Open-Meteo).`, en: c && [c.lat, c.lng] });
    } else filas.push({ capa: "meteo", t: "Lluvia de hoy", v: "sin dato", d: lluvia ? "La copia del pronóstico no trae el día de hoy." : "" });
    // Viento y oleaje: el punto de la cuadrícula con el valor más alto
    const maxRejilla = (d, val) => { let m = null; (d.u || []).forEach((_, i) => { const x = val(i); if (x != null && (!m || x > m.x)) m = { x, en: [d.norte - Math.floor(i / d.columnas) * d.paso, d.oeste + (i % d.columnas) * d.paso] }; }); return m; };
    const mv = viento?.u && maxRejilla(viento, (i) => Math.hypot(viento.u[i], viento.v[i]) * 3.6);
    filas.push(mv ? { capa: "wind", t: "Viento", v: `${num(mv.x)} km/h como máximo`, alto: mv.x >= VIENTO_FUERTE_KMH, d: `Viento a 10 m del modelo, ${cuandoFue(viento.copiado_utc)}. No incluye rachas.`, en: mv.en } : { capa: "wind", t: "Viento", v: "sin dato" });
    const mo = olas?.altura && maxRejilla(olas, (i) => olas.altura[i]);
    filas.push(mo ? { capa: "waves", t: "Oleaje", v: `${num(mo.x, 1)} m la ola más alta`, alto: mo.x >= OLA_ALTA_M, d: `Modelo de mar abierto, ${cuandoFue(olas.copiado_utc)}.`, en: mo.en } : { capa: "waves", t: "Oleaje", v: "sin dato" });
    // Sismos de la semana (USGS en vivo)
    if (Array.isArray(sis?.features)) {
      const f = sis.features[0], p = f?.properties;
      filas.push({ capa: "quakes", t: "Sismos", v: `${sis.features.length} en ${SISMOS_DIAS} días`, alto: p?.mag >= 5,
        d: f ? `El mayor: M ${num(p.mag, 1)}, ${lugarES(p.place) || "sin nombre"}, ${cuandoFue(new Date(p.time).toISOString())}. USGS, magnitud 2,5 o más.` : "USGS no registra sismos de magnitud 2,5 o más en la región.", en: f && [f.geometry.coordinates[1], f.geometry.coordinates[0]] });
    } else filas.push({ capa: "quakes", t: "Sismos", v: "sin dato", d: "El USGS no respondió." });
    // Ciclones: los activos a menos de 1500 km del centro de la región
    if (Array.isArray(nhc?.activeStorms)) {
      const centro = [(BBOX.s + BBOX.n) / 2, (BBOX.w + BBOX.e) / 2];
      const cerca = nhc.activeStorms.filter((s) => s.latitudeNumeric != null && km(centro, [s.latitudeNumeric, s.longitudeNumeric]) < CICLON_CERCA_KM);
      const s = cerca[0];
      filas.push({ capa: "storms", t: "Ciclones", v: cerca.length ? `${s.classification} ${s.name}${cerca.length > 1 ? ` y ${cerca.length - 1} más` : ""}` : "ninguno cerca", alto: cerca.length > 0,
        d: `${cerca.length ? `A ${num(km(centro, [s.latitudeNumeric, s.longitudeNumeric]))} km del centro de la región, vientos de ${s.intensity} nudos.` : `Ninguno a menos de ${num(CICLON_CERCA_KM)} km.`} ${nhc.activeStorms.length} activo(s) en total según el NHC; copia ${cuandoFue(nhc.copiado_utc)}.`, en: s && [s.latitudeNumeric, s.longitudeNumeric] });
    } else filas.push({ capa: "storms", t: "Ciclones", v: "sin dato" });
    // Alertas automáticas de GDACS que tocan la región; se ordenan de roja a verde.
    const NIVEL = { Red: 3, Orange: 2, Green: 1 };
    const gd = await P.eventosGDACS().catch(() => null);
    if (gd) {
      const e = [...gd].sort((a_, b_) => (NIVEL[b_.properties.alertlevel] || 0) - (NIVEL[a_.properties.alertlevel] || 0))[0], p = e?.properties;
      filas.push({ capa: "gdacs", t: "Alertas GDACS", v: gd.length ? (gd.length === 1 ? `1 activa, la mayor ${P.GDACS_NIVEL[p.alertlevel] || p.alertlevel}` : `${gd.length} activas, la mayor ${P.GDACS_NIVEL[p.alertlevel] || p.alertlevel}`) : "ninguna", alto: gd.some((x) => x.properties.alertlevel !== "Green"),
        d: e ? `${P.GDACS_TIPO[p.eventtype]?.[0] || p.eventtype}: ${lugarES(p.name)}. Alerta automática de la ONU y la UE, no oficial del país.` : "GDACS no tiene eventos activos que toquen la región.", en: e && [e.geometry.coordinates[1], e.geometry.coordinates[0]] });
    } else filas.push({ capa: "gdacs", t: "Alertas GDACS", v: "sin dato", d: "GDACS no respondió." });
    return filas;
  }
  // Reporte del día: una página aparte, blanca y para papel, con un mapa esquemático (sin mosaicos: imprime
  // nítido y no depende de servicios externos), las filas de «Riesgos de hoy», sus fuentes y la hora.
  const FUENTE_RESUMEN = { fires: "NASA FIRMS, VIIRS 375 m (medido)", meteo: "Open-Meteo, modelo de pronóstico; población WorldPop 2025 (modelo)",
    wind: "Open-Meteo, modelo de pronóstico (cuadrícula de 0,5°)", waves: "Open-Meteo Marine, modelo (cuadrícula de 0,5°)", quakes: "USGS ComCat (medido)", storms: "NOAA NHC (medido y pronóstico)", gdacs: "GDACS, Naciones Unidas y Comisión Europea (alerta automática)" };
  const REPORTE_ANCHO = 640;
  const ROTULOS_REPORTE = [["Honduras", 14.75, -86.9], ["El Salvador", 13.72, -88.95], ["Guatemala", 15.4, -90.6], ["Belice", 17.2, -88.75],
    ["Nicaragua", 12.9, -85.6], ["Mar Caribe", 17.0, -84.6], ["Océano Pacífico", 12.2, -89.6]];
  function mapaReporte(filas) {
    const { s: S, n: N, w: W, e: E } = BBOX, k = REPORTE_ANCHO / ((E - W) * Math.cos((14.5 * Math.PI) / 180));
    const xy = (lat, lon) => [((lon - W) * Math.cos((14.5 * Math.PI) / 180) * k).toFixed(1), ((N - lat) * k).toFixed(1)];
    const alto = Math.round((N - S) * k);
    const paises = P.SHAPES.flatMap((f) => f.geometry.coordinates.map((pol) => `M${pol[0].map(([lon, lat]) => xy(lat, lon).join(",")).join("L")}Z`)).join("");
    const puntos = filas.map((f, i) => f.en && f.en[0] >= S && f.en[0] <= N && f.en[1] >= W && f.en[1] <= E
      ? (([x, y]) => `<circle cx="${x}" cy="${y}" r="11" fill="${f.alto ? "#B3261E" : "#3A4250"}"/><text x="${x}" y="${y}" dy="4" text-anchor="middle" fill="#fff" font-size="12" font-weight="700">${i + 1}</text>`)(xy(...f.en)) : "").join("");
    return `<svg viewBox="0 0 ${REPORTE_ANCHO} ${alto}" role="img" aria-label="Mapa de Honduras y El Salvador con el lugar de cada valor más alto"><rect width="100%" height="100%" fill="#EAF1F8"/><path d="${paises}" fill="#fff" stroke="#55627A" stroke-width="1"/>${ROTULOS_REPORTE.map(([t, la, lo]) => (([x, y]) => `<text x="${x}" y="${y}" text-anchor="middle" fill="#4A5568" font-size="13">${t}</text>`)(xy(la, lo))).join("")}${puntos}</svg>`;
  }
  function reporteDia(filas) {
    const ahora = new Date().toLocaleString("es-HN", { dateStyle: "full", timeStyle: "short", timeZone: "America/Tegucigalpa" });
    const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reporte del día: riesgos en Honduras y El Salvador</title>
<style>body{margin:0;background:#fff;color:#14181F;font:15px/1.5 "Public Sans",system-ui,sans-serif}main{max-width:760px;margin:0 auto;padding:24px 16px}
h1{font-size:1.5rem;line-height:1.2;margin:0 0 4px}p{margin:6px 0;max-width:72ch}.sub{color:#4A5568}svg{width:100%;height:auto;margin:14px 0;border:1px solid #C9CED6}
table{width:100%;border-collapse:collapse;margin:8px 0}th,td{text-align:left;vertical-align:top;padding:8px 8px 8px 0;border-top:1px solid #D5DAE1}th{font-size:.8rem;color:#4A5568;font-weight:600}
td.n{width:2em;font-weight:700}.alto{color:#B3261E;font-weight:700}small{color:#4A5568}button{min-height:44px;padding:0 16px;font:inherit;font-weight:700;border:0;border-radius:4px;background:#14181F;color:#fff;cursor:pointer}
button:focus-visible{outline:3px solid #F2B045;outline-offset:2px}.aviso{border-left:4px solid #B3261E;padding-left:10px}@media print{button{display:none}main{padding:0}}</style></head>
<body><main><h1>Reporte del día: riesgos en Honduras y El Salvador</h1><p class="sub">Generado el ${esc(ahora)} (hora de Honduras) desde «Centroamérica desde el espacio».</p>
<p><button type="button" onclick="print()">Imprimir o guardar en PDF</button></p>
${mapaReporte(filas)}
<table><thead><tr><th>#</th><th>Tema</th><th>Hoy</th><th>Detalle y fuente</th></tr></thead><tbody>
${filas.map((f, i) => `<tr><td class="n">${i + 1}</td><td>${esc(f.t)}</td><td${f.alto ? ' class="alto"' : ""}>${esc(f.v)}${f.alto ? "<br><small>Pasa el nivel de referencia</small>" : ""}</td><td>${esc(f.d || "")}<br><small>Fuente: ${esc(FUENTE_RESUMEN[f.capa] || "")}</small></td></tr>`).join("")}
</tbody></table>
<p><small>Niveles de referencia del sitio: lluvia de ${LLUVIA_FUERTE_HOY_MM} mm en el día, viento de ${VIENTO_FUERTE_KMH} km/h, olas de ${num(OLA_ALTA_M, 1)} m, sismo de magnitud 5, ciclón a menos de ${num(CICLON_CERCA_KM)} km, un foco de calor de 20 MW o una alerta GDACS naranja o roja. Los puntos del mapa marcan el lugar del valor más alto de cada tema; los que quedan fuera del recuadro no se dibujan.</small></p>
<p class="aviso"><b>No es un sistema oficial de alerta.</b> Son datos abiertos con retraso, modelos y estimaciones por satélite. Las alertas y decisiones corresponden a COPECO (Honduras) y a Protección Civil (El Salvador).</p>
<p><small>Vista en vivo: ${esc(location.href)}</small></p></main></body></html>`;
    const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    // Si el navegador bloquea la ventana, el reporte se descarga como archivo y se abre desde ahí.
    if (!window.open(url, "_blank")) {
      Object.assign(document.createElement("a"), { href: url, download: `reporte-del-dia-${hoy()}.html` }).click();
      avisar("El navegador no dejó abrir una ventana nueva: el reporte se descargó como archivo. Ábrelo y usa «Imprimir o guardar en PDF».");
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  $("t-resumen").onclick = async () => {
    const on = $("t-resumen").getAttribute("aria-pressed") !== "true";
    $("t-resumen").setAttribute("aria-pressed", String(on));
    panelResumen.classList.toggle("on", on);
    if (!on) { panelResumen.innerHTML = ""; avisar(""); return; }
    panelResumen.innerHTML = `<p style="margin:0">Juntando los datos de hoy…</p>`;
    const filas = await filasResumen();
    if ($("t-resumen").getAttribute("aria-pressed") !== "true") return;   // lo cerraron mientras cargaba
    if (filas.every((f) => f.v === "sin dato")) { panelResumen.classList.remove("on"); $("t-resumen").setAttribute("aria-pressed", "false"); panelResumen.innerHTML = ""; sinDatos("No llegó ningún dato. Vuelve a intentarlo en unos minutos."); return; }
    panelResumen.innerHTML = `<ul class="resumen">${filas.map((f, i) => `<li${f.alto ? ' class="alto"' : ""} style="--i:${i}"><button type="button" data-i="${i}"><span>${esc(f.t)}</span><b>${esc(f.v)}</b>${f.d ? `<small>${esc(f.d)}</small>` : ""}</button></li>`).join("")}</ul>
      <p style="margin:10px 0 0;color:var(--sobre-noche-tenue);max-width:62ch">En color, lo que pasa de un nivel de referencia del sitio (lluvia de ${LLUVIA_FUERTE_HOY_MM} mm en el día, viento de ${VIENTO_FUERTE_KMH} km/h, olas de ${num(OLA_ALTA_M, 1)} m, sismo de magnitud 5, ciclón cerca, un foco de 20 MW o una alerta GDACS naranja o roja). No son umbrales de alerta: esos los fijan COPECO y Protección Civil.</p>`;
    panelResumen.insertAdjacentHTML("beforeend", `<p style="margin:10px 0 0;display:flex;flex-wrap:wrap;gap:8px"><button type="button" class="btn" id="t-reporte">Abrir el reporte del día para imprimir o guardar en PDF</button><button type="button" class="btn" id="t-resumen-csv">Descargar en CSV</button></p>`);
    $("t-reporte").addEventListener("click", () => reporteDia(filas));
    $("t-resumen-csv").addEventListener("click", () => P.bajarCSV(`riesgos-de-hoy-${hoy()}.csv`,
      [`# Riesgos de hoy en Honduras y El Salvador, ${new Date().toLocaleString("es-HN", { timeZone: "America/Tegucigalpa" })} (hora de Honduras). Centroamérica desde el espacio. No es información oficial.`],
      ["tema", "valor", "detalle", "pasa_nivel_de_referencia", "fuente", "lat", "lon"],
      filas.map((f) => [f.t, f.v, f.d || "", f.alto ? "sí" : "no", FUENTE_RESUMEN[f.capa] || "", f.en?.[0]?.toFixed(3), f.en?.[1]?.toFixed(3)])));
    panelResumen.querySelectorAll("button[data-i]").forEach((b) => b.addEventListener("click", () => {
      const f = filas[+b.dataset.i], chk = $("chk-" + f.capa);
      if (chk && !chk.checked) { chk.checked = true; chk.dispatchEvent(new Event("change", { bubbles: true })); }
      if (f.en) map.flyTo(f.en, Math.max(map.getZoom(), 8), { animate: !reducido });
    }));
    avisar("Toca una fila para encender su capa e ir al lugar del valor más alto.");
  };

  // ================= Deslizamientos con lluvia de hoy =================
  // Cruza la lluvia pronosticada para hoy en cada municipio con la amenaza de deslizamientos de SEDAC (2000).
  // La amenaza se lee del color de las imágenes de GIBS en una rejilla de 6×6 puntos dentro de cada municipio:
  // se guarda la clase más alta y la parte del municipio en clase alta.
  // La lectura de la imagen vive en muestras.js (la comparte municipios.html).
  const LADERA_MUESTRAS = 6, LADERA_MEDIA_ALTA = 7, LADERA_ALTA = 8;
  const LADERA_NOMBRE = MUESTRAS.LADERAS.nombre;
  const LADERA_COLOR = { 7: "#FD8D3C", 8: "#FC4E20", 9: "#E0303F" };
  const UMBRAL_LADERA = [25, 150, 25];
  let amenazaMuni = null, capaLaderas = null, umbralLadera = 50, laderaEncendida = false;
  async function calcularAmenaza(geo) {
    const res = {};
    await Promise.all(geo.features.map(async (f) => {
      const clases = await MUESTRAS.clases(MUESTRAS.LADERAS, f, LADERA_MUESTRAS);
      if (clases.length) res[f.id] = { max: Math.max(...clases), alta: clases.filter((c) => c >= LADERA_ALTA).length / clases.length };
    }));
    return res;
  }
  function dibujarLaderas() {
    capaLaderas?.remove();
    const d = datos, k = d.lluvia.fechas.indexOf(new Date().toLocaleDateString("en-CA", { timeZone: "America/Tegucigalpa" }));
    const filas = d.geo.features.map((f) => ({ f, mm: d.lluvia.municipios[f.id]?.[k]?.[0], a: amenazaMuni[f.id], pob: d.mun[f.id]?.pob, dep: deptos?.municipios?.[f.id] }))
      .filter((x) => x.mm >= umbralLadera && x.a?.max >= LADERA_MEDIA_ALTA)
      .sort((p, q) => q.a.max - p.a.max || q.mm - p.mm);
    capaLaderas = L.geoJSON({ type: "FeatureCollection", features: filas.map((x) => x.f) }, {
      style: (f) => { const c = LADERA_COLOR[amenazaMuni[f.id].max]; return { color: c, weight: 2, opacity: 1, fillColor: c, fillOpacity: 0.3 }; },
      onEachFeature: (f, l) => { const x = filas.find((y) => y.f === f); l.bindTooltip(`${esc(f.properties.n)}: ${num(x.mm)} mm hoy, amenaza ${LADERA_NOMBRE[x.a.max]} (${num(x.a.alta * 100)} % del municipio en alta o muy alta)`); },
    }).addTo(map);
    $("t-umbral-l-v").value = `${umbralLadera} mm`;
    const total = filas.reduce((s_, x) => s_ + (x.pob || 0), 0);
    $("t-laderas-res").innerHTML = filas.length
      ? `<p style="margin:10px 0 0;color:var(--sobre-noche)"><b>${filas.length}</b> municipio(s) con ${umbralLadera} mm o más hoy y laderas de amenaza media a alta o mayor; viven unas <b>${num(redondeo(total, 1000))}</b> personas en ellos.</p>
        <table aria-label="Municipios con lluvia y amenaza de deslizamiento"><thead><tr><th scope="col">Municipio</th><th scope="col">Lluvia hoy</th><th scope="col">Amenaza más alta</th><th scope="col">Parte alta</th></tr></thead>
        <tbody>${filas.slice(0, 25).map((x) => `<tr><td>${esc(x.f.properties.n)}${x.dep ? ` (${esc(x.dep[0])})` : ""}</td><td class="n">${num(x.mm)} mm</td><td>${LADERA_NOMBRE[x.a.max]}</td><td class="n">${num(x.a.alta * 100)} %</td></tr>`).join("")}</tbody></table>${filas.length > 25 ? `<p style="margin:6px 0 0">Y ${filas.length - 25} más en el mapa.</p>` : ""}`
      : `<p style="margin:10px 0 0;color:var(--sobre-noche)">Hoy ningún municipio con amenaza media a alta llega a ${umbralLadera} mm de lluvia pronosticada. Baja el umbral para ver los más cercanos.</p>`;
  }
  $("t-laderas").onclick = async () => {
    const on = $("t-laderas").getAttribute("aria-pressed") !== "true";
    $("t-laderas").setAttribute("aria-pressed", String(on));
    panelLaderas.classList.toggle("on", on);
    const chk = $("chk-landslide");
    if (!on) { capaLaderas?.remove(); capaLaderas = null; panelLaderas.innerHTML = ""; avisar(""); if (laderaEncendida && chk?.checked) { chk.checked = false; chk.dispatchEvent(new Event("change", { bubbles: true })); } laderaEncendida = false; return; }
    panelLaderas.innerHTML = `<p style="margin:0">Leyendo la amenaza de deslizamientos de cada municipio…</p>`;
    const d = await datosPunto();
    deptos = deptos || (await cargar("data/departamentos.json"));
    if (!d.geo || !d.lluvia?.municipios) { panelLaderas.classList.remove("on"); panelLaderas.innerHTML = ""; $("t-laderas").setAttribute("aria-pressed", "false"); sinDatos("Todavía no hay pronóstico de lluvia por municipio en el sitio."); return; }
    amenazaMuni = amenazaMuni || (await calcularAmenaza(d.geo));
    if ($("t-laderas").getAttribute("aria-pressed") !== "true") return;   // lo cerraron mientras leía
    if (!Object.keys(amenazaMuni).length) { panelLaderas.innerHTML = ""; panelLaderas.classList.remove("on"); $("t-laderas").setAttribute("aria-pressed", "false"); sinDatos("No se pudo leer el mapa de amenaza de la NASA. Prueba en unos minutos."); return; }
    if (chk && !chk.checked) { chk.checked = true; chk.dispatchEvent(new Event("change", { bubbles: true })); laderaEncendida = true; }
    const [m, M, paso] = UMBRAL_LADERA;
    panelLaderas.innerHTML = `<div class="fila"><label for="t-umbral-l">Lluvia de hoy desde</label><input type="range" id="t-umbral-l" min="${m}" max="${M}" step="${paso}" value="${umbralLadera}"><output id="t-umbral-l-v" for="t-umbral-l"></output></div>
      <div id="t-laderas-res" aria-live="polite"></div>
      <p style="margin:12px 0 0;color:var(--sobre-noche-tenue);max-width:62ch">Lluvia de hoy según el modelo de Open-Meteo en un punto de cada municipio, cruzada con la amenaza de deslizamientos de SEDAC (modelo del año 2000, celda de unos 5 km). «Parte alta» es la parte del municipio en amenaza alta o muy alta. Sirve para priorizar dónde mirar, no para predecir un deslizamiento: la lluvia acumulada de días anteriores también pesa.</p>`;
    $("t-umbral-l").addEventListener("input", (e) => { umbralLadera = +e.target.value; dibujarLaderas(); });
    dibujarLaderas();
    avisar("Mueve el umbral de lluvia. Naranja: amenaza media a alta; rojo: alta o muy alta. Las alertas oficiales son de COPECO y Protección Civil.");
  };
  if (!document.querySelector("#sources [data-laderas]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-laderas><td>Deslizamientos con lluvia de hoy (herramienta)</td><td><a href="https://open-meteo.com/">Open-Meteo</a> (CC BY 4.0) × SEDAC Natural Disaster Hotspots, amenaza de deslizamientos (vía NASA GIBS)</td><td>Pronóstico × modelo histórico</td><td>Archivo del sitio y GIBS</td><td>Datos abiertos</td><td>Amenaza de 2000 a ~5 km leída del color de la imagen; lluvia en un punto por municipio. No predice deslizamientos.</td></tr>`);

  if (!document.querySelector("#sources [data-expuestos]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-expuestos><td>Personas con lluvia fuerte (herramienta)</td><td><a href="https://open-meteo.com/">Open-Meteo</a> (CC BY 4.0) × <a href="https://www.worldpop.org/">WorldPop</a> 2025 (CC BY 4.0); departamentos de <a href="https://www.geoboundaries.org/">geoBoundaries</a> 6.0</td><td>Pronóstico × modelo</td><td>Archivo del sitio</td><td>Datos abiertos</td><td>Un punto por municipio: en municipios grandes la lluvia varía mucho. No es una alerta.</td></tr>`);

  // ================= Ayuda más cercana (salud y albergues) =================
  // Toca un punto: los centros de salud más cercanos (OpenStreetMap) y, si COPECO compartió su lista
  // (data/albergues.json, de importar_albergues.py), los albergues. Distancia en línea recta.
  let albergues = null, capaCercana = null, modoCercana = false;
  const CERCANOS = 3;   // por tipo: hospitales, otros centros de salud y albergues
  const esHospital = (e) => (e.tags?.amenity || e.tags?.healthcare) === "hospital";
  const lat_ = (e) => e.lat ?? e.center?.lat, lon_ = (e) => e.lon ?? e.center?.lon;
  function masCercanos(lista, p, n) {
    return lista.filter((e) => lat_(e) != null).map((e) => ({ e, d: km(p, [lat_(e), lon_(e)]) })).sort((a, b) => a.d - b.d).slice(0, n);
  }
  $("t-cercana").onclick = async () => {
    modoCercana = !modoCercana;
    $("t-cercana").setAttribute("aria-pressed", String(modoCercana));
    panelCercana.classList.toggle("on", modoCercana);
    capaCercana?.remove(); capaCercana = null; panelCercana.innerHTML = "";
    if (!modoCercana) { map.getContainer().style.cursor = ""; avisar(""); return; }
    if (modoAqui) $("t-aqui").click();   // las tres herramientas usan el toque en el mapa
    if (modoMedir) $("t-medir").click();
    map.getContainer().style.cursor = "crosshair";
    albergues = albergues || (await cargar("data/albergues.json"));
    avisar(`Toca un punto del mapa para ver los hospitales y centros de salud más cercanos${albergues?.albergues?.length ? " y los albergues de COPECO" : ""}, en línea recta.`);
  };
  map.on("click", async (e) => {
    if (!modoCercana) return;
    const d = await datosPunto(), p = [e.latlng.lat, e.latlng.lng];
    const hosp = masCercanos(d.salud.filter(esHospital), p, CERCANOS), otros = masCercanos(d.salud.filter((e) => !esHospital(e)), p, CERCANOS);
    const salud = [...hosp, ...otros];
    const alb = albergues?.albergues?.length ? masCercanos(albergues.albergues, p, CERCANOS) : [];
    const tipo = (t) => ({ hospital: "Hospital", clinic: "Clínica", doctors: "Consultorio" })[t?.amenity || t?.healthcare] || "Centro de salud";
    capaCercana?.remove();
    const linea = (c, color) => L.polyline([p, [lat_(c.e), lon_(c.e)]], { color, weight: 1.5, opacity: 0.7, dashArray: "4 4", interactive: false });
    capaCercana = L.layerGroup([
      L.glifo(p, { forma: "pin", radius: 9, color: NOCHE, weight: 1.4, fillColor: "#EEF1F5", fillOpacity: 1 }),
      ...salud.flatMap((c) => [linea(c, "#FF8A7A"), L.glifo([lat_(c.e), lon_(c.e)], { ...ESTILO.salud, forma: esHospital(c.e) ? "hospital" : "clinica", radius: 7 }).bindTooltip(esc(c.e.tags?.name || tipo(c.e.tags)))]),
      ...alb.flatMap((c) => [linea(c, "#F2B045"), L.glifo([lat_(c.e), lon_(c.e)], { forma: "casa", color: NOCHE, weight: 1.2, fillColor: "#F2B045", fillOpacity: 1, radius: 7 }).bindTooltip(esc(c.e.nombre))]),
    ]).addTo(map);
    map.fitBounds(capaCercana.getLayers().filter((c) => c.getLatLng).map((c) => c.getLatLng()).reduce((b, ll) => b.extend(ll), L.latLngBounds([p, p])), { padding: [40, 40], maxZoom: 13, animate: !reducido });
    const fila = (c, nombre, detalle) => `<li><b style="color:var(--sobre-noche)">${num(c.d, 1)} km</b> ${esc(nombre)}${detalle ? ` <span>(${esc(detalle)})</span>` : ""}</li>`;
    const lista = (cs) => `<ol style="margin:4px 0 0;padding-left:1.4em;color:var(--sobre-noche-tenue)">${cs.map((c) => fila(c, c.e.tags?.name || "Sin nombre", tipo(c.e.tags))).join("")}</ol>`;
    panelCercana.innerHTML = `<p style="margin:8px 0 0;color:var(--sobre-noche)">Hospitales (OpenStreetMap)</p>${lista(hosp)}
      <p style="margin:12px 0 0;color:var(--sobre-noche)">Clínicas y consultorios (OpenStreetMap)</p>${lista(otros)}
      <p style="margin:12px 0 0;color:var(--sobre-noche)">Albergues</p>
      ${alb.length ? `<ol style="margin:4px 0 0;padding-left:1.4em;color:var(--sobre-noche-tenue)">${alb.map((c) => fila(c, c.e.nombre, [c.e.municipio, c.e.capacidad ? `${c.e.capacidad} personas` : "", c.e.estado, c.e.telefono ? `tel. ${c.e.telefono}` : ""].filter(Boolean).join(", "))).join("")}</ol>
        <p style="margin:6px 0 0;color:var(--sobre-noche-tenue)">Lista de ${esc(albergues.fuente)}, actualizada el ${fechaLarga(albergues.actualizado)}. Confirma con COPECO si el albergue está abierto.</p>`
        : `<p style="margin:4px 0 0;color:var(--sobre-noche-tenue)">Todavía no hay una lista oficial de albergues en el sitio. Se agrega cuando COPECO comparta la suya.</p>`}`;
    avisar("Distancia en línea recta, no por carretera: un río crecido o un puente caído pueden alargar mucho el camino. OpenStreetMap está incompleto y no dice si un centro atiende emergencias.");
  });
  if (!document.querySelector("#sources [data-cercana]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-cercana><td>Ayuda más cercana (herramienta)</td><td>Centros de salud de <a href="https://www.openstreetmap.org/">OpenStreetMap</a> (ODbL); albergues de COPECO cuando los comparta</td><td>Inventario</td><td>Archivo del sitio</td><td>ODbL</td><td>Incompleto. Distancia en línea recta.</td></tr>`);

  // ================= Color del Golfo de Fonseca (Sentinel-2) =================
  // data/fonseca.json y data/fonseca_<indice>_<epoca>.png los genera exportar_fonseca.py.
  let fonseca = null, capaFonseca = null, indiceF = "ndti", epocaF = "lluvias";
  function dibujarFonseca() {
    capaFonseca?.remove();
    const I = fonseca.indices[indiceF], E = fonseca.epocas[epocaF];
    panelFonseca.querySelectorAll("[data-i]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.i === indiceF)));
    panelFonseca.querySelectorAll("[data-e]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.e === epocaF)));
    capaFonseca = L.layerGroup([L.imageOverlay(`data/fonseca_${indiceF}_${epocaF}.png`, fonseca.limites, { pane: "imagenes", opacity: 0.95, attribution: "Agua: Copernicus Sentinel-2 (ESA)" })]).addTo(map);
    entrar("lugares", capaFonseca.getLayers());
    $("t-fonseca-rampa").style.background = `linear-gradient(90deg,${I.paleta.join(",")})`;
    $("t-fonseca-escala").innerHTML = indiceF === "ndti" ? "<span>Agua clara</span><span>Mucho sedimento</span>" : "<span>Pocas algas</span><span>Muchas algas</span>";
    avisar(`${I.nombre}, ${E.etiqueta} (juntando ${E.imagenes} fotos sin nubes del satélite Sentinel-2). ${indiceF === "ndti" ? "Más café: más sedimento en suspensión, el que bajan los ríos Choluteca, Nacaome y Goascorán y el que remueven las mareas." : "Más verde: más clorofila, es decir, más algas, que crecen con los nutrientes que llegan de los ríos, las camaroneras y los pueblos."} Con ${indiceF === "ndti" ? "mucho sedimento" : "muchas algas"} (el cuarto más alto de la escala): ${num(E.indices[indiceF].pct_alto, 1)} % del golfo en esta época, ${num(fonseca.epocas[epocaF === "seca" ? "lluvias" : "seca"].indices[indiceF].pct_alto, 1)} % en la otra. Son índices relativos, no concentraciones: muestran dónde hay más y cómo cambia con las lluvias, no si el agua es apta. Eso lo mide un laboratorio.`);
  }
  $("t-fonseca").onclick = async () => {
    const on = $("t-fonseca").getAttribute("aria-pressed") !== "true";
    $("t-fonseca").setAttribute("aria-pressed", String(on));
    panelFonseca.classList.toggle("on", on);
    if (!on) { capaFonseca?.remove(); capaFonseca = null; panelFonseca.innerHTML = ""; avisar(""); return; }
    fonseca = fonseca || (await cargar("data/fonseca.json"));
    if (!fonseca?.epocas) { sinDatos("Todavía no hay datos del Golfo de Fonseca en el sitio (falta correr exportar_fonseca.py)."); $("t-fonseca").setAttribute("aria-pressed", "false"); panelFonseca.classList.remove("on"); return; }
    panelFonseca.innerHTML = `<div class="ciudades" role="group" aria-label="Qué mostrar">${Object.entries(fonseca.indices).map(([k, I]) => `<button type="button" data-i="${k}" aria-pressed="false">${esc(I.nombre)}</button>`).join("")}</div>
      <div class="ciudades" role="group" aria-label="Época">${Object.entries(fonseca.epocas).map(([k, E]) => `<button type="button" data-e="${k}" aria-pressed="false">${k === "seca" ? "Época seca" : "Época de lluvias"} (${esc(E.etiqueta)})</button>`).join("")}</div>
      <div id="t-fonseca-rampa" aria-hidden="true" style="height:10px;max-width:320px;margin:8px 0 2px"></div><div id="t-fonseca-escala" style="display:flex;justify-content:space-between;max-width:320px;color:var(--sobre-noche-tenue)"></div>`;
    panelFonseca.querySelectorAll("[data-i]").forEach((b) => b.addEventListener("click", () => { indiceF = b.dataset.i; dibujarFonseca(); }));
    panelFonseca.querySelectorAll("[data-e]").forEach((b) => b.addEventListener("click", () => { epocaF = b.dataset.e; dibujarFonseca(); }));
    map.fitBounds(fonseca.limites, { animate: !reducido });
    dibujarFonseca();
  };
  if (!document.querySelector("#sources [data-fonseca]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-fonseca><td>Color del Golfo de Fonseca (herramienta)</td><td>Copernicus Sentinel-2 L2A (ESA) vía Earth Engine; Cloud Score+; JRC Global Surface Water</td><td>Medido</td><td>Archivo del sitio</td><td>Datos Copernicus: libres; JRC: CC BY 4.0</td><td>Índices relativos NDTI (sedimento) y NDCI (algas), a 20 m. No son concentraciones ni dicen si el agua es apta.</td></tr>`);

  // ================= Casas en zonas que se inundan (Open Buildings + OPERA) =================
  // data/casas_inundables.json lo genera exportar_casas_inundables.py: [lat, lon, edificios seguido, edificios a veces]
  // por cuadro de ~1 km. Por privacidad no hay edificios sueltos.
  let casas = null, capaCasas = null;
  $("t-casas").onclick = async () => {
    const on = $("t-casas").getAttribute("aria-pressed") !== "true";
    $("t-casas").setAttribute("aria-pressed", String(on));
    panelCasas.classList.toggle("on", on);
    if (!on) { capaCasas?.remove(); capaCasas = null; panelCasas.innerHTML = ""; avisar(""); return; }
    casas = casas || (await cargar("data/casas_inundables.json"));
    if (!casas?.celdas?.length) { sinDatos("Todavía no hay conteo de casas en el sitio (falta correr exportar_casas_inundables.py)."); $("t-casas").setAttribute("aria-pressed", "false"); panelCasas.classList.remove("on"); return; }
    const img = L.imageOverlay("data/inundacion_sula.png", casas.limites, { pane: "imagenes", opacity: 0.45, attribution: "Agua: OPERA DSWx-S1 (NASA JPL). Edificios: Google Open Buildings" });
    const lienzo = L.canvas({ padding: 0.2 });
    // Misma escala que las escuelas de la herramienta de inundación: rojo = seguido, ámbar = a veces.
    const CASAS_MIN_CUADRO = 3; // 1–2 techos sueltos por cuadro hacen ruido de rejilla; los totales los cuentan igual
    const puntos = [L.superficie(casas.celdas.filter(([, , s_, a]) => s_ + a >= CASAS_MIN_CUADRO).map(([la, lo, s_, a]) => [la, lo, s_ + a, s_, a]), {
      modo: "densidad", radioM: 900, radioMin: 10, aporte: 0.3, paleta: ["#1d0b2e", "#5b1f8a", "#a63ad1", "#e57ff0", "#ffe1fb"],
      texto: (v, q) => `Cuadro de 1 km: ${num(q[3])} techos donde el radar vio agua seguido (15 % o más de las pasadas) y ${num(q[4])} a veces (5–15 %)`,
      leyenda: { titulo: "Techos donde el radar vio agua", marcas: ["pocos", "", "muchos"], nota: "Cuadros de 1 km, sin edificios sueltos. Más brillante: más techos expuestos.", fuente: "Google Open Buildings y NASA OPERA" } })];
    capaCasas = L.layerGroup([img, ...puntos]).addTo(map);
    entrar("lugares", [img]);
    map.fitBounds(casas.limites, { animate: !reducido });
    const T = casas.total, M = casas.municipios.filter((m) => m.seguido + m.a_veces > 0);
    panelCasas.innerHTML = `<table aria-label="Techos en zonas que se inundan por municipio"><thead><tr><th scope="col">Municipio</th><th scope="col">Seguido</th><th scope="col">A veces</th><th scope="col">Techos en el recuadro</th></tr></thead>
      <tbody>${M.map((m) => `<tr><td>${esc(m.n)}</td><td class="n">${num(m.seguido)}</td><td class="n">${num(m.a_veces)}</td><td class="n">${num(m.todos)}</td></tr>`).join("")}</tbody></table>`;
    avisar(`En el Valle de Sula, ${num(T.seguido)} techos están donde el radar vio agua en el 15 % o más de sus pasadas, y ${num(T.a_veces)} donde la vio a veces (5–15 %), de ${num(T.todos)} techos que hay en el recuadro (${casas.imagenes} imágenes de radar, ${casas.periodo[0]} a ${casas.periodo[1]}). Rojo: cuadros de 1 km donde predominan los techos que se inundan seguido. Ámbar: a veces. El tamaño es el número de techos (se dibujan los cuadros con ${CASAS_MIN_CUADRO} o más). Es un mínimo, no el total: el radar casi no ve agua entre casas (las paredes rebotan la señal y una calle inundada se ve brillante), y en este periodo no hubo un huracán como Eta; en 2020 se inundaron barrios enteros que aquí no aparecen. Un techo puede ser casa, bodega o galera, y solo se muestran conteos por cuadro, por privacidad. Estimación por satélite, no un mapa oficial de amenaza: confirmar con COPECO y la alcaldía.`);
  };
  if (!document.querySelector("#sources [data-casas]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-casas><td>Casas en zonas que se inundan (herramienta)</td><td><a href="https://sites.research.google/gr/open-buildings/">Google Open Buildings v3</a> y OPERA DSWx-S1 (NASA JPL)</td><td>Estimación</td><td>Archivo del sitio</td><td>Open Buildings: CC BY 4.0 y ODbL; NASA: datos abiertos</td><td>Techos detectados por satélite (confianza ≥ 0,75), no viviendas. Solo conteos por cuadro de 1 km. Agua desde agosto de 2024.</td></tr>`);

  // ================= Profundidad del mar (ICESat-2 ATL24) =================
  // data/batimetria_islas.json lo genera exportar_batimetria.py: [lat, lon, profundidad m, fotones].
  const FONDO = [[5, "#CFE2FB"], [10, "#7FB0F0"], [20, "#3B7DD8"], [30, "#24538F"], [Infinity, "#1C2F4A"]];
  const colorFondo = (m) => FONDO.find(([hasta]) => m < hasta)[1];
  let fondo = null, capaFondo = null;
  $("t-fondo").onclick = async () => {
    const on = $("t-fondo").getAttribute("aria-pressed") !== "true";
    $("t-fondo").setAttribute("aria-pressed", String(on));
    if (!on) { capaFondo?.remove(); capaFondo = null; avisar(""); return; }
    fondo = fondo || (await cargar("data/batimetria_islas.json"));
    if (!fondo?.puntos?.length) { sinDatos("Todavía no hay datos de profundidad en el sitio (falta correr exportar_batimetria.py)."); $("t-fondo").setAttribute("aria-pressed", "false"); return; }
    const lienzo = L.canvas({ padding: 0.2 });
    capaFondo = L.superficie(fondo.puntos, { modo: "valor", radioM: "auto", radioMin: 3, radioMax: 40, rango: [0, 30],
      paleta: ["#E3F6FF", "#9ED8FF", "#5AAEF5", "#3B7DE0", "#2F5FC9"],
      texto: (m, p) => `${m.toLocaleString("es")} m de profundidad (${p[3]} fotones del láser)`,
      leyenda: { titulo: "Profundidad del fondo marino", marcas: ["0 m", "10", "20", "30 m o más"], nota: "Cada franja es una pasada del láser ICESat-2; entre franjas no hubo medición. No es una carta de navegación.", fuente: "NASA ICESat-2 (ATL24)" } }).addTo(map);
    map.fitBounds([[fondo.caja[1], fondo.caja[0]], [fondo.caja[3], fondo.caja[2]]], { animate: !reducido });
    avisar(`Profundidad del fondo marino medida por el láser del satélite ICESat-2 (NASA): ${fondo.puntos.length.toLocaleString("es")} puntos de ${fondo.pasadas_con_fondo} pasadas. Azul claro: menos de 5 m. Azul oscuro: más de 30 m. Solo el arrecife: mar a menos de 3 km de la costa, donde los datos son confiables. Ayuda científica, no carta de navegación: el láser solo ve el fondo en agua clara y deja huecos entre pasadas.`);
  };
  if (!document.querySelector("#sources [data-fondo]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-fondo><td>Profundidad del mar (herramienta)</td><td><a href="https://nsidc.org/data/atl24">ICESat-2 ATL24</a> (NASA), recortado con NASA Harmony</td><td>Medido</td><td>Archivo del sitio</td><td>Datos abiertos de la NASA</td><td>Solo agua clara, hasta unos 40 m; huecos entre pasadas. No es carta de navegación.</td></tr>`);

  // ================= Pérdida de bosque (OPERA DIST-ALERT) =================
  // data/bosque_mosquitia.json lo genera exportar_bosque.py: [lat, lon, ha fuerte, ha parcial, última detección].
  // Misma regla de color que los sismos: rojo = reciente, ámbar = intermedio, gris = viejo.
  const diasDesde = (f) => (Date.now() - Date.parse(f)) / 864e5;
  const colorBosque = (f) => (diasDesde(f) <= 30 ? "#FF4D4D" : diasDesde(f) <= 90 ? "#F5A623" : "#9AA8C0");
  const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  const nombreMes = (m) => `${MES[+m.slice(5, 7) - 1]} ${m.slice(2, 4)}`;
  const fechaLarga = (f) => new Date(`${f}T12:00:00`).toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric" });
  const mesLargo = (m) => new Date(`${m}-15T12:00:00`).toLocaleDateString("es", { month: "long", year: "numeric" });
  const TEMPORADA_QUEMAS = [2, 3, 4, 5]; // febrero a mayo, la estación seca
  let bosque = null, capaBosque = null, revelar = null;
  function grafMeses(serie) {
    const W = 520, H = 120, B = 18, max = Math.max(...serie.map((x) => x[1])) || 1, ancho = (W - 4) / serie.length;
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" role="img" aria-label="Hectáreas con pérdida detectada por mes: ${serie.map(([m, h]) => `${nombreMes(m)} ${num(h)}`).join(", ")}">
      ${serie.map(([m, h], i) => { const alto = Math.max(1, ((H - B - 14) * h) / max); return `<rect x="${(2 + i * ancho + 2).toFixed(1)}" y="${(H - B - alto).toFixed(1)}" width="${(ancho - 4).toFixed(1)}" height="${alto.toFixed(1)}" fill="#F5A623"><title>${nombreMes(m)}: ${num(h)} ha</title></rect>
        <text x="${(2 + i * ancho + ancho / 2).toFixed(1)}" y="${H - 4}" font-size="11" text-anchor="middle" fill="#9AA8C0">${MES[+m.slice(5, 7) - 1]}</text>`; }).join("")}
      <text x="2" y="11" font-size="11" fill="#9AA8C0">${num(max)} ha</text></svg>`;
  }
  $("t-bosque").onclick = async () => {
    const on = $("t-bosque").getAttribute("aria-pressed") !== "true";
    $("t-bosque").setAttribute("aria-pressed", String(on));
    panelBosque.classList.toggle("on", on);
    clearTimeout(revelar);
    if (!on) { capaBosque?.remove(); capaBosque = null; panelBosque.innerHTML = ""; avisar(""); return; }
    bosque = bosque || (await cargar("data/bosque_mosquitia.json"));
    if (!bosque?.puntos?.length) { sinDatos("Todavía no hay datos de pérdida de bosque en el sitio (falta correr exportar_bosque.py)."); $("t-bosque").setAttribute("aria-pressed", "false"); panelBosque.classList.remove("on"); return; }
    const lienzo = L.canvas({ padding: 0.2 });
    const punto = ([la, lo, f, p, u]) => L.glifo([la, lo], { forma: "hoja", renderer: lienzo, radius: Math.min(6, 1.2 + Math.sqrt(f + p) * 0.45), color: NOCHE, weight: 0.5, opacity: 0.5, fillColor: colorBosque(u), fillOpacity: 0.8 })
      .bindTooltip(`${num(f + p, 1)} ha con pérdida: ${num(f, 1)} ha fuerte (más de la mitad de la vegetación) y ${num(p, 1)} ha parcial. Última detección: ${u}`);
    const vistosBosque = [];
    capaBosque = L.superficie([], { modo: "densidad", radioM: 1200, radioMin: 12, aporte: 0.25,
      paleta: ["#3a0d05", "#a3240e", "#f2602b", "#ffb347", "#fff2c4"],
      texto: (v, q) => punto(q[3]).getTooltip().getContent(),   // el mismo texto de siempre (ya traducido)
      leyenda: { titulo: "Pérdida de vegetación confirmada", marcas: ["poca", "", "mucha"], nota: "Más brillante: más hectáreas con pérdida en la zona.", fuente: "NASA OPERA DIST-ALERT" } }).addTo(map);
    map.fitBounds([[bosque.caja[1], bosque.caja[0]], [bosque.caja[3], bosque.caja[2]]], { animate: !reducido });
    // Los puntos aparecen mes a mes, en el orden en que el satélite los detectó.
    const porMes = Object.values(bosque.puntos.reduce((g, x) => ((g[x[4].slice(0, 7)] ||= []).push(x), g), {}));
    const paso = animar() ? Math.round(900 / porMes.length) : 0;
    const siguiente = (i) => {
      if (!capaBosque || i >= porMes.length) return;
      vistosBosque.push(...porMes[i].map((x) => [x[0], x[1], x[2] + x[3], x])); capaBosque.setPuntos(vistosBosque.slice());
      if (paso) revelar = setTimeout(() => siguiente(i + 1), paso); else siguiente(i + 1);
    };
    siguiente(0);
    const T = bosque.total, A = Object.entries(bosque.areas).sort((a, b) => (b[1].ha_fuerte + b[1].ha_parcial) - (a[1].ha_fuerte + a[1].ha_parcial));
    const pico = bosque.meses.reduce((a, b) => (b[1] > a[1] ? b : a));
    panelBosque.innerHTML = `${grafMeses(bosque.meses)}
      <table aria-label="Pérdida de vegetación por área protegida"><thead><tr><th scope="col">Área protegida</th><th scope="col">Fuerte (ha)</th><th scope="col">Parcial (ha)</th><th scope="col">Último mes (ha)</th></tr></thead>
      <tbody>${A.map(([n, v]) => `<tr><td>${esc(n)}</td><td class="n">${num(v.ha_fuerte)}</td><td class="n">${num(v.ha_parcial)}</td><td class="n">${num(v.ha_30d)}</td></tr>`).join("")}</tbody></table>`;
    const enQuemas = TEMPORADA_QUEMAS.includes(+pico[0].slice(5, 7));
    avisar(`Del ${fechaLarga(bosque.desde)} al ${fechaLarga(bosque.hasta)}, el satélite confirmó pérdida de vegetación en ${num(T.ha_fuerte + T.ha_parcial)} ha de La Mosquitia: ${num(T.ha_fuerte)} ha de pérdida fuerte (más de la mitad de la vegetación, típico de un desmonte) y ${num(T.ha_parcial)} ha parcial (típico de quemas o degradación). ${num(T.ha_30d)} ha se detectaron en el último mes. El mes con más pérdida fue ${mesLargo(pico[0])}${enQuemas ? ", en plena temporada de quemas" : ""}. Rojo: detectado en el último mes. Ámbar: en los últimos 3 meses. Gris: antes. Pérdida de vegetación no siempre es deforestación (también quemas de sabana, huracanes o ríos): es una alerta para revisar en el terreno, no un dato oficial. La autoridad forestal es el ICF.`);
  };
  if (!document.querySelector("#sources [data-bosque]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-bosque><td>Pérdida de bosque (herramienta)</td><td><a href="https://www.jpl.nasa.gov/go/opera">OPERA DIST-ALERT-HLS</a> (NASA JPL, LP DAAC); áreas protegidas de WDPA (solo para el cálculo)</td><td>Medido</td><td>Archivo del sitio, semanal</td><td>Datos abiertos de la NASA</td><td>Landsat y Sentinel-2 a 30 m: las nubes retrasan la detección. Solo pérdida confirmada. No distingue la causa. No es un dato oficial del ICF.</td></tr>`);

  // ================= Islas de calor (ECOSTRESS) =================
  // data/calor.json y data/calor_<ciudad>.png los genera exportar_calor.py.
  let calor = null, capaCalor = null, ciudadCalor = "tegucigalpa";
  function dibujarCalor() {
    capaCalor?.remove();
    const C = calor.ciudades[ciudadCalor];
    panelCalor.querySelectorAll(".ciudades button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.c === ciudadCalor)));
    const img = L.imageOverlay(`data/calor_${ciudadCalor}.png`, C.limites, { pane: "imagenes", opacity: 0.85, attribution: "Calor: ECOSTRESS (NASA JPL)" });
    const marca = (p) => L.marker([p.lat, p.lon], { icon: fichaLugar(p.tipo, `+${num(p.anom, 1)} °C`, p.anom >= 4 ? "#FF6B5E" : p.anom >= 2 ? "#F2903A" : "#F2C45A"), title: p.n, riseOnHover: true, prioridad: p.anom })
      .bindTooltip(`${esc(p.n)}: ${num(p.anom, 1)} °C más que su entorno`)
      .bindPopup(`<b>${esc(p.n)}</b><br>${p.tipo === "salud" ? "Centro de salud" : "Escuela"} (OpenStreetMap)<br>Su superficie está <b>${num(p.anom, 1)} °C</b> más caliente que la mediana de la zona en las tardes despejadas.<br><small style="color:#A9B4C4">Temperatura del suelo y los techos, no del aire. Árboles y techos claros ayudan.</small>`);
    const salud = C.lugares.filter((p) => p.tipo === "salud").map(marca), escuelas = C.lugares.filter((p) => p.tipo === "escuela").map(marca);
    capaCalor = L.layerGroup([img, ...salud, ...escuelas]).addTo(map); ordenarFichas(map, [...salud, ...escuelas]);
    entrar("lugares", [img]); entrar("health", salud); entrar("schools", escuelas);
    map.fitBounds(C.limites, { animate: !reducido });
    const ns = C.lugares.filter((p) => p.tipo === "escuela").length, nh = salud.length;
    avisar(`${C.nombre}: en las tardes despejadas (${C.pasadas} pasadas del sensor ECOSTRESS entre ${C.periodo[0].slice(0, 4)} y ${C.periodo[1].slice(0, 4)}, de 12:00 a 16:00), la superficie típica está a ${num(C.temp_tipica_c)} °C y las zonas más calientes a ${num(C.temp_caliente_c)} °C. ${num(C.km2_calientes, 1)} km² (${num(C.pct_calientes, 1)} % del recuadro) están ${calor.umbral_caliente_c} °C o más por encima de la mediana del recuadro (ciudad, cerros y campo, comparados a igual altura). Ahí hay ${ns} escuelas y ${nh} centros de salud de OpenStreetMap, de ${C.lugares_revisados} revisados (OSM está incompleto)${C.lugares.length ? `; los más calientes: ${C.lugares.slice(0, 3).map((p) => `${p.n} (+${num(p.anom, 1)} °C)`).join(", ")}` : ""}. Fuera de la ciudad, el suelo desnudo y los potreros secos también se calientan. Es la temperatura del suelo y los techos, no del aire: sirve para saber dónde plantar árboles o poner techos claros, no para dar una alerta de calor.`);
  }
  $("t-calor").onclick = async () => {
    const on = $("t-calor").getAttribute("aria-pressed") !== "true";
    $("t-calor").setAttribute("aria-pressed", String(on));
    panelCalor.classList.toggle("on", on);
    if (!on) { capaCalor?.remove(); capaCalor = null; panelCalor.innerHTML = ""; avisar(""); return; }
    calor = calor || (await cargar("data/calor.json"));
    if (!calor?.ciudades) { sinDatos("Todavía no hay datos de calor en el sitio (falta correr exportar_calor.py)."); $("t-calor").setAttribute("aria-pressed", "false"); panelCalor.classList.remove("on"); return; }
    panelCalor.innerHTML = `<div class="ciudades" role="group" aria-label="Ciudad">${Object.entries(calor.ciudades).map(([k, C]) => `<button type="button" data-c="${k}" aria-pressed="false">${esc(C.nombre)}</button>`).join("")}</div>
      <ul aria-label="Leyenda">${calor.clases.map(([d, c], i) => `<li style="--c:${c}">${i === calor.clases.length - 1 ? `+${d} °C o más` : `+${d} a +${calor.clases[i + 1][0]} °C`}</li>`).join("")}<li style="--c:${calor.fresco[1]}">${String(calor.fresco[0]).replace("-", "−")} °C o menos (más fresco)</li></ul>`;
    panelCalor.querySelectorAll(".ciudades button").forEach((b) => b.addEventListener("click", () => { ciudadCalor = b.dataset.c; dibujarCalor(); }));
    dibujarCalor();
  };
  if (!document.querySelector("#sources [data-calor]")) $("sources")?.insertAdjacentHTML("beforeend",
    `<tr data-calor><td>Islas de calor (herramienta)</td><td><a href="https://ecostress.jpl.nasa.gov/">ECOSTRESS</a> (NASA JPL, LP DAAC), desde 2018</td><td>Medido</td><td>Archivo del sitio</td><td>Datos abiertos de la NASA</td><td>Temperatura de la superficie a 70 m, no del aire. Solo tardes despejadas; diferencia frente a la mediana del recuadro.</td></tr>`);

  // ================= Preguntas al mapa =================
  // Preguntas que cruzan capas, calculadas en el navegador con los archivos del sitio (sin servidor).
  // Cada respuesta: tabla, puntos en el mapa cuando hay ubicación y descarga en CSV.
  let capaPreguntas = null, respuesta = null;
  const PREGUNTAS = [
    { t: "¿Qué escuelas y centros de salud del Valle de Sula tienen agua cerca seguido?", cols: ["Lugar", "Tipo", "% de pasadas con agua a <100 m"],
      calc: async () => (await cargar("data/inundacion_sula.json"))?.lugares.map((p) => ({ fila: [p.n, p.tipo === "salud" ? "Salud" : "Escuela", p.frec], lat: p.lat, lon: p.lon })),
      nota: "OPERA DSWx-S1 desde agosto de 2024. OpenStreetMap está incompleto: faltan muchas escuelas." },
    { t: "¿Qué escuelas y centros de salud están en las zonas más calientes de cada ciudad?", cols: ["Lugar", "Ciudad", "Tipo", "°C sobre su entorno"],
      calc: async () => Object.values((await cargar("data/calor.json"))?.ciudades || {}).flatMap((C) => C.lugares.map((p) => ({ fila: [p.n, C.nombre, p.tipo === "salud" ? "Salud" : "Escuela", p.anom], lat: p.lat, lon: p.lon }))).sort((a, b) => b.fila[3] - a.fila[3]),
      nota: "Temperatura de la superficie en tardes despejadas (ECOSTRESS), no del aire. San Salvador entero es isla de calor frente a su anillo verde." },
    { t: "¿Dónde coinciden más estrés de la vegetación y más gente en el Corredor Seco?", cols: ["Municipio", "País", "Diferencia de ESI", "Población 2025"],
      calc: async () => {
        const [s_, m] = await Promise.all([cargar("data/corredor_seco.json"), cargar("data/municipios.json")]);
        return Object.entries(s_?.municipios || {}).filter(([, x]) => x.anom < -0.15 && x.cobertura >= 0.5)
          .map(([id, x]) => ({ fila: [x.n, x.p, x.anom, m?.municipios?.[id]?.pob ?? null], lat: x.lat, lon: x.lon })).sort((a, b) => (b.fila[3] || 0) - (a.fila[3] || 0));
      },
      nota: "ESI de los últimos 60 días frente a 2019–2025 (más negativo = más estrés). Población: WorldPop 2025, estimación por modelo." },
    { t: "¿Qué municipios tienen más techos en zonas que se inundan, y cuántas escuelas tienen?", cols: ["Municipio", "Techos (seguido)", "Techos (a veces)", "Escuelas en OSM"],
      calc: async () => {
        const [c, m] = await Promise.all([cargar("data/casas_inundables.json"), cargar("data/municipios.json")]);
        const C = await centrosMunicipios(), porNombre = Object.fromEntries(Object.entries(C).filter(([, v]) => v.p === "HN").map(([id, v]) => [v.n, id]));
        return (c?.municipios || []).filter((x) => x.seguido + x.a_veces > 0).map((x) => {
          const id = porNombre[x.n];
          return { fila: [x.n, x.seguido, x.a_veces, id ? m?.municipios?.[id]?.esc ?? null : null], lat: id && C[id].c[0], lon: id && C[id].c[1] };
        });
      },
      nota: "Techos detectados por satélite (Google Open Buildings), no viviendas. Es un mínimo: el radar casi no ve agua entre casas." },
  ];
  async function responder(i) {
    const P = PREGUNTAS[i];
    capaPreguntas?.remove();
    panelPreguntas.querySelectorAll("[data-q]").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.q === i)));
    const filas = (await P.calc()) || [];
    respuesta = { P, filas };
    const fmt = (v) => (typeof v === "number" ? num(v, Number.isInteger(v) ? 0 : 2) : v == null ? "sin dato" : esc(v));
    $("t-preg-res").innerHTML = filas.length ? `<table aria-label="${esc(P.t)}"><thead><tr>${P.cols.map((c) => `<th scope="col">${c}</th>`).join("")}</tr></thead>
      <tbody>${filas.slice(0, 15).map((f) => `<tr>${f.fila.map((v, j) => `<td${j && typeof v === "number" ? ' class="n"' : ""}>${fmt(v)}</td>`).join("")}</tr>`).join("")}</tbody></table>
      <p style="margin:6px 0 0;color:var(--sobre-noche-tenue)">${filas.length > 15 ? `Se muestran 15 de ${filas.length}. ` : ""}${P.nota}</p>
      <div class="ciudades"><button type="button" id="t-preg-csv">Descargar la respuesta (CSV)</button></div>` : `<p>Sin resultados con los datos actuales.</p>`;
    const conLugar = filas.filter((f) => f.lat && f.lon);
    capaPreguntas = L.layerGroup(conLugar.map((f) => L.glifo([f.lat, f.lon], { forma: "dato", radius: 7, color: NOCHE, weight: 1, opacity: 0.6, fillColor: "#F2B045", fillOpacity: 0.9 }).bindTooltip(esc(String(f.fila[0]))))).addTo(map);
    if (conLugar.length) map.fitBounds(L.latLngBounds(conLugar.map((f) => [f.lat, f.lon])).pad(0.2), { animate: !reducido, maxZoom: 12 });
    avisar(`${filas.length} resultado(s). ${P.nota}`);
    $("t-preg-csv")?.addEventListener("click", () => {
      const q = (v) => (v == null ? "" : typeof v === "number" ? v : `"${String(v).replace(/"/g, '""')}"`);
      const csv = [`# ${P.t} (Centroamérica desde el espacio, ${hoy()}). ${P.nota}`, [...P.cols, "lat", "lon"].map(q).join(","),
        ...filas.map((f) => [...f.fila, f.lat ?? "", f.lon ?? ""].map(q).join(","))].join("\n");
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })), download: `pregunta-${i + 1}-${hoy()}.csv` });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  }
  $("t-preguntas").onclick = () => {
    const on = $("t-preguntas").getAttribute("aria-pressed") !== "true";
    $("t-preguntas").setAttribute("aria-pressed", String(on));
    panelPreguntas.classList.toggle("on", on);
    if (!on) { capaPreguntas?.remove(); capaPreguntas = null; panelPreguntas.innerHTML = ""; avisar(""); return; }
    panelPreguntas.innerHTML = `<div class="ciudades" role="group" aria-label="Preguntas" style="flex-direction:column;align-items:flex-start">${PREGUNTAS.map((P, i) => `<button type="button" data-q="${i}" aria-pressed="false">${P.t}</button>`).join("")}</div><div id="t-preg-res" aria-live="polite"></div>`;
    panelPreguntas.querySelectorAll("[data-q]").forEach((b) => b.addEventListener("click", () => responder(+b.dataset.q)));
  };

  // ================= Recorrido guiado (modo historia) =================
  // Dos recorridos: «Lo que ve el satélite» enciende herramientas (b); «En vivo ahora» enciende capas
  // del mapa (capas) y vuela a su encuadre (vista). Con «Avanzar solo», cada escena dura ESCENA_S y al
  // final vuelve a empezar: sirve para proyectarlo sin tocar nada.
  const ESCENA_S = 16, ESPERA_DATOS_MS = 1500, ESPERA_FUEGO_MS = 2500;
  const SATELITE = [
    { b: "t-noche", t: "La noche desde el espacio", x: "Desde 2014, Honduras y El Salvador encendieron miles de kilómetros cuadrados de luz. Pulsa «Reproducir los años» y mira crecer las ciudades." },
    { b: "t-bosque", t: "El bosque que se pierde", x: "En La Mosquitia, el satélite confirma cada semana dónde desaparece la vegetación, también dentro de la Biosfera del Río Plátano." },
    { b: "t-altura", t: "El bosque que queda", x: "Un láser en la Estación Espacial midió la altura de los árboles. En Celaque, dentro del parque hay cuatro veces más bosque alto que afuera.", luego: () => panelAltura.querySelector('[data-z="celaque"]')?.click() },
    { b: "t-casas", t: "El agua que vuelve", x: "El radar ve a través de las nubes. Cruzado con los techos detectados por IA, muestra cuántos edificios del Valle de Sula quedan donde el agua vuelve seguido." },
    { b: "t-seco", t: "La sequía del Corredor Seco", x: "En 2026 cayó cerca de la mitad de la lluvia normal en el Corredor Seco, según Cenaos. El sensor ECOSTRESS ve las plantas cerrando sus poros por falta de agua." },
    { b: "t-calor", t: "Las ciudades que hierven", x: "A mediodía, el asfalto y los techos de San Salvador se calientan muchos grados más que su anillo verde. Los árboles son la mejor defensa.", luego: () => panelCalor.querySelector('[data-c="san_salvador"]')?.click() },
    { b: "t-fonseca", t: "El color del golfo", x: "Con las lluvias, los ríos llenan de sedimento el Golfo de Fonseca: el agua café ocupa más del doble que en la época seca." },
    { b: "t-fondo", t: "El arrecife medido con láser", x: "Alrededor de Roatán, Utila y Guanaja, el láser ICESat-2 midió la profundidad del arrecife punto por punto." },
    { b: "t-fallas", t: "La tierra que se mueve", x: "Fallas activas, volcanes y, si enciendes los sismos, un siglo de terremotos: todo en un solo mapa. Esto no es un sistema de alerta; para eso están COPECO y Protección Civil." },
    { b: "t-expuestos", t: "Del satélite a la decisión", x: "Cruzando el pronóstico de lluvia de los próximos días con dónde vive la gente, se ve en segundos cuántas personas hay bajo lluvia fuerte en cada departamento. Mueve el umbral: qué cuenta como «fuerte» lo decide COPECO, no el mapa." },
  ];
  const EN_VIVO = [
    { b: "t-resumen", t: "Los riesgos de hoy, de un vistazo", x: "Focos de calor, lluvia, viento, oleaje, sismos y ciclones, cada uno con su fuente y su hora. Lo que pasa de un nivel de referencia sale en color; los umbrales de alerta los fija COPECO." },
    { capas: ["clouds"], vista: [14.8, -86.8, 6], t: "Las nubes de las últimas horas", x: "Imágenes del satélite GOES-Este cada 20 minutos, en bucle: se ve cómo se mueven y crecen las tormentas. NASA las publica con cerca de 1 hora de retraso." },
    { capas: ["rainsat"], vista: [14.8, -86.8, 6], t: "La lluvia que ya cayó", x: "Lluvia medida por los satélites de la misión GPM de la NASA cada 30 minutos, en bucle. Llega con unas 6 horas de retraso: muestra lo que llovió, no lo que viene." },
    { b: "t-apagon", t: "Cuando se va la luz", x: "Ejemplo con la tormenta Eta (2020): el satélite midió cuánta luz perdió cada municipio de noche. Rojo, varias noches por debajo de lo normal. Tras un desastre nuevo, el reporte se genera en unos días." },
    { capas: ["fires"], vista: [14.6, -86.6, 7], t: "El fuego de las últimas 48 horas", x: "Cada llama es un foco de calor detectado por los satélites VIIRS de la NASA. Ahora se repasa cómo apareció hora por hora.", luego: () => document.querySelector(".repaso-ctl button")?.click(), espera: ESPERA_FUEGO_MS },
    { capas: ["rivers"], vista: [15.0, -87.4, 7], t: "Los ríos que bajan al mar", x: "El agua corre río abajo por los cauces principales. Corre más rápido donde el pronóstico de GloFAS da más caudal que su promedio." },
    { capas: ["meteo"], vista: [14.3, -87.6, 7], t: "La lluvia de hoy", x: "Cae lluvia sobre cada municipio con 5 mm o más pronosticados para hoy; más densa donde llueve más. Es pronóstico de modelo, no medición." },
    { capas: ["wind"], vista: [14.6, -87.2, 7], t: "El viento ahora", x: "Cada estela sigue la dirección y la fuerza del viento a 10 m de altura, copiado cada 3 horas de Open-Meteo." },
    { capas: ["waves"], vista: [14.4, -87.2, 7], t: "Las olas que llegan a la costa", x: "Frentes de ola que avanzan hacia el Golfo de Fonseca y la costa del Caribe; más largos y claros donde las olas son más altas." },
    { capas: ["floods"], vista: [15.3, -86.5, 7], t: "El agua fuera de su cauce", x: "Agua donde normalmente no hay, detectada por los satélites MODIS de la NASA en los últimos 3 días. Las nubes de una tormenta la tapan: si no hay color, puede ser que no se vio." },
    { b: "t-laderas", t: "Laderas que hoy reciben mucha lluvia", x: "Cruzando la lluvia pronosticada para hoy con el mapa de amenaza de deslizamientos de la NASA, se ven los municipios donde conviene mirar las laderas. Prioriza; no predice." },
    { capas: ["quakes"], vista: [13.4, -88.6, 7], t: "La tierra que tiembla", x: "Sismos de magnitud 2,5 o más del último mes según el USGS. Los de la última semana laten: más grande la onda con más magnitud, más viva si fue en las últimas 24 horas." },
  ];
  let pasos = SATELITE, pasoR = -1, autoR = false, relojR = 0, encendidas = [];
  const apagar = (id) => { const b = $(id); if (b?.getAttribute("aria-pressed") === "true") b.click(); };
  const marcarCapa = (id, on) => {
    const chk = $("chk-" + id);
    if (chk && chk.checked !== on) { chk.checked = on; chk.dispatchEvent(new Event("change", { bubbles: true })); } // sube al menú: actualiza el enlace
  };
  function salirPaso() {
    clearTimeout(relojR);
    if (pasoR < 0) return;
    const P = pasos[pasoR];
    if (P.b) apagar(P.b);
    encendidas.forEach((id) => marcarCapa(id, false)); // solo las que encendió el recorrido
    encendidas = [];
  }
  function pintarPaso(i) {
    const ultimo = i === pasos.length - 1;
    panelRecorrido.innerHTML = `<p style="margin:6px 0 2px;color:var(--sobre-noche-tenue)">Escena ${i + 1} de ${pasos.length}</p>
      <h3 style="margin:0;font-size:1.125rem" tabindex="-1" id="t-rec-tit">${pasos[i].t}</h3><p style="margin:4px 0 0;max-width:62ch">${pasos[i].x}</p>
      <div class="ciudades"><button type="button" id="t-rec-ant" ${i === 0 ? "disabled" : ""}>Anterior</button><button type="button" id="t-rec-sig">${ultimo && !autoR ? "Terminar el recorrido" : `Siguiente: ${pasos[(i + 1) % pasos.length].t}`}</button>
      <button type="button" id="t-rec-auto" aria-pressed="${autoR}">${autoR ? "Pausar" : "Avanzar solo"}</button></div>
      ${autoR && !reducido ? '<div class="rec-barra" aria-hidden="true"><i></i></div>' : ""}`;
    $("t-rec-ant").onclick = () => irPaso(i - 1, true);
    $("t-rec-sig").onclick = () => (ultimo && !autoR ? terminarRecorrido() : irPaso((i + 1) % pasos.length, true));
    $("t-rec-auto").onclick = () => { autoR = !autoR; irPaso(i, true, true); };
    const barra = panelRecorrido.querySelector(".rec-barra i");
    if (barra) requestAnimationFrame(() => { barra.style.transition = `width ${ESCENA_S}s linear`; barra.style.width = "100%"; });
  }
  // manual: lo pidió quien mira (lleva el foco al título). quieto: solo se redibuja el panel.
  async function irPaso(i, manual = false, quieto = false) {
    if (!quieto) {
      salirPaso();
      pasoR = i;
      const P = pasos[i];
      if (P.vista) map.flyTo(P.vista.slice(0, 2), P.vista[2], reducido ? { animate: false } : { duration: 1.6 });
      for (const id of P.capas || []) if (!$("chk-" + id)?.checked) { marcarCapa(id, true); encendidas.push(id); }
      if (P.b && $(P.b).getAttribute("aria-pressed") !== "true") $(P.b).click(); // si ya estaba encendida, se queda así
      if (P.luego) setTimeout(() => pasoR === i && P.luego(), P.espera || ESPERA_DATOS_MS); // espera a que carguen los datos
    }
    clearTimeout(relojR);
    pintarPaso(i);
    if (autoR) relojR = setTimeout(() => irPaso((i + 1) % pasos.length), ESCENA_S * 1000);
    if (manual) $(quieto ? "t-rec-auto" : "t-rec-tit").focus({ preventScroll: true });
  }
  function elegirRecorrido() {
    panelRecorrido.innerHTML = `<h3 style="margin:6px 0 2px;font-size:1.125rem" tabindex="-1" id="t-rec-tit">Elige un recorrido</h3>
      <div class="ciudades" style="flex-direction:column;align-items:flex-start">
      <button type="button" id="t-rec-vivo">En vivo ahora: ${EN_VIVO.length} escenas que avanzan solas</button>
      <button type="button" id="t-rec-sat">Lo que ve el satélite: ${SATELITE.length} pasos</button></div>`;
    $("t-rec-vivo").onclick = () => { pasos = EN_VIVO; autoR = true; irPaso(0, true); };
    $("t-rec-sat").onclick = () => { pasos = SATELITE; autoR = false; irPaso(0, true); };
    $("t-rec-tit").focus({ preventScroll: true });
  }
  function terminarRecorrido() {
    salirPaso();
    pasoR = -1; autoR = false; panelRecorrido.classList.remove("on"); panelRecorrido.innerHTML = "";
    $("t-recorrido").setAttribute("aria-pressed", "false"); $("t-recorrido").focus();
  }
  $("t-recorrido").onclick = () => {
    if ($("t-recorrido").getAttribute("aria-pressed") === "true") return terminarRecorrido();
    $("t-recorrido").setAttribute("aria-pressed", "true");
    panelRecorrido.classList.add("on");
    elegirRecorrido();
  };
  panelRecorrido.addEventListener("keydown", (e) => { if (e.key === "Escape") terminarRecorrido(); });

  // ================= Descargar capas visibles =================
  const texto = (html) => { const t = document.createElement("div"); t.innerHTML = html || ""; return t.textContent.trim(); };
  $("t-bajar").onclick = () => {
    const features = [], fuentes = [], solo_imagen = [];
    for (const id of capasActivas()) {
      const R = REG[id], lyr = R.layer;
      if (!lyr) continue;
      if (typeof lyr.toGeoJSON !== "function" || lyr instanceof L.TileLayer) { solo_imagen.push(R.name); continue; }
      const fc = lyr.toGeoJSON();
      (fc.features || [fc]).forEach((f) => features.push({ ...f, properties: { capa: R.name, ...(f.properties || {}) } }));
      fuentes.push({ capa: R.name, fuente: texto(R.src), licencia: R.lic || "" });
    }
    if (!features.length) {
      avisar(solo_imagen.length ? `Las capas activas (${solo_imagen.join(", ")}) son imágenes: se descargan desde su fuente original, citada en la tabla de fuentes.` : "No hay capas con puntos activas. Marca, por ejemplo, Sismos o Caudal de ríos.");
      return;
    }
    const blob = new Blob([JSON.stringify({ type: "FeatureCollection", generado: new Date().toISOString(), fuentes,
      aviso: "Datos de terceros: respeta la licencia de cada fuente. No es información oficial.", features }, null, 1)], { type: "application/geo+json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `centroamerica-capas-${hoy()}.geojson` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    avisar(`Descargados ${features.length} elementos de ${fuentes.length} capa(s).${solo_imagen.length ? ` Las capas de imagen (${solo_imagen.join(", ")}) no se incluyen.` : ""}`);
  };

  // ================= Instalar como app =================
  // Android y Chrome avisan con «beforeinstallprompt»; iPhone no tiene ese aviso y se explica el paso a mano.
  // Si ya se abrió como app, el botón no aparece.
  let avisoInstalar = null;
  const comoApp = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const enIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  $("t-instalar").hidden = comoApp || !enIOS;
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); avisoInstalar = e; $("t-instalar").hidden = false; });
  addEventListener("appinstalled", () => { $("t-instalar").hidden = true; avisar("Listo: el sitio quedó instalado como app."); });
  $("t-instalar").onclick = async () => {
    if (avisoInstalar) { avisoInstalar.prompt(); const r = await avisoInstalar.userChoice; avisoInstalar = null; if (r.outcome !== "accepted") avisar("No se instaló. Puedes volver a pulsar el botón cuando quieras."); return; }
    avisar("En iPhone: toca el botón Compartir de Safari (el cuadro con la flecha hacia arriba) y elige «Agregar a inicio».");
  };

  // ================= Sin internet (sw.js) =================
  // El service worker guarda páginas y datos principales; este botón baja además las capas pesadas.
  // El mapa base de Esri no se guarda (sus condiciones no lo permiten): sin conexión se ven los datos sin fondo.
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => { $("t-offline").hidden = true; });
    navigator.serviceWorker.addEventListener("message", (e) => {
      if (e.data?.guardadas == null) return;
      avisar(`Listo: ${e.data.guardadas} de ${e.data.total} capas guardadas en este dispositivo. Sin señal, abre esta misma dirección: verás las capas guardadas, sin el mapa de fondo.`);
    });
    $("t-offline").onclick = async () => {
      avisar("Guardando las capas en este dispositivo (unos 2 MB)…");
      const reg = await navigator.serviceWorker.ready;
      reg.active?.postMessage("guardar-capas");
    };
  } else $("t-offline").hidden = true;
  const avisoRed = () => { if (!navigator.onLine) avisar("Sin conexión: se muestran las capas guardadas en este dispositivo. El mapa de fondo y los datos en vivo vuelven cuando haya señal."); };
  addEventListener("offline", avisoRed);
  avisoRed();

  // ================= Imprimir =================
  const pie = document.createElement("p");
  pie.className = "print-only";
  visor.after(pie); // debajo del mapa impreso
  // ================= Modo proyector con QR =================
  // Pantalla completa sin la barra del sitio y un código QR con el enlace de esta vista (centro, zoom y capas),
  // para que el público la abra en su celular. El QR se rehace cuando cambia la vista.
  const QR_JS = "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js";
  const QR_SRI = "sha384-mZT2gIty7ZDdOGkxfP6joZcYdMW1Jvj9dRlfpTmaJAKKXTqzygtB22k7FLe+KZC1";
  const QR_CELDA = 3, QR_ESPERA_MS = 400;
  let qrCarga = null, ctlQR = null, relojQR = 0;
  const cargarQR = () => qrCarga ??= new Promise((ok, mal) => {
    const sc = Object.assign(document.createElement("script"), { src: QR_JS, integrity: QR_SRI, crossOrigin: "anonymous" });
    sc.onload = ok; sc.onerror = () => { qrCarga = null; mal(new Error("no cargó el generador de QR")); };
    document.head.appendChild(sc);
  });
  function pintarQR() {
    const caja = ctlQR?.getContainer()?.querySelector(".qr-svg"); if (!caja || typeof qrcode === "undefined") return;
    const q = qrcode(0, "M"); q.addData(location.href); q.make();
    caja.innerHTML = q.createSvgTag({ cellSize: QR_CELDA, margin: 2, scalable: true, alt: "Código QR con el enlace de esta vista del mapa" });
  }
  const rehacerQR = () => { clearTimeout(relojQR); relojQR = setTimeout(pintarQR, QR_ESPERA_MS); };
  function salirProyector() {
    document.body.classList.remove("proyector");
    ctlQR?.remove(); ctlQR = null;
    map.off("moveend", rehacerQR); $("menu").removeEventListener("change", rehacerQR);
    $("t-proyector").setAttribute("aria-pressed", "false");
    setTimeout(() => map.invalidateSize(), 0);
  }
  $("t-proyector").onclick = async () => {
    if ($("t-proyector").getAttribute("aria-pressed") === "true") { if (document.fullscreenElement) document.exitFullscreen(); salirProyector(); return; }
    $("t-proyector").setAttribute("aria-pressed", "true");
    document.body.classList.add("proyector");
    try { await document.documentElement.requestFullscreen?.(); } catch { /* sin pantalla completa: igual se oculta la barra */ }
    setTimeout(() => map.invalidateSize(), 0);
    ctlQR = L.control({ position: "topright" });
    ctlQR.onAdd = () => { const d = L.DomUtil.create("div", "qr-vista"); L.DomEvent.disableClickPropagation(d);
      d.innerHTML = `<div class="qr-svg" role="img" aria-label="Código QR con el enlace de esta vista"></div>Abre esta vista<br>en tu celular`; return d; };
    ctlQR.addTo(map);
    try { await cargarQR(); pintarQR(); } catch (e) { ctlQR.getContainer().querySelector(".qr-svg").textContent = "No se pudo crear el QR."; }
    map.on("moveend", rehacerQR); $("menu").addEventListener("change", rehacerQR);
    avisar("Modo proyector: pulsa Esc o el mismo botón para salir. El QR lleva al centro, el zoom y las capas de la pantalla.");
  };
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && $("t-proyector").getAttribute("aria-pressed") === "true") salirProyector(); });

  $("t-imprimir").onclick = () => {
    pie.textContent = `Impreso el ${new Date().toLocaleString("es")} desde ${location.href}. Capas: ${capasActivas().map((id) => REG[id].name).join(", ") || "ninguna"}. No es un sistema oficial de alerta: siga a COPECO o a Protección Civil.`;
    map.invalidateSize();
    setTimeout(() => window.print(), reducido ? 0 : 300);
  };
})();
