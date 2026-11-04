// Arma dist/: lo único que se publica en Cloudflare Pages.
// Copia solo las páginas y data/, con HTML, CSS y JavaScript comprimidos.
// Los scripts de Python, la tarea de GitHub Actions y el README quedan solo
// en el repositorio privado.
import { minify } from "html-minifier-terser";
import { minify as minifyJS } from "terser";
import CleanCSS from "clean-css";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";

const SALIDA = "dist";
const PAGINAS = ["index.html", "honduras.html", "el_salvador.html", "plataforma.html", "valle-sula.html", "municipios.html", "cielo.html"];
// Hojas de estilo y scripts compartidos por varias páginas (se publican comprimidos).
const RECURSOS = ["atlas.css", "herramientas.js", "sw.js"];
// Imágenes propias del sitio (ya optimizadas): se copian tal cual.
const IMAGENES = "img";
const SOLO_DATOS = /\.(json|geojson|txt|png)$/;
const NO_PUBLICAR = new Set(["LEEME.txt"]);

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

try {
  await cp(IMAGENES, `${SALIDA}/${IMAGENES}`, { recursive: true });
  console.log(`${IMAGENES}/: ${(await readdir(IMAGENES)).join(", ")}`);
} catch { /* sin carpeta de imágenes */ }

const datos = (await readdir("data")).filter((f) => SOLO_DATOS.test(f) && !NO_PUBLICAR.has(f));
for (const archivo of datos) await cp(`data/${archivo}`, `${SALIDA}/data/${archivo}`);
console.log(`data/: ${datos.length} archivo(s) → ${datos.join(", ")}`);
