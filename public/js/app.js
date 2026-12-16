import { pantallasInforme } from "./informe.js";
import { pantallasMuestras } from "./muestras.js";
import { pantallasAnalisis } from "./analisis.js";
// Frontend estático de LABFICAT (fase 1: RF-01 a RF-03). Sin framework: rutas por hash.
const $ = (s, r = document) => r.querySelector(s);
const e = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = (n) => "$ " + Math.round(Number(n) || 0).toLocaleString("es-CO");
const fecha = (d) => (d ? new Date(d).toLocaleString("es-CO", { timeZone: "America/Bogota", dateStyle: "medium", timeStyle: "short" }) : "—");
const app = $("#app");
let yo = null; // usuario en sesión

async function api(url, { method = "GET", body, form } = {}) {
  const r = await fetch("/api" + url, { method, credentials: "same-origin", headers: body ? { "Content-Type": "application/json" } : {}, body: form || (body ? JSON.stringify(body) : undefined) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && yo) { yo = null; location.hash = "#/login"; } throw new Error(j.msg || "Error inesperado"); }
  return j;
}
function avisar(msg, tipo = "") { const d = document.createElement("div"); d.className = tipo; d.textContent = msg; $("#aviso").append(d); setTimeout(() => d.remove(), tipo ? 7000 : 4500); }
const act = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (x) { avisar(x.message, "error"); } finally { btn.disabled = false; } };
const eti = (s) => `<span class="etiqueta ${e(s)}">${e(s)}</span>`;
const esPersonal = () => yo && yo.rol !== "Cliente";
const can = (p) => yo?.permisos?.includes(p);

/* ---------- Estructura general ---------- */
const LEGAL = {
  terminos: "https://historico.sena.edu.co/es-co/Paginas/politicasCondicionesUso.aspx",
  privacidad: "https://compromiso.sena.edu.co/mapa/descarga.php?id=6914",   // Politica de proteccion de datos personales
  seguridad: "https://compromiso.sena.edu.co/index.php?text=inicio&id=27",
};
const enlace = (k, t) => `<a href="${LEGAL[k]}" target="_blank" rel="noopener">${t}</a>`;
function firmaPad(cv) {
  if (!window.SignaturePad) { avisar("No se pudo cargar el módulo de firma. Revise su conexión e intente de nuevo.", "error"); return null; }
  const r = Math.max(window.devicePixelRatio || 1, 1); cv.width = cv.offsetWidth * r; cv.height = 190 * r; cv.getContext("2d").scale(r, r);
  return new window.SignaturePad(cv, { penColor: "#000" });
}

function marco(activo, html) {
  const nav = yo.rol === "Analista" ? [["#/cola", "Cola de muestras"], ["#/perfil", "Mi perfil"]] : yo.rol === "Produccion" ? [["#/produccion", "Cupones pendientes"], ["#/perfil", "Mi perfil"]] : esPersonal()
    ? [["#/solicitudes", "Solicitudes"], ...(can("cupones.ver") ? [["#/seguimiento", "Cupones y seguimiento"]] : []), ...(can("pagos.ver") ? [["#/pagos", "Registro de pagos"]] : []), ["#/nueva-solicitud", "Nueva solicitud"], ["#/muestras", "Muestras"], ["#/listado", "Listado maestro"], ["#/cola", "Cola"], ["#/orden", "Orden de servicios"], ["#/encuestas", "Encuestas"], ...(yo.es_principal ? [["#/equipo", "Usuarios"]] : []), ["#/clientes", "Clientes"], ["#/catalogo", "Catálogos"], ["#/notificaciones", "Correos enviados"], ...(can("auditoria.ver") ? [["#/auditoria", "Auditoría"]] : []), ["#/perfil", "Mi perfil"]]
    : [["#/estado", "Mi estado"], ["#/solicitar", "Nueva solicitud"], ["#/mis-cotizaciones", "Mis cotizaciones"], ["#/mis-pagos", "Mis pagos"], ["#/muestras", "Mis muestras"], ["#/perfil", "Mi perfil"]];
  const links = nav.map(([h, t]) => `<a href="${h}" class="${activo === h ? "activo" : ""}">${t}</a>`).join("");
  const salir = `<button id="salir" class="chico">Cerrar sesión</button>`;
  app.innerHTML = esPersonal()
    ? `<div class="estructura"><aside class="lateral"><div class="marca"><i></i>LABFICAT</div>${links}<div class="pie">${e(yo.nombre)}<br>${e(yo.rol)}<br>${salir}</div></aside><main class="contenido">${html}</main></div>`
    : `<header class="cliente-barra"><div class="marca"><i></i>LABFICAT</div>${links}<span class="esp"></span><span class="mini" style="color:#cfdccb">${e(yo.nombre)}</span>${salir}</header><main class="contenido">${html}</main>`;
  $("#salir").onclick = async () => { await api("/auth/logout", { method: "POST" }).catch(() => {}); yo = null; location.hash = "#/login"; };
}

/* ---------- Acceso ---------- */
function vistaLogin() {
  app.innerHTML = `<div class="login"><form class="tarjeta" id="f"><div class="marca" style="color:var(--tinta)"><i></i>LABFICAT</div><h1>Ingresar</h1>
    <p class="mini">Laboratorio de Caracterización Fisicoquímica de Alimentos · SENA San Gil</p>
    <label for="c">Correo</label><input id="c" type="email" autocomplete="username" required>
    <label for="p" style="margin-top:.7rem">Contraseña</label><input id="p" type="password" autocomplete="current-password" required>
    <div class="acciones" style="margin-top:1rem"><button class="primario" id="b">Ingresar</button><a href="#/recuperar" class="boton">Olvidé mi contraseña</a></div><p style="margin-top:1rem">¿No tiene cuenta? <a href="#/registro">Regístrese</a></p></form></div>`;
  $("#f").onsubmit = (ev) => { ev.preventDefault(); act($("#b"), async () => { await api("/auth/login", { method: "POST", body: { correo: $("#c").value, contrasena: $("#p").value } }); await cargarYo(); const d = sessionStorage.getItem("destino"); sessionStorage.removeItem("destino"); location.hash = d || (yo.rol === "Produccion" ? "#/produccion" : esPersonal() ? "#/solicitudes" : "#/estado"); }); };
}
const CLAVES = `<div><label>Contraseña (mínimo 8) *</label><input name="contrasena" type="password" minlength="8" autocomplete="new-password" required></div><div><label>Confirme la contraseña *</label><input name="confirmacion" type="password" minlength="8" autocomplete="new-password" required></div>`;
const MUESTRA = `<div class="ancho"><label>¿Qué muestra tiene? *</label><textarea name="descripcion_muestra" required></textarea></div><div class="ancho"><label>¿Cuál es su necesidad? *</label><textarea name="descripcion_necesidad" required></textarea></div>`;
const campoF = (n, t, req = false, tipo = "text") => `<div><label>${t}${req ? " *" : ""}</label><input name="${n}" type="${tipo}" ${req ? "required" : ""}></div>`;

