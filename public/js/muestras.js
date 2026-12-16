/** Pantallas de la etapa de muestras: recepcion (F-002), listado maestro (F-001), cola y usuarios del laboratorio. */
import { tabla002, ESTILOS002, PREESTABLECIDAS } from "./formato002.js";

const ESTADO = { borrador: "Acta en preparación", por_firmar: "Falta la firma", en_cola: "En turno de análisis", en_analisis: "En análisis", por_validar: "En validación", validada: "Análisis terminado", rechazada: "Rechazada" };

export function pantallasMuestras({ api, marco, act, avisar, e, fecha, yo, firmaPad, panelInforme }) {
  const $ = (s) => document.querySelector(s);
  const todos = (s) => [...document.querySelectorAll(s)];
  const esCliente = () => yo().rol === "Cliente";
  const sinDatos = (t) => `<div class="vacio">${t}</div>`;
  const tabla = (cab, filas) => `<div class="tarjeta tabla-scroll"><table><thead><tr>${cab.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${filas.join("")}</tbody></table></div>`;

  async function muestras() {
    const [l, pend] = await Promise.all([api("/muestras"), esCliente() ? [] : api("/muestras-pendientes")]);
    const lista = l.length ? tabla(["Código", "Cliente", "Muestra", "Recepción", "Estado"], l.map((m) => `<tr><td><a href="#/muestra/${m._id}">${e(m.codigo || "sin código")}</a></td><td>${e(m.cliente)}</td><td>${e(m.tipo)} · ${e(m.matriz)}</td><td>${fecha(m.fecha)}</td><td>${ESTADO[m.estado]}${m.revision ? " · <b>pide revisión</b>" : ""}</td></tr>`)) : sinDatos("Todavía no hay muestras.");
    if (esCliente()) return marco("#/muestras", `<h1>Mis muestras</h1>${lista}`);
    marco("#/muestras", `<h1>Muestras</h1><h2>Listas para recibir</h2>${pend.length ? tabla(["Cliente", "Cotización", "Descripción", "Recibidas", ""], pend.map((p, i) => `<tr><td>${e(p.cliente)}<div class="mini">${e(p.cedula_nit)}</div></td><td>${e(p.cotizacion)}</td><td>${e(p.descripcion)}</td><td>${p.muestras.map((m) => e(m.codigo || "rechazada")).join(", ") || "—"}</td><td><button class="chico primario" data-rec="${i}">Recibir muestra</button></td></tr>`)) : sinDatos("Ningún cliente pendiente de entregar muestra.")}<div id="recep"></div><h2>Registradas</h2>${lista}`);
    todos("[data-rec]").forEach((b) => (b.onclick = () => formRecibir(pend[b.dataset.rec])));
  }

  async function formRecibir(p) {
    const catalogo = await api("/catalogo?activo=true");
    const campo = (n, t, extra = "") => `<div><label>${t}</label><input name="${n}" ${extra}></div>`;
    const ensayo = (x) => `<label style="display:flex;gap:.4rem"><input type="checkbox" class="ens" checked style="width:auto" data-n="${e(x.nombre)}" data-m="${e(x.metodo)}" data-t="${e(x.tecnica)}"> ${e(x.nombre)}</label>`;
    $("#recep").innerHTML = `<form class="tarjeta" id="fr"><h2>Recibir muestra de ${e(p.cliente)}</h2><div class="rejilla">
      <div><label>Ítem de la cotización</label><select name="item" id="item">${p.items.map((i) => `<option value="${i.n}">${e(i.titulo)}</option>`).join("")}</select></div>
      ${campo("tipo", "Tipo de muestra *", "required")}${campo("matriz", "Matriz *", "required")}${campo("cantidad", "Cantidad *", 'type="number" min="1" step="any" required')}
      <div><label>Unidad</label><select name="unidad"><option value="g">gramos</option><option value="ml">mililitros</option></select></div>
      ${campo("municipio", "Municipio de recolección")}${campo("direccion_toma", "Dirección de toma")}${campo("lugar_toma", "Lugar de toma")}${campo("recolectada_por", "Recolectada por")}${campo("procedimiento", "Procedimiento de muestreo")}${campo("fecha_recoleccion", "Fecha y hora de recolección", 'type="datetime-local"')}${campo("descripcion", "Descripción / estado físico")}</div>
      <label>Observaciones (problemas encontrados)</label>${PREESTABLECIDAS.map((t, i) => `<label style="display:flex;gap:.4rem"><input type="checkbox" class="obs" value="${i + 1}" style="width:auto"> ${i + 1}. ${t}</label>`).join("")}
      ${campo("motivo", "Explicación (si marcó «Otro» o va a rechazar)")}
      <label>Ensayos a realizar</label><div id="ensayos"></div><select id="mas"><option value="">Agregar ensayo del catálogo…</option>${catalogo.map((c) => `<option value="${c._id}">${e(c.nombre)}</option>`).join("")}</select>
      <div id="sugerencia" class="nota"></div><div class="acciones"><button class="primario" id="acep">Aceptar muestra</button><button type="button" id="rech">Rechazar muestra</button></div></form>`;
    const f = $("#fr");
    const poner = () => { $("#ensayos").innerHTML = (p.items[$("#item").value - 1]?.ensayos || []).map(ensayo).join(""); };
    const sugerir = () => {
      const malos = todos(".obs:checked").map((x) => Number(x.value)).filter((n) => n <= 6), q = Number(f.elements.cantidad.value);
      $("#sugerencia").textContent = !q ? "Escriba la cantidad para ver la sugerencia." : malos.length || q < 300 ? `Sugerencia: NO es viable (${q < 300 ? "menos de 300 g/ml" : "tiene observaciones"}). Si la acepta así, el cliente asume el error.` : "Sugerencia: la muestra es viable.";
    };
    poner(); sugerir(); f.oninput = sugerir;
    $("#item").onchange = poner;
    $("#mas").onchange = (ev) => { const c = catalogo.find((x) => x._id === ev.target.value); if (c) $("#ensayos").insertAdjacentHTML("beforeend", ensayo({ nombre: c.nombre, metodo: c.metodologia, tecnica: c.tecnica })); ev.target.value = ""; };
    const mandar = async (aceptar) => {
      const b = { ...Object.fromEntries(new FormData(f)), id_solicitud: p.id_solicitud, aceptar, observaciones: todos(".obs:checked").map((x) => Number(x.value)),
        parametros: todos(".ens:checked").map((x) => ({ nombre: x.dataset.n, metodo: x.dataset.m, tecnica: x.dataset.t })) };
      const r = await api("/muestras", { method: "POST", body: b }); avisar(r.msg);
      if (aceptar) location.hash = "#/muestra/" + r._id; else muestras();
    };
    f.onsubmit = (ev) => { ev.preventDefault(); act($("#acep"), () => mandar(true)); };
    $("#rech").onclick = (ev) => { if (f.reportValidity() && confirm("¿Rechazar la muestra y enviar la constancia?")) act(ev.target, () => mandar(false)); };
    f.scrollIntoView({ behavior: "smooth" });
  }

  /* Hoja F-002 tipo Excel */
  function hojaEditable(m) {
    const doc = $("#hoja").contentDocument, filas = m.hoja;
    doc.open(); doc.write(`<!doctype html><meta charset="utf-8"><style>${ESTILOS002} body{min-width:900px;padding:6px;background:#e6e6e6}</style><body>${tabla002(filas, { editor: true, imagenes: m.imagenes })}</body>`); doc.close();
    const celdas = [...doc.querySelectorAll("[data-p]")], fx = $("#fx");
    let activa = null;
    const valor = (c, v) => { const [i, j] = c.dataset.p.split(".").map(Number); filas[i][j].v = v; };
    doc.addEventListener("focusin", (ev) => { if (!ev.target.dataset?.p) return; activa = ev.target; fx.value = activa.innerText; const td = activa.closest("td"); $("#celda").textContent = String.fromCharCode(64 + Math.round(1 + td.offsetLeft / doc.querySelector("table").offsetWidth * 13 - 0.4)) + td.parentElement.rowIndex; });
    doc.addEventListener("input", (ev) => { if (!ev.target.dataset?.p) return; valor(ev.target, ev.target.innerText); fx.value = ev.target.innerText; });
    doc.addEventListener("keydown", (ev) => {
      if (!ev.target.dataset?.p || !["Tab", "Enter"].includes(ev.key) || ev.altKey) return;
      ev.preventDefault(); celdas[celdas.indexOf(ev.target) + (ev.shiftKey ? -1 : 1)]?.focus();
    });
    fx.oninput = () => { if (activa) { activa.textContent = fx.value; valor(activa, fx.value); } };
  }

  async function muestra(id) {
    const m = await api("/muestras/" + id), pers = !esCliente();
    const rev = m.revisiones.find((r) => r.estado === "abierta");
    const editable = pers && (m.estado === "borrador" || (m.estado === "por_firmar" && rev));
    const historial = m.revisiones.length ? `<div class="tarjeta"><h2>Solicitudes de revisión</h2>${m.revisiones.map((r) => `<p>${e(r.texto)} <span class="mini">${fecha(r.fecha)} · ${e(r.estado)}</span>${r.respuesta ? `<br>Laboratorio: ${e(r.respuesta)}` : ""}</p>`).join("")}</div>` : "";
    marco("#/muestras", `<div class="cab"><div><span class="numero-cot">${e(m.codigo || "Muestra rechazada")}</span><div class="mini">${e(m.tipo)} · ${e(m.matriz)} · ${m.cantidad} ${m.unidad} · ${ESTADO[m.estado]}</div></div>
      <div class="acciones"><a class="boton" href="#/muestras">Volver</a>${m.codigo ? `<a class="boton" target="_blank" href="/api/muestras/${id}/pdf">Abrir PDF</a>` : ""}${pers && m.codigo ? `<a class="boton" target="_blank" href="/api/muestras/${id}/rotulo">Imprimir rótulo</a>` : ""}</div></div>${m.codigo && m.estado === "rechazada" ? `<div class="nota">Rechazada: ${e(m.motivo || "")}</div>` : ""}${historial}<div id="panel"></div>
      ${editable ? `<div class="acciones" style="flex-wrap:nowrap;align-items:center;margin:.5rem 0"><b id="celda" style="min-width:3rem">—</b><i>fx</i><input id="fx" style="flex:1" aria-label="Barra de edición"></div><iframe id="hoja" title="Acta de recepción" style="width:100%;height:70vh;border:1px solid #bbb"></iframe>` : m.hoja ? `<iframe class="vista-pdf" title="Acta de recepción" src="/api/muestras/${id}/pdf?t=${Date.now()}"></iframe>` : `<div class="nota">${e(m.motivo || "No fue aceptada. Puede traer una nueva muestra.")}</div>`}`);
    await panelInforme(id, $("#panel"));
    const panel = $("#panel"), post = (ruta, body) => api(`/muestras/${id}/${ruta}`, { method: "POST", body });
    if (editable) {
      hojaEditable(m);
      panel.innerHTML = `<div class="acciones"><button id="g">Guardar</button>${yo().es_principal ? `<button class="primario" id="env">Guardar y enviar a firma</button>` : `<span class="mini">La envía el laboratorista principal (lleva su firma).</span>`}</div>${rev ? `<form id="resp" class="tarjeta" style="margin-top:.6rem"><label>O responder sin cambiar el acta</label><textarea id="rtxt" rows="2" required minlength="5"></textarea><button id="br">Enviar explicación</button></form>` : ""}`;
      const guardar = () => api(`/muestras/${id}`, { method: "PUT", body: { hoja: m.hoja } });
      $("#g").onclick = (ev) => act(ev.target, async () => { await guardar(); avisar("Guardado"); });
      if ($("#env")) $("#env").onclick = (ev) => act(ev.target, async () => { await guardar(); const r = await post("enviar"); avisar(r.msg); muestra(id); });
      if (rev) $("#resp").onsubmit = (ev) => { ev.preventDefault(); act($("#br"), async () => { const r = await post("responder", { respuesta: $("#rtxt").value }); avisar(r.msg); muestra(id); }); };
    }
    if (!pers && m.estado === "por_firmar") {
      if (rev) { panel.innerHTML = `<div class="nota">Su solicitud de revisión está pendiente.</div>`; return; }
      panel.innerHTML = `<div class="acciones" id="elegir"><button class="primario" id="bfir">Firmar</button><button id="brevi">Solicitar revisión</button></div>
        <div class="tarjeta" id="tf" hidden><h2>Firmar acta ${e(m.codigo)}</h2><div class="firma-caja"><canvas id="cv" aria-label="Espacio para dibujar su firma"></canvas></div><button type="button" class="chico" id="limpiar">Borrar firma</button>
        <label style="display:flex;gap:.5rem;margin:.8rem 0"><input type="checkbox" id="acepta" style="width:auto"> Acepto las condiciones del servicio del acta.</label><div class="acciones"><button class="primario" id="fb">Firmar</button><button data-x>Cancelar</button></div></div>
        <div class="tarjeta" id="tr" hidden><h2>Solicitar revisión</h2><textarea id="rt" rows="3" aria-label="Qué quiere que se revise"></textarea><div class="acciones"><button class="primario" id="er">Enviar solicitud</button><button data-x>Cancelar</button></div></div>`;
      let sp = null;
      const ver = (x) => { $("#elegir").style.display = x ? "none" : ""; $("#tf").hidden = x !== "tf"; $("#tr").hidden = x !== "tr"; };
      todos("[data-x]").forEach((b) => (b.onclick = () => ver(null)));
      $("#brevi").onclick = () => ver("tr");
      $("#bfir").onclick = () => { ver("tf"); if (!sp) { sp = firmaPad($("#cv")); if (sp) $("#limpiar").onclick = () => sp.clear(); } };
      $("#er").onclick = (ev) => act(ev.target, async () => { const r = await post("revision", { texto: $("#rt").value }); avisar(r.msg); muestra(id); });
      $("#fb").onclick = (ev) => act(ev.target, async () => { if (!sp || sp.isEmpty()) throw new Error("Dibuje su firma"); const r = await post("firmar", { firma_png: sp.toDataURL("image/png"), acepta: $("#acepta").checked }); avisar(r.msg); muestra(id); });
    }
  }

  async function listado() {
    const { columnas, filas } = await api("/listado");
    marco("#/listado", `<div class="cab"><h1>Listado maestro de muestras</h1><a class="boton primario" href="/api/listado.xlsx">Descargar Excel</a></div><p class="mini">CAT–ST–MI–F–001. Edite cualquier celda (menos el código); se guarda al salir de ella.</p>
      ${filas.length ? `<div class="tarjeta" style="overflow:auto;max-height:70vh"><table id="lm" style="font-size:.75rem;border-collapse:collapse;white-space:nowrap"><thead><tr>${columnas.map((c) => `<th style="border:1px solid #bbb;background:#39a900;color:#fff;padding:4px">${e(c)}</th>`).join("")}</tr></thead><tbody>${filas.map((f) => `<tr data-id="${f._id}">${f.celdas.map((v, i) => `<td style="border:1px solid #bbb;padding:3px;min-width:5rem" ${i === 1 ? "" : 'contenteditable="plaintext-only"'}>${e(v)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : sinDatos("Todavía no hay muestras aceptadas.")}`);
    todos("#lm tbody tr").forEach((tr) => tr.addEventListener("focusout", async (ev) => {
      if (ev.target.textContent === ev.target.dataset.antes) return;
      try { await api(`/listado/${tr.dataset.id}`, { method: "PUT", body: { celdas: [...tr.cells].map((c) => c.textContent) } }); avisar("Guardado"); } catch (x) { avisar(x.message, "error"); }
    }));
    todos("#lm td[contenteditable]").forEach((td) => td.addEventListener("focusin", () => { td.dataset.antes = td.textContent; }));
  }

  async function equipo() {
    const l = await api("/equipo");
    const roles = (r) => ["laboratorista", "analista"].map((x) => `<option value="${x}" ${x === r ? "selected" : ""}>${x}</option>`).join("");
    marco("#/equipo", `<h1>Usuarios del laboratorio</h1><form class="tarjeta" id="fn"><div class="rejilla"><div><label>Nombre</label><input name="nombre" required></div><div><label>Correo</label><input name="correo" type="email" required></div><div><label>Rol</label><select name="rol">${roles("analista")}</select></div></div>
      <p class="mini">Laboratorista: hace todo menos asignar roles. Analista: solo ve la cola con código y ensayos.<br>La contraseña inicial es el mismo correo (en minúsculas); al entrar el sistema obliga a cambiarla.</p><button class="primario" id="cr">Crear usuario</button></form>
      ${l.length ? tabla(["Nombre", "Correo", "Rol", "Acceso"], l.map((u) => `<tr><td>${e(u.nombre)}</td><td>${e(u.correo)}</td><td><select data-rol="${u._id}">${roles(u.rol)}</select></td><td><button class="chico" data-act="${u._id}" data-v="${u.activo ? "" : "1"}">${u.activo ? "Desactivar" : "Activar"}</button></td></tr>`)) : sinDatos("Aún no hay más usuarios.")}`);
    const cambiar = (uid, body) => api("/equipo/" + uid, { method: "PUT", body }).then(() => { avisar("Guardado"); equipo(); }).catch((x) => avisar(x.message, "error"));
    $("#fn").onsubmit = (ev) => { ev.preventDefault(); act($("#cr"), async () => { const r = await api("/equipo", { method: "POST", body: Object.fromEntries(new FormData(ev.target)) }); avisar(r.msg); equipo(); }); };
    todos("[data-rol]").forEach((s) => (s.onchange = () => cambiar(s.dataset.rol, { rol: s.value })));
    todos("[data-act]").forEach((b) => (b.onclick = () => cambiar(b.dataset.act, { activo: !!b.dataset.v })));
  }

  return [[/^#\/muestras$/, muestras], [/^#\/muestra\/([a-f0-9]{24})/, muestra], [/^#\/listado$/, listado], [/^#\/equipo$/, equipo]];
}
