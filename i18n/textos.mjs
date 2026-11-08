// Textos traducibles de las páginas y scripts: se extraen y se reemplazan por su posición exacta en el código
// (con acorn), nunca con buscar y reemplazar, para no tocar nombres de variables ni claves de datos.
// - Cadenas JS ("…", '…'): la clave es el valor tal cual.
// - Plantillas JS (`…${a}…${b}…`): la clave es el patrón «…{0}…{1}…»; la traducción puede mover los {n}.
// - HTML fuera de <script> y <style>: texto entre etiquetas y los atributos que se leen (alt, title, aria-label,
//   placeholder, content de las <meta> de descripción).
// Una clave sin traducción (o traducida igual) deja el original: lo nuevo sale en español hasta que se traduzca.
import * as acorn from "acorn";

// Recorre todos los nodos del árbol de acorn (basta con mirar las propiedades que son nodos o listas de nodos).
function recorrer(nodo, visitas) {
  if (!nodo || typeof nodo.type !== "string") return;
  visitas[nodo.type]?.(nodo);
  for (const k in nodo) {
    const v = nodo[k];
    if (Array.isArray(v)) v.forEach((h) => recorrer(h, visitas));
    else if (v && typeof v.type === "string" && k !== "type") recorrer(v, visitas);
  }
}

