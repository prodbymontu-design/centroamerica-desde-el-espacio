// glifos.js — biblioteca de símbolos del mapa: cada tipo de elemento tiene su propio dibujo (nada de círculos).
// L.glifo(latlng, opciones) funciona igual que L.circleMarker (mismas opciones, tooltips, setStyle, setRadius,
// SVG o canvas) y añade { forma: "<nombre>" }. Las formas se definen en una caja de −1 a 1 (y hacia abajo) y se
// escalan con el radio. Con fill-rule evenodd, un subtrazado dentro de otro se ve como hueco (anillos, ventanas).
// También exporta L.glifoSVG(forma, tamaño, relleno, borde) para usar el mismo dibujo dentro de un L.divIcon.
(function () {
  if (!window.L || L.glifo) return;

  // Cada forma: [trazo en coordenadas unitarias, factor de tamaño respecto al radio]
  const FORMAS = {
    // Cuadro de esquinas suaves y rombo: el lenguaje base del sitio (se conservan por compatibilidad)
    cuadro: [null, 0.9],
    rombo: ["M0 -1L1 0L0 1L-1 0Z", 1.3],
    // Sismo: epicentro con onda (rombo hueco y núcleo)
    sismo: ["M0 -1L1 0L0 1L-1 0Z M0 -0.64L-0.64 0L0 0.64L0.64 0Z M0 -0.3L0.3 0L0 0.3L-0.3 0Z", 1.45],
    // Hospital: cruz médica de brazos anchos
    hospital: ["M-0.34 -1H0.34V-0.34H1V0.34H0.34V1H-0.34V0.34H-1V-0.34H-0.34Z", 1.25],
    // Clínica o centro de salud: placa con la cruz calada
    clinica: ["M-0.72 -1H0.72Q1 -1 1 -0.72V0.72Q1 1 0.72 1H-0.72Q-1 1 -1 0.72V-0.72Q-1 -1 -0.72 -1Z M-0.18 -0.62V-0.18H-0.62V0.18H-0.18V0.62H0.18V0.18H0.62V-0.18H0.18V-0.62Z", 1.1],
    // Escuela: birrete (tablero y copa)
    escuela: ["M-1 -0.3L0 -0.8L1 -0.3L0 0.2Z M-0.56 0.02V0.5C-0.56 0.86 0.56 0.86 0.56 0.5V0.02L0 0.3Z M0.84 -0.22H0.96V0.42H0.84Z", 1.3],
    // Fuego: llama de dos lenguas
    llama: ["M0.05 -1C0.5 -0.5 0.85 -0.15 0.8 0.35C0.76 0.78 0.42 1 0 1C-0.42 1 -0.78 0.78 -0.8 0.33C-0.82 -0.05 -0.55 -0.3 -0.38 -0.62C-0.25 -0.32 -0.12 -0.28 -0.05 -0.5C0.05 -0.7 0.08 -0.82 0.05 -1Z M0 0.15C0.25 0.35 0.32 0.55 0.24 0.72C0.16 0.86 -0.16 0.86 -0.24 0.72C-0.32 0.55 -0.2 0.38 0 0.15Z", 1.35],
    // Volcán: cono con cráter y penacho
    volcan: ["M-1 0.9L-0.28 -0.45L-0.12 -0.28H0.12L0.28 -0.45L1 0.9Z M0 -1.05L0.14 -0.86L0 -0.68L-0.14 -0.86Z", 1.3],
    // Agua: gota
    gota: ["M0 -1C0.34 -0.46 0.74 -0.06 0.74 0.32C0.74 0.73 0.4 1 0 1C-0.4 1 -0.74 0.73 -0.74 0.32C-0.74 -0.06 -0.34 -0.46 0 -1Z", 1.3],
    // Luz de ciudad: destello de cuatro puntas
    destello: ["M0 -1C0.09 -0.28 0.28 -0.09 1 0C0.28 0.09 0.09 0.28 0 1C-0.09 0.28 -0.28 0.09 -1 0C-0.28 -0.09 -0.09 -0.28 0 -1Z", 1.5],
    // Cielo oscuro: estrella de cinco puntas
    estrella: [null, 1.35],
    // Satélite: cuerpo y dos paneles
    satelite: ["M-1 -0.24H-0.46V0.24H-1Z M0.46 -0.24H1V0.24H0.46Z M-0.32 -0.34H0.32V0.34H-0.32Z M-0.46 -0.05H-0.32V0.05H-0.46Z M0.32 -0.05H0.46V0.05H0.32Z", 1.6],
    // Alerta: triángulo con signo de admiración calado
    aviso: ["M0 -1L1 0.86H-1Z M-0.11 -0.36H0.11L0.07 0.3H-0.07Z M-0.1 0.44H0.1V0.64H-0.1Z", 1.35],
    // Albergue: casa con puerta
    casa: ["M0 -1L1 -0.08H0.72V0.92H-0.72V-0.08H-1Z M-0.2 0.92V0.34H0.2V0.92Z", 1.25],
    // Bosque: hoja con nervadura
    hoja: ["M-0.88 0.88C-0.92 -0.22 -0.2 -0.92 0.92 -0.92C0.92 0.2 0.22 0.9 -0.88 0.88Z M-0.7 0.7L0.6 -0.6L0.66 -0.54L-0.64 0.76Z", 1.3],
    // Lugar: alfiler con ventana
    pin: ["M0 1C-0.3 0.55 -0.72 0.16 -0.72 -0.26C-0.72 -0.7 -0.38 -1 0 -1C0.38 -1 0.72 -0.7 0.72 -0.26C0.72 0.16 0.3 0.55 0 1Z M0 -0.56L0.26 -0.3L0 -0.04L-0.26 -0.3Z", 1.4],
    // Apagón: bombilla
    bombilla: ["M0 -1C0.52 -1 0.8 -0.62 0.8 -0.26C0.8 0.1 0.46 0.3 0.4 0.52H-0.4C-0.46 0.3 -0.8 0.1 -0.8 -0.26C-0.8 -0.62 -0.52 -1 0 -1Z M-0.36 -0.5L-0.15 0.06L0 -0.26L0.15 0.06L0.36 -0.5L0.21 -0.55L0.13 -0.3L0 -0.6L-0.13 -0.3L-0.21 -0.55Z M-0.36 0.64H0.36V0.8H-0.36Z M-0.24 0.88H0.24V1H-0.24Z", 1.3],
    // Área protegida: escudo
    escudo: ["M0 -1L0.86 -0.7V-0.02C0.86 0.5 0.46 0.84 0 1C-0.46 0.84 -0.86 0.5 -0.86 -0.02V-0.7Z M0 -0.58L0.46 -0.42V0C0.46 0.28 0.26 0.48 0 0.58Z", 1.25],
    // Vértice de medición: mira (anillo cuadrado con centro)
    mira: ["M-1 -1H1V1H-1Z M-0.6 -0.6V0.6H0.6V-0.6Z M-0.24 -0.24H0.24V0.24H-0.24Z", 0.95],
    // Respuesta a una pregunta: marcador de dato (rombo con barra)
    dato: ["M0 -1L1 0L0 1L-1 0Z M-0.42 -0.1H0.42V0.1H-0.42Z", 1.35],
  };
  // Estrellas calculadas: puntas, radio interior y giro
  const estrellaN = (n, rin, giro = 0, escala = 1) => {
    let d = "";
    for (let k = 0; k < 2 * n; k++) {
      const r = (k % 2 ? rin : 1) * escala, a = -Math.PI / 2 + giro + (k * Math.PI) / n;
      d += `${k ? "L" : "M"}${(r * Math.cos(a)).toFixed(3)} ${(r * Math.sin(a)).toFixed(3)}`;
    }
    return d + "Z";
  };
  FORMAS.estrella[0] = estrellaN(5, 0.42);
  // Sequía: sol de ocho rayos con el centro calado
  FORMAS.sol = [estrellaN(8, 0.62) + " " + estrellaN(8, 1, Math.PI / 8, 0.36), 1.35];
  // Policía: placa de seis puntas con centro calado
  FORMAS.placa = [estrellaN(6, 0.58) + " " + estrellaN(6, 1, 0, 0.3), 1.35];
  // Ciclón tropical: ojo hexagonal y dos brazos (se rellena con nonzero para que los brazos no se calen)
  FORMAS.ciclon = ["M0.44 0L0.22 0.38L-0.22 0.38L-0.44 0L-0.22 -0.38L0.22 -0.38Z"
    + " M0.44 0C0.5 -0.66 0.02 -1.04 -0.7 -1C-0.42 -0.64 -0.16 -0.46 0.22 -0.38Z"
    + " M-0.44 0C-0.5 0.66 -0.02 1.04 0.7 1C0.42 0.64 0.16 0.46 -0.22 0.38Z", 1.35, "nonzero"];
  // Bomberos: la misma llama
  FORMAS.bomberos = FORMAS.llama;

  // Escala un trazo unitario a píxeles alrededor de (x, y) con medio lado h
  const escalar = (d, x, y, h) => d.replace(/([MLHVCQZ])([^MLHVCQZ]*)/g, (_, c, args) => {
    const n = (args.match(/-?\d*\.?\d+/g) || []).map(Number);
    const px = (v) => (x + v * h).toFixed(1), py = (v) => (y + v * h).toFixed(1);
    if (c === "H") return c + n.map(px).join(" ");
    if (c === "V") return c + n.map(py).join(" ");
    return c + n.map((v, i) => (i % 2 ? py(v) : px(v))).join(" ");
  });
  const cuadroSuave = (x, y, h) => {
    const k = Math.min(h * 0.45, 4);
    return `M${x - h + k},${y - h}H${x + h - k}Q${x + h},${y - h} ${x + h},${y - h + k}V${y + h - k}Q${x + h},${y + h} ${x + h - k},${y + h}`
      + `H${x - h + k}Q${x - h},${y + h} ${x - h},${y + h - k}V${y - h + k}Q${x - h},${y - h} ${x - h + k},${y - h}Z`;
  };
  const forma = (layer) => FORMAS[layer.options.forma] || FORMAS.cuadro;
  const medida = (layer) => {
    const r = Math.max(Math.round(layer._radius), 1), f = forma(layer)[1];
    return layer.options.forma === "rombo" ? Math.max(r, 3) * f : Math.max(r, 2) * f;
  };
  const trazo = (layer) => {
    const p = layer._point, h = medida(layer), t = forma(layer)[0];
    return t ? escalar(t, p.x, p.y, h) : cuadroSuave(p.x, p.y, h);
  };

  L.Glifo = L.CircleMarker.extend({
    options: { forma: "cuadro", fillRule: "evenodd" },
    _updatePath: function () { this._renderer._updateGlifo(this); },
  });
  L.glifo = function (latlng, opciones) { return new L.Glifo(latlng, opciones); };
  L.glifo.formas = Object.keys(FORMAS);

  L.SVG.include({ _updateGlifo: function (layer) {
    this._setPath(layer, trazo(layer));
    if (layer._path) layer._path.setAttribute("fill-rule", forma(layer)[2] || layer.options.fillRule || "evenodd");
  } });
  L.Canvas.include({
    _updateGlifo: function (layer) {
      if (!this._drawing || (layer._empty && layer._empty())) return;
      const ctx = this._ctx, o = layer.options, P = new Path2D(trazo(layer));
      if (o.fill) {
        ctx.globalAlpha = o.fillOpacity;
        ctx.fillStyle = o.fillColor || o.color;
        ctx.fill(P, forma(layer)[2] || o.fillRule || "evenodd");
      }
      if (o.stroke && o.weight !== 0) {
        if (ctx.setLineDash) ctx.setLineDash((layer.options && layer._dashArray) || []);
        ctx.globalAlpha = o.opacity;
        ctx.lineWidth = o.weight;
        ctx.strokeStyle = o.color;
        ctx.lineCap = o.lineCap;
        ctx.lineJoin = o.lineJoin;
        ctx.stroke(P);
      }
    },
  });

  // El mismo dibujo como SVG suelto, para L.divIcon o leyendas: L.glifoSVG("hospital", 20, "#FF5A7A", "#04060A")
  L.glifoSVG = function (nombre, tam, relleno, borde, grosor) {
    const f = FORMAS[nombre] || FORMAS.cuadro, c = tam / 2, h = c - (grosor || 1) * 0.8;
    const d = f[0] ? escalar(f[0], c, c, h) : cuadroSuave(c, c, h);
    return `<svg viewBox="0 0 ${tam} ${tam}" width="${tam}" height="${tam}" aria-hidden="true" style="overflow:visible;display:block">`
      + `<path d="${d}" fill-rule="${f[2] || "evenodd"}" style="fill:${relleno};stroke:${borde || "#04060A"};stroke-width:${grosor || 1};stroke-linejoin:round"/></svg>`;
  };

  // Flecha de viento, oleaje y corrientes: punta de flecha con cola, en vez del carácter «↑»
  L.flechaSVG = function (grados, tam) {
    const t = tam || 18;
    return `<svg class="flecha-svg" viewBox="0 0 18 18" width="${t}" height="${t}" aria-hidden="true" style="display:block;transform:rotate(${Math.round(grados)}deg)">`
      + `<path d="M9 1.5L14.2 9.2L10.4 8.1V16.5H7.6V8.1L3.8 9.2Z" fill="currentColor" stroke="#04060A" stroke-width=".9" stroke-linejoin="round"/></svg>`;
  };
})();
