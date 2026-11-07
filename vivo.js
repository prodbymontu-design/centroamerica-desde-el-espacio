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
    sistemas.forEach((sis) => sis.paso(dt, v));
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
        const escala = Math.min(1, MAX_AGUA / (total || 1));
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

  // ---------- Fuego: chispas que suben de cada foco y repaso de las 48 h
  const COLOR_CHISPA = ["rgba(255,241,194,A)", "rgba(255,179,71,A)", "rgba(255,90,60,A)"];
  function fuego(map, focos, alCambiar = () => {}) {
    montar(map);
    const fs = focos.map(([lat, lon, frp, hora]) => ({ ll: L.latLng(lat, lon), frp, t: Date.parse(hora), p: null }));
    const chispas = [], anillos = [], cometas = [];
    let repaso = null;

    const soltar = (f, n, fuerza = 1) => {
      for (let i = 0; i < n && chispas.length < MAX_CHISPAS; i++) {
        chispas.push({ x: f.p.x + azar(-2, 2), y: f.p.y - 5, vx: azar(-8, 8) * fuerza, vy: -azar(18, 40) * fuerza - f.frp * 0.4,
          vida: 0, max: azar(1, 2.2), fase: azar(0, 6.3), r: azar(0.8, 1.9) });
      }
    };
    const sis = {
      proyectar() { fs.forEach((f) => { f.p = map.latLngToLayerPoint(f.ll); }); cometas.length = 0; anillos.length = 0; },
      paso(dt, v) {
        // Lejos, menos chispas por foco: a escala de país se ven como brasas, no como humo.
        const cerca = tope((map.getZoom() - 5) / 5, 0.25, 1);
        if (repaso) avanzarRepaso();
        else if (!RM) for (const f of fs) if (dentro(f.p, v) && Math.random() < (0.5 + Math.min(f.frp, 40) / 10) * cerca * dt) soltar(f, 1);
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

  window.VIVO = { agua, fuego, reducido: RM };
})();