async function vistaRegistro() {
  const tips = await api("/auth/tipologias");
  app.innerHTML = `<div class="login"><form class="tarjeta" id="f" style="max-width:760px;width:100%"><h1>Crear cuenta</h1><div class="rejilla">
   ${campoF("cedula_nit", "Cédula / NIT", true)}${campoF("nombre", "Nombre o razón social", true)}${campoF("correo", "Correo", true, "email")}${campoF("telefono", "Teléfono / celular", true)}
   <div><label>Tipo de persona</label><select name="tipo_persona"><option value="natural">Natural</option><option value="juridica">Jurídica</option></select></div>
   <div><label>Tipología</label><select name="id_tipologia"><option value="">Seleccione…</option>${tips.map((t) => `<option value="${t._id}">${e(t.nombre)}</option>`).join("")}</select></div>
   ${campoF("nombre_contacto", "Persona de contacto")}${campoF("cargo", "Cargo")}${campoF("direccion", "Dirección", true)}${campoF("ciudad", "Ciudad", true)}${campoF("departamento", "Departamento", true)}<div></div>
   <div class="ancho"><label style="display:flex;gap:.5rem;color:var(--tinta)"><input type="checkbox" name="soy_sena" id="soysena" style="width:auto"> Soy del SENA</label></div>
   <div id="vinc" hidden><label>Vínculo con el SENA</label><select name="sena_vinculo">${["aprendiz", "instructor", "funcionario", "contratista"].map((x) => `<option value="${x}">${x}</option>`).join("")}</select></div>
   ${CLAVES}
   <div class="ancho"><label style="display:flex;gap:.5rem;color:var(--tinta)"><input type="checkbox" name="autoriza" required style="width:auto"> Acepto los ${enlace("terminos", "términos y condiciones")} y autorizo el tratamiento de mis datos personales según la ${enlace("privacidad", "política de protección de datos personales")} (Ley 1581 de 2012) y la ${enlace("seguridad", "política de seguridad y privacidad de la información")}.</label></div></div>
   <div class="acciones" style="margin-top:1rem"><button class="primario" id="b">Registrarme</button><a class="boton" href="#/login">Ya tengo cuenta</a></div></form></div>`;
  $("#soysena").onchange = (ev) => { $("#vinc").hidden = !ev.target.checked; };
  $("#f").onsubmit = (ev) => { ev.preventDefault(); act($("#b"), async () => {
    const b = Object.fromEntries(new FormData(ev.target)); b.autoriza_tratamiento_datos = ev.target.elements.autoriza.checked; delete b.autoriza; b.soy_sena = ev.target.elements.soy_sena.checked;
    await api("/auth/registro", { method: "POST", body: b }); await cargarYo(); avisar("Registro exitoso"); location.hash = "#/solicitar";
  }); };
}

function vistaSolicitar() {
  marco("#/solicitar", `<h1>Nueva solicitud</h1><p class="mini">Cuéntenos qué muestra tiene. El laboratorio elegirá los ensayos y le enviará la cotización.</p>
   <form id="f" class="tarjeta"><div class="rejilla">${MUESTRA}</div><button class="primario" id="b" style="margin-top:1rem">Enviar solicitud</button></form>`);
  $("#f").onsubmit = (ev) => { ev.preventDefault(); act($("#b"), async () => { await api("/mis-solicitudes", { method: "POST", body: Object.fromEntries(new FormData(ev.target)) }); avisar("Solicitud enviada con éxito"); location.hash = "#/estado"; }); };
}

function vistaCambiarClave() {
  app.innerHTML = `<div class="login"><form class="tarjeta" id="f"><h1>Cambie su contraseña</h1><p class="mini">Es su primer ingreso. Elija una contraseña nueva para continuar.</p>
    <label>Contraseña actual</label><input name="actual" type="password" required><label>Contraseña nueva (mínimo 8)</label><input name="nueva" type="password" minlength="8" required><label>Confirme la contraseña nueva</label><input name="confirmacion" type="password" minlength="8" required>
    <button class="primario" id="b" style="margin-top:1rem">Guardar</button></form></div>`;
  $("#f").onsubmit = (ev) => { ev.preventDefault(); act($("#b"), async () => {
    const b = Object.fromEntries(new FormData(ev.target)); if (b.nueva !== b.confirmacion) throw new Error("Las contraseñas no coinciden");
    await api("/auth/cambiar-clave", { method: "POST", body: b }); await cargarYo(); avisar("Contraseña actualizada"); location.hash = "#/";
  }); };
}

function vistaRecuperar() {
  app.innerHTML = `<div class="login"><div class="tarjeta"><h1>Recuperar contraseña</h1><form id="f1"><label>Correo de su cuenta</label><input id="c" type="email" required>
    <div class="acciones" style="margin-top:.8rem"><button class="primario" id="b1">Enviarme un código</button><a class="boton" href="#/login">Volver</a></div></form>
    <form id="f2" hidden style="margin-top:1rem"><div class="ok">Si el correo está registrado, le enviamos un código de 6 dígitos. Vence en 10 minutos.</div><label>Código</label><input id="k" inputmode="numeric" maxlength="6" required>
    <label style="margin-top:.6rem">Contraseña nueva (mínimo 8 caracteres)</label><input id="n" type="password" minlength="8" autocomplete="new-password" required><button class="primario" id="b2" style="margin-top:.8rem">Cambiar contraseña</button></form></div></div>`;
  $("#f1").onsubmit = (ev) => { ev.preventDefault(); act($("#b1"), async () => { await api("/auth/recuperar", { method: "POST", body: { correo: $("#c").value } }); $("#f2").hidden = false; }); };
  $("#f2").onsubmit = (ev) => { ev.preventDefault(); act($("#b2"), async () => { await api("/auth/restablecer", { method: "POST", body: { correo: $("#c").value, codigo: $("#k").value, nueva: $("#n").value } }); avisar("Contraseña cambiada. Ya puede ingresar"); location.hash = "#/login"; }); };
}

/* ---------- Solicitudes (RF-01 / RF-12) ---------- */
async function vistaSolicitudes() {
  const solo = (ruta, vacio) => (esPersonal() ? api(ruta).catch(() => vacio) : vacio);
  const [lista, res, recl, sena] = await Promise.all([api("/solicitudes"), solo("/estado/resumen", null), solo("/reclamos", []), solo("/clientes-sena", [])]);
  const c = res?.cotizaciones || {};
  marco("#/solicitudes", `<div class="cab"><h1>Solicitudes</h1><a class="boton primario" href="#/nueva-solicitud">Nueva solicitud</a></div>
   ${res ? `<p class="mini">Cotizaciones: ${c.borrador || 0} en borrador · ${c.enviada || 0} enviadas · ${c.firmada || 0} firmadas · ${res.clientes} clientes</p>` : ""}
   ${sena.length ? `<div class="tarjeta"><h2>Vínculos SENA por confirmar</h2>${sena.map((c) => `<p>${e(c.nombre)} · ${e(c.cedula_nit)} · <b>${e(c.sena_vinculo)}</b> <button class="chico primario" data-sena="${c._id}" data-ok="1">Confirmar</button> <button class="chico" data-sena="${c._id}">No es del SENA</button></p>`).join("")}</div>` : ""}
   ${recl.length ? `<div class="tarjeta"><h2>Revisiones por atender</h2>${recl.map((r) => `<p><a href="#/cotizacion/${r.id_cotizacion}"><b>${e(r.etiqueta)}</b></a> · ${e(r.id_cliente?.nombre)} <span class="mini">${e(r.texto)}</span></p>`).join("")}</div>` : ""}
   ${lista.length ? `<div class="tarjeta tabla-scroll"><table><thead><tr><th>Fecha</th><th>Cliente</th><th>Muestra y necesidad</th><th>Estado</th><th>Cotización</th><th></th></tr></thead><tbody>
   ${lista.map((s) => { const cot = s.cotizaciones.at(-1); return `<tr><td>${fecha(s.fecha_creacion)}</td><td>${e(s.id_cliente?.nombre)}<div class="mini">${e(s.id_cliente?.cedula_nit)}</div></td><td><b>${e(s.descripcion_muestra)}</b><div>${e(s.descripcion_necesidad)}</div><a href="/api/solicitudes/${s._id}/formato" target="_blank">Ver formato 0039</a></td><td>${eti(s.estado_flujo)}</td>
   <td>${cot ? `<a href="#/cotizacion/${cot._id}">${e(cot.numero_cotizacion)}V${cot.version}</a> ${eti(cot.estado)}` : "—"}</td>
   <td>${cot ? "" : can("cotizaciones.crear") ? `<a class="boton chico" href="#/cotizacion-nueva/${s._id}">Crear cotización</a>` : ""}</td></tr>`; }).join("")}</tbody></table></div>`
   : `<div class="vacio">Aún no hay solicitudes. Registre la primera cuando un cliente contacte al laboratorio.</div>`}`);
  document.querySelectorAll("[data-sena]").forEach((b) => (b.onclick = () => act(b, async () => { const r = await api(`/clientes/${b.dataset.sena}/sena`, { method: "POST", body: { confirmar: !!b.dataset.ok } }); avisar(r.msg); vistaSolicitudes(); })));
}

