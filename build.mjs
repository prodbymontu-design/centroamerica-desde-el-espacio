// Arma dist/: lo único que se publica en Cloudflare Pages.
// Copia solo las páginas y data/, con HTML, CSS y JavaScript comprimidos.
// Los scripts de Python, la tarea de GitHub Actions y el README quedan solo
// en el repositorio privado.
import { minify } from "html-minifier-terser";
import { minify as minifyJS } from "terser";
import CleanCSS from "clean-css";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { extraerJS, extraerPagina, traducirJS, traducirPagina } from "./i18n/textos.mjs";

const SALIDA = "dist";
const SITIO = "https://centroamerica-desde-el-espacio.prodbymontu.workers.dev/";
const PAGINAS = ["index.html", "en.html", "honduras.html", "el_salvador.html", "plataforma.html", "ciudad.html", "tv.html", "municipios.html", "cielo.html", "salud.html", "cosechas.html", "404.html"];
// Hojas de estilo y scripts compartidos por varias páginas (se publican comprimidos).
const RECURSOS = ["atlas.css", "controles.css", "herramientas.js", "vivo.js", "muestras.js", "sw.js"];
// Imágenes propias del sitio (ya optimizadas): se copian tal cual.
const IMAGENES = "img";
const SOLO_DATOS = /\.(json|geojson|txt|png)$/;
const NO_PUBLICAR = new Set(["LEEME.txt"]);
// Datos que solo cambian cuando se vuelve a correr un script a mano (límites, cauces, imágenes anuales):
// el navegador puede guardarlos un día. Los que copia la tarea de GitHub no van aquí.
const FIJOS = ["municipios.geojson", "municipios.json", "departamentos.json", "departamentos_tierra.geojson", "cauces.json", "fallas_volcanes.json", "noche_anual.json", "huracanes.json",
  ...Array.from({ length: 13 }, (_, i) => `noche_${2014 + i}.png`)];

const OPCIONES = {
  collapseWhitespace: true,
  removeComments: true,
  minifyCSS: true,
  // Las páginas no usan atributos onclick, así que se pueden renombrar también
  // las funciones y variables globales.
  minifyJS: { compress: true, mangle: { toplevel: true }, format: { comments: false } },
};

await rm(SALIDA, { recursive: true, force: true });
await mkdir(`${SALIDA}/data`, { recursive: true });

for (const pagina of PAGINAS) {
  const html = await readFile(pagina, "utf8");
  const comprimido = await minify(html, OPCIONES);
  await writeFile(`${SALIDA}/${pagina}`, comprimido);
  console.log(`${pagina}: ${html.length} → ${comprimido.length} bytes`);
}

for (const recurso of RECURSOS) {
  let texto;
  try { texto = await readFile(recurso, "utf8"); } catch { continue; } // aún no existe: se omite
  const comprimido = recurso.endsWith(".css")
    ? new CleanCSS().minify(texto).styles
    : (await minifyJS(texto, { compress: true, mangle: true, format: { comments: false } })).code;
  await writeFile(`${SALIDA}/${recurso}`, comprimido);
  console.log(`${recurso}: ${texto.length} → ${comprimido.length} bytes`);
}

// ---------- Plataforma en inglés: se genera del mismo código con el diccionario i18n/en.json (i18n/textos.mjs).
// Un texto nuevo sin traducir sale en español; al final se listan los que quedan, para sumarlos al diccionario.
const EN = JSON.parse(await readFile("i18n/en.json", "utf8"));
const ES_A_EN = [["herramientas.js", "herramientas.en.js"], ["muestras.js", "muestras.en.js"]];
for (const [es, en] of ES_A_EN) {
  const traducido = traducirJS(await readFile(es, "utf8"), EN);
  await writeFile(`${SALIDA}/${en}`, (await minifyJS(traducido, { compress: true, mangle: true, format: { comments: false } })).code);
}
const plataformaEN = traducirPagina(await readFile("plataforma.html", "utf8"), EN)
  .replace('<html lang="es">', '<html lang="en">')
  .replace(/(rel="canonical" href="[^"]*\/plataforma)"/, '$1-en"').replace(/(property="og:url" content="[^"]*\/plataforma)"/, '$1-en"')
  .replace('content="es_HN"', 'content="en_US"')
  .replace('<a class="marca" href="./">', '<a class="marca" href="en">')
  .replace(/<a href="plataforma-en" hreflang="en" lang="en">[^<]*<\/a>/, '<a href="plataforma" hreflang="es" lang="es">Español</a>')
  .replace('aria-current="page">', 'aria-current="page" hreflang="es">')
  .replace('src="muestras.js"', 'src="muestras.en.js"').replace('src="herramientas.js"', 'src="herramientas.en.js"');
