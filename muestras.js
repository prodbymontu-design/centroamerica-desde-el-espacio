// Centroamérica desde el espacio: lee mapas de clases de NASA GIBS por el color de sus mosaicos.
// GIBS permite leer sus imágenes desde el navegador (CORS), así que un <canvas> da el color de cada
// píxel y la paleta publicada de la capa lo traduce a su clase. Lo usan plataforma.html (herramientas.js)
// y municipios.html. Para cada municipio se toman puntos dentro de su polígono: una rejilla de n×n
// (rápido, para cientos de municipios) o un punto por píxel de la imagen (para un solo municipio).
(() => {
  const GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/";
  const LADO = 256, TOLERANCIA = 30;
  const mosaicos = new Map();

  function mosaico(url) {
    if (!mosaicos.has(url)) mosaicos.set(url, new Promise((ok) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        const c = document.createElement("canvas"); c.width = c.height = LADO;
        const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0);
        ok(g.getImageData(0, 0, LADO, LADO).data);
      };
      img.onerror = () => ok(null);
      img.src = url;
    }));
    return mosaicos.get(url);
  }
  // Píxel global (Web Mercator) de un punto en el zoom z.
  function pixel(lat, lon, z) {
    const n = 2 ** z * LADO, r = (lat * Math.PI) / 180;
    return [((lon + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n];
  }
  async function claseEn(capa, lat, lon) {
    const [px, py] = pixel(lat, lon, capa.z);
    const datos = await mosaico(capa.url(capa.z, Math.floor(py / LADO), Math.floor(px / LADO)));
    if (!datos) return null;
    const i = ((Math.floor(py) % LADO) * LADO + (Math.floor(px) % LADO)) * 4;
    if (!datos[i + 3]) return null;
    // El color más parecido de la paleta: el navegador puede correr un poco los colores al dibujar.
    let clase = null, mejor = TOLERANCIA;
    for (const [[r, g, b], c] of capa.paleta) {
      const d = Math.abs(datos[i] - r) + Math.abs(datos[i + 1] - g) + Math.abs(datos[i + 2] - b);
      if (d < mejor) { mejor = d; clase = c; }
    }
    return clase;
  }
  const dentro = (x, y, pols) => pols.some((pol) => {
    let adentro = false;
    for (const anillo of pol) for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
      const [xi, yi] = anillo[i], [xj, yj] = anillo[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) adentro = !adentro;
    }
    return adentro;
  });
  // Puntos [lat, lon] dentro del municipio: rejilla de n×n o, sin n, uno por píxel del zoom de la capa.
  function puntos(f, capa, n) {
    const pols = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    const xs = pols.flatMap((p) => p[0].map((c) => c[0])), ys = pols.flatMap((p) => p[0].map((c) => c[1]));
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const paso = 360 / (LADO * 2 ** capa.z);
    const nx = n || Math.max(1, Math.round((x1 - x0) / paso)), ny = n || Math.max(1, Math.round((y1 - y0) / (paso * Math.cos((((y0 + y1) / 2) * Math.PI) / 180))));
    const lista = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const x = x0 + ((i + 0.5) / nx) * (x1 - x0), y = y0 + ((j + 0.5) / ny) * (y1 - y0);
      if (dentro(x, y, pols)) lista.push([y, x]);
    }
    return lista.length ? lista : [[(y0 + y1) / 2, (x0 + x1) / 2]];
  }
  // Clases leídas en el municipio (sin los puntos sin dato).
  async function clases(capa, f, n) {
    return (await Promise.all(puntos(f, capa, n).map(([la, lo]) => claseEn(capa, la, lo)))).filter((c) => c != null);
  }
  const paleta = (o) => Object.entries(o).map(([k, c]) => [k.split(",").map(Number), c]);

  // Amenaza de deslizamientos (SEDAC NDH, modelo de 2000): clases 2 (muy baja) a 9 (muy alta).
  const LADERAS = {
    z: 7, url: (z, y, x) => `${GIBS}NDH_Landslide_Hazard_Distribution_2000/default/default/GoogleMapsCompatible_Level7/${z}/${y}/${x}.png`,
    paleta: paleta({ "254,254,254": 2, "255,254,204": 3, "255,237,160": 4, "254,217,118": 5, "254,178,76": 6, "253,141,60": 7, "252,78,32": 8, "177,0,38": 9 }),
    nombre: { 2: "muy baja", 3: "baja", 4: "baja a moderada", 5: "moderada", 6: "media", 7: "media a alta", 8: "alta", 9: "muy alta" },
  };
  // Inundación de los últimos 3 días (NASA LANCE MODIS): agua normal, inundación recurrente, inundación, sin dato (nubes).
  // El píxel de 0,0,1 es «sin agua» y viene transparente; se lee como null.
  const INUNDACION = {
    z: 8, url: (z, y, x) => `${GIBS}MODIS_Combined_Flood_3-Day/default/default/GoogleMapsCompatible_Level9/${z}/${y}/${x}.png`,
    paleta: paleta({ "50,210,245": "agua", "255,255,0": "recurrente", "250,30,36": "inundacion", "175,175,175": "nubes" }),
  };
  // Paleta de una capa leída de su XML de colores en GIBS: cada color → el valor más bajo de su rango.
  async function paletaGIBS(xml) {
    const texto = await (await fetch(xml)).text();
    return [...texto.matchAll(/rgb="(\d+),(\d+),(\d+)"[^>]*?value="\[([\d.]+)/g)].map((m) => [[+m[1], +m[2], +m[3]], +m[4]]);
  }
  window.MUESTRAS = { clases, puntos, dentro, claseEn, paletaGIBS, LADERAS, INUNDACION };
})();
