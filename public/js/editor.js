import { ANCHOS, ESTILOS, cuerpoHoja, calcular, itemVacio, filaVacia, filaDeCatalogo, num, moneda, cantidad } from "./hoja0039.js";

const LETRAS = "ABCDEFGH";
const EXTRA = `
html, body { background: #e6e6e6; }
body { padding: 8px; }
.marco { zoom: var(--z); position: relative; width: 590pt; }
.letras { display: flex; margin-left: 14pt; position: sticky; top: 0; z-index: 3; }
.letras div, .nums div { background: #f3f3f3; border: .3pt solid #bbb; color: #444; text-align: center; font-size: 4.6pt; }
.nums { position: absolute; left: 0; top: 0; width: 13pt; }
.nums div { position: absolute; left: 0; width: 13pt; overflow: hidden; }
.pagina { margin-left: 14pt; width: 551.5pt; background: #fff; box-shadow: 0 0 4pt #999; }
.t[contenteditable] { cursor: cell; outline: 0; }
.t[contenteditable]:focus { box-shadow: inset 0 0 0 1pt #107c41; background: #fff; color: #000; cursor: text; }
.manual { background: #fff2a8; }
.solo-editor { display: flex; gap: 4pt; padding: 1.5pt 2pt; background: #f7f7f7; border-bottom: .5pt dashed #999; }
.solo-editor button { font: bold 5pt Calibri, Arial; padding: 1pt 5pt; cursor: pointer; }
.fila { position: relative; }
.quitar { position: absolute; left: 552pt; top: 0; font-size: 5pt; cursor: pointer; border: 0; background: none; color: #b00; }
`;