await writeFile(`${SALIDA}/plataforma-en.html`, await minify(plataformaEN, OPCIONES));
// Textos del código en español que todavía no están en el diccionario (los nuevos, hasta que se traduzcan).
const sinTraducir = [...new Set([...extraerPagina(await readFile("plataforma.html", "utf8"), "plataforma.html"),
  ...(await Promise.all(ES_A_EN.map(async ([es]) => extraerJS(await readFile(es, "utf8"), es)))).flat()]
  .map((x) => x.clave).filter((k) => !(k in EN)))];
console.log(`plataforma-en.html: ${Object.keys(EN).length} traducciones; ${sinTraducir.length ? `faltan ${sinTraducir.length}, por ejemplo: ${sinTraducir.slice(0, 5).map((t) => `«${t.slice(0, 60)}»`).join(", ")}` : "no falta ninguna"}`);

try {
  await cp(IMAGENES, `${SALIDA}/${IMAGENES}`, { recursive: true });
  console.log(`${IMAGENES}/: ${(await readdir(IMAGENES)).join(", ")}`);
} catch { /* sin carpeta de imágenes */ }

await cp("manifest.webmanifest", `${SALIDA}/manifest.webmanifest`);

// sitemap.xml con la dirección canónica de cada página (la misma de su <link rel="canonical">).
const urls = [...PAGINAS, "plataforma-en.html"].map((p) => (p === "index.html" ? SITIO : SITIO + p.replace(/\.html$/, "")));
await writeFile(`${SALIDA}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${u}</loc></url>`).join("\n")}\n</urlset>\n`);
console.log(`sitemap.xml: ${urls.length} páginas`);

// robots.txt propio: Cloudflare antepone sus «content signals», pero sin reglas ni sitemap los buscadores no lo encuentran.
await writeFile(`${SALIDA}/robots.txt`, `User-agent: *\nAllow: /\n\nSitemap: ${SITIO}sitemap.xml\n`);
// Cabeceras de Workers Static Assets. Las imágenes y los datos que no cambian se guardan en el navegador;
// las páginas, los scripts y los datos en vivo se revalidan siempre (no llevan huella en el nombre).
await writeFile(`${SALIDA}/_headers`, `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
/img/*
  Cache-Control: public, max-age=604800
${FIJOS.map((f) => `/data/${f}\n  Cache-Control: public, max-age=86400, stale-while-revalidate=604800`).join("\n")}
`);

const datos = (await readdir("data")).filter((f) => SOLO_DATOS.test(f) && !NO_PUBLICAR.has(f));
for (const archivo of datos) await cp(`data/${archivo}`, `${SALIDA}/data/${archivo}`);
console.log(`data/: ${datos.length} archivo(s) → ${datos.join(", ")}`);

// Barra de navegación líquida (Waterline)
await cp("nav-liquida.js", `${SALIDA}/nav-liquida.js`);

await cp("motion.js", `${SALIDA}/motion.js`);

// Ícono para navegadores y buscadores que piden /favicon.ico
await cp("favicon.ico", `${SALIDA}/favicon.ico`);
await cp("favicon.svg", `${SALIDA}/favicon.svg`);

// Funciones nuevas (tarjeta, modo crisis, historia, repeticion)
await cp("funciones.js", `${SALIDA}/funciones.js`);
await cp("glifos.js", `${SALIDA}/glifos.js`);

// Redirecciones de páginas retiradas (Cloudflare las lee de dist/_redirects)
await cp("_redirects", `${SALIDA}/_redirects`);
