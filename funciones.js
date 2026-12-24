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

// Espiral de tormenta (capa de tormentas activas): gira despacio; quieta si se pide menos movimiento
(function () {
  const e = document.createElement("style");
  e.textContent = ".glifo-tormenta{background:none;border:0}.glifo-tormenta .giro{transform-origin:18px 18px;animation:giro-tormenta 6s linear infinite}@keyframes giro-tormenta{to{transform:rotate(-360deg)}}@media (prefers-reduced-motion:reduce){.glifo-tormenta .giro{animation:none}}";
  document.head.append(e);
})();

/* funciones.js — cuatro funciones nuevas para la plataforma:
   1) Tarjeta para WhatsApp: «Hoy en tu municipio» como imagen lista para compartir.
   2) Modo crisis automático: aviso con acciones cuando la lluvia, un sismo o una tormenta lo justifican.
   3) ¿Qué pasó aquí?: la historia de un punto (sismos fuertes desde 1900 y huracanes cercanos).
   4) Repetición: los sismos de las últimas 24 h o 7 días, en el orden en que ocurrieron.
   Independiente del resto del código: toma el mapa de Leaflet al crearse y lee los datos con adaptadores
   que toleran formatos distintos (si no reconoce un archivo, lo omite sin romper nada).
   Debe cargarse después de leaflet.js y antes del script que crea el mapa. */