async function vistaNuevaSolicitud() {
  const tips = await api("/tipologias?activo=true");
  marco("#/nueva-solicitud", `<h1>Nueva solicitud</h1><p class="mini">Escriba primero la cédula o NIT: si el cliente ya existe, se cargan sus datos y su historial.</p>
  <form id="f" class="tarjeta"><div class="rejilla">
   <div><label>Cédula / NIT *</label><div class="acciones" style="flex-wrap:nowrap"><input name="cedula_nit" required><button type="button" id="buscar">Buscar</button></div></div>
   <div><label>Nombre o razón social *</label><input name="nombre" required></div>
   <div><label>Correo *</label><input name="correo" type="email" required></div>
   <div><label>Teléfono / celular *</label><input name="telefono" required></div>
   <div><label>Tipo de usuario</label><select name="tipo_usuario"><option value="externo">Externo (paga)</option><option value="interno">SENA (sin cobro)</option></select></div>
   <div><label>Vínculo SENA (si aplica)</label><select name="sena_vinculo"><option value="">—</option>${["aprendiz", "instructor", "funcionario", "contratista"].map((x) => `<option value="${x}">${x}</option>`).join("")}</select></div>
   <div><label>Tipología SENOVA</label><select name="id_tipologia"><option value="">Seleccione…</option>${tips.map((t) => `<option value="${t._id}">${e(t.nombre)}</option>`).join("")}</select></div>
   <div><label>Tipo de persona</label><select name="tipo_persona"><option value="natural">Natural</option><option value="juridica">Jurídica</option></select></div>
   <div><label>Persona de contacto</label><input name="nombre_contacto"></div><div><label>Cargo</label><input name="cargo"></div>
   <div><label>Dirección</label><input name="direccion"></div><div><label>Ciudad</label><input name="ciudad"></div><div><label>Departamento</label><input name="departamento"></div>
   ${MUESTRA}<div class="ancho" id="claves"><p class="mini">La persona escribe su propia contraseña para crear la cuenta.</p><div class="rejilla">${CLAVES}</div></div>
   <div class="ancho" id="habeas"><label style="display:flex;gap:.5rem;align-items:flex-start;color:var(--tinta)"><input type="checkbox" name="autoriza" style="width:auto;margin-top:.25rem"> El cliente autoriza el tratamiento de sus datos personales (Ley 1581 de 2012).</label></div>
  </div><div id="hist"></div><div class="acciones" style="margin-top:1rem"><button class="primario" id="b">Registrar solicitud</button></div></form><div id="res"></div>`);
  const f = $("#f"), v = (n) => f.elements[n];
  const pedirClaves = (si) => { $("#claves").hidden = !si; ["contrasena", "confirmacion"].forEach((n) => { v(n).required = si; v(n).disabled = !si; }); };
  v("cedula_nit").oninput = () => { pedirClaves(true); $("#habeas").hidden = false; };
  $("#buscar").onclick = (ev) => act(ev.target, async () => {
    const r = await api("/clientes/buscar?cedula_nit=" + encodeURIComponent(v("cedula_nit").value.trim()));
    if (!r.existe) { $("#hist").innerHTML = `<div class="nota">No existe un cliente con ese documento. Complete sus datos.</div>`; $("#habeas").hidden = false; pedirClaves(true); return; }
    ["nombre", "correo", "telefono", "tipo_usuario", "id_tipologia", "tipo_persona", "nombre_contacto", "cargo", "direccion", "ciudad", "departamento"].forEach((k) => { if (v(k)) v(k).value = r.cliente[k] ?? ""; });
    $("#habeas").hidden = true; pedirClaves(!r.tiene_cuenta);
    $("#hist").innerHTML = `<div class="ok"><b>Cliente existente:</b> se cargaron sus datos (no se duplica). ${r.tiene_cuenta ? "Ya tiene cuenta." : "Aún no tiene cuenta: debe escribir su contraseña."}</div>
      ${r.historial.cotizaciones.length ? `<p class="mini">Historial: ${r.historial.cotizaciones.map((c) => `${e(c.numero_cotizacion)}V${c.version} (${e(c.estado)})`).join(" · ")}</p>` : `<p class="mini">Sin cotizaciones anteriores.</p>`}`;
  });
  f.onsubmit = (ev) => { ev.preventDefault(); act($("#b"), async () => {
    const b = Object.fromEntries(new FormData(f)); b.autoriza_tratamiento_datos = f.elements.autoriza.checked; delete b.autoriza; if (!b.id_tipologia) delete b.id_tipologia;
    const r = await api("/solicitudes", { method: "POST", body: b });
    $("#res").innerHTML = `<div class="tarjeta"><h2>Solicitud registrada</h2><p>${r.cliente_nuevo ? "Se creó el cliente nuevo." : "Se usó el cliente existente."} Estado: ${eti("en tramite")}</p>
      <div class="acciones"><a class="boton primario" href="#/cotizacion-nueva/${r.solicitud._id}">Crear la cotización</a><a class="boton" href="#/solicitudes">Ver solicitudes</a></div></div>`;
    f.hidden = true; $("#res").scrollIntoView({ behavior: "smooth" });
  }); };
}

/* ---------- Editor de cotización: hoja 0039 (RF-02) ---------- */
async function editorCotizacion({ cotId, solicitudId }) {
  if (!cotId) { const c = await api("/cotizaciones", { method: "POST", body: { id_solicitud: solicitudId } }); location.replace("#/cotizacion/" + c._id); return; }
  const { abrirEditor } = await import("./editor.js");
  await abrirEditor({ cotId, api, act, avisar, marco, e });
}