export async function abrirEditor({ cotId, api, act, avisar, marco, e }) {
  const [datos, catalogo] = await Promise.all([api(`/cotizaciones/${cotId}/hoja`), api("/catalogo?activo=true")]);
  const h = datos.hoja;
  marco("#/solicitudes", `<div class="cab"><h1>Cotización <span id="num">${e(h.enc.numero)}</span></h1>
    <div class="acciones"><a class="boton" href="#/solicitudes">Volver</a><button id="guardar" class="primario">Guardar</button><button id="vista">Vista previa PDF</button><button id="enviar" class="primario">Confirmar y enviar al cliente</button></div></div>
    <div class="acciones" style="margin:.4rem 0;align-items:center;flex-wrap:nowrap">
      <b id="celda" style="min-width:3.5rem">—</b><span><i>fx</i></span><input id="fx" style="flex:1" aria-label="Barra de edición">
      <select id="cat" style="max-width:230px" disabled><option value="">Llenar fila del catálogo…</option>${catalogo.map((c) => `<option value="${c._id}">${e(c.nombre)}</option>`).join("")}</select>
      <button id="menos" class="chico">−</button><button id="mas" class="chico">+</button></div>
    <iframe id="excel" title="Hoja de cotización" style="width:100%;height:72vh;border:1px solid #bbb;background:#e6e6e6"></iframe>
    <div id="previa"></div>`);

  const $ = (s) => document.querySelector(s), marcoF = $("#excel"), fx = $("#fx"), cat = $("#cat");
  const doc = marcoF.contentDocument;
  doc.open(); doc.write(`<!doctype html><meta charset="utf-8"><style>${ESTILOS}${EXTRA}</style><body><div class="marco"></div></body>`); doc.close();
  const marcoH = doc.querySelector(".marco");
  let zoom = Math.max(1, Math.min(2.4, (marcoF.clientWidth - 40) / 787)), activa = null;
  const celdas = () => [...doc.querySelectorAll(".t[contenteditable]")];
  const leer = (p) => p.split(".").reduce((o, k) => o[k], h);
  const poner = (p, v) => { const k = p.split("."), u = k.pop(); k.reduce((o, x) => o[x], h)[u] = v; };
  const esCalculada = (p) => p === "subtotal" || p === "total" || /\.(costo|costoItem)$/.test(p);

  function numerar() {
    const cont = doc.querySelector(".nums"), base = cont.getBoundingClientRect().top;
    cont.innerHTML = "";
    doc.querySelectorAll(".enc, .f").forEach((fila, i) => {
      const r = fila.getBoundingClientRect(), d = doc.createElement("div");
      d.textContent = i + 1; fila.dataset.n = i + 1;
      d.style.top = (r.top - base) / zoom + "px"; d.style.height = r.height / zoom + "px";
      cont.append(d);
    });
  }
  function pintar(enfocar) {
    marcoH.style.setProperty("--z", zoom);
    marcoH.innerHTML = `<div class="letras">${ANCHOS.map((a, i) => `<div style="width:${a}pt">${LETRAS[i]}</div>`).join("")}</div>
      <div style="position:relative"><div class="nums"></div><div class="pagina">${cuerpoHoja(h, { editor: true, logo: datos.logo, firmaLab: datos.firmaLab })}</div></div>`;
    doc.querySelectorAll("[data-fila]").forEach((f) => { const b = doc.createElement("button"); b.className = "quitar"; b.textContent = "✕"; b.title = "Quitar fila"; b.dataset.acc = "delFila"; b.dataset.f = f.dataset.fila; f.append(b); });
    numerar();
    if (enfocar) doc.querySelector(`[data-p="${enfocar}"]`)?.focus();
  }
  function recalcular() {
    const auto = calcular(h);
    celdas().forEach((c) => { const p = c.dataset.p; if (!esCalculada(p) || c === doc.activeElement) return; const manual = leer(p); c.textContent = manual || auto[p]; c.classList.toggle("manual", !!manual); });
  }
  function cambiar(c, v) {
    const p = c.dataset.p;
    // en una celda calculada: vacio o igual al calculo = automatico
    poner(p, esCalculada(p) && (!v.trim() || num(v) === num(calcular({ ...h, subtotal: "", total: "" })[p])) ? "" : v);
    if (p === "enc.numero") $("#num").textContent = v;
    recalcular();
  }

  doc.addEventListener("focusin", (ev) => {
    const c = ev.target.closest?.(".t[contenteditable]"); if (!c) return;
    activa = c; fx.value = c.innerText.replace(/\n$/, "");
    const fila = c.closest(".enc, .f"), col = c.closest(".c, .abs");
    let x = 0, i = 0; const izq = (col.getBoundingClientRect().left - doc.querySelector(".hoja").getBoundingClientRect().left) / zoom * 0.75;
    while (i < 7 && x + ANCHOS[i] / 2 < izq) x += ANCHOS[i++];
    $("#celda").textContent = LETRAS[i] + (fila?.dataset.n || "");
    cat.disabled = !c.closest("[data-fila]");
  });
  doc.addEventListener("input", (ev) => { const c = ev.target; if (!c.dataset?.p) return; const v = c.innerText.replace(/\n$/, ""); fx.value = v; cambiar(c, v); numerar(); });
  doc.addEventListener("focusout", (ev) => {
    const c = ev.target, p = c.dataset?.p; if (!p) return;
    if (/\.filas\.\d+\.(valor|cantidad)$/.test(p) && leer(p).trim()) { const v = p.endsWith("valor") ? moneda(num(leer(p))) : cantidad(num(leer(p))); poner(p, v); c.textContent = v; }
    setTimeout(recalcular);
  });
  doc.addEventListener("keydown", (ev) => {
    const c = ev.target; if (!c.dataset?.p) return;
    const todas = celdas(), i = todas.indexOf(c);
    const vecina = (dir) => {   // celda mas cercana arriba/abajo en la misma columna
      const r = c.getBoundingClientRect(), x = (r.left + r.right) / 2;
      return todas.map((n) => [n, n.getBoundingClientRect()]).filter(([, q]) => (dir > 0 ? q.top >= r.bottom - 1 : q.bottom <= r.top + 1) && q.left <= x && q.right >= x)
        .sort((a, b) => dir * (a[1].top - b[1].top))[0]?.[0];
    };
    let destino;
    if (ev.key === "Tab") destino = todas[i + (ev.shiftKey ? -1 : 1)];
    else if (ev.key === "Enter" && !ev.altKey && !ev.shiftKey) destino = vecina(1);
    else if (ev.key === "ArrowDown" && !c.innerText.includes("\n")) destino = vecina(1);
    else if (ev.key === "ArrowUp" && !c.innerText.includes("\n")) destino = vecina(-1);
    else if (ev.key === "Enter") { ev.preventDefault(); doc.execCommand("insertText", false, "\n"); return; }
    else return;
    ev.preventDefault(); destino?.focus();
    if (destino) { const s = doc.getSelection(); s.selectAllChildren(destino); }
  });
  doc.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-acc]");
    if (!b) { const t = ev.target.closest(".c, .abs")?.querySelector(".t[contenteditable]"); if (t && !ev.target.closest(".t")) t.focus(); return; }
    const i = Number(b.dataset.i);
    if (b.dataset.acc === "addItem") { h.items.push(itemVacio(h.items.length + 1)); pintar(`items.${h.items.length - 1}.titulo`); }
    else if (b.dataset.acc === "addFila") { h.items[i].filas.push(filaVacia()); pintar(`items.${i}.filas.${h.items[i].filas.length - 1}.ensayo`); }
    else if (b.dataset.acc === "delItem") { if (confirm("¿Quitar este ítem y sus ensayos?")) { h.items.splice(i, 1); pintar(); } }
    else { const [a, f] = b.dataset.f.split(".").map(Number); h.items[a].filas.splice(f, 1); pintar(); }
  });
  fx.oninput = () => { if (!activa?.isConnected) return; activa.textContent = fx.value; cambiar(activa, fx.value); numerar(); };
  cat.onchange = () => {
    const s = catalogo.find((x) => x._id === cat.value), fila = activa?.closest("[data-fila]"); cat.value = ""; if (!s || !fila) return;
    const [a, f] = fila.dataset.fila.split(".").map(Number);
    h.items[a].filas[f] = filaDeCatalogo(s, h.items[a].filas[f]);
    if (h.sinCobro) h.items[a].filas[f].valor = moneda(0);
    if (s.tercerizado && !h.obsProp) h.obsProp = "**Los parámetros ofertados se tercerizan con laboratorio externo. - El cliente asume los costos  y se hace responsable del envio de muestras tanto a laboratorio interno como externo.";
    pintar(`items.${a}.filas.${f}.cantidad`);
  };
  $("#mas").onclick = () => { zoom = Math.min(3.5, zoom + 0.2); pintar(); };
  $("#menos").onclick = () => { zoom = Math.max(0.8, zoom - 0.2); pintar(); };
  pintar();

  const guardar = async () => { const r = await api(`/cotizaciones/${cotId}`, { method: "PUT", body: { hoja: h } }); Object.assign(h, r.hoja); return r; };
  $("#guardar").onclick = (ev) => act(ev.target, async () => { await guardar(); avisar("Guardado"); });
  $("#vista").onclick = (ev) => act(ev.target, async () => {
    await guardar();
    $("#previa").innerHTML = `<h2 style="margin-top:1.2rem">Así le llegará al cliente</h2><iframe class="vista-pdf" title="Vista previa del PDF" src="/api/cotizaciones/${cotId}/pdf?t=${Date.now()}"></iframe>`;
    $("#previa").scrollIntoView({ behavior: "smooth" });
  });
  $("#enviar").onclick = (ev) => act(ev.target, async () => {
    const r = await guardar();
    if (!confirm(`¿Enviar la cotización ${r.etiqueta}? Después solo se puede modificar creando una versión nueva.`)) return;
    const env = await api(`/cotizaciones/${cotId}/enviar`, { method: "POST" });
    avisar(env.msg, env.correo === "fallido" ? "error" : ""); location.hash = "#/cotizacion/" + cotId + "?r=" + Date.now();
  });
}
