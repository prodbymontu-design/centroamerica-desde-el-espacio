// Worker de Cloudflare: sirve el sitio estático y, solo para data/nhc_current.json, trae los ciclones
// activos directamente del Centro Nacional de Huracanes (NOAA) en el momento, con 5 minutos de caché.
// Así la información de tormentas no depende de que GitHub Actions corra a tiempo.
// Si NOAA falla o responde algo raro, se entrega la copia estática que ya publica el sitio.
const NHC_URL = "https://www.nhc.noaa.gov/CurrentStorms.json";
const CACHE_S = 300;

async function tormentasEnVivo(request, env, ctx) {
  const cache = caches.default, clave = new Request(new URL("/data/nhc_current.json", request.url).toString(), { method: "GET" });
  const guardada = await cache.match(clave);
  if (guardada) return guardada;
  try {
    const r = await fetch(NHC_URL, { headers: { "User-Agent": "centroamerica-desde-el-espacio (datos públicos de NOAA)" }, cf: { cacheTtl: CACHE_S } });
    if (!r.ok) throw new Error("NHC respondió " + r.status);
    const datos = await r.json();
    if (!datos || !Array.isArray(datos.activeStorms)) throw new Error("NHC sin la lista activeStorms");
    const cuerpo = JSON.stringify({
      fuente: "NOAA National Hurricane Center, CurrentStorms.json (dominio público), en vivo",
      copiado_utc: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
      activeStorms: datos.activeStorms,
    });
    const resp = new Response(cuerpo, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${CACHE_S}`, "x-origen": "nhc-en-vivo" } });
    ctx.waitUntil(cache.put(clave, resp.clone()));
    return resp;
  } catch (e) {
    // Respaldo: la copia estática que mantiene GitHub Actions (nunca queda peor que antes)
    const estatica = await env.ASSETS.fetch(request);
    const resp = new Response(estatica.body, estatica);
    resp.headers.set("x-origen", "copia-estatica");
    return resp;
  }
}

// GDACS (alertas de la ONU y la Comisión Europea): GitHub Actions casi nunca logra leerlo (GDACS corta por tiempo
// o responde 400 a sus servidores) y además GitHub se salta horarios, así que data/gdacs.json quedaba de días.
// Se trae aquí en el momento, con 15 minutos de caché y el mismo filtro que actualizar_datos.py; si falla, la copia estática.
const GDACS_API = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/";
const GDACS_TIPOS = "EQ;TC;FL;VO;DR;WF", GDACS_PAISES = ["Honduras", "El Salvador"];
const GDACS_ZONA = { o: -93.0, s: 9.5, e: -80.5, n: 19.5 }, GDACS_VIGENCIA_MS = 30 * 864e5, GDACS_CACHE_S = 900;

async function gdacsEnVivo(request, env, ctx) {
  const cache = caches.default, clave = new Request(new URL("/data/gdacs.json", request.url).toString(), { method: "GET" });
  const guardada = await cache.match(clave);
  if (guardada) return guardada;
  try {
    const lista = async (u) => {
      const r = await fetch(u, { headers: { "User-Agent": "centroamerica-desde-el-espacio (UNAH)", Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
      if (r.status === 204) return [];
      if (!r.ok) throw new Error("GDACS respondió " + r.status);
      const t = await r.text(); if (!t.trim()) return [];
      const d = JSON.parse(t); if (!Array.isArray(d?.features)) throw new Error("GDACS sin features");
      return d.features;
    };
    const urls = [GDACS_API + "EVENTS4APP", ...GDACS_PAISES.map((p) => `${GDACS_API}SEARCH?eventlist=${GDACS_TIPOS}&country=${encodeURIComponent(p)}`)];
    const res = await Promise.allSettled(urls.map(lista));
    if (res[0].status !== "fulfilled") throw new Error("sin la lista de eventos en curso");   // sin la lista principal no se publica nada nuevo
    const vistos = new Set(), eventos = [];
    for (const e of res.flatMap((x) => (x.status === "fulfilled" ? x.value : []))) {
      const p = e.properties || {}, g = e.geometry || {}, k = `${p.eventtype}${p.eventid}`;
      if (vistos.has(k) || g.type !== "Point") continue;
      vistos.add(k);
      const b = e.bbox || [...g.coordinates.slice(0, 2), ...g.coordinates.slice(0, 2)];
      const toca = !(b[3] < GDACS_ZONA.s || b[1] > GDACS_ZONA.n || b[2] < GDACS_ZONA.o || b[0] > GDACS_ZONA.e);
      const nombra = GDACS_PAISES.some((pais) => (p.country || "").includes(pais));
      const reciente = !!p.todate && Date.now() - Date.parse(p.todate.slice(0, 19) + "Z") < GDACS_VIGENCIA_MS;
      if ((toca || nombra) && (p.iscurrent === "true" || (nombra && reciente)))
        eventos.push({ type: "Feature", bbox: b, geometry: { type: "Point", coordinates: g.coordinates.slice(0, 2) },
          properties: Object.fromEntries(["eventtype", "eventid", "name", "alertlevel", "iscurrent", "country", "fromdate", "todate", "url"].map((c) => [c, p[c] ?? null])) });
    }
    const cuerpo = JSON.stringify({ fuente: "GDACS (Naciones Unidas y Comisión Europea), alertas automáticas, en vivo",
      copiado_utc: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"), type: "FeatureCollection", features: eventos });
    const resp = new Response(cuerpo, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${GDACS_CACHE_S}`, "x-origen": "gdacs-en-vivo" } });
    ctx.waitUntil(cache.put(clave, resp.clone()));
    return resp;
  } catch (e) {
    const estatica = await env.ASSETS.fetch(request);
    const resp = new Response(estatica.body, estatica);
    resp.headers.set("x-origen", "copia-estatica");
    return resp;
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/data/nhc_current.json" && request.method === "GET") return tormentasEnVivo(request, env, ctx);
    if (url.pathname === "/data/gdacs.json" && request.method === "GET") return gdacsEnVivo(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};
