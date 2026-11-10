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