(() => {
  "use strict";
  if (!window.L || window.__funcionesCDE) return;
  window.__funcionesCDE = true;
  L.Map.addInitHook(function () { if (!window.__mapaCDE) window.__mapaCDE = this; });

  const ES = !/^en/i.test(document.documentElement.lang || "es");
  const T = (es, en) => (ES ? es : en);
  const QUIETO = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NUM = (n, d = 0) => Number(n).toLocaleString(ES ? "es" : "en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
  const fetchJ = (u) => fetch(u, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
  const km = (a, b, c, d) => { const R = 6371, r = Math.PI / 180, x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
  const el = (tag, attrs = {}, hijos = []) => { const e = document.createElement(tag); for (const k in attrs) { if (k === "texto") e.textContent = attrs[k]; else if (k.startsWith("on")) e.addEventListener(k.slice(2), attrs[k]); else e.setAttribute(k, attrs[k]); } [].concat(hijos).forEach((h) => h && e.append(h)); return e; };
  const REGION = { s: 11.5, n: 17.5, o: -91.5, e: -82.0 };   // Honduras, El Salvador y alrededores
  const enRegion = (lat, lon) => lat >= REGION.s && lat <= REGION.n && lon >= REGION.o && lon <= REGION.e;
  const USGS = (rango) => `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_${rango}.geojson`;
  const hoy = () => new Date().toLocaleDateString(ES ? "es-HN" : "en-US", { weekday: "long", day: "numeric", month: "long" });

  /* ---------- datos, con caché y adaptadores ---------- */
  const cache = {};
  const una = (k, f) => (cache[k] ||= f().catch((e) => { delete cache[k]; throw e; }));
  const datos = {
    municipios: () => una("mun", async () => {
      const g = await fetchJ("data/municipios.geojson"), out = [];
      for (const f of g.features || []) {
        const geo = f.geometry; if (!geo) continue;
        const polys = geo.type === "MultiPolygon" ? geo.coordinates : [geo.coordinates];
        const ring = polys.map((p) => p[0]).sort((a, b) => b.length - a.length)[0] || [];
        const lon = ring.reduce((s, c) => s + c[0], 0) / (ring.length || 1), lat = ring.reduce((s, c) => s + c[1], 0) / (ring.length || 1);
        out.push({ id: String(f.id ?? f.properties?.id ?? ""), n: f.properties?.n || "", p: f.properties?.p || "", lat, lon });
      }
      return out;
    }),
    lluvia: () => una("lluvia", async () => { const d = await fetchJ("data/lluvia_municipios.json"); return { fechas: d.fechas || [], m: d.municipios || {} }; }),
    focos: () => una("focos", async () => {
      const d = await fetchJ("data/focos.json"), lista = Array.isArray(d) ? d : d.focos || d.features || [];
      const campos = d.campos || [], iT = campos.findIndex((c) => /hora|fecha|time|date/i.test(c));
      const hora = (v) => { if (v == null) return null; const t = typeof v === "number" ? (v < 1e11 ? v * 1000 : v) : Date.parse(/Z|[+-]\d\d:?\d\d$/.test(v) ? v : String(v).replace(" ", "T") + "Z"); return isFinite(t) ? t : null; };
      const iF = campos.findIndex((c) => /frp/i.test(c));
      return lista.map((x) => Array.isArray(x) ? { lat: +x[0], lon: +x[1], t: iT >= 0 ? hora(x[iT]) : null, frp: iF >= 0 ? +x[iF] : null } : x.geometry ? { lat: +x.geometry.coordinates[1], lon: +x.geometry.coordinates[0], t: hora(x.properties && (x.properties.time || x.properties.hora_utc)) } : { lat: +(x.lat ?? x.latitude), lon: +(x.lon ?? x.longitude), t: hora(x.hora_utc || x.time) }).filter((f) => isFinite(f.lat) && isFinite(f.lon));
    }),
    tormentas: () => una("nhc", async () => {
      const d = await fetchJ("data/nhc_current.json"), lista = d.activeStorms || d.storms || [];
      return lista.map((s) => ({ nombre: s.name || s.nombre || "", lat: +(s.latitudeNumeric ?? s.lat), lon: +(s.longitudeNumeric ?? s.lon), tipo: s.classification || "" })).filter((s) => isFinite(s.lat) && isFinite(s.lon));
    }),
    sismos: (rango) => una("usgs" + rango, async () => {
      const d = await fetchJ(USGS(rango));
      return (d.features || []).map((f) => ({ lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], prof: f.geometry.coordinates[2], mag: f.properties.mag, t: f.properties.time, lugar: (window.lugarES || String)(f.properties.place || "") })).filter((s) => enRegion(s.lat, s.lon));
    }),
    huracanes: () => una("hur", async () => {
      const d = await fetchJ("data/huracanes.json"), out = [];
      if (Array.isArray(d.features)) {   // GeoJSON: coordenadas [lon, lat]
        for (const f of d.features) {
          const geo = f.geometry, p = f.properties || {};
          const lineas = !geo ? [] : geo.type === "LineString" ? [geo.coordinates] : geo.type === "MultiLineString" ? geo.coordinates : [];
          const puntos = lineas.flat().filter((c) => Array.isArray(c)).map((c) => [c[1], c[0]]);
          if (puntos.length) out.push({ nombre: p.name || p.nombre || p.NAME || "", anio: p.year || p.season || p.anio || p.SEASON || "", puntos });
        }
      } else {   // formato propio (IBTrACS del proyecto): el orden de las columnas viene en «campos_punto»
        const campos = d.campos_punto || d.campos || ["lat", "lon"], iLat = Math.max(0, campos.indexOf("lat")), iLon = campos.indexOf("lon") >= 0 ? campos.indexOf("lon") : 1;
        const iFecha = campos.findIndex((c) => /fecha|hora|time|date/i.test(c));
        const lista = Object.values(d).find((v) => Array.isArray(v) && v.length && typeof v[0] === "object" && !Array.isArray(v[0])) || [];
        for (const t of lista) {
          const pts = Object.values(t).find((v) => Array.isArray(v) && v.length && Array.isArray(v[0]) && isFinite(+v[0][iLat]));
          if (!pts) continue;
          const anio = t.temporada || t.anio || t.year || t.season || (iFecha >= 0 ? String(pts[0][iFecha] || "").slice(0, 4) : "");
          out.push({ nombre: t.nombre || t.name || t.n || "", anio, puntos: pts.map((c) => [+c[iLat], +c[iLon]]) });
        }
      }
      return out.length ? out : null;   // formato no reconocido: mejor no decir nada que decir «ninguno»
    }),
  };

  /* ---------- estilos (vidrio, como el resto del sitio) ---------- */
  document.head.append(el("style", { texto: `
.fn-panel{position:fixed;z-index:1300;left:50%;bottom:calc(var(--alto-riel,0px) + 16px);transform:translateX(-50%);width:min(440px,calc(100vw - 24px));max-height:min(70vh,560px);overflow:auto;padding:18px;border-radius:20px;color:#fff;
  background:linear-gradient(180deg,rgba(255,255,255,.08),rgba(255,255,255,.02)),#0E1116;border:1px solid rgba(255,255,255,.16);box-shadow:inset 0 1px 1px rgba(255,255,255,.3),0 24px 60px -20px rgba(0,0,0,.9);
  font:400 15px/1.5 var(--familia,Inter,system-ui,sans-serif);animation:fn-entra .45s cubic-bezier(.2,.8,.2,1) both}
@keyframes fn-entra{from{opacity:0;transform:translate(-50%,14px)}to{opacity:1;transform:translate(-50%,0)}}
.fn-panel h3{margin:0 44px 6px 0;font-size:1.15rem;font-weight:650;letter-spacing:-.02em}.fn-panel p{margin:6px 0;color:#C9CBD1}
.fn-panel h3+p{margin-right:44px}.fn-panel .fn-cerrar{position:absolute;top:12px;right:12px;width:38px;height:38px;border:1px solid rgba(255,255,255,.16);border-radius:10px;background:rgba(255,255,255,.06);color:#fff;font-size:22px;cursor:pointer}
.fn-panel .fn-fila{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}
.fn-boton{min-height:44px;padding:0 18px;border:0;border-radius:12px;color:#fff;font:600 15px var(--familia,Inter,system-ui,sans-serif);cursor:pointer;
  background:linear-gradient(-75deg,rgba(255,255,255,.05),rgba(255,255,255,.18),rgba(255,255,255,.05));box-shadow:inset 0 -.125em .125em rgba(255,255,255,.4),inset 0 0 0 1px rgba(255,255,255,.28)}
.fn-boton:hover{background:rgba(255,255,255,.16)}
.fn-campo{width:100%;min-height:44px;margin-top:10px;padding:0 14px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.05);color:#fff;font:inherit;box-sizing:border-box}
.fn-lista{list-style:none;margin:8px 0 0;padding:0}.fn-lista li{padding:8px 0;border-top:1px solid rgba(255,255,255,.08)}.fn-lista b{color:#fff}
#fn-crisis{position:fixed;z-index:1250;left:50%;top:calc(var(--alto-barra,108px) - 10px);transform:translateX(-50%);width:min(760px,calc(100vw - 24px));padding:14px 16px 14px 18px;border-radius:18px;color:#fff;
  background:linear-gradient(160deg,rgba(242,176,69,.30),rgba(242,176,69,.08) 60%),rgba(20,16,8,.92);border:1px solid rgba(242,176,69,.6);box-shadow:0 18px 50px -18px rgba(242,176,69,.45);
  display:flex;gap:12px;align-items:center;flex-wrap:wrap;font:500 15px/1.4 var(--familia,Inter,system-ui,sans-serif);animation:fn-baja .6s cubic-bezier(.2,.8,.2,1) both}
@keyframes fn-baja{from{opacity:0;transform:translate(-50%,-14px)}to{opacity:1;transform:translate(-50%,0)}}
#fn-crisis .fn-punto{width:12px;height:12px;border-radius:3px;background:#F2B045;flex:none;animation:fn-late 1.6s ease-in-out infinite}
@keyframes fn-late{0%,100%{box-shadow:0 0 0 0 rgba(242,176,69,.6)}50%{box-shadow:0 0 0 10px rgba(242,176,69,0)}}
#fn-crisis .fn-texto{flex:1 1 260px}#fn-crisis a{color:#fff}
.fn-reloj{position:fixed;z-index:1300;left:50%;top:calc(var(--alto-barra,108px) + 6px);transform:translateX(-50%);padding:10px 16px;border-radius:14px;background:rgba(12,12,14,.9);border:1px solid rgba(255,255,255,.2);color:#fff;font:600 15px var(--familia,Inter,system-ui,sans-serif);font-variant-numeric:tabular-nums}
.fn-onda{fill:none;stroke:#FFD27A;stroke-width:2;transform-box:fill-box;transform-origin:center;animation:fn-onda 1.6s ease-out forwards}
@keyframes fn-onda{from{opacity:1;transform:scale(.2)}to{opacity:0;transform:scale(1.6)}}
@media (prefers-reduced-motion:reduce){.fn-panel,#fn-crisis,#fn-crisis .fn-punto,.fn-onda{animation:none}}
` }));

  let panelAbierto = null;
  const panel = (titulo, contenido) => {
    if (panelAbierto) panelAbierto.remove();
    const p = el("section", { class: "fn-panel", role: "dialog", "aria-label": titulo }, [
      el("button", { class: "fn-cerrar", type: "button", "aria-label": T("Cerrar", "Close"), texto: "×", onclick: () => { p.remove(); panelAbierto = null; } }),
      el("h3", { texto: titulo }), ...[].concat(contenido)]);
    document.body.append(p); panelAbierto = p; p.querySelector("button, input")?.focus({ preventScroll: true });
    return p;
  };

  /* ======================= 1) Tarjeta para WhatsApp ======================= */
  async function resumenDe(m) {
    const [ll, focos, sis, torm] = await Promise.all([datos.lluvia().catch(() => null), datos.focos().catch(() => []), datos.sismos("day").catch(() => []), datos.tormentas().catch(() => [])]);
    const serie = ll && ll.m[m.id] || [];
    return {
      lluviaHoy: serie[0] ? +serie[0][0] : null, lluvia48: serie.slice(0, 2).reduce((s, x) => s + (+x[0] || 0), 0) || (serie.length ? 0 : null),
      focos25: focos.filter((f) => km(m.lat, m.lon, f.lat, f.lon) <= 25).length,
      sismos: sis.filter((s) => km(m.lat, m.lon, s.lat, s.lon) <= 150).sort((a, b) => b.mag - a.mag),
      tormenta: torm.map((t) => ({ ...t, d: km(m.lat, m.lon, t.lat, t.lon) })).sort((a, b) => a.d - b.d)[0] || null,
    };
  }
  function dibujarTarjeta(m, r) {
    const c = el("canvas"); c.width = 1080; c.height = 1350; const x = c.getContext("2d");
    const g = x.createLinearGradient(0, 0, 0, 1350); g.addColorStop(0, "#05070c"); g.addColorStop(1, "#000"); x.fillStyle = g; x.fillRect(0, 0, 1080, 1350);
    for (let i = 0; i < 160; i++) { x.fillStyle = `rgba(255,255,255,${(Math.random() * 0.5 + 0.1).toFixed(2)})`; x.fillRect(Math.random() * 1080, Math.random() * 520, 2, 2); }
    const F = (peso, tam) => `${peso} ${tam}px Inter, -apple-system, system-ui, sans-serif`;
    x.fillStyle = "#A8A9AF"; x.font = F(600, 30); x.fillText(T("HOY EN", "TODAY IN").split("").join(String.fromCharCode(8202)), 80, 140);
    x.fillStyle = "#fff"; x.font = F(700, m.n.length > 16 ? 76 : 96); x.fillText(m.n, 80, 250, 920);
    x.fillStyle = "#C9CBD1"; x.font = F(400, 36); x.fillText(`${m.p === "SV" ? "El Salvador" : "Honduras"} · ${hoy()}`, 80, 310, 920);
    const filas = [
      ["#4CC3FF", T("Lluvia hoy", "Rain today"), r.lluviaHoy == null ? T("sin dato", "no data") : `${NUM(r.lluviaHoy, 1)} mm`, r.lluviaHoy >= 50],
      ["#4CC3FF", T("Lluvia en 48 h", "Rain in 48 h"), r.lluvia48 == null ? T("sin dato", "no data") : `${NUM(r.lluvia48, 1)} mm`, r.lluvia48 >= 80],
      ["#FFD27A", T("Sismos a menos de 150 km (24 h)", "Quakes within 150 km (24 h)"), r.sismos.length ? `${r.sismos.length} · M ${NUM(r.sismos[0].mag, 1)}` : T("ninguno", "none"), r.sismos.some((s) => s.mag >= 5)],
      ["#FF8A3D", T("Focos de calor a 25 km", "Hotspots within 25 km"), String(r.focos25), r.focos25 >= 10],
      ["#B9A4FF", T("Tormenta más cercana", "Nearest storm"), r.tormenta ? `${r.tormenta.nombre} · ${NUM(r.tormenta.d)} km` : T("ninguna activa", "none active"), r.tormenta && r.tormenta.d < 600],
    ];
    filas.forEach(([color, et, val, alerta], i) => {
      const y = 420 + i * 150;
      x.fillStyle = alerta ? "rgba(255,90,95,.16)" : "rgba(255,255,255,.06)"; x.beginPath(); x.roundRect(60, y, 960, 126, 28); x.fill();
      x.strokeStyle = alerta ? "rgba(255,107,94,.7)" : "rgba(255,255,255,.14)"; x.lineWidth = 2; x.stroke();
      x.fillStyle = color; x.beginPath(); x.arc(110, y + 63, 12, 0, 6.283); x.fill();
      x.fillStyle = "#C9CBD1"; x.font = F(500, 32); x.fillText(et, 146, y + 74, 520);
      x.fillStyle = "#fff"; x.font = F(700, 44); x.textAlign = "right"; x.fillText(val, 990, y + 78, 330); x.textAlign = "left";
    });
    x.fillStyle = "#A8A9AF"; x.font = F(400, 28);
    x.fillText(T("No es un sistema oficial de alerta. En una emergencia, sigue a COPECO", "Not an official alert system. In an emergency, follow COPECO"), 80, 1210, 920);
    x.fillText(T("o a Protección Civil.", "or Civil Protection."), 80, 1250, 920);
    x.fillStyle = "#fff"; x.font = F(600, 30); x.fillText("centroamerica-desde-el-espacio.prodbymontu.workers.dev", 80, 1310, 920);
    return c;
  }
  async function abrirTarjeta() {
    const lugares = await fetchJ("data/lugares_municipios.json").catch(() => []);
    const lista = el("datalist", { id: "fn-mun-lista" }, lugares.map((l) => el("option", { value: l.n, texto: l.p === "SV" ? "El Salvador" : "Honduras" })));
    const campo = el("input", { class: "fn-campo", list: "fn-mun-lista", placeholder: T("Escribe tu municipio", "Type your municipality"), "aria-label": T("Municipio", "Municipality") });
    const estado = el("p", { role: "status", "aria-live": "polite" });
    const sin = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
    const crear = async () => {
      estado.textContent = T("Preparando la tarjeta…", "Preparing the card…");
      const muni = await datos.municipios().catch(() => []);
      const m = muni.find((x) => sin(x.n) === sin(campo.value)) || muni.find((x) => sin(x.n).startsWith(sin(campo.value)));
      if (!m || !campo.value.trim()) { estado.textContent = T("No encontré ese municipio.", "I couldn't find that municipality."); return; }
      const c = dibujarTarjeta(m, await resumenDe(m)), blob = await new Promise((ok) => c.toBlob(ok, "image/png"));
      const archivo = new File([blob], `hoy-${sin(m.n).replace(/\s+/g, "-")}.png`, { type: "image/png" });
      const texto = T(`Hoy en ${m.n}, según datos satelitales:`, `Today in ${m.n}, from satellite data:`) + " https://centroamerica-desde-el-espacio.prodbymontu.workers.dev/municipios";
      if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
        try { await navigator.share({ files: [archivo], text: texto }); estado.textContent = T("Listo.", "Done."); return; } catch (e) { if (e.name === "AbortError") { estado.textContent = ""; return; } }
      }
      const url = URL.createObjectURL(blob), a = el("a", { href: url, download: archivo.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
      estado.textContent = T("Imagen descargada. Adjúntala en WhatsApp.", "Image downloaded. Attach it in WhatsApp.");
    };
    campo.addEventListener("keydown", (e) => { if (e.key === "Enter") crear(); });
    panel(T("Compartir por WhatsApp", "Share on WhatsApp"), [el("p", { texto: T("Una imagen con la lluvia, los sismos, los focos de calor y las tormentas de hoy en tu municipio.", "An image with today's rain, quakes, hotspots and storms in your municipality.") }), lista, campo,
      el("div", { class: "fn-fila" }, [el("button", { class: "fn-boton", type: "button", texto: T("Crear y compartir", "Create and share"), onclick: crear })]), estado]);
  }

  /* ======================= 2) Modo crisis automático ======================= */
  async function revisarCrisis() {
    const clave = "fn-crisis-" + new Date().toISOString().slice(0, 10);
    try { if (sessionStorage.getItem(clave)) return; } catch (e) {}
    const [ll, sis, torm] = await Promise.all([datos.lluvia().catch(() => null), datos.sismos("day").catch(() => []), datos.tormentas().catch(() => [])]);
    const motivos = [];
    let lluviosos = [];
    if (ll) { lluviosos = Object.entries(ll.m).filter(([, s]) => s[0] && +s[0][0] >= 50).sort((x, y) => y[1][0][0] - x[1][0][0]); const fuertes = lluviosos.length; if (fuertes) motivos.push(T(`${fuertes} ${fuertes === 1 ? "municipio con" : "municipios con"} más de 50 mm de lluvia hoy`, `${fuertes} ${fuertes === 1 ? "municipality" : "municipalities"} with more than 50 mm of rain today`)); }
    const fuerte = sis.filter((s) => s.mag >= 5).sort((a, b) => b.mag - a.mag)[0];
    if (fuerte) motivos.push(T(`sismo de magnitud ${NUM(fuerte.mag, 1)} ${fuerte.lugar}`, `magnitude ${NUM(fuerte.mag, 1)} quake ${fuerte.lugar}`));
    const cerca = torm.find((t) => km(14.6, -87, t.lat, t.lon) < 600);
    if (cerca) motivos.push(T(`${cerca.tipo || "tormenta"} ${cerca.nombre} a ${NUM(km(14.6, -87, cerca.lat, cerca.lon))} km`, `${cerca.tipo || "storm"} ${cerca.nombre}, ${NUM(km(14.6, -87, cerca.lat, cerca.lon))} km away`));
    if (!motivos.length) return;
    const banda = el("div", { id: "fn-crisis", role: "status" }, [
      el("span", { class: "fn-punto", "aria-hidden": "true" }),
      el("span", { class: "fn-texto" }, [el("b", { texto: T("Aviso automático (no oficial): ", "Automatic notice (not official): ") }), motivos.join(" · ") + ". ",
        el("a", { href: "https://copeco.gob.hn/", target: "_blank", rel: "noopener", texto: "COPECO" }), " · ",
        el("a", { href: "https://www.proteccioncivil.gob.sv/", target: "_blank", rel: "noopener", texto: T("Protección Civil", "Civil Protection") })]),
      document.getElementById("t-cercana") && el("button", { class: "fn-boton", type: "button", texto: T("Ayuda más cercana", "Nearest help"), onclick: () => document.getElementById("t-cercana").click() }),
      el("button", { class: "fn-boton", type: "button", texto: T("Compartir", "Share"), onclick: abrirTarjeta }),
      el("button", { class: "fn-boton", type: "button", "aria-label": T("Ocultar el aviso por hoy", "Hide for today"), texto: "×", onclick: () => { banda.remove(); try { sessionStorage.setItem(clave, "1"); } catch (e) {} } }),
    ]);
    document.body.append(banda);
    // Los nombres de los municipios más lluviosos llegan después, sin frenar la carga del mapa
    if (lluviosos.length) (window.requestIdleCallback || ((f) => setTimeout(f, 1500)))(async () => {
      const muni = await datos.municipios().catch(() => []), nombre = Object.fromEntries(muni.map((m) => [m.id, m.n]));
      const top = lluviosos.slice(0, 3).map(([id, s]) => nombre[id] && `${nombre[id]} ${NUM(s[0][0])} mm`).filter(Boolean);
      if (top.length && banda.isConnected) banda.querySelector(".fn-texto").append(el("span", { class: "fn-detalle", texto: " " + T("Los más lluviosos: ", "Wettest: ") + top.join(", ") + "." }));
    });
  }


  // Glifos comunes (sin círculos): rombo con ondas cuadradas para sismos, llama para fuego
  const glifoSismo = (lat, lon, mag, una, color = "#FFD27A") => { const tam = mag < 4 ? 30 : mag < 5 ? 46 : mag < 6 ? 64 : 84;
    return L.marker([lat, lon], { keyboard: false, icon: L.divIcon({ className: "fn-glifo", iconSize: [tam, tam], html: `<div class="fn-entra" style="position:relative;width:${tam}px;height:${tam}px;--c:${color}">${QUIETO ? "" : `<span class="fn-onda-viva${una ? " fn-una" : ""}"></span>`}<span class="fn-centro"></span></div>` }) }); };
  const glifoPunto = (lat, lon, color = "#fff") => L.marker([lat, lon], { keyboard: false, interactive: false, icon: L.divIcon({ className: "fn-glifo", iconSize: [16, 16], html: `<div style="position:relative;width:16px;height:16px;--c:${color}"><span class="fn-centro" style="width:10px;height:10px;margin:-5px 0 0 -5px"></span></div>` }) });

  /* ======================= 3) ¿Qué pasó aquí? ======================= */
  let capaHistoria = null, esperandoClic = false;
  async function historia(lat, lon) {
    const map = window.__mapaCDE; if (!map) return;
    capaHistoria?.remove();
    capaHistoria = L.layerGroup([L.circle([lat, lon], { radius: 100000, color: "#FFD27A", weight: 1.5, fill: true, fillOpacity: 0.05, dashArray: "6 6" }), glifoPunto(lat, lon, "#FFD27A")]).addTo(map);
    const lista = el("ul", { class: "fn-lista" }), estado = el("p", { texto: T("Consultando el catálogo de USGS y los huracanes…", "Checking the USGS catalog and hurricanes…") });
    panel(T("¿Qué pasó aquí?", "What happened here?"), [el("p", { texto: `${NUM(lat, 2)}°, ${NUM(lon, 2)}° · ${T("radio de 100 km", "100 km radius")}` }), estado, lista]);
    const url = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&maxradiuskm=100&minmagnitude=5&starttime=1900-01-01&orderby=magnitude&limit=200`;
    const [sis, hur] = await Promise.all([fetchJ(url).then((d) => d.features || []).catch(() => null), datos.huracanes().catch(() => null)]);
    estado.remove();
    if (sis) {
      const fuerte = sis[0];
      lista.append(el("li", {}, [el("b", { texto: T(`${sis.length} ${sis.length === 1 ? "sismo" : "sismos"} de magnitud 5 o más desde 1900`, `${sis.length} magnitude 5+ ${sis.length === 1 ? "quake" : "quakes"} since 1900`) }),
        fuerte ? ` · ${T("el mayor", "largest")}: M ${NUM(fuerte.properties.mag, 1)}, ${new Date(fuerte.properties.time).getFullYear()}` : ""]));
      sis.slice(0, 40).forEach((f) => capaHistoria.addLayer(glifoSismo(f.geometry.coordinates[1], f.geometry.coordinates[0], f.properties.mag, true).bindTooltip(`M ${NUM(f.properties.mag, 1)} · ${new Date(f.properties.time).getFullYear()}`)));
    } else lista.append(el("li", { texto: T("No se pudo consultar el catálogo de sismos de USGS.", "Couldn't reach the USGS earthquake catalog.") }));
    if (hur && hur.length) {
      const cerca = hur.map((h) => ({ ...h, d: Math.min(...h.puntos.map((c) => km(lat, lon, c[0], c[1]))) })).filter((h) => h.d <= 100).sort((a, b) => (+b.anio || 0) - (+a.anio || 0));
      lista.append(el("li", {}, [el("b", { texto: T(`${cerca.length} ${cerca.length === 1 ? "ciclón pasó" : "ciclones pasaron"} a menos de 100 km`, `${cerca.length} ${cerca.length === 1 ? "cyclone passed" : "cyclones passed"} within 100 km`) }),
        cerca.length ? ` · ${cerca.slice(0, 5).map((h) => `${h.nombre} ${h.anio}`.trim()).join(", ")}` : ""]));
    } else if (hur) lista.append(el("li", { texto: T("No hay huracanes registrados en el archivo.", "No hurricanes in the file.") }));
    map.flyToBounds(L.latLng(lat, lon).toBounds(220000), { duration: QUIETO ? 0 : 0.8 });
  }
  function modoHistoria() {
    const map = window.__mapaCDE; if (!map) return;
    esperandoClic = true; map.getContainer().style.cursor = "crosshair";
    panel(T("¿Qué pasó aquí?", "What happened here?"), [el("p", { texto: T("Toca cualquier punto del mapa para ver su historia: sismos fuertes desde 1900 y huracanes que pasaron cerca.", "Tap anywhere on the map to see its history: strong quakes since 1900 and nearby hurricanes.") })]);
    map.once("click", (e) => { esperandoClic = false; map.getContainer().style.cursor = ""; historia(e.latlng.lat, e.latlng.lng); });
  }

  /* ======================= 4) Repetición ======================= */
  let repitiendo = false;
  async function repetir(rango) {
    const map = window.__mapaCDE; if (!map || repitiendo) return;
    const ini = Date.now() - (rango === "day" ? 864e5 : 6048e5), fin = Date.now();
    const [sis, focos] = await Promise.all([datos.sismos(rango).catch(() => []), datos.focos().catch(() => [])]);
    const ev = [...sis.map((s) => ({ ...s, tipo: "s" })), ...focos.filter((f) => f.t && f.t >= ini && f.t <= fin && enRegion(f.lat, f.lon)).map((f) => ({ ...f, tipo: "f" }))].sort((a, b) => a.t - b.t);
    if (!ev.length) { panel(T("Repetición", "Replay"), [el("p", { texto: T("No hubo sismos de magnitud 2.5 o más ni focos de calor con hora en este periodo.", "No magnitude 2.5+ quakes or timed hotspots in this period.") })]); return; }
    panelAbierto?.remove(); panelAbierto = null; repitiendo = true;
    const DUR = QUIETO ? 1 : 12000, reloj = el("div", { class: "fn-reloj", role: "status", "aria-live": "off" }); document.body.append(reloj);
    const capa = L.layerGroup().addTo(map); let i = 0, nS = 0, nF = 0; const t0 = performance.now();
    const cuenta = () => [nS ? `${nS} ${T(nS === 1 ? "sismo" : "sismos", nS === 1 ? "quake" : "quakes")}` : "", nF ? `${NUM(nF)} ${T(nF === 1 ? "foco de calor" : "focos de calor", nF === 1 ? "hotspot" : "hotspots")}` : ""].filter(Boolean).join(" · ") || T("sin eventos aún", "no events yet");
    const cuadro = (ahora) => {
      const u = Math.min(1, (ahora - t0) / DUR), t = ini + (fin - ini) * u;
      while (i < ev.length && ev[i].t <= t) {
        const e = ev[i++];
        if (e.tipo === "f") { nF++; capa.addLayer(L.marker([e.lat, e.lon], { keyboard: false, interactive: false, icon: L.divIcon({ className: "fn-glifo", iconSize: [9, 11], html: SVG_LLAMA(9) }) })); continue; }
        nS++; capa.addLayer(glifoSismo(e.lat, e.lon, e.mag, true).bindTooltip(`M ${NUM(e.mag, 1)} · ${e.lugar}`));
      }
      reloj.textContent = new Date(t).toLocaleString(ES ? "es" : "en-US", { weekday: "short", hour: "2-digit", minute: "2-digit" }) + " · " + cuenta();
      if (u < 1) requestAnimationFrame(cuadro);
      else { repitiendo = false; reloj.textContent = cuenta() + " · " + T("repetición terminada", "replay finished"); setTimeout(() => reloj.remove(), 4000); setTimeout(() => map.removeLayer(capa), 30000); }
    };
    requestAnimationFrame(cuadro);
  }
  function abrirRepeticion() {
    panel(T("Repetición", "Replay"), [el("p", { texto: T("Los sismos (USGS, en vivo) y los focos de calor (NASA FIRMS) aparecen en el orden en que ocurrieron.", "Quakes (live USGS) and hotspots (NASA FIRMS) appear in the order they happened.") }),
      el("div", { class: "fn-fila" }, [el("button", { class: "fn-boton", type: "button", texto: T("Últimas 24 horas", "Last 24 hours"), onclick: () => repetir("day") }),
        el("button", { class: "fn-boton", type: "button", texto: T("Últimos 7 días", "Last 7 days"), onclick: () => repetir("week") })])]);
  }


  /* ======================= 5) Mapa despejado ======================= */
  // Buscador que se pliega en una lupa, créditos plegados en «Fuentes», aviso compacto abajo y zoom abajo a la derecha.
  document.head.append(el("style", { texto: `
.fn-lupa{width:44px;height:44px;flex:none;display:inline-grid;place-items:center;border:0;border-radius:12px;cursor:pointer;color:#fff;
  background:linear-gradient(180deg,rgba(255,255,255,.12),rgba(255,255,255,.04)),rgba(12,12,14,.82);box-shadow:inset 0 1px 0 rgba(255,255,255,.35),inset 0 0 0 1px rgba(255,255,255,.18);transition:transform .25s cubic-bezier(.3,1.5,.5,1)}
.fn-lupa:hover{transform:scale(1.06)}.fn-lupa:active{transform:scale(.94)}
.search.fn-con-lupa{display:flex!important;align-items:flex-start;gap:8px}
.search.fn-con-lupa>.lupa{display:none!important}
.search.fn-con-lupa form{transition:max-width .5s cubic-bezier(.2,.8,.2,1),opacity .35s ease;max-width:440px;opacity:1;overflow:hidden}
.search.fn-plegado form{max-width:0!important;opacity:0;pointer-events:none}
.search.fn-plegado .search-msg:empty{display:none}
.leaflet-control-attribution.fn-plegada{font-size:0!important;padding:0!important;background:transparent!important;box-shadow:none!important}
.fn-fuentes{font:500 12px/1 var(--familia,Inter,system-ui,sans-serif);min-height:32px;padding:0 12px;border:0;border-radius:10px;cursor:pointer;color:#fff;margin:0 0 0 6px;
  background:rgba(12,12,14,.86);box-shadow:inset 0 0 0 1px rgba(255,255,255,.18);transition:background .2s}
.fn-fuentes:hover{background:rgba(40,40,46,.9)}
.leaflet-control-attribution:not(.fn-plegada){max-width:min(560px,calc(100vw - 24px));line-height:1.45;animation:fn-abre .35s cubic-bezier(.2,.8,.2,1)}
@keyframes fn-abre{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (pointer:coarse){.leaflet-control-zoom{display:none!important}}
@media (prefers-reduced-motion:reduce){.search.fn-con-lupa form,.fn-lupa{transition:none}.leaflet-control-attribution{animation:none!important}}
` }));
  function despejar() {
    const map = window.__mapaCDE;
    // 1) Buscador plegable
    const caja = document.querySelector(".search"), form = caja && caja.querySelector("form"), q = document.getElementById("q");
    if (caja && form && q && !caja.querySelector(".fn-lupa")) {
      const lupa = el("button", { type: "button", class: "fn-lupa", "aria-label": T("Buscar un lugar", "Search a place"), "aria-expanded": "false" });
      lupa.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>';
      caja.classList.add("fn-con-lupa", "fn-plegado"); caja.insertBefore(lupa, caja.firstChild);
      // herramientas.js también pliega el buscador en el celular (clase «plegado», con su propia lupa): esta lupa
      // manda sobre las dos clases y la otra se oculta; antes había dos lupas y ninguna abría el buscador.
      const plegado = () => caja.classList.contains("fn-plegado") || caja.classList.contains("plegado");
      const abrir = (si) => { caja.classList.toggle("fn-plegado", !si); caja.classList.toggle("plegado", !si); lupa.setAttribute("aria-expanded", String(si)); if (si) setTimeout(() => q.focus({ preventScroll: true }), 120); };
      lupa.addEventListener("click", () => abrir(plegado()));
      q.addEventListener("keydown", (e) => { if (e.key === "Escape") { abrir(false); lupa.focus(); } });
      document.addEventListener("pointerdown", (e) => { if (!caja.contains(e.target) && !q.value.trim()) abrir(false); });
    }
    // 2) Créditos plegados en «Fuentes»; Leaflet reescribe este control al cambiar de capa, así que el botón se repone
    const attr = document.querySelector(".leaflet-control-attribution");
    if (attr && !attr.dataset.fn) {
      attr.dataset.fn = "1"; attr.classList.add("fn-plegada");
      const poner = () => {
        if (attr.querySelector(".fn-fuentes")) return;
        const b = el("button", { type: "button", class: "fn-fuentes", "aria-expanded": String(!attr.classList.contains("fn-plegada")) , texto: attr.classList.contains("fn-plegada") ? T("Fuentes ▸", "Sources ▸") : T("Fuentes ▾", "Sources ▾") });
        b.addEventListener("click", (e) => { e.preventDefault(); attr.classList.toggle("fn-plegada"); b.remove(); poner(); });
        attr.insertBefore(b, attr.firstChild);
      };
      poner(); new MutationObserver(poner).observe(attr, { childList: true });
    }
    // 3) Zoom abajo a la derecha (en pantallas táctiles se oculta: se hace zoom pellizcando)
    if (map && map.zoomControl && map.zoomControl.getPosition() !== "bottomright") map.zoomControl.setPosition("bottomright");
  }


  /* ======================= 6) En vivo: solo lo que pasa ahora se mueve ======================= */
  document.head.append(el("style", { texto: `
.fn-glifo{background:none;border:0}
.fn-llama{transform-origin:50% 90%;animation:fn-titila 1.4s ease-in-out infinite alternate;filter:drop-shadow(0 0 4px rgba(255,138,61,.75))}
@keyframes fn-titila{0%{transform:scale(.94,1) rotate(-2deg)}50%{transform:scale(1.03,1.06)}100%{transform:scale(.98,.95) rotate(2deg)}}
.fn-onda-viva{position:absolute;inset:0;border:2px solid var(--c,#FFD27A);border-radius:30%;opacity:0;animation:fn-ondea 2.6s ease-out infinite}
@keyframes fn-ondea{0%{transform:scale(.15);opacity:.95}100%{transform:scale(1);opacity:0}}
.fn-centro{position:absolute;left:50%;top:50%;width:8px;height:8px;margin:-4px 0 0 -4px;border-radius:2px;background:var(--c,#FFD27A);transform:rotate(45deg);box-shadow:0 0 8px var(--c,#FFD27A)}
.fn-espiral{animation:fn-gira 6s linear infinite;filter:drop-shadow(0 0 6px rgba(185,164,255,.8))}
@keyframes fn-gira{to{transform:rotate(-360deg)}}
.fn-nombre-tormenta{position:absolute;left:50%;top:100%;transform:translateX(-50%);margin-top:2px;white-space:nowrap;font:700 12px/1 var(--familia,Inter,system-ui,sans-serif);color:#fff;text-shadow:0 1px 3px #000}
.fn-una{animation-iteration-count:1!important;animation-fill-mode:forwards}
.fn-entra{animation:fn-aparece .5s cubic-bezier(.3,1.5,.5,1) both}
@keyframes fn-aparece{from{opacity:0;transform:scale(.3)}to{opacity:1;transform:none}}
.fn-leyenda-viva{position:fixed;z-index:1200;left:12px;bottom:calc(var(--alto-riel,0px) + 56px);padding:10px 12px;border-radius:14px;color:#fff;font:500 13px/1.5 var(--familia,Inter,system-ui,sans-serif);
  background:rgba(12,12,14,.88);border:1px solid rgba(255,255,255,.16);box-shadow:inset 0 1px 0 rgba(255,255,255,.2);animation:fn-entra-l .45s cubic-bezier(.2,.8,.2,1) both}
@keyframes fn-entra-l{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
.fn-leyenda-viva b{display:block;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#C9CBD1;margin-bottom:4px}
.fn-leyenda-viva span{display:flex;align-items:center;gap:8px}
@media (prefers-reduced-motion:reduce){.fn-llama,.fn-onda-viva,.fn-espiral,.fn-entra,.fn-leyenda-viva{animation:none!important}.fn-onda-viva{opacity:.5;transform:scale(.6)}}
` }));
  const SVG_LLAMA = (t) => `<svg class="fn-llama" width="${t}" height="${t * 1.25}" viewBox="0 0 20 25" aria-hidden="true"><path d="M10 1c1.5 4 6.5 7 6.5 13.2A6.5 6.5 0 0 1 3.5 14.2C3.5 10.6 6 9 6.3 6.2c1.6 1.6 2.3 3.2 2.1 5.2C10.3 9.4 10.9 5.6 10 1z" fill="#FF8A3D" stroke="#3a1505" stroke-width="1"/><path d="M10 13.5c1 1.6 2.6 2.7 2.6 4.6a2.6 2.6 0 0 1-5.2 0c0-1.3.8-2 1.3-3 .4.6.8 1 .9 1.6.4-1 .6-2 .4-3.2z" fill="#FFE08A"/></svg>`;
  const SVG_ESPIRAL = `<svg class="fn-espiral" width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><g fill="none" stroke="#B9A4FF" stroke-width="3.2" stroke-linecap="round"><path d="M20 20c0-6 5-10 11-9"/><path d="M20 20c0 6-5 10-11 9"/></g><circle cx="20" cy="20" r="4" fill="#fff" stroke="#3b2d6b" stroke-width="1.5"/></svg>`;
  let capaViva = null, leyendaViva = null, relojVivo = 0;
  const hace = (t) => { const m = Math.max(1, Math.round((Date.now() - t) / 60000)); return m < 60 ? T(`hace ${m} min`, `${m} min ago`) : T(`hace ${Math.round(m / 60)} h`, `${Math.round(m / 60)} h ago`); };
  async function dibujarVivo() {
    const map = window.__mapaCDE; if (!map) return;
    const [focos, sis, torm] = await Promise.all([datos.focos().catch(() => []), datos.sismos("day").catch(() => []), datos.tormentas().catch(() => [])]);
    const ahora = Date.now(), nuevaCapa = L.layerGroup(); let n = 0;
    // Fuego: el último paso del satélite (los VIIRS pasan ~2 veces al día), no una ventana fija que casi siempre queda vacía
    const ultimoPaso = Math.max(0, ...focos.map((f) => f.t || 0)), recientes = focos.filter((f) => f.t && f.t >= ultimoPaso - 3 * 36e5 && ahora - ultimoPaso <= 36 * 36e5);
    recientes.sort((a, b) => b.t - a.t).slice(0, 200).forEach((f) => {
      const t = f.frp == null ? 14 : f.frp < 10 ? 13 : f.frp < 50 ? 17 : 22;   // tres tamaños, no continuo
      const m = L.marker([f.lat, f.lon], { icon: L.divIcon({ className: "fn-glifo", html: `<div class="fn-entra" style="animation-delay:${(n++ % 40) * 12}ms">${SVG_LLAMA(t).replace('class="fn-llama"', `class="fn-llama" style="animation-delay:-${(Math.random() * 1.4).toFixed(2)}s"`)}</div>`, iconSize: [t, t * 1.25], iconAnchor: [t / 2, t * 1.2] }), keyboard: false });
      m.bindTooltip(`${T("Foco de calor", "Hotspot")} · ${hace(f.t)}${f.frp != null ? ` · ${NUM(f.frp, 0)} MW` : ""}`, { direction: "top" }); nuevaCapa.addLayer(m);
    });
    sis.filter((s) => ahora - s.t <= 864e5).forEach((s) => {
      const tam = s.mag < 4 ? 36 : s.mag < 5 ? 56 : 84, color = s.prof < 70 ? "#FFB347" : s.prof < 300 ? "#FFD27A" : "#7FD3FF";
      const ondas = [0, 0.85, 1.7].slice(0, s.mag < 4 ? 1 : s.mag < 5 ? 2 : 3).map((d) => `<span class="fn-onda-viva" style="animation-delay:${d}s"></span>`).join("");
      const m = L.marker([s.lat, s.lon], { icon: L.divIcon({ className: "fn-glifo", html: `<div class="fn-entra" style="position:relative;width:${tam}px;height:${tam}px;--c:${color}">${ondas}<span class="fn-centro"></span></div>`, iconSize: [tam, tam], iconAnchor: [tam / 2, tam / 2] }), keyboard: false });
      m.bindTooltip(`M ${NUM(s.mag, 1)} · ${s.lugar} · ${hace(s.t)} · ${T("profundidad", "depth")} ${NUM(s.prof || 0, 0)} km`, { direction: "top" }); nuevaCapa.addLayer(m);
    });
    torm.forEach((t) => {
      const m = L.marker([t.lat, t.lon], { icon: L.divIcon({ className: "fn-glifo", html: `<div class="fn-entra" style="position:relative;width:40px;height:40px">${SVG_ESPIRAL}<span class="fn-nombre-tormenta">${t.nombre}</span></div>`, iconSize: [40, 40], iconAnchor: [20, 20] }), keyboard: false });
      m.bindTooltip(`${t.tipo || T("Tormenta", "Storm")} ${t.nombre} · NHC`, { direction: "top" }); nuevaCapa.addLayer(m);
    });
    capaViva?.remove(); capaViva = nuevaCapa.addTo(map);
    const nF = recientes.length, nS = sis.filter((s) => ahora - s.t <= 864e5).length, paso = ultimoPaso ? hace(ultimoPaso) : "";
    leyendaViva?.remove();
    leyendaViva = el("div", { class: "fn-leyenda-viva", role: "status" });
    leyendaViva.innerHTML = `<b>${T("En vivo", "Live")}</b>
      <span>${SVG_LLAMA(12)} ${NUM(nF)} ${T(nF === 1 ? "foco de calor" : "focos de calor", nF === 1 ? "hotspot" : "hotspots")}${paso ? ` · ${T("último paso del satélite", "last satellite pass")} ${paso}` : ""}</span>
      <span><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><rect x="4" y="4" width="6" height="6" transform="rotate(45 7 7)" fill="#FFD27A"/></svg> ${NUM(nS)} ${T(nS === 1 ? "sismo (24 h)" : "sismos (24 h)", nS === 1 ? "quake (24 h)" : "quakes (24 h)")}</span>
      <span><svg width="14" height="14" viewBox="0 0 40 40" aria-hidden="true"><g fill="none" stroke="#B9A4FF" stroke-width="5"><path d="M20 20c0-6 5-10 11-9"/><path d="M20 20c0 6-5 10-11 9"/></g></svg> ${NUM(torm.length)} ${T(torm.length === 1 ? "tormenta activa" : "tormentas activas", torm.length === 1 ? "active storm" : "active storms")}</span>`;
    document.body.append(leyendaViva);
  }
  function alternarVivo(b) {
    const on = b.getAttribute("aria-pressed") !== "true";
    b.setAttribute("aria-pressed", String(on));
    if (on) { dibujarVivo(); relojVivo = setInterval(dibujarVivo, 10 * 60000); }
    else { clearInterval(relojVivo); capaViva?.remove(); capaViva = null; leyendaViva?.remove(); leyendaViva = null; }
  }


  /* ======================= 7) Frescura de los datos ======================= */
  // Cada fuente trae la hora en que se copió; se compara con cada cuánto debería actualizarse.
  // Horas: cada cuánto se reescribe el archivo. NHC y GDACS se revisan cada hora pero solo se reescriben si cambian o cada 6 h.
  const FUENTES_VIVAS = [
    ["data/focos.json", T("Focos de calor (NASA FIRMS)", "Hotspots (NASA FIRMS)"), 3],
    ["data/lluvia_municipios.json", T("Lluvia por municipio (Open-Meteo)", "Rain by municipality (Open-Meteo)"), 6],
    ["data/nhc_current.json", T("Tormentas activas (NOAA NHC)", "Active storms (NOAA NHC)"), 6],
    ["data/gdacs.json", T("Alertas GDACS", "GDACS alerts"), 6],
  ];
  const haceCuanto = (min) => min < 1 ? T("hace un momento", "just now") : min < 60 ? T(`hace ${Math.round(min)} min`, `${Math.round(min)} min ago`) : min < 2880 ? T(`hace ${Math.round(min / 60)} h`, `${Math.round(min / 60)} h ago`) : T(`hace ${Math.round(min / 1440)} días`, `${Math.round(min / 1440)} days ago`);
  document.head.append(el("style", { texto: `
#fn-frescura{position:fixed;z-index:1090;left:calc(env(safe-area-inset-left,0px) + 140px);bottom:16px;display:flex;flex-direction:column;align-items:flex-start;gap:8px;font:500 13px/1.3 var(--familia,Inter,system-ui,sans-serif);color:#fff}
@media (max-width:700px){#fn-frescura{left:12px;bottom:calc(var(--alto-riel,64px) + 12px)}}
#fn-frescura .fn-pastilla{display:inline-flex;align-items:center;gap:8px;min-height:36px;padding:0 12px;border:0;border-radius:12px;color:#fff;font:inherit;cursor:pointer;
  background:rgba(12,12,14,.86);box-shadow:inset 0 0 0 1px rgba(255,255,255,.16);transition:background .2s}
body:has(.visor.con-cajon) #fn-frescura{display:none}
#fn-frescura .fn-pastilla:hover{background:rgba(36,36,42,.92)}
#fn-frescura .fn-vivo{width:8px;height:8px;border-radius:2px;background:#3DDC97;animation:fn-respira 2.4s ease-in-out infinite}
#fn-frescura.fn-tarde .fn-vivo{background:#F2B045}
@keyframes fn-respira{0%,100%{opacity:1;box-shadow:0 0 0 0 rgba(61,220,151,.5)}50%{opacity:.55;box-shadow:0 0 0 6px rgba(61,220,151,0)}}
#fn-frescura .fn-lista-f{margin:0;padding:10px 14px;list-style:none;border-radius:14px;background:rgba(12,12,14,.94);box-shadow:inset 0 0 0 1px rgba(255,255,255,.16),0 18px 40px -16px rgba(0,0,0,.9);animation:fn-abre .35s cubic-bezier(.2,.8,.2,1)}
#fn-frescura .fn-lista-f li{display:flex;justify-content:space-between;gap:18px;padding:5px 0}
#fn-frescura .fn-lista-f .fn-mal{color:#F2B045}
@media (prefers-reduced-motion:reduce){#fn-frescura .fn-vivo{animation:none}}
` }));
  async function frescura() {
    if (document.getElementById("fn-frescura")) return;
    const filas = await Promise.all(FUENTES_VIVAS.map(async ([url, nombre, horas]) => {
      try { const d = await fetchJ(url); const t = Date.parse(d.copiado_utc || d.generado || d.actualizado || "");
        if (!isFinite(t)) return { nombre, min: null, tarde: true, sinFecha: true };   // sin fecha no se puede saber si está al día: se avisa, nunca se oculta
        const min = (Date.now() - t) / 6e4; return { nombre, min, tarde: min > horas * 2 * 60 }; } catch (e) { return { nombre, min: null, tarde: true, sinDatos: true }; }
    }));
    const ok = filas.filter(Boolean); if (!ok.length) return;
    const conFecha = ok.filter((f) => f.min != null), masNueva = conFecha.length ? Math.min(...conFecha.map((f) => f.min)) : null, tardes = ok.filter((f) => f.tarde);
    const caja = el("div", { id: "fn-frescura", class: tardes.length ? "fn-tarde" : "" });
    const lista = el("ul", { class: "fn-lista-f", hidden: "" }, ok.map((f) => el("li", { class: f.tarde ? "fn-mal" : "" }, [el("span", { texto: f.nombre }), el("span", { texto: f.sinFecha ? T("sin fecha", "no date") : f.sinDatos ? T("no se pudo cargar", "failed to load") : haceCuanto(f.min) + (f.tarde ? " · " + T("atrasado", "late") : "") })])));
    const boton = el("button", { type: "button", class: "fn-pastilla", "aria-expanded": "false", "aria-label": T("Frescura de los datos", "Data freshness") }, [el("span", { class: "fn-vivo", "aria-hidden": "true" }),
      el("span", { texto: tardes.length ? T(`${tardes.length} ${tardes.length === 1 ? "fuente atrasada o sin fecha" : "fuentes atrasadas o sin fecha"}`, `${tardes.length} late or undated ${tardes.length === 1 ? "source" : "sources"}`) : (masNueva == null ? T("Sin fecha en los datos", "Data has no date") : T(`En vivo · ${haceCuanto(masNueva)}`, `Live · ${haceCuanto(masNueva)}`)) })]);
    boton.addEventListener("click", () => { const abrir = lista.hidden; lista.hidden = !abrir; boton.setAttribute("aria-expanded", String(abrir)); });
    caja.append(lista, boton); document.body.append(caja);
    const alcanceMapa = document.getElementById("visor");   // al bajar a la tabla de fuentes, no la tapa
    if (alcanceMapa && window.IntersectionObserver) new IntersectionObserver(([x]) => { caja.style.visibility = x.intersectionRatio > 0.35 ? "" : "hidden"; }, { threshold: [0, 0.35, 0.7] }).observe(alcanceMapa);
  }

  /* ======================= 8) Onda al llegar a un lugar buscado ======================= */
  function ondaAlLlegar() {
    const map = window.__mapaCDE, form = document.querySelector(".search form"); if (!map || !form || form.dataset.fnOnda) return;
    form.dataset.fnOnda = "1";
    form.addEventListener("submit", () => {
      map.once("moveend", () => {
        if (QUIETO) return;
        const c = map.getCenter(), g = L.layerGroup().addTo(map);
        [0, 350, 700].forEach((ms) => setTimeout(() => g.addLayer(L.marker(c, { keyboard: false, interactive: false, icon: L.divIcon({ className: "fn-glifo", iconSize: [70, 70], html: '<div style="position:relative;width:70px;height:70px;--c:#fff"><span class="fn-onda-viva fn-una"></span></div>' }) })), ms));
        setTimeout(() => map.removeLayer(g), 2600);
      });
    });
  }

  /* ======================= 9) Atajos de teclado ======================= */
  function atajos() {
    if (window.__fnAtajos) return; window.__fnAtajos = true;
    addEventListener("keydown", (e) => {
      const t = e.target, escribiendo = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      if (escribiendo || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "/") { const lupa = document.querySelector(".fn-lupa"), q = document.getElementById("q"); if (!q) return; e.preventDefault(); if (lupa && lupa.getAttribute("aria-expanded") !== "true") lupa.click(); else q.focus(); }
      else if (e.key === "?") { e.preventDefault(); panel(T("Atajos de teclado", "Keyboard shortcuts"), [el("ul", { class: "fn-lista" }, [
        [T("/", "/"), T("Buscar un lugar", "Search a place")], ["Esc", T("Cerrar el panel o el buscador", "Close the panel or the search")], ["+ / −", T("Acercar o alejar el mapa", "Zoom in or out")],
        [T("Flechas", "Arrows"), T("Mover el mapa", "Move the map")], ["?", T("Ver esta ayuda", "Show this help")]].map(([k, v]) => el("li", {}, [el("b", { texto: k }), " · " + v])))]); }
    });
  }

  /* ======================= 10) Guía de primer uso ======================= */
  document.head.append(el("style", { texto: `
.fn-guia{position:fixed;z-index:1400;max-width:280px;padding:14px 16px;border-radius:14px;color:#fff;font:400 14px/1.45 var(--familia,Inter,system-ui,sans-serif);
  background:rgba(14,14,18,.96);box-shadow:inset 0 0 0 1px rgba(255,255,255,.2),0 20px 50px -18px rgba(0,0,0,.95);animation:fn-abre .4s cubic-bezier(.2,.8,.2,1)}
.fn-guia b{display:block;margin-bottom:4px;font-size:15px}.fn-guia .fn-fila{margin-top:10px}
.fn-guia .fn-boton{min-height:36px;font-size:14px;padding:0 14px}
.fn-foco{position:fixed;z-index:1390;border-radius:14px;pointer-events:none;box-shadow:0 0 0 2px #fff,0 0 0 9999px rgba(0,0,0,.45);transition:all .45s cubic-bezier(.2,.8,.2,1)}
@media (prefers-reduced-motion:reduce){.fn-guia{animation:none}.fn-foco{transition:none}}
` }));
  function guia(forzar) {
    try { if (!forzar && localStorage.getItem("fn-guia-vista")) return; } catch (e) {}
    const pasos = [[".riel, .visor .riel", T("Capas por tema", "Layers by topic"), T("Aquí eliges qué ver: riesgo, agua, bosque, la noche y más. Cada capa dice su fuente y su fecha.", "Choose what to see: risk, water, forest, night and more. Every layer shows its source and date.")],
      [".fn-lupa, .search", T("Busca un lugar", "Search a place"), T("Escribe una ciudad, un río o cualquier municipio, con o sin tildes.", "Type a city, a river or any municipality, with or without accents.")],
      ["#fn-tarjeta, #t-aqui", T("Herramientas nuevas", "New tools"), T("Comparte tu municipio por WhatsApp, mira la historia de un lugar o repite las últimas horas.", "Share your municipality on WhatsApp, see a place's history or replay the last hours.")]]
      .map(([sel, t, d]) => [document.querySelector(sel), t, d]).filter(([e]) => e && e.getBoundingClientRect().width > 0);
    if (!pasos.length) return;
    const foco = el("div", { class: "fn-foco", "aria-hidden": "true" }); let i = 0, caja = null;
    const fin = () => { foco.remove(); caja && caja.remove(); try { localStorage.setItem("fn-guia-vista", "1"); } catch (e) {} };
    const mostrar = () => {
      caja && caja.remove(); if (i >= pasos.length) return fin();
      const [elem, titulo, texto] = pasos[i], r = elem.getBoundingClientRect();
      Object.assign(foco.style, { left: r.left - 6 + "px", top: r.top - 6 + "px", width: r.width + 12 + "px", height: r.height + 12 + "px" });
      caja = el("div", { class: "fn-guia", role: "dialog", "aria-label": titulo }, [el("b", { texto: titulo }), el("span", { texto }),
        el("div", { class: "fn-fila" }, [el("button", { class: "fn-boton", type: "button", texto: i < pasos.length - 1 ? T(`Siguiente (${i + 1}/${pasos.length})`, `Next (${i + 1}/${pasos.length})`) : T("Listo", "Done"), onclick: () => { i++; mostrar(); } }),
          el("button", { class: "fn-boton", type: "button", texto: T("Saltar", "Skip"), onclick: fin })])]);
      document.body.append(caja);
      const w = caja.offsetWidth, h = caja.offsetHeight, derecha = r.right + 16 + w < innerWidth;
      caja.style.left = Math.max(12, Math.min(innerWidth - w - 12, derecha ? r.right + 16 : r.left)) + "px";
      caja.style.top = Math.max(12, Math.min(innerHeight - h - 12, derecha ? r.top : r.bottom + 14)) + "px";
      caja.querySelector("button").focus({ preventScroll: true });
    };
    document.body.append(foco); mostrar();
    addEventListener("keydown", function esc(e) { if (e.key === "Escape" && foco.isConnected) { fin(); removeEventListener("keydown", esc); } });
  }

  /* ---------- botones en el grupo «Herramientas» (o flotantes si no existe) ---------- */
  function instalar() {
    const vivoBtn = el("button", { id: "fn-vivo", type: "button", "aria-pressed": "false", class: (document.getElementById("t-aqui") || {}).className || "fn-boton", texto: T("En vivo: lo que pasa ahora", "Live: what's happening now") });
    vivoBtn.addEventListener("click", () => alternarVivo(vivoBtn));
    if (document.getElementById("t-aqui") && !document.getElementById("fn-vivo")) document.getElementById("t-aqui").parentElement.append(vivoBtn);
    const BOTONES = [["fn-tarjeta", T("Compartir por WhatsApp", "Share on WhatsApp"), abrirTarjeta], ["fn-historia", T("¿Qué pasó aquí?", "What happened here?"), modoHistoria], ["fn-repetir", T("Repetir las últimas horas", "Replay recent hours"), abrirRepeticion]];
    const ancla = document.getElementById("t-aqui");
    BOTONES.forEach(([id, nombre, fn]) => {
      if (document.getElementById(id)) return;
      const b = el("button", { id, type: "button", class: ancla ? ancla.className : "fn-boton", texto: nombre, onclick: fn });
      if (ancla && ancla.parentElement) ancla.parentElement.append(b);
    });
    addEventListener("keydown", (e) => { if (e.key === "Escape" && panelAbierto) { panelAbierto.remove(); panelAbierto = null; } });
    setTimeout(revisarCrisis, 2500);
    despejar(); setTimeout(despejar, 1500);   // por si el mapa o el buscador se crean un poco después
    setTimeout(() => { ondaAlLlegar(); atajos(); frescura(); }, 1600);
    setTimeout(() => guia(false), 4000);   // después de la entrada de cine
  }
  window.fnCDE = { dibujarVivo, alternarVivo, abrirTarjeta, modoHistoria, historia, abrirRepeticion, repetir, revisarCrisis };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", instalar) : setTimeout(instalar, 0);
})();
