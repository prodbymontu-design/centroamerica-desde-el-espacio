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

  // ================= Barra de herramientas =================
  const css = document.createElement("style");
  css.textContent = `
    .tools{display:flex;flex-wrap:wrap;gap:8px;padding:10px 12px;background:#0D1A36;border-top:1px solid #24365C}
    .tools .btn[aria-pressed="true"]{border-color:#F5A623;box-shadow:inset 0 0 0 2px #F5A623}
    .tools-msg{padding:0 12px 10px;margin:0;font-size:.85rem;color:#C9D6EC;background:#0D1A36}
    .tools-msg:empty{display:none}
    .quake-panel{display:none;align-items:center;gap:10px;padding:0 12px 12px;font-size:.88rem;color:#E6ECF5;background:#0D1A36}
    .quake-panel output{font-weight:700;color:#F5A623;min-width:3em}
    .quake-panel.on{display:flex}
    .quake-panel input{flex:1;accent-color:var(--accent);min-height:44px}
    .ficha-punto dl{display:grid;grid-template-columns:auto auto;gap:2px 12px;margin:6px 0}
    .ficha-punto dt{color:#55627A}.ficha-punto dd{margin:0;font-weight:600;text-align:right}
    .print-only{display:none}
    @media print{
      header.top .btn,#nav,#menu,.tools,.tools-msg,.quake-panel,.sections,#lists,.leaflet-control-zoom{display:none!important}
      .layout,main.layout{display:block!important}
      #map{height:640px!important;width:100%!important;break-inside:avoid}
      .print-only{display:block;font-size:.85rem;margin:8px 0}
      body{background:#fff!important}
    }`;
  document.head.appendChild(css);

  const nota = $("mapnote");
  const barra = document.createElement("div");
  barra.className = "tools";
  barra.setAttribute("role", "toolbar");
  barra.setAttribute("aria-label", "Herramientas del mapa");
  barra.innerHTML = `
    <button class="btn" type="button" id="t-compartir">Copiar enlace de esta vista</button>
    <button class="btn" type="button" id="t-aqui" aria-pressed="false">¿Qué hay aquí?</button>
    <button class="btn" type="button" id="t-sismos" aria-pressed="false">Sismos fuertes desde 1900</button>
    <button class="btn" type="button" id="t-bajar">Descargar capas visibles</button>
    <button class="btn" type="button" id="t-imprimir">Imprimir mapa</button>`;
  const msg = document.createElement("p");
  msg.className = "tools-msg";
  msg.setAttribute("aria-live", "polite");
  const panelSismos = document.createElement("div");
  panelSismos.className = "quake-panel";
  panelSismos.innerHTML = `<label for="t-anio">Hasta</label><input type="range" id="t-anio" min="1900" max="${new Date().getFullYear()}" step="1"><output id="t-anio-v"></output>`;
  nota.after(barra, msg, panelSismos);
  const avisar = (t) => { msg.textContent = t; };

  // ================= Compartir esta vista =================
  // #v=lat,lon,zoom&c=capa1,capa2: abre el mismo encuadre con las mismas capas.
  const capasActivas = () => Object.keys(REG).filter((id) => $("chk-" + id)?.checked);
  function escribirHash() {
    const c = map.getCenter();
    const h = `#v=${c.lat.toFixed(4)},${c.lng.toFixed(4)},${map.getZoom()}&c=${capasActivas().join(",")}`;
    history.replaceState(null, "", h);
  }
  function leerHash() {
    const q = new URLSearchParams(location.hash.slice(1));
    const v = (q.get("v") || "").split(",").map(Number);
    // Sin animación: en una pestaña en segundo plano la animación se pausa y el mapa no se movería.
    if (v.length === 3 && v.every(Number.isFinite)) map.setView([v[0], v[1]], v[2], { animate: false });
    if (!q.has("c")) return;
    const quiero = new Set(q.get("c").split(",").filter((id) => REG[id]));
    for (const id of Object.keys(REG)) {
      const chk = $("chk-" + id);
      if (chk && chk.checked !== quiero.has(id)) { chk.checked = quiero.has(id); chk.dispatchEvent(new Event("change")); }
    }
  }
  leerHash();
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

  // ================= ¿Qué hay aquí? =================
  // Carga una sola vez municipios, lluvia y las copias de OSM; todo sale de archivos del sitio.
  let datos = null;
  const cargar = (u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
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
    const lugar = (c, t) => (c ? `${esc(c.e.tags?.name || t)} · ${num(c.d, 1)} km` : "sin dato");
    pop.setContent(`<div class="ficha-punto">
      <b>${f ? esc(f.properties.n) : "Fuera de Honduras y El Salvador"}</b>${f ? `<span style="color:#55627A"> · ${f.properties.p === "SV" ? "distrito" : "municipio"}</span>` : ""}
      <dl>${f ? fila("Lluvia de mañana (modelo)", ll ? `${num(ll[1]?.[0], 1)} mm` : "sin dato") + fila("Población 2025 (modelo)", num(m.pob)) : ""}
        ${fila("Escuela más cercana (OSM)", lugar(cercano(d.escuelas, p), "Escuela sin nombre"))}
        ${fila("Salud más cercana (OSM)", lugar(cercano(d.salud, p), "Centro sin nombre"))}</dl>
      <small style="color:#55627A">Distancia en línea recta. OSM puede estar incompleto. No indica si la zona se inunda.</small>
      ${f ? `<br><a href="municipios.html">Ver la ficha completa del municipio</a>` : ""}</div>`);
  });

  // ================= Sismos fuertes desde 1900 =================
  const USGS = "https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&starttime=1900-01-01&minmagnitude=6&minlatitude=11.5&maxlatitude=17.8&minlongitude=-92.5&maxlongitude=-82.5&orderby=time-asc";
  let sismos = null, capaSismos = null;
  const anio = $("t-anio"), anioV = $("t-anio-v");
  function dibujarSismos() {
    const hasta = +anio.value;
    anioV.textContent = hasta;
    capaSismos?.remove();
    const visibles = sismos.features.filter((f) => new Date(f.properties.time).getFullYear() <= hasta);
    capaSismos = L.layerGroup(visibles.map((f) => {
      const [lon, lat, prof] = f.geometry.coordinates, M = f.properties.mag, y = new Date(f.properties.time).getFullYear();
      return L.circleMarker([lat, lon], { radius: 3 + (M - 5.5) * 6, color: "#fff", weight: 1, fillColor: y >= 2000 ? "#FF4D4D" : y >= 1950 ? "#F5A623" : "#9AA8C0", fillOpacity: 0.8 })
        .bindTooltip(`M ${M.toFixed(1)} · ${y} · ${Math.round(prof)} km de profundidad<br>${esc(f.properties.place || "")}`);
    })).addTo(map);
    avisar(`${visibles.length} sismos de magnitud 6 o más entre 1900 y ${hasta} (USGS) en Honduras, El Salvador y alrededores, incluida la fosa del Pacífico. Gris: antes de 1950 · ámbar: 1950–1999 · rojo: desde 2000. Los registros antiguos son menos completos.`);
  }
  $("t-sismos").onclick = async () => {
    const on = $("t-sismos").getAttribute("aria-pressed") !== "true";
    $("t-sismos").setAttribute("aria-pressed", String(on));
    panelSismos.classList.toggle("on", on);
    if (!on) { capaSismos?.remove(); capaSismos = null; avisar(""); return; }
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

  // ================= Imprimir =================
  const pie = document.createElement("p");
  pie.className = "print-only";
  nota.before(pie);
  $("t-imprimir").onclick = () => {
    pie.textContent = `Impreso el ${new Date().toLocaleString("es")} desde ${location.href}. Capas: ${capasActivas().map((id) => REG[id].name).join(", ") || "ninguna"}. No es un sistema oficial de alerta: siga a COPECO o a Protección Civil.`;
    map.invalidateSize();
    setTimeout(() => window.print(), reducido ? 0 : 300);
  };
})();
