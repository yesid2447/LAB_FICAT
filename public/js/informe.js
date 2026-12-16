/** Pantallas de la etapa 7: panel del informe, encuesta y respuestas. */
import { CONSENTIMIENTO, SECCIONES, PREGUNTAS, aplica } from "./encuesta.js";

export function pantallasInforme({ api, marco, act, avisar, e, fecha, yo }) {
  const $ = (s) => document.querySelector(s);
  const esCliente = () => yo().rol === "Cliente";

  /** Se agrega a la pagina de la muestra (cliente) y a la de analisis (laboratorio). */
  async function panelInforme(id, donde) {
    if (!donde || yo().rol === "Analista") return;
    const d = await api(`/informe/${id}`);
    if (!d.listo && !d.reclamos.length) return;
    const url = `/api/informe/${id}`, abierta = d.reclamos.find((r) => r.estado === "abierta");
    const historial = d.reclamos.map((r) => `<p><b>Reclamación</b> (${e(r.estado)}): ${e(r.texto)} <span class="mini">${fecha(r.fecha)}</span>${r.respuesta ? `<br>Laboratorio: ${e(r.respuesta)}` : ""}</p>`).join("");
    let cuerpo = "";
    if (esCliente()) {
      if (d.emitido) cuerpo = d.encuesta ? `<div class="acciones"><a class="boton primario" target="_blank" href="${url}/pdf">Descargar informe V${d.version}</a></div>` : `<p>Para descargar su informe responda la encuesta de satisfacción.</p><a class="boton primario" href="#/encuesta/${id}">Responder encuesta</a>`;
      if (d.puede_reclamar) cuerpo += `<form id="rec"><label>¿No está de acuerdo? Puede reclamar hasta el ${fecha(d.vence)}</label><textarea id="rectxt" rows="2" required minlength="5"></textarea><button id="recb">Enviar reclamación</button></form>`;
    } else {
      if (d.listo) cuerpo = d.emitido ? `<a class="boton" target="_blank" href="${url}/pdf">Ver informe V${d.version}</a> <span class="mini">${d.encuesta ? "El cliente ya respondió la encuesta." : "Falta la encuesta del cliente."}</span>`
        : `<label>Observaciones del informe</label><textarea id="obsi" rows="2">${e(d.observaciones)}</textarea><div class="acciones"><button id="previa">Vista previa</button>${yo().es_principal ? `<button class="primario" id="emitir">Generar y enviar informe</button>` : `<span class="mini">Lo envía el laboratorista principal (lleva su firma).</span>`}</div>`;
      if (abierta) cuerpo += `<label>Respuesta a la reclamación</label><textarea id="resp" rows="2"></textarea><div class="acciones"><button data-p="1">Procede: repetir análisis</button><button data-p="">No procede</button></div>`;
    }
    donde.insertAdjacentHTML("afterbegin", `<div class="tarjeta"><h2>Informe de resultados</h2>${historial}${cuerpo}</div>`);
    const mandar = async (boton, ruta, body) => act(boton, async () => { const r = await api(`/informe/${id}/${ruta}`, { method: "POST", body }); avisar(r.msg); location.reload(); });
    if ($("#previa")) $("#previa").onclick = () => window.open(`${url}/previa?observaciones=${encodeURIComponent($("#obsi").value)}`, "_blank");
    if ($("#emitir")) $("#emitir").onclick = (ev) => mandar(ev.target, "emitir", { observaciones: $("#obsi").value });
    if ($("#rec")) $("#rec").onsubmit = (ev) => { ev.preventDefault(); mandar($("#recb"), "reclamo", { texto: $("#rectxt").value }); };
    donde.querySelectorAll("[data-p]").forEach((b) => (b.onclick = () => mandar(b, "resolver", { procede: !!b.dataset.p, respuesta: $("#resp").value })));
  }

  const radios = (n, lista) => lista.map((o) => `<label style="display:flex;gap:.5rem"><input type="radio" name="p${n}" value="${e(o)}" required style="width:auto"> ${e(o)}</label>`).join("");
  const campo = (p) => `<fieldset data-q="${p.n}" style="border:0;padding:0;margin:0 0 .9rem"><legend><b>${typeof p.n === "number" ? p.n + ". " : ""}${p.t}</b> *</legend>${p.op ? radios(p.n, p.op)
    : p.tipo === "estrellas" ? `<div style="display:flex;gap:.9rem">${[1, 2, 3, 4, 5].map((x) => `<label><input type="radio" name="p${p.n}" value="${x}" required style="width:auto"> ${x}★</label>`).join("")}</div>`
      : `<input name="p${p.n}" required ${p.tipo === "numero" ? 'inputmode="numeric" pattern="[0-9]+"' : p.tipo === "correo" ? 'type="email"' : ""} aria-label="${e(p.t)}">`}</fieldset>`;

  async function encuesta(id) {
    marco("#/muestras", `<h1>Encuesta de satisfacción</h1><form id="enc"><div class="tarjeta"><h2>Consentimiento informado y protección de datos</h2>${CONSENTIMIENTO.map((t) => `<p>${e(t)}</p>`).join("")}${radios("c", ["Si", "No"])}</div>
      <div id="resto">${SECCIONES.map((s) => `<div class="tarjeta"><h2>${s.titulo}</h2><p class="mini">${s.ayuda}</p>${s.preguntas.map(campo).join("")}</div>`).join("")}</div><button class="primario" id="env">Enviar</button></form>`);
    const mostrar = () => {
      const f = new FormData($("#enc")), autoriza = f.get("pc") !== "No", tipo = $('[name=p5]:checked')?.value;
      for (const p of PREGUNTAS) {
        const caja = $(`[data-q="${p.n}"]`), ver = aplica(p, autoriza, tipo);
        caja.hidden = !ver; caja.querySelectorAll("input").forEach((i) => { i.disabled = !ver; });
      }
      $("#resto").hidden = !autoriza;
    };
    $("#enc").addEventListener("change", mostrar); mostrar();
    $("#enc").onsubmit = (ev) => { ev.preventDefault(); act($("#env"), async () => {
      const f = new FormData(ev.target);
      const r = await api(`/informe/${id}/encuesta`, { method: "POST", body: { consentimiento: f.get("pc"), respuestas: Object.fromEntries(PREGUNTAS.map((p) => [p.n, f.get("p" + p.n) || ""])) } });
      avisar(r.msg); location.hash = "#/muestra/" + id;
    }); };
  }

  async function encuestas() {
    const l = await api("/encuestas");
    marco("#/encuestas", `<div class="cab"><h1>Encuestas de satisfacción</h1><a class="boton primario" href="/api/encuestas.xlsx">Descargar Excel</a></div>${l.length ? `<div class="tarjeta" style="overflow:auto;max-height:70vh"><table style="font-size:.75rem;white-space:nowrap"><thead><tr><th>Fecha</th><th>Muestra</th><th>Autorizó</th>${PREGUNTAS.map((p) => `<th title="${e(p.t)}">${typeof p.n === "number" ? "P" + p.n : "Correo"}</th>`).join("")}</tr></thead>
      <tbody>${l.map((x) => `<tr><td>${fecha(x.fecha)}</td><td>${e(x.codigo)}</td><td>${x.consentimiento ? "Si" : "No"}</td>${PREGUNTAS.map((p) => `<td>${e(x.respuestas?.[p.n])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : `<div class="vacio">Todavía no hay respuestas.</div>`}`);
  }

  return { panelInforme, rutas: [[/^#\/encuesta\/([a-f0-9]{24})/, encuesta], [/^#\/encuestas$/, encuestas]] };
}