async function vistaCotizacion(id) {
  const cot = await api("/cotizaciones/" + id);
  if (esPersonal() && cot.estado === "borrador") return editorCotizacion({ cotId: id });
  const cli = cot.solicitud.id_cliente, pers = esPersonal();
  const pasos = ["Borrador", "Enviada", "Firmada"], idx = { borrador: 0, enviada: 1, firmada: 2, reemplazada: 1, bloqueada: 2 }[cot.estado];
  marco(pers ? "#/solicitudes" : "#/mis-cotizaciones", `<div class="cab"><div><span class="numero-cot">${e(cot.etiqueta)}</span> ${eti(cot.estado)}<div class="mini">${e(cli.nombre)} · Valor total ${money(cot.valor_total)} · Válida hasta ${e(cot.fecha_validez)}</div></div>
   <div class="acciones"><a class="boton" href="${pers ? "#/solicitudes" : "#/mis-cotizaciones"}">Volver</a><a class="boton" href="/api/cotizaciones/${cot._id}/pdf" target="_blank" rel="noopener">Abrir PDF</a></div></div>
   <div class="pasos">${pasos.map((p, i) => `<span class="${i < idx ? "hecho" : i === idx ? "ahora" : ""}">${p}</span>`).join("")}</div>
   ${cot.estado === "reemplazada" ? `<div class="nota">Esta versión fue reemplazada por una más reciente.</div>` : ""}
   <div id="reclamos"></div><div id="panel"></div><iframe class="vista-pdf" title="Cotización ${e(cot.etiqueta)}" src="/api/cotizaciones/${cot._id}/pdf"></iframe>`);
  const panel = $("#panel");
  const abierto = cot.reclamos.find((r) => r.estado === "abierto" && r.id_cotizacion === cot._id);
  if (cot.reclamos.length) $("#reclamos").innerHTML = `<div class="tarjeta"><h2>Solicitudes de revisión</h2>${cot.reclamos.map((r) => `<div style="margin-bottom:.6rem"><b>${e(r.etiqueta)}</b> <span class="mini">${fecha(r.fecha)} · ${{ abierto: "en revisión", respondido: "respondido", actualizado: "cotización actualizada" }[r.estado]}</span><div>${e(r.texto)}</div>${r.respuesta ? `<div class="nota">Laboratorio: ${e(r.respuesta)}</div>` : ""}</div>`).join("")}</div>`;
  if (cot.estado === "firmada") panel.innerHTML = `<div class="ok">Firmada ${cot.medio_aceptacion === "digital" ? "digitalmente" : "(" + e(cot.medio_aceptacion) + ")"} el ${fecha(cot.fecha_hora_firma || cot.fecha_subida)}${cot.nombre_firmante ? " por " + e(cot.nombre_firmante) : ""}.
    ${pers ? `<div class="mini">Huella SHA-256: ${e(cot.hash_pdf)} <button class="chico" id="integ">Verificar integridad</button></div>` : ""}</div>`;
  if (cot.estado === "bloqueada") {
    panel.innerHTML = `<div class="nota">Bloqueada: venció el plazo de pago.${pers ? ` <button class="primario" id="ncot">Generar cotización nueva</button>` : " Comuníquese con el laboratorio para recibir una cotización nueva."}</div>`;
    if (pers) $("#ncot").onclick = (ev) => act(ev.target, async () => { const r = await api(`/cotizaciones/${cot._id}/nueva-cotizacion`, { method: "POST" }); location.hash = "#/cotizacion/" + r._id; });
  }
  if (pers && cot.estado === "firmada") $("#integ").onclick = (ev) => act(ev.target, async () => { const r = await api(`/cotizaciones/${cot._id}/integridad`); avisar(r.integro ? "El PDF guardado no ha sido alterado" : "¡La huella no coincide!", r.integro ? "" : "error"); });
  if (pers && cot.estado === "enviada" && abierto) {
    panel.innerHTML = `<div class="tarjeta"><h2>Revisión por atender</h2><p>${e(abierto.texto)}</p><div class="acciones"><button class="primario" id="rev">Revisar (crear versión nueva)</button></div>
      <form id="resp" style="margin-top:1rem"><label>O responder sin cambiar la cotización</label><textarea id="rtxt" rows="3" required minlength="5" maxlength="1000"></textarea><button id="br">Enviar explicación</button></form></div>`;
    $("#rev").onclick = (ev) => act(ev.target, async () => { const r = await api(`/cotizaciones/${cot._id}/nueva-version`, { method: "POST" }); location.hash = "#/cotizacion/" + r._id; });
    $("#resp").onsubmit = (ev) => { ev.preventDefault(); act($("#br"), async () => { const r = await api(`/cotizaciones/${cot._id}/reclamos/responder`, { method: "POST", body: { respuesta: $("#rtxt").value } }); avisar(r.msg); vistaCotizacion(id); }); };
  }
  if (pers && cot.estado === "enviada" && !abierto) {
    panel.innerHTML = `<div class="tarjeta"><div class="cab" style="margin-bottom:.5rem"><h2>Esperando la firma del cliente</h2><button id="nv">Modificar (crea versión nueva)</button></div>
      <p class="mini">Enviada el ${fecha(cot.fecha_envio)}. Si el cliente aceptó en persona u otro medio (por ejemplo respondió por WhatsApp), suba aquí la cotización firmada.</p>
      <form id="up" class="rejilla"><div><label>Medio de aceptación</label><select name="medio_aceptacion"><option value="presencial">Presencial</option><option value="whatsapp">WhatsApp (el cliente respondió por su cuenta)</option><option value="correo">Correo</option><option value="otro">Otro</option></select></div>
      <div><label>PDF firmado (máx. 10 MB)</label><input type="file" name="archivo" accept="application/pdf" required></div><div><label>Nombre de quien firma (opcional)</label><input name="nombre_firmante"></div><div><label>C.C. de quien firma (opcional)</label><input name="cc_firmante"></div>
      <div class="ancho"><button class="primario" id="bu">Registrar cotización firmada</button></div></form></div>`;
    $("#nv").onclick = (ev) => act(ev.target, async () => { const r = await api(`/cotizaciones/${cot._id}/nueva-version`, { method: "POST" }); location.hash = "#/cotizacion/" + r._id; });
    $("#up").onsubmit = (ev) => { ev.preventDefault(); act($("#bu"), async () => { await api(`/cotizaciones/${cot._id}/subir-firmada`, { method: "POST", form: new FormData(ev.target) }); avisar("Firma registrada"); vistaCotizacion(id); }); };
  }
  if (!pers && cot.estado === "enviada") {
    if (abierto) panel.innerHTML = `<div class="nota">Su solicitud de revisión está pendiente. Podrá firmar cuando el laboratorio responda.</div>`;
    else panelFirma(cot, cli);
  }
}

function panelFirma(cot, cli) {
  $("#panel").innerHTML = `<div class="acciones" id="elegir" style="margin-bottom:1rem"><button class="primario" id="bfir">Firmar</button><button id="brevi">Solicitar revisión</button></div>
    <div class="tarjeta" id="tf" hidden><h2>Firmar cotización ${e(cot.etiqueta)}</h2><p class="mini">Revise el PDF. Si está de acuerdo, dibuje su firma.</p><form id="ff"><label>Dibuje su firma</label><div class="firma-caja"><canvas id="cv" aria-label="Espacio para dibujar su firma"></canvas></div>
      <div class="acciones" style="margin:.4rem 0 .8rem"><button type="button" class="chico" id="limpiar">Borrar firma</button></div>
      <div class="rejilla"><div><label>Nombre completo</label><input id="nom" value="${e(cot.hoja?.nombre || cli.nombre)}" required minlength="3"></div><div><label>C.C. o NIT</label><input id="cc" value="${e(cot.hoja?.cc || cli.cedula_nit)}" required></div></div>
      <label style="display:flex;gap:.5rem;align-items:flex-start;color:var(--tinta);margin:.8rem 0"><input type="checkbox" id="acepta" style="width:auto;margin-top:.25rem" required> Acepto las condiciones del servicio descritas en la oferta y sus anexos, los ${enlace("terminos", "términos y condiciones")} y la ${enlace("privacidad", "política de protección de datos personales")} y de ${enlace("seguridad", "seguridad de la información")}.</label><button class="primario" id="fb">Firmar cotización ${e(cot.etiqueta)}</button> <button type="button" data-cancelar>Cancelar</button></form></div>
    <div class="tarjeta" id="tr" hidden><h2>Solicitar revisión</h2><form id="rec"><label>¿Qué quiere que se revise?</label><textarea id="rt" rows="3" required minlength="5" maxlength="1000"></textarea><button id="brec">Enviar solicitud</button> <button type="button" data-cancelar>Cancelar</button></form></div>`;
  $("#rec").onsubmit = (ev) => { ev.preventDefault(); act($("#brec"), async () => { const r = await api(`/cotizaciones/${cot._id}/reclamos`, { method: "POST", body: { texto: $("#rt").value } }); avisar(r.msg); vistaCotizacion(cot._id); }); };
  let sp = null;
  const mostrar = (id) => { $("#elegir").style.display = id ? "none" : ""; $("#tf").hidden = id !== "tf"; $("#tr").hidden = id !== "tr"; };
  document.querySelectorAll("#panel [data-cancelar]").forEach((b) => (b.onclick = () => mostrar(null)));
  $("#brevi").onclick = () => { mostrar("tr"); $("#rt").focus(); };
  $("#bfir").onclick = () => {
    mostrar("tf");
    if (sp) return;
    if (!window.SignaturePad) return avisar("No se pudo cargar el módulo de firma. Revise su conexión e intente de nuevo.", "error");
    const cv = $("#cv"), r = Math.max(window.devicePixelRatio || 1, 1); cv.width = cv.offsetWidth * r; cv.height = 190 * r; cv.getContext("2d").scale(r, r);
    sp = new window.SignaturePad(cv, { penColor: "#000" }); $("#limpiar").onclick = () => sp.clear();
  };
    $("#ff").onsubmit = (ev) => { ev.preventDefault(); act($("#fb"), async () => {
      if (!sp || sp.isEmpty()) throw new Error("Dibuje su firma en el recuadro");
      const r2 = await api(`/cotizaciones/${cot._id}/firmar`, { method: "POST", body: { firma_png: sp.toDataURL("image/png"), nombre: $("#nom").value, cc: $("#cc").value, acepta: $("#acepta").checked } });
      avisar(r2.msg); vistaCotizacion(cot._id); }); };
}

