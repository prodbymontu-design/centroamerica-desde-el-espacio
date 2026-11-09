// Centroamérica desde el espacio: animaciones del mapa (agua que corre río abajo, chispas de los
// focos y repaso de 48 h del fuego). Todo se dibuja en un solo <canvas>: cientos de partículas
// cuestan casi lo mismo que una. Las estelas salen de borrar un poco cada cuadro en vez de todo.
// Con «reducir movimiento» no hay partículas; el repaso del fuego sigue disponible porque lo
// lanza quien mira y se puede detener.
(() => {
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const MAX_AGUA = 1400, MAX_CHISPAS = 700, ESTELA = 0.16, MARGEN_PX = 60;
  const ENLACE_KM = 4, ENLACE_H = 24, REPASO_S = 12, PAUSA_FINAL_MS = 1500;
  const azar = (a, b) => a + Math.random() * (b - a);
  const tope = (v, a, b) => Math.min(b, Math.max(a, v));

  // ---------- Lienzo compartido
  let mapa = null, lienzo = null, ctx = null, origen = null, dpr = 1, raf = 0, antes = 0, enZoom = false;
  const sistemas = new Set();
  // Calidad adaptable: si dibujar un cuadro tarda más de COSTO_MAX_MS en promedio, se reduce la
  // cantidad de partículas (nunca por debajo de CALIDAD_MIN). Así un celular lento sigue fluido.
  const COSTO_MAX_MS = 8, CALIDAD_MIN = 0.3, CUADROS_PARA_BAJAR = 45;
  let calidad = 1, costoMedio = 0, cuadrosLentos = 0;

  function montar(map) {
    if (lienzo) return;
    mapa = map;
    // Entre los dibujos vectoriales (400) y los íconos (600): las chispas pasan sobre los ríos, bajo las llamas.
    const pane = map.getPane("vivo") || map.createPane("vivo");
    Object.assign(pane.style, { zIndex: 450, pointerEvents: "none" });
    lienzo = L.DomUtil.create("canvas", "lienzo-vivo", pane);
    ctx = lienzo.getContext("2d");
    map.on("resize", medir);
    map.on("move", limpiar);                 // al arrastrar, las estelas se borrarían corridas
    map.on("zoomstart", () => { enZoom = true; lienzo.style.opacity = 0; });
    map.on("zoomend", () => { sistemas.forEach((s) => s.proyectar()); });
    map.on("moveend", () => { limpiar(); sistemas.forEach((s) => s.repoblar?.()); enZoom = false; lienzo.style.opacity = 1; });
    document.addEventListener("visibilitychange", () => (document.hidden ? parar() : arrancar()));
    medir();
  }
  function medir() {
    const s = mapa.getSize();
    dpr = Math.min(2, devicePixelRatio || 1);
    lienzo.width = s.x * dpr; lienzo.height = s.y * dpr;
    lienzo.style.width = s.x + "px"; lienzo.style.height = s.y + "px";
    limpiar();
  }
  function limpiar() {
    origen = mapa.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(lienzo, origen);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, lienzo.width, lienzo.height);
  }
  function vista() {
    const s = mapa.getSize();
    return { x0: origen.x - MARGEN_PX, y0: origen.y - MARGEN_PX, x1: origen.x + s.x + MARGEN_PX, y1: origen.y + s.y + MARGEN_PX };
  }
  const dentro = (p, v) => p.x >= v.x0 && p.x <= v.x1 && p.y >= v.y0 && p.y <= v.y1;

  function cuadro(t) {
    raf = requestAnimationFrame(cuadro);
    const dt = Math.min(0.05, (t - (antes || t)) / 1000);
    antes = t;
    if (enZoom || !dt) return;
    const s = mapa.getSize();
    ctx.setTransform(dpr, 0, 0, dpr, -origen.x * dpr, -origen.y * dpr); // se dibuja en coordenadas de capa
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = `rgba(0,0,0,${ESTELA})`;
    ctx.fillRect(origen.x, origen.y, s.x, s.y);
    ctx.globalCompositeOperation = "lighter";
    const v = vista();
    const t0 = performance.now();
    sistemas.forEach((sis) => sis.paso(dt, v));
    costoMedio = costoMedio * 0.9 + (performance.now() - t0) * 0.1;
    cuadrosLentos = costoMedio > COSTO_MAX_MS ? cuadrosLentos + 1 : 0;
    if (cuadrosLentos > CUADROS_PARA_BAJAR && calidad > CALIDAD_MIN) {
      calidad = Math.max(CALIDAD_MIN, calidad * 0.75);
      cuadrosLentos = 0;
      sistemas.forEach((sis) => sis.repoblar?.());
    }
  }
  function arrancar() { if (!raf && sistemas.size && !document.hidden) { antes = 0; raf = requestAnimationFrame(cuadro); } }
  function parar() { cancelAnimationFrame(raf); raf = 0; }
  function sumar(sis) { sistemas.add(sis); sis.proyectar(); sis.repoblar?.(); arrancar(); }
  function sacar(sis) { sistemas.delete(sis); if (!sistemas.size) { parar(); limpiar(); } }

  // ---------- Agua: partículas que corren río abajo por los cauces de HydroSHEDS
  // factor[rio] = caudal de hoy / promedio de 14 días (GloFAS) en los ríos con punto de medición.
  function agua(map, datos, factor = {}) {
    if (RM) return { quitar() {} };
    montar(map);
    const tramos = datos.tramos.map(([abajo, q, rio, ...xy]) => {
      const ll = [];
      for (let i = 0; i < xy.length; i += 2) ll.push(L.latLng(xy[i + 1], xy[i]));
      const f = tope(factor[rio] ?? 1, 0.4, 3);
      return { abajo, q, rio, ll, f, vel: (12 + 9 * Math.log10(q)) * f, pts: null, acum: null, largo: 0, caja: null };
    });
    let parts = [];
    const posicion = (t, d) => {
      let i = 1;
      while (i < t.acum.length - 1 && t.acum[i] < d) i++;
      const a = t.pts[i - 1], b = t.pts[i], tramo = t.acum[i] - t.acum[i - 1] || 1, k = (d - t.acum[i - 1]) / tramo;
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    };
    let visibles = [];
    const sis = {
      proyectar() {
        for (const t of tramos) {
          t.pts = t.ll.map((ll) => map.latLngToLayerPoint(ll));
          t.acum = [0];
          for (let i = 1; i < t.pts.length; i++) t.acum.push(t.acum[i - 1] + t.pts[i].distanceTo(t.pts[i - 1]));
          t.largo = t.acum[t.acum.length - 1];
          const xs = t.pts.map((p) => p.x), ys = t.pts.map((p) => p.y);
          t.caja = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
        }
      },
      repoblar() {
        const v = vista();
        visibles = tramos.filter((t) => t.largo > 1 && t.caja.x1 >= v.x0 && t.caja.x0 <= v.x1 && t.caja.y1 >= v.y0 && t.caja.y0 <= v.y1);
        const densidad = (t) => 0.012 + 0.008 * Math.log10(t.q);
        const total = visibles.reduce((s, t) => s + t.largo * densidad(t), 0);
        const escala = Math.min(1, MAX_AGUA / (total || 1)) * calidad; // la calidad baja siempre, haya pocos o muchos ríos a la vista
        parts = [];
        for (const t of visibles) {
          const n = Math.round(t.largo * densidad(t) * escala + Math.random() * 0.5);
          for (let i = 0; i < n; i++) parts.push({ t, d: Math.random() * t.largo });
        }
      },
      paso(dt) {
        if (!parts.length) return;
        const lentas = new Path2D(), rapidas = new Path2D();
        for (const p of parts) {
          const a = posicion(p.t, p.d);
          p.d += p.t.vel * dt;
          let renace = false;
          while (p.d > p.t.largo) {
            const sig = tramos[p.t.abajo];
            if (sig && sig.largo > 1) { p.d -= p.t.largo; p.t = sig; }
            else { p.t = visibles[(Math.random() * visibles.length) | 0]; p.d = 0; renace = true; break; } // llegó al mar
          }
          if (renace) continue; // sin raya entre el mar y el nuevo punto de partida
          const b = posicion(p.t, p.d), ruta = p.t.f > 1.4 ? rapidas : lentas;
          ruta.moveTo(a.x, a.y); ruta.lineTo(b.x, b.y);
        }
        ctx.lineCap = "round";
        ctx.lineWidth = 1.6; ctx.strokeStyle = "rgba(127,176,240,.9)"; ctx.stroke(lentas);
        ctx.lineWidth = 2.2; ctx.strokeStyle = "rgba(200,230,255,1)"; ctx.stroke(rapidas);
      },
      quitar() { sacar(sis); },
    };
    sumar(sis);
    return sis;
  }

  // Junta los focos en celdas de pantalla y deja un halo por celda con fuego suficiente.
  // Con el borrado parcial el brillo se acumula ~6 veces: el alfa de cada cuadro es bajo.
  const CELDA_HALO_PX = 56, FRP_HALO_MIN = 8;
  function resplandores(fs) {
    const celdas = new Map();
    for (const f of fs) {
      const k = `${Math.floor(f.p.x / CELDA_HALO_PX)},${Math.floor(f.p.y / CELDA_HALO_PX)}`;
      const c = celdas.get(k) || { x: 0, y: 0, frp: 0, n: 0 };
      const w = f.frp + 0.5; // peso: un foco de 0 MW igual cuenta
      c.x += f.p.x * w; c.y += f.p.y * w; c.w = (c.w || 0) + w; c.frp += f.frp; c.n++;
      celdas.set(k, c);
    }
    return [...celdas.values()].filter((c) => c.frp >= FRP_HALO_MIN || c.n >= 3).map((c) => ({
      x: c.x / c.w, y: c.y / c.w, r: tope(24 + Math.sqrt(c.frp) * 7, 30, 110),
      a: tope(0.012 + c.frp / 3000, 0.012, 0.04), fase: azar(0, 6.3) }));
  }

  // ---------- Fuego: chispas que suben de cada foco y repaso de las 48 h
  const COLOR_CHISPA = ["rgba(255,241,194,A)", "rgba(255,179,71,A)", "rgba(255,90,60,A)"];
  function fuego(map, focos, alCambiar = () => {}) {
    montar(map);
    const fs = focos.map(([lat, lon, frp, hora]) => ({ ll: L.latLng(lat, lon), frp, t: Date.parse(hora), p: null }));
    const chispas = [], anillos = [], cometas = [];
    let repaso = null, halos = [], reloj = 0;

    const soltar = (f, n, fuerza = 1) => {
      for (let i = 0; i < n && chispas.length < MAX_CHISPAS; i++) {
        chispas.push({ x: f.p.x + azar(-2, 2), y: f.p.y - 5, vx: azar(-8, 8) * fuerza, vy: -azar(18, 40) * fuerza - f.frp * 0.4,
          vida: 0, max: azar(1, 2.2), fase: azar(0, 6.3), r: azar(0.8, 1.9) });
      }
    };
    const sis = {
      proyectar() {
        fs.forEach((f) => { f.p = map.latLngToLayerPoint(f.ll); });
        cometas.length = 0; anillos.length = 0;
        halos = resplandores(fs);
        for (const h of halos) {
          h.gr = ctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, h.r);
          h.gr.addColorStop(0, `rgba(255,120,50,${h.a.toFixed(3)})`);
          h.gr.addColorStop(1, "rgba(255,60,30,0)");
        }
      },
      paso(dt, v) {
        // Resplandor: un halo que respira sobre las zonas con más fuego (antes que las chispas, debajo).
        reloj += dt;
        for (const h of halos) {
          if (h.x < v.x0 - h.r || h.x > v.x1 + h.r || h.y < v.y0 - h.r || h.y > v.y1 + h.r) continue;
          ctx.globalAlpha = RM ? 1 : 0.75 + 0.25 * Math.sin(reloj * 1.4 + h.fase);
          ctx.fillStyle = h.gr;
          ctx.fillRect(h.x - h.r, h.y - h.r, h.r * 2, h.r * 2);
        }
        ctx.globalAlpha = 1;
        // Lejos, menos chispas por foco: a escala de país se ven como brasas, no como humo.
        const cerca = tope((map.getZoom() - 5) / 5, 0.25, 1);
        if (repaso) avanzarRepaso();
        else if (!RM) for (const f of fs) if (dentro(f.p, v) && Math.random() < (0.5 + Math.min(f.frp, 40) / 10) * cerca * calidad * dt) soltar(f, 1);
        const rutas = COLOR_CHISPA.map(() => []);
        for (let i = chispas.length - 1; i >= 0; i--) {
          const c = chispas[i];
          c.vida += dt;
          if (c.vida >= c.max) { chispas.splice(i, 1); continue; }
          c.vy *= 0.985;
          c.x += (c.vx + Math.sin(c.vida * 5 + c.fase) * 10) * dt;
          c.y += c.vy * dt;
          const k = c.vida / c.max;
          rutas[k < 0.3 ? 0 : k < 0.65 ? 1 : 2].push(c, 1 - k);
        }
        rutas.forEach((lista, j) => {
          for (let i = 0; i < lista.length; i += 2) {
            const c = lista[i];
            ctx.fillStyle = COLOR_CHISPA[j].replace("A", lista[i + 1].toFixed(2));
            ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, 6.283); ctx.fill();
          }
        });
        dibujarRepaso(dt);
      },
      quitar() { detener(); sacar(sis); },
      repasar() { repaso ? detener() : empezar(); },
      get repasando() { return !!repaso; },
    };

    // El repaso enciende cada foco a su hora. Une un foco con el anterior más cercano (≤ 4 km, ≤ 24 h):
    // muestra hacia dónde se movió la detección, no el recorrido exacto del fuego.
    function empezar() {
      const orden = [...fs].sort((a, b) => a.t - b.t);
      orden.forEach((f, i) => {
        f.encendido = false; f.previo = null;
        let mejor = Infinity;
        for (let j = 0; j < i; j++) {
          const g = orden[j];
          if (f.t - g.t > ENLACE_H * 36e5 || f.t === g.t) continue;
          const km = f.ll.distanceTo(g.ll) / 1000;
          if (km <= ENLACE_KM && km < mejor) { mejor = km; f.previo = g; }
        }
      });
      const t0 = orden[0]?.t ?? Date.now(), t1 = orden.at(-1)?.t ?? t0;
      repaso = { orden, t0, t1, ahora: t0, fin: 0, inicio: performance.now() };
      map.getContainer().classList.add("repaso");
      alCambiar({ activo: true, hora: t0 });
      arrancar();
    }
    function detener() {
      if (!repaso) return;
      repaso = null; cometas.length = 0; anillos.length = 0;
      map.getContainer().classList.remove("repaso");
      alCambiar({ activo: false });
    }
    function avanzarRepaso() {
      const r = repaso;
      if (r.ahora >= r.t1) {
        r.fin ||= performance.now();
        if (performance.now() - r.fin > PAUSA_FINAL_MS) detener();
        return;
      }
      // Con el reloj real: dura REPASO_S aunque el equipo dibuje pocos cuadros por segundo.
      r.ahora = r.t0 + (r.t1 - r.t0) * Math.min(1, (performance.now() - r.inicio) / (REPASO_S * 1000));
      for (const f of r.orden) {
        if (f.encendido || f.t > r.ahora) continue;
        f.encendido = true;
        if (!RM) { soltar(f, 10, 1.4); anillos.push({ f, edad: 0 }); }
        if (f.previo && !RM) cometas.push({ de: f.previo, a: f, edad: 0 });
      }
      alCambiar({ activo: true, hora: r.ahora });
    }
    function dibujarRepaso(dt) {
      if (!repaso) return;
      // Brasas: cada foco encendido brilla y se va apagando en 12 h de la historia.
      for (const f of repaso.orden) {
        if (!f.encendido) continue;
        const apagado = tope((repaso.ahora - f.t) / (12 * 36e5), 0, 1);
        // Con el borrado parcial de cada cuadro el brillo se acumula hasta ~alfa/ESTELA: alfa bajo.
        ctx.fillStyle = `rgba(255,${Math.round(150 - apagado * 90)},60,${(0.035 - apagado * 0.025).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(f.p.x, f.p.y, 2.5 + Math.min(f.frp, 40) / 10, 0, 6.283); ctx.fill();
      }
      for (let i = anillos.length - 1; i >= 0; i--) {
        const a = anillos[i];
        a.edad += dt;
        if (a.edad > 0.9) { anillos.splice(i, 1); continue; }
        ctx.strokeStyle = `rgba(255,170,80,${(0.35 * (1 - a.edad / 0.9)).toFixed(2)})`; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(a.f.p.x, a.f.p.y, 4 + a.edad * 26, 0, 6.283); ctx.stroke();
      }
      // Estela: un cometa de luz viaja del foco anterior al nuevo.
      ctx.lineCap = "round";
      for (let i = cometas.length - 1; i >= 0; i--) {
        const c = cometas[i];
        c.edad += dt;
        if (c.edad > 0.8) { cometas.splice(i, 1); continue; }
        const k = c.edad / 0.8, x = c.de.p.x + (c.a.p.x - c.de.p.x) * k, y = c.de.p.y + (c.a.p.y - c.de.p.y) * k;
        ctx.strokeStyle = "rgba(255,200,110,.85)"; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(x - (c.a.p.x - c.de.p.x) * 0.25, y - (c.a.p.y - c.de.p.y) * 0.25); ctx.lineTo(x, y); ctx.stroke();
      }
    }

    sumar(sis);
    return sis;
  }

  // ---------- Rejilla de pantalla: los datos de la cuadrícula se interpolan una vez por vista en
  // puntos cada REJILLA_PX; cada partícula solo lee la rejilla (mucho más barato que interpolar lat/lon).
  const REJILLA_PX = 24;
  function hacerRejilla(map, v, muestra, capas) {
    const rej = { x0: v.x0, y0: v.y0, cols: Math.ceil((v.x1 - v.x0) / REJILLA_PX) + 2, filas: Math.ceil((v.y1 - v.y0) / REJILLA_PX) + 2 };
    rej.capas = Array.from({ length: capas }, () => new Float32Array(rej.cols * rej.filas));
    rej.w = new Float64Array(capas);
    for (let f = 0; f < rej.filas; f++) for (let c = 0; c < rej.cols; c++) {
      const ll = map.layerPointToLatLng([rej.x0 + c * REJILLA_PX, rej.y0 + f * REJILLA_PX]), w = muestra(ll.lat, ll.lng);
      rej.capas.forEach((a, k) => { a[f * rej.cols + c] = w ? w[k] : NaN; });
    }
    return rej;
  }
  // Escribe en rej.w (se reusa: sin crear arreglos en cada cuadro) y lo devuelve; null fuera o sin dato.
  function leerRejilla(rej, x, y) {
    const fx = (x - rej.x0) / REJILLA_PX, fy = (y - rej.y0) / REJILLA_PX, c = Math.floor(fx), f = Math.floor(fy);
    if (c < 0 || f < 0 || c >= rej.cols - 1 || f >= rej.filas - 1) return null;
    const kx = fx - c, ky = fy - f, i = f * rej.cols + c, j = i + rej.cols;
    for (let k = 0; k < rej.capas.length; k++) {
      const a = rej.capas[k];
      rej.w[k] = (a[i] * (1 - kx) + a[i + 1] * kx) * (1 - ky) + (a[j] * (1 - kx) + a[j + 1] * kx) * ky;
    }
    return Number.isNaN(rej.w[0]) ? null : rej.w;
  }
  // Interpolación bilineal en la cuadrícula de Open-Meteo (de norte a sur y de oeste a este).
  // Las celdas vacías (tierra, en el oleaje) no cuentan; si pesan más de la mitad, no hay dato.
  function interpolador(d, capas) {
    return (lat, lon) => {
      const fx = (lon - d.oeste) / d.paso, fy = (d.norte - lat) / d.paso;
      if (fx < 0 || fy < 0 || fx >= d.columnas - 1 || fy >= d.filas - 1) return null;
      const c = Math.floor(fx), f = Math.floor(fy), kx = fx - c, ky = fy - f;
      const esquinas = [[f, c, (1 - kx) * (1 - ky)], [f, c + 1, kx * (1 - ky)], [f + 1, c, (1 - kx) * ky], [f + 1, c + 1, kx * ky]]
        .map(([ff, cc, peso]) => [ff * d.columnas + cc, peso]).filter(([i]) => capas[0][i] != null);
      const total = esquinas.reduce((s, [, peso]) => s + peso, 0);
      if (total < 0.5) return null;
      return capas.map((a) => esquinas.reduce((s, [i, peso]) => s + a[i] * peso, 0) / total);
    };
  }

  // ---------- Flujo: partículas que siguen un campo de vectores de la cuadrícula de Open-Meteo (u, v en m/s).
  // Lo usan el viento y las corrientes del mar. c: { u, v, pxPorMs, area, max, cortes: [a, b], colores: [3], ancho,
  // soloConDato } — con soloConDato las partículas nacen solo donde hay dato (el mar), como las olas.
  function flujo(map, d, c) {
    if (RM) return { quitar() {} };
    montar(map);
    const muestra = interpolador(d, [c.u, c.v]);
    let parts = [], rej = null;
    const nacer = (p, v) => {
      for (let intento = 0; intento < (c.soloConDato ? 6 : 1); intento++) {
        p.x = azar(v.x0, v.x1); p.y = azar(v.y0, v.y1);
        if (!c.soloConDato || !rej || leerRejilla(rej, p.x, p.y)) break;
      }
      p.edad = 0; p.max = azar(1.5, 4); return p;
    };
    const sis = {
      proyectar() { parts = []; },
      repoblar() {
        const v = vista();
        rej = hacerRejilla(map, v, muestra, 2);
        const conDato = c.soloConDato ? rej.capas[0].reduce((s, x) => s + (Number.isNaN(x) ? 0 : 1), 0) / rej.capas[0].length : 1;
        const n = Math.min(c.max, (conDato * (v.x1 - v.x0) * (v.y1 - v.y0)) / c.area) * calidad;
        parts = Array.from({ length: Math.round(n) }, () => { const p = nacer({}, v); p.edad = azar(0, p.max); return p; });
      },
      paso(dt, v) {
        const rutas = [new Path2D(), new Path2D(), new Path2D()];
        for (const p of parts) {
          p.edad += dt;
          const w = p.edad < p.max && leerRejilla(rej, p.x, p.y);
          if (!w || !dentro(p, v)) { nacer(p, v); continue; }
          const x = p.x + w[0] * c.pxPorMs * dt, y = p.y - w[1] * c.pxPorMs * dt, vel = Math.hypot(w[0], w[1]);
          const ruta = rutas[vel < c.cortes[0] ? 0 : vel < c.cortes[1] ? 1 : 2];
          ruta.moveTo(p.x, p.y); ruta.lineTo(x, y);
          p.x = x; p.y = y;
        }
        ctx.lineCap = "round"; ctx.lineWidth = c.ancho;
        c.colores.forEach((col, i) => { ctx.strokeStyle = col; ctx.stroke(rutas[i]); });
      },
      quitar() { sacar(sis); },
    };
    sumar(sis);
    return sis;
  }
  const MAX_VIENTO = 1500, PX_POR_MS = 7, AREA_POR_PARTICULA = 650;
  const viento = (map, d) => flujo(map, d, { u: d.u, v: d.v, pxPorMs: PX_POR_MS, area: AREA_POR_PARTICULA, max: MAX_VIENTO, cortes: [3, 7], ancho: 1.1,
    colores: ["rgba(220,230,245,.28)", "rgba(220,235,255,.5)", "rgba(170,230,255,.85)"] });
  // Corrientes del mar: van mucho más lento que el viento (décimas de m/s), así que se exagera la velocidad.
  const PX_POR_MS_CORRIENTE = 170, AREA_POR_CORRIENTE = 800, MAX_CORRIENTE = 1000;
  const corrientes = (map, d) => flujo(map, d, { u: d.corriente_u, v: d.corriente_v, pxPorMs: PX_POR_MS_CORRIENTE, area: AREA_POR_CORRIENTE,
    max: MAX_CORRIENTE, cortes: [0.1, 0.25], ancho: 1.6, soloConDato: true,
    colores: ["rgba(80,200,190,.3)", "rgba(90,225,205,.55)", "rgba(170,255,235,.85)"] });

  // ---------- Oleaje: frentes de ola (arcos) que avanzan en la dirección de las olas
  // d.u, d.v: vector unitario hacia donde van; d.altura en m; d.periodo en s. null en tierra.
  // Más alta la ola, más largo y claro el frente; más largo el periodo, más rápido avanza.
  const MAX_OLAS = 500, AREA_POR_OLA = 2200, OLA_ALTA_M = 2, OLA_MEDIA_M = 1;
  function olas(map, d) {
    if (RM) return { quitar() {} };
    montar(map);
    const muestra = interpolador(d, [d.altura, d.u, d.v, d.periodo.map((t, i) => t ?? (d.altura[i] == null ? null : 8))]);
    let crestas = [], rej = null;
    const nacer = (p, v) => {
      for (let intento = 0; intento < 6; intento++) {
        p.x = azar(v.x0, v.x1); p.y = azar(v.y0, v.y1);
        if (leerRejilla(rej, p.x, p.y)) break;
      }
      p.edad = 0; p.max = azar(2.5, 5); return p;
    };
    const sis = {
      proyectar() { crestas = []; },
      repoblar() {
        const v = vista();
        rej = hacerRejilla(map, v, muestra, 4);
        // Solo cuenta el mar a la vista: con poca costa en pantalla, pocas olas.
        const mar = rej.capas[0].reduce((s, h) => s + (Number.isNaN(h) ? 0 : 1), 0) / rej.capas[0].length;
        const n = Math.min(MAX_OLAS, (mar * (v.x1 - v.x0) * (v.y1 - v.y0)) / AREA_POR_OLA) * calidad;
        crestas = Array.from({ length: Math.round(n) }, () => { const p = nacer({}, v); p.edad = azar(0, p.max); return p; });
      },
      paso(dt, v) {
        const rutas = [new Path2D(), new Path2D(), new Path2D()];
        for (const p of crestas) {
          p.edad += dt;
          const w = p.edad < p.max && leerRejilla(rej, p.x, p.y);
          if (!w || !dentro(p, v)) { nacer(p, v); continue; }
          const h = w[0], u = w[1], vv = w[2], vel = 2 + w[3] * 0.9;
          p.x += u * vel * dt; p.y -= vv * vel * dt;
          // Sale y se apaga suave: el frente crece hasta la mitad de su vida y luego se encoge.
          const vida = Math.sin((Math.PI * p.edad) / p.max), largo = (6 + h * 9) * vida;
          // Normal al avance (u, -vv en pantalla); u y vv ya vienen casi unitarios.
          const m = Math.hypot(u, vv) || 1, nx = vv / m, ny = u / m;
          const ruta = rutas[h >= OLA_ALTA_M ? 2 : h >= OLA_MEDIA_M ? 1 : 0];
          ruta.moveTo(p.x - nx * largo, p.y - ny * largo);
          ruta.quadraticCurveTo(p.x + ny * largo * 0.5, p.y - nx * largo * 0.5, p.x + nx * largo, p.y + ny * largo);
        }
        ctx.lineCap = "round"; ctx.lineWidth = 1.4;
        ["rgba(120,200,230,.3)", "rgba(150,225,245,.5)", "rgba(215,248,255,.8)"].forEach((c, i) => { ctx.strokeStyle = c; ctx.stroke(rutas[i]); });
      },
      quitar() { sacar(sis); },
    };
    sumar(sis);
    return sis;
  }

  // ---------- Pulsos: ondas que salen de un punto. lista: [{ lat, lon, color: "r,g,b", radio, periodo, brillo }].
  const PULSO_ONDAS = 2;
  function pulsos(map, lista) {
    if (RM) return { quitar() {} };
    montar(map);
    const ps = lista.map((p) => ({ ...p, fase: Math.random() }));
    let t = 0;
    const sis = {
      proyectar() { ps.forEach((p) => { p.p = map.latLngToLayerPoint([p.lat, p.lon]); }); },
      paso(dt, v) {
        t += dt;
        ctx.lineWidth = 1.6;
        for (const p of ps) {
          if (!dentro(p.p, v)) continue;
          for (let k = 0; k < PULSO_ONDAS; k++) {
            const f = (t / p.periodo + p.fase + k / PULSO_ONDAS) % 1;
            ctx.strokeStyle = `rgba(${p.color},${(p.brillo * (1 - f) * 0.5).toFixed(3)})`;
            ctx.beginPath(); ctx.arc(p.p.x, p.p.y, 4 + p.radio * f, 0, 6.283); ctx.stroke();
          }
        }
      },
      quitar() { sacar(sis); },
    };
    sumar(sis);
    return sis;
  }
  // Sismos de la última semana: onda más grande con más magnitud; más viva y seguida cuanto más reciente.
  const SISMO_VIVO_H = 168;
  const COLOR_SISMO = (m) => (m >= 5 ? "255,77,77" : m >= 4 ? "255,138,69" : "245,208,107");
  const sismos = (map, lista) => pulsos(map, lista.filter((s) => s.horas < SISMO_VIVO_H).map((s) => ({
    lat: s.lat, lon: s.lon, color: COLOR_SISMO(s.mag), radio: 10 + s.mag * 7,
    periodo: s.horas < 24 ? 1.6 : s.horas < 72 ? 2.4 : 3.2, brillo: s.horas < 24 ? 0.9 : s.horas < 72 ? 0.6 : 0.35 })));

  // ---------- Humo de volcanes: partículas que suben del cráter, se abren y se apagan; un resplandor late abajo.
  // puntos: [{ lat, lon, fuerte }] (fuerte = actividad nueva: más humo y resplandor más vivo).
  const HUMO_POR_S = 7, HUMO_VIDA_S = 3.2, HUMO_SUBE_PX = 26, HUMO_DERIVA_PX = 9;
  function humo(map, puntos) {
    if (RM) return { quitar() {} };
    montar(map);
    let ps = [], t = 0;
    const granos = [];
    const sis = {
      proyectar() { ps = puntos.map((p) => ({ ...p, p: map.latLngToLayerPoint([p.lat, p.lon]) })); granos.length = 0; },
      paso(dt, v) {
        t += dt;
        for (const p of ps) {
          if (!dentro(p.p, v)) continue;
          let n = HUMO_POR_S * (p.fuerte ? 1.6 : 1) * calidad * dt;
          while (n > 0) { if (Math.random() < n) granos.push({ x: p.p.x + azar(-2, 2), y: p.p.y - 6, edad: 0, r: azar(1.5, 3) }); n -= 1; }
          // Resplandor del cráter
          const brillo = (p.fuerte ? 0.55 : 0.3) * (0.7 + 0.3 * Math.sin(t * 3 + p.p.x));
          const g = ctx.createRadialGradient(p.p.x, p.p.y - 6, 0, p.p.x, p.p.y - 6, 10);
          g.addColorStop(0, `rgba(255,140,60,${brillo.toFixed(3)})`); g.addColorStop(1, "rgba(255,140,60,0)");
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.p.x, p.p.y - 6, 10, 0, 6.283); ctx.fill();
        }
        const ruta = new Path2D();
        for (let i = granos.length - 1; i >= 0; i--) {
          const q = granos[i]; q.edad += dt;
          if (q.edad > HUMO_VIDA_S) { granos.splice(i, 1); continue; }
          const k = q.edad / HUMO_VIDA_S;
          q.y -= HUMO_SUBE_PX * dt * (1 - k * 0.6); q.x += HUMO_DERIVA_PX * dt * k;
          const r = q.r + k * 5;
          ruta.moveTo(q.x + r, q.y); ruta.arc(q.x, q.y, r, 0, 6.283);
        }
        ctx.fillStyle = "rgba(200,205,215,.07)"; ctx.fill(ruta);
      },
      quitar() { sacar(sis); },
    };
    sumar(sis);
    return sis;
  }

  // ---------- Rayos: destellos donde más caen (climatología). puntos: [{ lat, lon, peso }].
  // Cada destello es un rayo quebrado y un brillo que se apagan en ~0,3 s; la estela del lienzo los suaviza.
  const RAYOS_POR_S = 7, RAYO_VIDA_S = 0.28;
  function rayos(map, puntos) {
    if (RM) return { quitar() {} };
    montar(map);
    let ps = [], acum = [], total = 0;
    const vivos = [];
    const elegir = () => { const r = Math.random() * total; let a = 0, b = acum.length - 1; while (a < b) { const m = (a + b) >> 1; if (acum[m] < r) a = m + 1; else b = m; } return ps[a]; };
    const sis = {
      proyectar() {
        ps = puntos.map((p) => ({ ...p, p: map.latLngToLayerPoint([p.lat, p.lon]) }));
        total = 0; acum = ps.map((p) => (total += p.peso)); vivos.length = 0;
      },
      paso(dt, v) {
        let n = RAYOS_POR_S * calidad * dt;
        while (n > 0 && total) {
          if (Math.random() < n) { const p = elegir(); if (dentro(p.p, v)) {
            const x = p.p.x + azar(-8, 8), y = p.p.y + azar(-8, 8), quiebres = [[x, y - 22]];
            for (let k = 1; k <= 4; k++) quiebres.push([x + azar(-5, 5), y - 22 + k * 7]);
            vivos.push({ x, y, edad: 0, quiebres });
          } }
          n -= 1;
        }
        for (let i = vivos.length - 1; i >= 0; i--) {
          const r = vivos[i]; r.edad += dt;
          if (r.edad > RAYO_VIDA_S) { vivos.splice(i, 1); continue; }
          const a = 1 - r.edad / RAYO_VIDA_S;
          const g = ctx.createRadialGradient(r.x, r.y, 0, r.x, r.y, 18);
          g.addColorStop(0, `rgba(210,220,255,${(0.45 * a).toFixed(3)})`); g.addColorStop(1, "rgba(210,220,255,0)");
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(r.x, r.y, 18, 0, 6.283); ctx.fill();
          ctx.strokeStyle = `rgba(240,245,255,${(0.9 * a).toFixed(3)})`; ctx.lineWidth = 1.4; ctx.beginPath();
          r.quiebres.forEach(([qx, qy], k) => (k ? ctx.lineTo(qx, qy) : ctx.moveTo(qx, qy))); ctx.stroke();
        }
      },
      quitar() { sacar(sis); },
    };
    sumar(sis);
    return sis;
  }

  // ---------- Lluvia: gotas en diagonal sobre los municipios con lluvia pronosticada
  // zonas: [{ anillo: [[lat, lon], ...], mm }] (el polígono más grande de cada municipio).
  const MAX_GOTAS = 900, CAIDA_S = 0.35, SALPICA_S = 0.25;
  function lluvia(map, zonas) {
    if (RM) return { quitar() {} };
    montar(map);
    let zs = [];
    const gotas = [];
    const adentro = (x, y, pts) => {
      let si = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const a = pts[i], b = pts[j];
        if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) si = !si;
      }
      return si;
    };
    const sis = {
      proyectar() {
        gotas.length = 0;
        zs = zonas.map((z) => {
          const pts = z.anillo.map((ll) => map.latLngToLayerPoint(ll));
          const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
          const caja = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
          // Gotas por segundo: crece con la lluvia y con el tamaño del municipio en pantalla.
          return { pts, caja, ritmo: Math.min(60, (z.mm * 0.08 * (caja.x1 - caja.x0) * (caja.y1 - caja.y0)) / 1000) };
        });
      },
      paso(dt, v) {
        for (const z of zs) {
          const c = z.caja;
          if (c.x1 < v.x0 || c.x0 > v.x1 || c.y1 < v.y0 || c.y0 > v.y1) continue;
          let n = z.ritmo * calidad * dt;
          while (n > 0 && gotas.length < MAX_GOTAS) {
            if (Math.random() < n) {
              const x = azar(c.x0, c.x1), y = azar(c.y0, c.y1);
              if (adentro(x, y, z.pts)) gotas.push({ x, y, edad: 0 });
            }
            n -= 1;
          }
        }
        const caen = new Path2D(), salpican = new Path2D();
        for (let i = gotas.length - 1; i >= 0; i--) {
          const g = gotas[i];
          g.edad += dt;
          if (g.edad > CAIDA_S + SALPICA_S) { gotas.splice(i, 1); continue; }
          if (g.edad < CAIDA_S) {
            const k = 1 - g.edad / CAIDA_S, x = g.x - 9 * k, y = g.y - 26 * k; // cae en diagonal hasta su punto
            caen.moveTo(x - 2, y - 6); caen.lineTo(x, y);
          } else {
            const r = 1 + ((g.edad - CAIDA_S) / SALPICA_S) * 4;
            salpican.moveTo(g.x + r, g.y); salpican.ellipse(g.x, g.y, r, r * 0.45, 0, 0, 6.283);
          }
        }
        ctx.lineCap = "round"; ctx.lineWidth = 1.2;
        ctx.strokeStyle = "rgba(170,215,255,.8)"; ctx.stroke(caen);
        ctx.lineWidth = 0.8; ctx.strokeStyle = "rgba(170,215,255,.45)"; ctx.stroke(salpican);
      },
      quitar() { sacar(sis); },
    };
    sumar(sis);
    return sis;
  }

  // ---------- Entrada de cine: la cámara baja desde el espacio mientras la frontera se traza con luz
  // Solo en una visita sin vista compartida (#v=…), con la pestaña visible y sin «reducir movimiento».
  // Cualquier toque, rueda o tecla la salta.
  const ENTRADA_S = 3.2, ZOOM_ESPACIO = 3;
  function entrada(map, destino, zoom, trazos = []) {
    if (RM || document.hidden || /(^|[#&])v=/.test(location.hash)) return;
    const minimo = map.getMinZoom();
    map.setMinZoom(ZOOM_ESPACIO);
    map.setView(destino, ZOOM_ESPACIO, { animate: false });
    const caminos = trazos.map((t) => t.getElement?.()).filter(Boolean);
    caminos.forEach((c) => {
      const largo = c.getTotalLength();
      Object.assign(c.style, { transition: "none", strokeDasharray: largo, strokeDashoffset: largo });
      c.getBoundingClientRect(); // fija el estado inicial antes de animar
      Object.assign(c.style, { transition: `stroke-dashoffset ${ENTRADA_S * 0.9}s cubic-bezier(.4,0,.2,1) .3s`, strokeDashoffset: 0 });
    });
    const EVENTOS = ["pointerdown", "wheel", "keydown", "touchstart"];
    let listo = false;
    const fin = () => {
      if (listo) return;
      listo = true;
      EVENTOS.forEach((e) => removeEventListener(e, saltar, true));
      caminos.forEach((c) => Object.assign(c.style, { transition: "", strokeDasharray: "", strokeDashoffset: "" }));
      map.setMinZoom(minimo);
    };
    const saltar = () => { if (listo) return; map.stop(); map.setView(destino, zoom, { animate: false }); if (typeof aterrizar === "function") aterrizar(true); fin(); };
    EVENTOS.forEach((e) => addEventListener(e, saltar, { capture: true, once: true }));
    map.once("zoomend", () => setTimeout(fin, 50));
    // Durante el vuelo no se piden mosaicos de los zooms intermedios (se ven menos de un segundo y
    // multiplicaban las descargas): se agranda la imagen del espacio y al aterrizar se carga la vista final.
    const GL = L.GridLayer.prototype, actualizar = GL._update;
    GL._update = function (c) { const m = this._map; if (m && m._vuelo && Math.round(m.getZoom()) > ZOOM_ESPACIO) return; return actualizar.call(this, c); };
    map._vuelo = true;
    const aterrizar = (forzar) => { if (!map._vuelo) return; if (forzar !== true && Math.abs(map.getZoom() - zoom) > 0.01) { map.once("zoomend", aterrizar); return; } map._vuelo = false; GL._update = actualizar; map.eachLayer((l) => { if (l instanceof L.GridLayer && l._map) l._update(); }); };
    map.once("zoomend", aterrizar);
    map.flyTo(destino, zoom, { duration: ENTRADA_S, easeLinearity: 0.15 });
    // Red de seguridad: si el navegador frena la animación (pestaña en segundo plano), se llega igual.
    setTimeout(saltar, (ENTRADA_S + 2) * 1000);
  }

  // calidad y costoMs: solo lectura, para comprobar el ajuste automático desde la consola.
  window.VIVO = { agua, fuego, viento, corrientes, olas, sismos, pulsos, humo, rayos, lluvia, entrada, reducido: RM, get calidad() { return calidad; }, get costoMs() { return costoMedio; } };
})();
