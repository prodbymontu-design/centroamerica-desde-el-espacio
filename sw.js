// Centroamérica desde el espacio: funciona sin internet (service worker).
// Con conexión, siempre pide a la red lo más nuevo y guarda una copia; sin conexión, sirve la copia.
// No guarda mosaicos de mapas base de terceros (Esri no permite usarlos sin conexión).
const VERSION = "cde-v46";
const PAGINAS = ["./", "en", "plataforma", "honduras", "el_salvador", "ciudad", "municipios", "cielo", "salud", "cosechas", "atlas.css", "controles.css", "manifest.webmanifest", "img/icono-192.png", "glifos.js", "herramientas.js", "vivo.js", "muestras.js", "plataforma-en", "herramientas.en.js", "muestras.en.js",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/satellite.js/5.0.0/satellite.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet.markercluster/1.5.3/leaflet.markercluster.js",
  "data/focos.json", "data/viento.json", "data/olas.json", "data/nhc_current.json", "data/gdacs.json", "data/volcanes_semana.json", "data/historial.json", "data/lluvia_horas.json", "data/lluvia_acumulada.json", "data/salud_respiratorias.json", "data/cosechas.json", "data/lluvia_normal.json", "data/coral.json", "data/iss_tle.txt", "data/visual_tle.txt",
  "data/municipios.geojson", "data/municipios.json", "data/lluvia_municipios.json", "data/osm_schools.json", "data/osm_health.json"];
// Lo que se baja al pulsar «Guardar para usar sin internet» (capas más pesadas).
const CAPAS = ["data/inundacion_sula.json", "data/inundacion_sula.png", "data/casas_inundables.json", "data/fallas_volcanes.json",
  "data/swot_lagos.json", "data/swot_rios.json", "data/bosque_mosquitia.json", "data/corredor_seco.json", "data/corredor_seco.png",
  "data/calor.json", "data/calor_tegucigalpa.png", "data/calor_san_pedro_sula.png", "data/calor_san_salvador.png",
  "data/noche_anual.json", "data/batimetria_islas.json", "data/bosque_altura.json", "data/cielo.json", "data/cielo_grupos.json", "data/departamentos.json", "data/albergues.json", "data/cauces.json"];
const GUARDABLE = (url) => url.origin === location.origin || url.hostname === "cdnjs.cloudflare.com";

// Cada archivo por separado: si uno falta (por ejemplo, al probar en local), los demás se guardan igual.
const guardar = async (lista) => {
  const cache = await caches.open(VERSION);
  const res = await Promise.allSettled(lista.map((u) => cache.add(new Request(u, { cache: "reload" }))));
  return res.filter((r) => r.status === "fulfilled").length;
};

self.addEventListener("install", (e) => e.waitUntil(guardar(PAGINAS).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || !GUARDABLE(url)) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const r = await fetch(e.request);
      if (r.ok && r.type !== "opaque") cache.put(e.request, r.clone());
      return r;
    } catch {
      const copia = await cache.match(e.request, { ignoreSearch: true });
      if (copia) return copia;
      if (e.request.mode === "navigate") return (await cache.match("plataforma")) || Response.error();
      return Response.error();
    }
  })());
});

self.addEventListener("message", (e) => {
  if (e.data !== "guardar-capas") return;
  e.waitUntil(guardar(CAPAS).then((n) => e.source.postMessage({ guardadas: n, total: CAPAS.length })));
});