const CON_LETRAS = /[A-Za-zÁÉÍÓÚáéíóúÑñÜü]{2}/;
const ESPANOL = /[áéíóúñÁÉÍÓÚÑ¿¡]|\b(el|la|los|las|de|del|en|con|por|para|que|un|una|sin|más|hoy|es|se|no|y|o|al)\b/i;
const NO_ES_TEXTO = /^(https?:|data:|#|\.|\[|[a-z-]+:[^ ]|<\/?[a-z]+[^>]*>$)|^[\w.-]+\.(js|json|png|svg|css|html|geojson|txt)$|^[a-z0-9_-]+$/;

// Texto: tiene tildes o palabras comunes del español, o es una frase (con espacio) o empieza con mayúscula.
// Lo que parezca código (eventos «move zoom», claves) lo deja igual quien traduce; las pruebas lo confirman.
const PALABRAS_DE_CODIGO = new Set(["move", "zoom", "resize", "zoomstart", "zoomend", "movestart", "moveend", "layeradd", "layerremove", "click", "load", "change", "input", "ol", "ul", "li", "button", "div", "span", "a", "svg", "path"]);
const PARECE_CODIGO = (s) => /[{};=]|^[A-Z_]+$|^[\w-]+:[\w#.-]+/.test(s)
  || s.split(" ").every((w) => PALABRAS_DE_CODIGO.has(w) || /^[a-z]+(-[a-z]+)+$/.test(w));
const esTraducible = (t) => {
  // Con HTML adentro, se juzga solo el texto visible: sin etiquetas ni atributos.
  if (/<\/?[a-z][^>]*>/i.test(t)) {
    const visible = t.replace(/<[^>]*>/g, " ").replace(/&[a-z]+;/g, " ").trim();
    return visible.split(/\s{2,}/).some((v) => esTraducible(v));
  }
  const s = t.trim();
  if (!CON_LETRAS.test(s) || NO_ES_TEXTO.test(s)) return false;
  if (ESPANOL.test(s)) return true;
  return /^[A-ZÁÉÍÓÚÑ¿¡]/.test(s) || (/ /.test(s) && !PARECE_CODIGO(s));
};

function patron(nodo) {
  return nodo.quasis.map((q, i) => q.value.raw + (i < nodo.expressions.length ? `{${i}}` : "")).join("");
}

function nodosJS(codigo) {
  const ast = acorn.parse(codigo, { ecmaVersion: "latest", sourceType: "script", allowAwaitOutsideFunction: true });
  const lista = [];
  recorrer(ast, {
    Literal(n) { if (typeof n.value === "string") lista.push({ tipo: "cadena", n, clave: codigo.slice(n.start + 1, n.end - 1) }); },
    TemplateLiteral(n) { lista.push({ tipo: "plantilla", n, clave: patron(n) }); },
  });
  return lista;
}

// Una plantilla se traduce si alguno de sus trozos fijos tiene texto en español.
const traducibleJS = (x) => (x.tipo === "cadena" ? esTraducible(x.clave) : x.n.quasis.some((q) => esTraducible(q.value.raw)));

export function extraerJS(codigo, archivo) {
  return nodosJS(codigo).filter(traducibleJS).map((x) => {
    const linea = codigo.slice(0, x.n.start).split("\n").length;
    const ini = codigo.lastIndexOf("\n", x.n.start) + 1, fin = codigo.indexOf("\n", x.n.end);
    return { clave: x.clave, tipo: x.tipo, archivo, linea, contexto: codigo.slice(ini, fin < 0 ? undefined : fin).trim().slice(0, 400) };
  });
}

// Reemplaza de adentro hacia afuera: una plantilla se rearma con sus expresiones ya traducidas.
export function traducirJS(codigo, dicc) {
  // También lo que el filtro no ve pero está en el diccionario (el idioma "es", «hace {0} h»): el diccionario manda.
  const nodos = nodosJS(codigo).filter((x) => traducibleJS(x) || Object.hasOwn(dicc, x.clave)).sort((a, b) => a.n.start - b.n.start || b.n.end - a.n.end);
  function aplicar(ini, fin) {
    let salida = "", pos = ini;
    for (let i = 0; i < nodos.length; i++) {
      const x = nodos[i];
      if (x.n.start < pos || x.n.end > fin) continue;
      salida += codigo.slice(pos, x.n.start) + nuevo(x);
      pos = x.n.end;
    }
    return salida + codigo.slice(pos, fin);
  }
  function nuevo(x) {
    const t = dicc[x.clave];
    if (x.tipo === "cadena") {
      if (!t || t === x.clave) return codigo.slice(x.n.start, x.n.end);
      // La traducción está escrita como el original en el código (con sus «\\n» y demás); solo se escapan las
      // comillas del mismo tipo que no vengan escapadas y los saltos de línea reales.
      const q = codigo[x.n.start];
      return q + t.replace(new RegExp(`(?<!\\\\)${q}`, "g"), "\\" + q).replaceAll("\n", "\\n") + q;
    }
    const exps = x.n.expressions.map((e) => aplicar(e.start, e.end));
    const p = (t && t !== x.clave ? t : x.clave).replace(/(?<!\\)`/g, "\\`").replace(/\$(?=\{)/g, "\\$");
    return "`" + p.replace(/\{(\d+)\}/g, (_, k) => "${" + exps[+k] + "}") + "`";
  }
  return aplicar(0, codigo.length);
}

// ---------- HTML (fuera de <script> y <style>)
const ATRIBUTOS = /\b(alt|title|aria-label|placeholder|content)="([^"]*)"/g;
function trozosHTML(html) {
  const trozos = [];
  const bloque = /<(script|style)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g;
  let pos = 0, m;
  const tramo = (ini, fin) => {
    const s = html.slice(ini, fin);
    // texto entre etiquetas
    const texto = />([^<]+)</g; let t;
    while ((t = texto.exec(s))) {
      const crudo = t[1], limpio = crudo.trim();
      if (limpio && esTraducible(limpio)) trozos.push({ ini: ini + t.index + 1 + crudo.indexOf(limpio), clave: limpio });
    }
    let a;
    while ((a = ATRIBUTOS.exec(s))) {
      if (a[1] === "content" && !/name="description"|property="og:(title|description|image:alt)"|name="apple-mobile-web-app-title"/.test(s.slice(Math.max(0, a.index - 120), a.index))) continue;
      if (esTraducible(a[2])) trozos.push({ ini: ini + a.index + a[0].indexOf('"') + 1, clave: a[2] });
    }
  };
  while ((m = bloque.exec(html))) { tramo(pos, m.index); pos = m.index + m[0].length; }
  tramo(pos, html.length);
  return trozos.sort((a, b) => a.ini - b.ini);
}

export function extraerHTML(html, archivo) {
  return trozosHTML(html).map((t) => ({ clave: t.clave, tipo: "html", archivo, linea: html.slice(0, t.ini).split("\n").length, contexto: html.slice(Math.max(0, t.ini - 80), t.ini + t.clave.length + 40) }));
}

export function traducirHTML(html, dicc) {
  let salida = "", pos = 0;
  for (const t of trozosHTML(html)) {
    const tr = dicc[t.clave];
    salida += html.slice(pos, t.ini) + (tr && tr !== t.clave ? tr : t.clave);
    pos = t.ini + t.clave.length;
  }
  return salida + html.slice(pos);
}

// Página completa: el HTML y cada <script> en línea.
export function traducirPagina(html, dicc) {
  const conHTML = traducirHTML(html, dicc);
  return conHTML.replace(/(<script>)([\s\S]*?)(<\/script>)/g, (_, a, js, b) => a + traducirJS(js, dicc) + b);
}

export function extraerPagina(html, archivo) {
  const js = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].flatMap((m) => extraerJS(m[1], archivo));
  return [...extraerHTML(html, archivo), ...js];
}