/* ---------- Cliente: estado y listado ---------- */
async function vistaEstado() {
  const l = await api("/estado/mio");
  marco("#/estado", `<h1>Mi estado</h1>${l.length ? l.map((s) => `<div class="tarjeta"><div class="cab" style="margin-bottom:.4rem"><h2>${e(s.etapa)}</h2><span class="mini">Solicitud del ${fecha(s.fecha)}</span></div><p>${e(s.necesidad)}</p>
   ${s.cotizaciones.map((c) => `<p><a href="#/cotizacion/${c._id}"><b>${e(c.etiqueta)}</b></a> ${eti(c.estado)} <span class="mini">${e(c.paso)}</span></p>`).join("")}${s.cupon ? `<p class="mini">Pago: ${s.cupon.estado_pago === "pagado" ? "confirmado" + (s.cupon.tiene_recibo ? ` · <a href="/api/pagos/${s.cupon.id_pago}/recibo" target="_blank">RECIBO ${e(s.cotizaciones.find((c) => c.estado === "firmada")?.etiqueta || "")}</a>` : "") : s.cupon.estado === "vencido" ? "🔴 el plazo venció; comuníquese con el laboratorio" : (s.cupon.estado_alerta === "verde" ? "🟢" : "🟡") + " le quedan " + s.cupon.dias_restantes + " día(s). Coordine el pago con el laboratorio"}</p>` : ""}</div>`).join("") : `<div class="vacio">Todavía no tiene solicitudes. <a href="#/solicitar">Haga la primera</a>.</div>`}`);
}
async function vistaMisCotizaciones() {
  const l = await api("/cotizaciones");
  marco("#/mis-cotizaciones", `<h1>Mis cotizaciones</h1>${l.length ? `<div class="tarjeta tabla-scroll"><table><thead><tr><th>Cotización</th><th>Enviada</th><th class="num">Valor</th><th>Estado</th></tr></thead><tbody>${l.map((c) => `<tr><td><a href="#/cotizacion/${c._id}">${e(c.etiqueta)}</a></td><td>${fecha(c.fecha_envio)}</td><td class="num">${money(c.valor_total)}</td><td>${eti(c.estado)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="vacio">Aún no tiene cotizaciones.</div>`}`);
}

async function vistaSeguimiento() {
  const [cu, sc] = await Promise.all([api("/cupones"), api("/seguimiento/sin-continuar")]);
  const ico = { verde: "🟢", amarillo: "🟡", rojo: "🔴" };
  marco("#/seguimiento", `<h1>Cupones y seguimiento</h1>
  <div class="tarjeta tabla-scroll"><h2>Cupones de pago (clientes externos)</h2>${cu.length ? `<table><thead><tr><th>Cotización</th><th>Cliente</th><th>Límite</th><th>Días</th><th>Semáforo</th><th>Pago</th><th></th></tr></thead><tbody>${cu.map((c) => `<tr><td>${e(c.etiqueta)}</td><td>${e(c.cliente)}</td><td>${e(c.fecha_limite_pago)}</td><td>${c.dias_restantes}</td><td>${ico[c.estado_alerta]} ${e(c.estado)}</td><td>${e(c.estado_pago)}</td><td>${c.estado === "vencido" && c.estado_pago !== "pagado" ? `<a class="boton chico" href="#/cotizacion/${c.id_cotizacion}">Generar cotización nueva</a>` : ""}</td></tr>`).join("")}</tbody></table>` : `<div class="vacio">Aún no hay cupones.</div>`}</div>
  <div class="tarjeta tabla-scroll"><h2>Clientes sin continuar</h2>${sc.length ? `<table><thead><tr><th>Cliente</th><th>Correo</th><th>Última interacción</th><th></th></tr></thead><tbody>${sc.map((c) => `<tr><td>${e(c.nombre)}</td><td>${e(c.correo)}</td><td>${fecha(c.fecha_ultima_interaccion)}</td><td><button class="chico" data-reeng="${c._id}">Enviar aviso</button></td></tr>`).join("")}</tbody></table>` : `<div class="vacio">Ninguno.</div>`}</div>`);
  const [pg, es] = await Promise.all([api("/pagos?estado_pago=pendiente"), api("/cupones-por-revisar")]);
  const sec = document.createElement("div");
  sec.innerHTML = `<div id="fpago"></div><div class="tarjeta tabla-scroll"><h2>Pagos por confirmar (RF-07)</h2>${pg.length ? `<table><thead><tr><th>Cotización</th><th>Cliente</th><th>Valor</th><th>Días</th><th></th></tr></thead><tbody>${pg.map((p) => `<tr><td>${e(p.etiqueta)}</td><td>${e(p.cliente)}</td><td>${money(p.valor_cotizado)}</td><td>${p.cupon_estado === "vencido" ? "🔴 vencido" : p.dias_restantes}</td><td>${p.cupon_estado === "vencido" ? "" : `<button class="chico" data-pagar="${p._id}" data-valor="${p.valor_cotizado || ""}">Confirmar pago</button>`}</td></tr>`).join("")}</tbody></table>` : `<div class="vacio">No hay pagos pendientes.</div>`}</div>
  <div class="tarjeta tabla-scroll"><h2>Cupones subidos por Producción (por revisar)</h2>${es.length ? `<table><thead><tr><th>Cotización</th><th>Cliente</th><th>Subido</th><th>Cupón</th><th></th></tr></thead><tbody>${es.map((x) => `<tr><td>${e(x.etiqueta)}</td><td>${e(x.cliente)}</td><td>${fecha(x.cupon_subido_el)}</td><td><a class="boton chico" target="_blank" href="/api/cupones/${x._id}/archivo">Ver cupón</a></td><td><button class="chico primario" data-valido="${x._id}">Válido</button> <button class="chico" data-invalido="${x._id}">Inválido</button></td></tr>`).join("")}</tbody></table>` : `<div class="vacio">Ningún cupón por revisar.</div>`}</div>`;
  document.querySelector("main.contenido").append(sec);
  const subir = (b, pedir, url) => { const f = document.createElement("input"); f.type = "file"; f.accept = "application/pdf,image/png,image/jpeg"; f.onchange = async () => { const fd = new FormData(); fd.append("comprobante", f.files[0]); if (!pedir(fd)) return; try { await api(url, { method: "POST", form: fd }); avisar("Guardado"); vistaSeguimiento(); } catch (x) { avisar(x.message, "error"); } }; f.click(); };
  document.querySelectorAll("[data-pagar]").forEach((b) => (b.onclick = () => formPago(b.dataset.pagar, b.dataset.valor)));
  const revisar = async (id, body) => { try { const r = await api(`/cupones/${id}/revisar`, { method: "POST", body }); avisar(r.msg); vistaSeguimiento(); } catch (x) { avisar(x.message, "error"); } };
  document.querySelectorAll("[data-valido]").forEach((b) => (b.onclick = () => revisar(b.dataset.valido, { valido: true })));
  document.querySelectorAll("[data-invalido]").forEach((b) => (b.onclick = () => { const m = prompt("Motivo por el que el cupón es inválido (obligatorio):"); if (m && m.trim()) revisar(b.dataset.invalido, { valido: false, motivo: m }); else if (m !== null) avisar("Escriba el motivo", "error"); }));
  document.querySelectorAll("[data-reeng]").forEach((b) => (b.onclick = async () => { try { await api(`/clientes/${b.dataset.reeng}/reenganche`, { method: "POST" }); avisar("Aviso enviado"); } catch (x) { avisar(x.message, "error"); } }));
}

/* ---------- Pagos ---------- */
function formPago(id, valor) {
  $("#fpago").innerHTML = `<form class="tarjeta" id="fpg"><h2>Confirmar pago</h2><div class="rejilla">
    <div><label>Cómo se recibió</label><select name="medio" id="medio"><option value="consignacion">Consignación Bancolombia</option><option value="nequi">Nequi (se consigna después)</option></select></div>
    <div id="cn"><label>Número de consignación</label><input name="consignacion_numero"></div>
    <div><label>Monto pagado</label><input name="monto" type="number" min="1" value="${e(valor)}" required></div><div><label>Fecha del pago</label><input name="fecha_pago" type="date"></div>
    <div><label>Comprobante (PDF, PNG o JPG)</label><input name="comprobante" type="file" accept="application/pdf,image/png,image/jpeg" required></div></div>
    <div class="acciones" style="margin-top:1rem"><button class="primario" id="gp">Confirmar pago</button></div></form>`;
  $("#medio").onchange = (ev) => { $("#cn").hidden = ev.target.value === "nequi"; };
  $("#fpg").onsubmit = (ev) => { ev.preventDefault(); act($("#gp"), async () => { await api(`/pagos/${id}/confirmar`, { method: "POST", form: new FormData(ev.target) }); avisar("Pago confirmado"); vistaSeguimiento(); }); };
  $("#fpg").scrollIntoView({ behavior: "smooth" });
}
const reciboLink = (p) => (p.tiene_recibo ? `<a href="/api/pagos/${p._id}/recibo" target="_blank">RECIBO ${e(p.etiqueta)}</a>` : "—");

async function vistaPagos() {
  const l = await api("/pagos-registro");
  const pagados = l.filter((p) => p.estado === "pagado");
  const suma = (x) => x.reduce((t, p) => t + (p.monto || 0), 0);
  const soporte = (p, q, t) => `<a href="/api/pagos/${p._id}/soporte${q}" target="_blank">${t}</a>`;
  marco("#/pagos", `<h1>Registro de pagos</h1><p class="mini">Recibido: ${money(suma(pagados))} · Nequi por consignar: ${money(suma(pagados.filter((p) => p.medio === "nequi" && !p.consignacion_numero)))}</p>
  ${l.length ? `<div class="tarjeta tabla-scroll"><table><thead><tr><th>Cotización</th><th>Cliente</th><th>Estado</th><th>Fecha</th><th class="num">Monto</th><th>Medio</th><th>Comprobante</th><th>Consignación</th><th>Registró</th><th>Recibo</th></tr></thead><tbody>
  ${l.map((p) => `<tr><td>${e(p.etiqueta)}</td><td>${e(p.cliente)}</td><td>${e(p.estado)}</td><td>${p.estado === "pagado" ? fecha(p.fecha_pago) : "—"}</td><td class="num">${money(p.monto)}</td><td>${e(p.medio === "nequi" ? "Nequi" : p.medio ? "Consignación" : "—")}</td><td>${p.tiene_soporte ? soporte(p, "", "Ver") : "—"}</td>
    <td>${p.consignacion_numero ? soporte(p, "?tipo=consignacion", e(p.consignacion_numero)) : p.estado === "pagado" && p.medio === "nequi" ? `<button class="chico" data-consignar="${p._id}">Por consignar</button>` : "—"}</td><td>${e(p.confirmado_por || "")}</td><td>${reciboLink(p)}</td></tr>`).join("")}</tbody></table></div><div id="fcons"></div>` : `<div class="vacio">Aún no hay pagos.</div>`}`);
  document.querySelectorAll("[data-consignar]").forEach((b) => (b.onclick = () => {
    $("#fcons").innerHTML = `<form class="tarjeta" id="fco"><h2>Registrar consignación</h2><div class="rejilla"><div><label>Número de consignación</label><input name="consignacion_numero" required></div><div><label>Comprobante</label><input name="comprobante" type="file" accept="application/pdf,image/png,image/jpeg" required></div></div><button class="primario" id="gco">Guardar</button></form>`;
    $("#fco").onsubmit = (ev) => { ev.preventDefault(); act($("#gco"), async () => { const r = await api(`/pagos/${b.dataset.consignar}/consignacion`, { method: "POST", form: new FormData(ev.target) }); avisar(r.msg); vistaPagos(); }); };
    $("#fco").scrollIntoView({ behavior: "smooth" });
  }));
}
async function vistaMisPagos() {
  const l = await api("/mis-pagos");
  marco("#/mis-pagos", `<h1>Mis pagos</h1>${l.length ? `<div class="tarjeta tabla-scroll"><table><thead><tr><th>Cotización</th><th>Estado</th><th>Fecha de pago</th><th class="num">Valor</th><th>Recibo</th></tr></thead><tbody>${l.map((p) => `<tr><td><a href="#/cotizacion/${p.id_cotizacion}">${e(p.etiqueta)}</a></td><td>${e(p.estado)}</td><td>${p.estado === "pagado" ? fecha(p.fecha_pago) : "—"}</td><td class="num">${money(p.monto)}</td><td>${reciboLink(p)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="vacio">No tiene pagos registrados.</div>`}`);
}

/* ---------- Produccion: tarjetas para subir el cupon ---------- */
async function vistaProduccion() {
  const l = await api("/produccion/cupones");
  marco("#/produccion", `<h1>Cupones pendientes</h1><p class="mini">Suba el cupón de cada cotización (PDF o imagen).</p>
  ${l.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:1rem">${l.map((c) => `<div class="tarjeta"><h2 style="margin-bottom:.3rem">${e(c.etiqueta)}</h2><p style="margin:.2rem 0">${e(c.cliente)}</p>
    ${c.cupon_estado === "invalido" ? `<p style="color:#b3261e"><b>El cupón anterior es inválido.</b> Motivo: ${e(c.cupon_motivo)}. Suba un cupón nuevo.</p>` : ""}
    <p><a class="boton chico" target="_blank" href="/api/produccion/cupones/${c._id}/cotizacion">Ver cotización</a></p>
    <label style="display:block;border:2px dashed #9bb59a;border-radius:6px;padding:.9rem;text-align:center;margin:.5rem 0"><span class="mini">Seleccione el cupón (PDF, PNG o JPG)</span><input type="file" data-f="${c._id}" accept="application/pdf,image/png,image/jpeg" style="display:block;margin:.5rem auto 0"></label>
    <button class="primario" data-subir="${c._id}">Subir cupón</button></div>`).join("")}</div>` : `<div class="vacio">No hay cupones pendientes.</div>`}`);
  document.querySelectorAll("[data-subir]").forEach((b) => (b.onclick = async () => {
    const f = document.querySelector(`[data-f="${b.dataset.subir}"]`).files[0]; if (!f) return avisar("Seleccione el archivo del cupón", "error");
    const fd = new FormData(); fd.append("cupon", f);
    try { const r = await api(`/produccion/cupones/${b.dataset.subir}/subir`, { method: "POST", form: fd }); avisar(r.msg); vistaProduccion(); } catch (x) { avisar(x.message, "error"); }
  }));
}

/* ---------- Clientes, catálogos, correos, auditoría ---------- */
async function vistaClientes() {
  marco("#/clientes", `<div class="cab"><h1>Clientes</h1><input id="q" placeholder="Buscar por nombre, cédula o correo" style="max-width:340px"></div><div id="lista"></div><div id="ed"></div>`);
  const cargar = async () => { const l = await api("/clientes?q=" + encodeURIComponent($("#q").value)); $("#lista").innerHTML = l.length ? `<div class="tarjeta tabla-scroll"><table><thead><tr><th>Nombre</th><th>Cédula/NIT</th><th>Correo</th><th>Teléfono</th><th>Estado</th><th></th></tr></thead><tbody>${l.map((c) => `<tr><td>${e(c.nombre)}</td><td>${e(c.cedula_nit)}</td><td>${e(c.correo)}</td><td>${e(c.telefono)}</td><td>${eti(c.estado)}</td><td><button class="chico" data-id="${c._id}">Editar</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="vacio">Sin resultados.</div>`; };
  await cargar(); let t; $("#q").oninput = () => { clearTimeout(t); t = setTimeout(cargar, 300); };
  $("#lista").onclick = async (ev) => { const id = ev.target.dataset.id; if (!id) return; const [c, tips] = await Promise.all([api("/clientes/" + id), api("/tipologias")]);
    const campo = (k, t, tipo = "text") => `<div><label>${t}</label><input name="${k}" type="${tipo}" value="${e(c[k] ?? "")}"></div>`;
    $("#ed").innerHTML = `<form class="tarjeta" id="fe"><h2>Editar a ${e(c.nombre)}</h2><div class="rejilla">${campo("nombre", "Nombre")}${campo("cedula_nit", "Cédula / NIT")}${campo("correo", "Correo (es su usuario de ingreso)", "email")}${campo("telefono", "Teléfono")}${campo("nombre_contacto", "Persona de contacto")}${campo("cargo", "Cargo")}${campo("direccion", "Dirección")}${campo("ciudad", "Ciudad")}${campo("departamento", "Departamento")}
      <div><label>Tipología</label><select name="id_tipologia"><option value="">—</option>${tips.map((x) => `<option value="${x._id}" ${String(c.id_tipologia) === x._id ? "selected" : ""}>${e(x.nombre)}</option>`).join("")}</select></div>
      <div><label>Tipo de usuario</label><select name="tipo_usuario"><option ${c.tipo_usuario === "externo" ? "selected" : ""}>externo</option><option ${c.tipo_usuario === "interno" ? "selected" : ""}>interno</option></select></div></div>
      <div class="acciones" style="margin-top:1rem"><button class="primario" id="gs">Guardar</button></div></form>`;
    $("#ed").scrollIntoView({ behavior: "smooth" });
    $("#fe").onsubmit = (x) => { x.preventDefault(); act($("#gs"), async () => { const b = Object.fromEntries(new FormData(x.target)); if (!b.id_tipologia) delete b.id_tipologia; await api("/clientes/" + id, { method: "PUT", body: b }); avisar("Cliente actualizado"); cargar(); }); }; };
}

async function vistaCatalogo() {
  const [serv, tips] = await Promise.all([api("/catalogo"), api("/tipologias")]);
  const adm = can("catalogo.administrar");
  marco("#/catalogo", `<h1>Catálogos</h1><div class="tarjeta tabla-scroll"><div class="cab"><h2>Servicios y ensayos</h2></div><table><thead><tr><th>Ref.</th><th>Ensayo</th><th>Método</th><th>Técnica</th><th class="num">Precio</th><th>Marcas</th><th>Disponible</th>${adm ? "<th></th>" : ""}</tr></thead><tbody>
   ${serv.map((s) => `<tr><td>${e(s.codigo_referencia)}</td><td>${e(s.nombre)}</td><td>${e(s.metodologia)}</td><td>${e(s.tecnica)}</td><td class="num">${money(s.precio)}</td><td>${s.tercerizado ? "** " : ""}${s.acreditado_res1619 ? "°" : ""}</td><td>${s.activo ? "Sí" : "No"}</td>${adm ? `<td><button class="chico" data-s="${s._id}">Editar</button></td>` : ""}</tr>`).join("")}</tbody></table></div>
   ${adm ? `<form class="tarjeta" id="fs"><h2 id="ts">Agregar ensayo</h2><div class="rejilla"><div><label>Nombre</label><input name="nombre" required></div><div><label>Código de referencia</label><input name="codigo_referencia"></div><div><label>Método</label><input name="metodologia"></div><div><label>Técnica</label><input name="tecnica"></div><div><label>Unidad</label><input name="unidad" value="%"></div><div><label>Precio unitario</label><input name="precio" type="number" min="0" required></div>
   <div><label><input type="checkbox" name="tercerizado" style="width:auto"> Tercerizado (**)</label><label><input type="checkbox" name="acreditado_res1619" style="width:auto"> Res. 1619 (°)</label><label><input type="checkbox" name="activo" checked style="width:auto"> Disponible</label></div></div><div class="acciones" style="margin-top:1rem"><button class="primario" id="bs">Guardar ensayo</button><button type="button" id="ns">Nuevo</button></div></form>` : ""}
   <div class="tarjeta"><h2>Tipologías SENOVA</h2><p>${tips.map((t) => `${e(t.nombre)}${t.activo ? "" : " (inactiva)"}`).join(" · ")}</p>${can("tipologias.administrar") ? `<form id="ft" class="acciones"><input name="nombre" placeholder="Nueva tipología" required style="max-width:280px"><button class="primario">Agregar</button></form>` : ""}</div>`);
  if (adm) { let edit = null; const f = $("#fs");
    $("#ns").onclick = () => { edit = null; f.reset(); $("#ts").textContent = "Agregar ensayo"; };
    document.querySelectorAll("[data-s]").forEach((b) => (b.onclick = () => { edit = serv.find((s) => s._id === b.dataset.s); $("#ts").textContent = "Editar " + edit.nombre; ["nombre", "codigo_referencia", "metodologia", "tecnica", "unidad", "precio"].forEach((k) => (f.elements[k].value = edit[k] ?? "")); ["tercerizado", "acreditado_res1619", "activo"].forEach((k) => (f.elements[k].checked = !!edit[k])); f.scrollIntoView({ behavior: "smooth" }); }));
    f.onsubmit = (ev) => { ev.preventDefault(); act($("#bs"), async () => { const b = Object.fromEntries(new FormData(f)); ["tercerizado", "acreditado_res1619", "activo"].forEach((k) => (b[k] = f.elements[k].checked)); b.precio = Number(b.precio);
      await api(edit ? "/catalogo/" + edit._id : "/catalogo", { method: edit ? "PUT" : "POST", body: b }); avisar("Guardado (las cotizaciones ya emitidas conservan su precio)"); vistaCatalogo(); }); }; }
  const ft = $("#ft"); if (ft) ft.onsubmit = (ev) => { ev.preventDefault(); act(ft.querySelector("button"), async () => { await api("/tipologias", { method: "POST", body: { nombre: ft.elements.nombre.value } }); vistaCatalogo(); }); };
}

async function vistaNotificaciones() {
  const l = await api("/notificaciones");
  marco("#/notificaciones", `<h1>Correos enviados</h1><p class="mini">Único canal de aviso: correo. Los correos solo llevan un aviso con enlace.</p>${l.length ? `<div class="tarjeta tabla-scroll"><table><thead><tr><th>Fecha</th><th>Para</th><th>Asunto</th><th>Tipo</th><th>Estado</th></tr></thead><tbody>${l.map((n) => `<tr><td>${fecha(n.fecha_envio)}</td><td>${e(n.destinatario_correo)}</td><td>${e(n.asunto)}</td><td>${e(n.tipo)}</td><td>${eti(n.estado_envio)}</td></tr>`).join("")}</tbody></table></div><p class="mini">“simulado” = el servidor no tiene Gmail configurado y el correo solo se imprimió en la consola.</p>` : `<div class="vacio">Aún no se han enviado correos.</div>`}`);
}
async function vistaAuditoria() {
  marco("#/auditoria", `<div class="cab"><h1>Auditoría</h1><select id="rs" style="max-width:200px"><option value="">Todos los resultados</option><option>exitoso</option><option>denegado</option><option>error</option></select></div><div id="t"></div>`);
  const cargar = async () => { const l = await api("/auditoria?limit=300" + ($("#rs").value ? "&resultado=" + $("#rs").value : "")); $("#t").innerHTML = `<div class="tarjeta tabla-scroll"><table><thead><tr><th>Fecha</th><th>Quién</th><th>Acción</th><th>RF</th><th>Resultado</th><th>Detalle</th><th>IP</th></tr></thead><tbody>${l.map((a) => `<tr><td>${fecha(a.fecha_hora)}</td><td>${e(a.nombre_usuario)}<div class="mini">${e(a.rol_al_momento)}</div></td><td>${e(a.tipo_accion)}</td><td>${e(a.requerimiento)}</td><td>${eti(a.resultado)}</td><td class="mini">${e(a.detalle || (a.valor_nuevo ? JSON.stringify(a.valor_nuevo) : ""))}</td><td class="mini">${e(a.ip_origen)}</td></tr>`).join("")}</tbody></table></div>`; };
  $("#rs").onchange = cargar; cargar();
}

/* ---------- Perfil (RF-23) ---------- */
async function vistaPerfil() {
  const cli = yo.rol === "Cliente" ? await api("/perfil/cliente") : null, tips = cli ? await api("/tipologias") : [];
  const campo = (k, t, v) => `<div><label>${t}</label><input name="${k}" value="${e(v ?? "")}"></div>`;
  marco("#/perfil", `<h1>Mi perfil</h1><form id="fp" class="tarjeta"><div class="rejilla">${cli
    ? campo("nombre", "Nombre", cli.nombre) + campo("telefono", "Teléfono", cli.telefono) + campo("nombre_contacto", "Persona de contacto", cli.nombre_contacto) + campo("cargo", "Cargo", cli.cargo) + campo("direccion", "Dirección", cli.direccion) + campo("ciudad", "Ciudad", cli.ciudad) + campo("departamento", "Departamento", cli.departamento) +
      `<div><label>Tipología SENOVA</label><select name="id_tipologia"><option value="">—</option>${tips.map((t) => `<option value="${t._id}" ${String(cli.id_tipologia) === t._id ? "selected" : ""}>${e(t.nombre)}</option>`).join("")}</select></div>`
    : campo("nombre", "Nombre", yo.nombre) + campo("telefono", "Teléfono", yo.telefono) + campo("cargo", "Cargo", yo.cargo)}</div>
    <p class="mini">Correo de ingreso: ${e(yo.correo)}${cli ? ". Para cambiar su cédula/NIT o correo, pídalo al laboratorio." : ""}</p><button class="primario" id="gp">Guardar perfil</button></form>
   <form id="fk" class="tarjeta"><h2>Cambiar contraseña</h2><div class="rejilla"><div><label>Contraseña actual</label><input name="actual" type="password" autocomplete="current-password" required></div><div><label>Contraseña nueva (mínimo 8)</label><input name="nueva" type="password" minlength="8" autocomplete="new-password" required></div></div><button class="primario" id="gk" style="margin-top:.8rem">Cambiar contraseña</button></form>`);
  $("#fp").onsubmit = (ev) => { ev.preventDefault(); act($("#gp"), async () => { const b = Object.fromEntries(new FormData(ev.target)); if (b.id_tipologia === "") delete b.id_tipologia; await api("/perfil", { method: "PUT", body: b }); await cargarYo(); avisar("Perfil actualizado"); }); };
  $("#fk").onsubmit = (ev) => { ev.preventDefault(); act($("#gk"), async () => { await api("/auth/cambiar-clave", { method: "POST", body: Object.fromEntries(new FormData(ev.target)) }); ev.target.reset(); avisar("Contraseña actualizada"); }); };
}

/* ---------- Rutas ---------- */
async function cargarYo() { try { yo = (await api("/auth/me")).usuario; } catch { yo = null; } }
const rutas = [
  [/^#\/login$/, vistaLogin, true], [/^#\/registro$/, vistaRegistro, true], [/^#\/solicitar$/, vistaSolicitar], [/^#\/cambiar-clave$/, vistaCambiarClave], [/^#\/recuperar$/, vistaRecuperar, true],
  [/^#\/solicitudes$/, vistaSolicitudes], [/^#\/seguimiento$/, vistaSeguimiento], [/^#\/produccion$/, vistaProduccion], [/^#\/nueva-solicitud$/, vistaNuevaSolicitud], [/^#\/clientes$/, vistaClientes], [/^#\/catalogo$/, vistaCatalogo],
  [/^#\/notificaciones$/, vistaNotificaciones], [/^#\/auditoria$/, vistaAuditoria], [/^#\/perfil$/, vistaPerfil], [/^#\/estado$/, vistaEstado], [/^#\/pagos$/, vistaPagos], [/^#\/mis-pagos$/, vistaMisPagos], [/^#\/mis-cotizaciones$/, vistaMisCotizaciones],
  [/^#\/cotizacion-nueva\/([a-f0-9]{24})$/, (id) => editorCotizacion({ solicitudId: id })], [/^#\/cotizacion\/([a-f0-9]{24})/, vistaCotizacion],
];
const contexto = { api, marco, act, avisar, e, fecha, firmaPad, yo: () => yo };
const informe = pantallasInforme(contexto);
contexto.panelInforme = informe.panelInforme;
const rutasMuestras = [...pantallasMuestras(contexto), ...pantallasAnalisis(contexto), ...informe.rutas];
async function ruta() {
  const h = location.hash || "#/";
  if (yo === null) await cargarYo();
  const inicio = yo ? (yo.rol === "Analista" ? "#/cola" : yo.rol === "Produccion" ? "#/produccion" : esPersonal() ? "#/solicitudes" : "#/estado") : "#/login";
  const r = [...rutas, ...rutasMuestras].find(([re]) => re.test(h));
  if (!r || (h === "#/")) { location.hash = inicio; return; }
  if (!r[2] && !yo) { sessionStorage.setItem("destino", h); location.hash = "#/login"; return; }
  if (r[2] && yo) { const d = sessionStorage.getItem("destino"); sessionStorage.removeItem("destino"); location.hash = d || inicio; return; }
  if (yo?.debe_cambiar_contrasena && h !== "#/cambiar-clave") { location.hash = "#/cambiar-clave"; return; }
  const m = h.match(r[0]);
  try { await r[1](m[1]); } catch (x) { avisar(x.message, "error"); }
}
window.addEventListener("hashchange", ruta);
ruta();
