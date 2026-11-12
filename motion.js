/* motion.js — diseño emocional: cada toque enciende el vidrio con un color, los paneles
   entran animados, las tarjetas se inclinan con el cursor. Sin dependencias. */
(() => {
  "use strict";
  const quieto = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const SEL = "button, .glass-button-wrap, .glass, .chip-lq, .pill, .explorar li, .hallazgo, .vida, .card, .nimbus-item, .opcion, .btn, .row label";
  // Un tono por elemento según lo que hace: agua, fuego, alerta, ok; si no, va rotando por la paleta
  const tonoDe = (el) => {
    const t = (el.textContent || "").toLowerCase() + " " + (el.getAttribute("aria-label") || "").toLowerCase() + " " + (el.id || "");
    if (/lluvia|río|rio|lago|mar|ola|inund|agua|swot|caudal/.test(t)) return 200;
    if (/fuego|incendi|foco|calor|volc|humo/.test(t)) return 24;
    if (/alerta|sismo|hurac|cicl|riesgo|gdacs|desliz/.test(t)) return 8;
    if (/bosque|mangl|vegeta|verde|coral|vida|ok|listo|guard/.test(t)) return 150;
    if (/cielo|estrella|luna|satél|satel|estación|noche|luz/.test(t)) return 262;
    return [210, 280, 330, 170, 45][Math.abs(hash(t)) % 5];
  };
  const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; };
  const prepara = (el) => {
    if (el.dataset.motion) return; el.dataset.motion = "1";
    el.classList.add("toque");
    el.style.setProperty("--tono", tonoDe(el));
    if (el.matches("[aria-pressed], .chip-lq, .opcion")) el.classList.add("vivo");
  };
  const enciende = (el, x, y) => {
    if (quieto) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--rx", `${((x - r.left) / r.width) * 100}%`);
    el.style.setProperty("--ry", `${((y - r.top) / r.height) * 100}%`);
    el.classList.remove("encendido", "pulsado"); void el.offsetWidth; el.classList.add("encendido", "pulsado");
    setTimeout(() => el.classList.remove("encendido", "pulsado"), 1200);
  };
  document.addEventListener("pointerdown", (e) => {
    const el = e.target.closest(SEL); if (!el) return;
    prepara(el); enciende(el, e.clientX, e.clientY);
  }, { passive: true });
  // Inclinación 3D de tarjetas con el cursor
  document.addEventListener("pointermove", (e) => {
    if (quieto || e.pointerType !== "mouse") return;
    const el = e.target.closest(".explorar li, .hallazgo, .vida, .card"); if (!el) return;
    el.classList.add("inclina");
    const r = el.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - 0.5, py = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty("--ty", `${(px * 8).toFixed(2)}deg`); el.style.setProperty("--tx", `${(-py * 8).toFixed(2)}deg`);
  }, { passive: true });
  document.addEventListener("pointerleave", (e) => { const el = e.target && e.target.closest && e.target.closest(".inclina"); if (el) { el.style.removeProperty("--tx"); el.style.removeProperty("--ty"); } }, true);
  // Entrada escalonada de lo que va apareciendo al bajar la página
  const io = new IntersectionObserver((es) => es.forEach((x, i) => { if (x.isIntersecting) { x.target.style.transitionDelay = `${(i % 6) * 70}ms`; x.target.classList.add("visto"); io.unobserve(x.target); } }), { rootMargin: "0px 0px -8% 0px" });
  const observa = () => document.querySelectorAll(".explorar li, .hallazgo, .vida, .card, .tablewrap, .method > *").forEach((el) => { if (!el.classList.contains("aparece") && !el.classList.contains("visto")) { el.classList.add("aparece"); io.observe(el); } });
  // Filas de los paneles del mapa: índice para la entrada escalonada
  const indexa = () => document.querySelectorAll(".visor .row, .visor .hoja-cuerpo > *").forEach((el, i) => el.style.setProperty("--i", i % 14));
  // Filas de capas: al marcar, la fila toma el color de su capa
  document.addEventListener("change", (e) => {
    const cb = e.target; if (!cb.matches || !cb.matches(".visor .row input[type=checkbox], .cajon input[type=checkbox]")) return;
    const row = cb.closest(".row") || cb.closest("label"); if (!row) return;
    row.style.setProperty("--tono", tonoDe(row)); row.classList.toggle("activa", cb.checked);
  }, { passive: true });
  const marcaActivas = () => document.querySelectorAll(".visor .row input[type=checkbox]:checked").forEach((cb) => { const row = cb.closest(".row"); if (row) { row.style.setProperty("--tono", tonoDe(row)); row.classList.add("activa"); } });
  const rescata = () => document.querySelectorAll(".aparece:not(.visto)").forEach((el) => { if (el.getBoundingClientRect().top < innerHeight) { el.classList.add("visto"); io.unobserve(el); } });
  setTimeout(rescata, 1500); addEventListener("load", () => setTimeout(rescata, 300)); addEventListener("hashchange", () => setTimeout(rescata, 100));
  addEventListener("scrollend", rescata, { passive: true });
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#"]'); if (!a || e.defaultPrevented) return;
    const id = decodeURIComponent(a.getAttribute("href").slice(1)); const destino = id && document.getElementById(id);
    if (!destino || !location.hash.includes("=")) return;
    e.preventDefault(); destino.scrollIntoView({ behavior: quieto ? "auto" : "smooth", block: "start" });
    if (!destino.hasAttribute("tabindex")) destino.setAttribute("tabindex", "-1"); destino.focus({ preventScroll: true });
  });
  const arranca = () => { marcaActivas(); observa(); indexa(); document.querySelectorAll(SEL).forEach(prepara); };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", arranca) : arranca();
  new MutationObserver((cambios) => { if (cambios.every((c) => { const el = c.target.nodeType === 1 ? c.target : c.target.parentElement; return el && el.closest(".leaflet-container"); })) return; clearTimeout(window.__mt); window.__mt = setTimeout(() => { observa(); indexa(); marcaActivas(); }, 120); }).observe(document.body, { childList: true, subtree: true });
})();

