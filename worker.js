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

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/data/nhc_current.json" && request.method === "GET") return tormentasEnVivo(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};