// Plurales en español: «3 municipio(s)» → «3 municipios», «1 ciclón(es)» → «1 ciclón».
// Cada palabra concuerda con el número que la precede (también si el número está en la etiqueta anterior, como <b>12</b>).
(() => {
  const aeiou = { "á": "a", "é": "e", "í": "i", "ó": "o", "ú": "u" };
  window.pluralES = (s, nInicial) => {
    if (typeof s !== "string" || s.indexOf("(") < 0) return s;
    let n = nInicial ?? null;
    return s.replace(/(\d[\d.,]*)|([A-Za-zÁÉÍÓÚÑáéíóúñü]+)\((s|es)\)/g, (m, num, w, suf) => {
      if (num) { n = Number(num.replace(/\.(?=\d{3}\b)/g, "").replace(",", ".")); return m; }
      if (n === 1) return w;
      if (suf === "es") w = w.replace(/[áéíóú](?=[nsl]?$)/, (c) => aeiou[c]);
      return w + suf;
    });
  };
  if (!/^es/i.test(document.documentElement.lang || "")) return;
  const ZONAS_MAPA = ".leaflet-tile-pane, .leaflet-overlay-pane, .leaflet-marker-pane, .leaflet-shadow-pane";
  const ultimo = (t) => { const m = String(t || "").match(/(\d[\d.,]*)\D*$/); return m ? Number(m[1].replace(/\.(?=\d{3}\b)/g, "").replace(",", ".")) : null; };
  const NO_TOCAR = /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|CODE|PRE)$/;   // nunca reescribir código: «esc(s)» se volvería «escs»
  const arreglaNodo = (t) => {
    if (!/\((?:s|es)\)/.test(t.nodeValue) || !t.parentElement || NO_TOCAR.test(t.parentElement.nodeName)) return;
    const antes = t.nodeValue.split(/\((?:s|es)\)/)[0];   // si no hay número antes de la palabra, se usa el de la etiqueta anterior
    const previo = /\d/.test(antes) ? null : ultimo(t.previousSibling && t.previousSibling.textContent);
    t.nodeValue = window.pluralES(t.nodeValue, previo);
  };
  const arregla = (raiz) => {
    const el = raiz && (raiz.nodeType === 1 ? raiz : raiz.parentElement);
    if (!el || el.closest(ZONAS_MAPA)) return;   // mosaicos y vectores: cientos de nodos sin texto
    if (raiz.nodeType === 3) return arreglaNodo(raiz);
    const w = document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT); let t;
    while ((t = w.nextNode())) arreglaNodo(t);
  };
  const vigila = () => {
    new MutationObserver((ms) => ms.forEach((m) => {
      if (m.type === "characterData") arregla(m.target); else m.addedNodes.forEach(arregla);
    })).observe(document.body, { childList: true, subtree: true, characterData: true });
    arregla(document.body);
  };
  document.body ? vigila() : document.addEventListener("DOMContentLoaded", vigila);
})();
