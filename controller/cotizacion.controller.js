import { despuesDeFirma } from "../services/seguimiento.js";
import { Cotizacion, Solicitud, Cliente, Plantilla, Reclamo } from "../models/negocio.js";
import { PLAZO_DIAS } from "../services/cupones.js";
import { sinCobro, MSG_PENDIENTE } from "../services/sena.js";
import { adjuntoCliente } from "../services/pdfClave.js";
import { Usuario } from "../models/seguridad.js";
import { auditar } from "../helpers/auditoria.js";
import { sha256, ipDe, hoyBogota, esc } from "../helpers/utils.js";
import { guardarArchivo, leerArchivo } from "../services/archivos.js";
import { siguienteNumeroCotizacion } from "../services/consecutivo.js";
import { generarPdfCotizacion, imagenesCotizacion, hojaDe } from "../services/cotizacionPdf.js";
import { construirHoja, normalizarHoja } from "../services/hoja.js";
import { totalHoja } from "../public/js/hoja0039.js";
import { labCorreo } from "../services/cuentas.js";
import { enviarCorreo, urlSistema } from "../services/correo.js";

const MEDIOS = ["presencial", "whatsapp", "correo", "otro"];
const etiqueta = (c) => `${c.numero_cotizacion}V${c.version}`;
const nombrePdf = (cot, firmada = false) => `Cotizacion ${etiqueta(cot)}${firmada ? " firmada" : ""}.pdf`;
const adjunto = (cot, pdf, firmada = false) => [{ nombre: nombrePdf(cot, firmada), buffer: pdf }];
const hayReclamo = (cot) => Reclamo.exists({ id_cotizacion: cot._id, estado: "abierto" });
const MSG_RECLAMO = "Hay una solicitud de revisión abierta. Se puede firmar cuando el laboratorio responda.";

/** Un solo aviso al laboratorio y uno al cliente, siempre con el PDF FIRMADO. (Produccion lo recibe desde crearCupon.) */
async function avisarFirmada(cot, sol, pdf) {
  const cliente = await Cliente.findById(sol.id_cliente).lean();
  const comun = { adjuntos: adjunto(cot, pdf, true), tabla_referencia: "Cotizaciones", id_referencia: cot._id };
  const boton = { texto: "Abrir en el sistema", url: urlSistema(`#/cotizacion/${cot._id}`) };
  await enviarCorreo({ para: labCorreo(), asunto: `Cotización ${etiqueta(cot)} firmada`, titulo: "Cotización firmada", parrafos: [`La cotización <b>${etiqueta(cot)}</b> fue firmada. Se adjunta firmada.`], boton, tipo: "cotizacion_firmada", incluirContacto: false, ...comun });
  const prot = await adjuntoCliente(nombrePdf(cot, true), pdf, cliente.cedula_nit);
  await enviarCorreo({ para: cliente.correo, asunto: `LABFICAT: cotización ${etiqueta(cot)} firmada`, titulo: "Cotización firmada", parrafos: ["Su cotización fue firmada y la adjuntamos.", cliente.tipo_usuario === "interno" ? "" : `Coordine el pago con el laboratorio. Tiene ${PLAZO_DIAS} días calendario para hacerlo; en el sistema puede ver cuántos le quedan.`, prot.nota].filter(Boolean), boton, tipo: "cotizacion_firmada_cliente", id_cliente: cliente._id, tabla_referencia: "Cotizaciones", id_referencia: cot._id, adjuntos: prot.adjuntos });
}

/* ---------- utilidades ---------- */
/** Arma las filas de Cotizacion_servicios copiando precio y metodo del catalogo (quedan congelados). */
async function puedeVer(req, cot) {
  if (!req.usuario.esCliente) return true;
  if (cot.estado === "borrador") return false;
  const sol = await Solicitud.findById(cot.id_solicitud).lean();
  return String(sol.id_cliente) === String(req.usuario.id_cliente);
}
async function cargar(req, res, estados) {
  const cot = await Cotizacion.findById(req.params.id);
  if (!cot || !(await puedeVer(req, cot))) { res.status(404).json({ msg: "Cotización no encontrada" }); return null; }
  if (estados && !estados.includes(cot.estado)) { res.status(409).json({ msg: `La cotización está "${cot.estado}"; esta acción requiere: ${estados.join(" o ")}` }); return null; }
  return cot;
}

/* ---------- RF-02: crear / editar (hoja 0039) ---------- */
export const crear = async (req, res) => {
  const sol = await Solicitud.findById(req.body.id_solicitud).lean();
  if (!sol) return res.status(404).json({ msg: "Solicitud no encontrada" });
  const borrador = await Cotizacion.findOne({ id_solicitud: sol._id, estado: "borrador" });
  if (await Cliente.exists({ _id: sol.id_cliente, sena_estado: "pendiente" })) return res.status(409).json({ msg: MSG_PENDIENTE });
  if (borrador) return res.json(await detalle(borrador._id));
  const plantilla = await Plantilla.findOne({ codigo_formato: "CAT–ST–OC–F–002" }).sort({ version_formato: -1 });
  if (!plantilla) return res.status(500).json({ msg: "Falta la plantilla 0039. Ejecute npm run seed" });
  const hoy = hoyBogota(), anio = hoy.slice(0, 4);
  const cot = await Cotizacion.create({
    id_solicitud: sol._id, id_plantilla: plantilla._id, numero_cotizacion: await siguienteNumeroCotizacion(anio), version: 1, estado: "borrador",
    fecha_emision: hoy, fecha_validez: `${anio}-12-31`, elaborada_por: req.usuario._id, valor_total: 0,
  });
  cot.hoja = await construirHoja({ cot: cot.toObject(), solicitud: sol, elaborador: req.usuario.toObject() });
  await cot.save();
  await auditar(req, { tipo_accion: "crear_cotizacion", requerimiento: "RF-02", tabla_afectada: "Cotizaciones", id_registro: String(cot._id), id_solicitud: sol._id, id_cliente: sol.id_cliente, valor_nuevo: { numero: etiqueta(cot) } });
  res.status(201).json(await detalle(cot._id));
};

export const obtenerHoja = async (req, res) => {
  const cot = await cargar(req, res, ["borrador"]); if (!cot) return;
  const sol = await Solicitud.findById(cot.id_solicitud).populate("id_cliente", "tipo_usuario").lean();
  const interno = sol.id_cliente.tipo_usuario === "interno";
  const h = await hojaDe(cot.toObject());
  if (interno !== !!h.sinCobro) {   // cambio el tipo de cliente despues de crear el borrador
    if (interno) sinCobro(h); else h.sinCobro = false;
    cot.set({ hoja: h, valor_total: totalHoja(h) }); cot.markModified("hoja"); await cot.save();
  }
  const obj = cot.toObject();
  res.json({ hoja: h, ...(await imagenesCotizacion(obj)) });
};

const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
export const actualizar = async (req, res) => {
  const cot = await cargar(req, res, ["borrador"]);
  if (!cot) return;
  const h = normalizarHoja(req.body.hoja, await hojaDe(cot.toObject()));
  const m = /^(\d{3,6}-\d{4})V(\d{1,3})$/.exec(h.enc.numero.trim());
  if (!m) return res.status(400).json({ msg: "El número de cotización debe tener la forma 0039-2026V1" });
  const fecha = h.enc.fecha.trim(), validez = h.datos[5][1].trim();
  if (!esFecha(fecha) || !esFecha(validez)) return res.status(400).json({ msg: "La fecha de emisión y la validez deben escribirse como AAAA-MM-DD" });
  const antes = { numero: etiqueta(cot), valor_total: cot.valor_total };
  cot.set({ hoja: h, numero_cotizacion: m[1], version: Number(m[2]), fecha_emision: fecha, fecha_validez: validez, valor_total: totalHoja(h), observaciones_propuesta: h.obsProp });
  cot.markModified("hoja");
  try { await cot.save(); }
  catch (e) { if (e.code === 11000) return res.status(409).json({ msg: "Ya existe otra cotización con ese número y versión" }); throw e; }
  await auditar(req, { tipo_accion: "editar_cotizacion", requerimiento: "RF-02", tabla_afectada: "Cotizaciones", id_registro: String(cot._id), id_solicitud: cot.id_solicitud, valor_anterior: antes, valor_nuevo: { numero: etiqueta(cot), valor_total: cot.valor_total } });
  res.json(await detalle(cot._id));
};

/** Modificar una cotizacion ya enviada sube SOLO la version (V2, V3...). */
export const nuevaVersion = async (req, res) => {
  const cot = await cargar(req, res, ["enviada"]);
  if (!cot) return;
  const posterior = await Cotizacion.findOne({ numero_cotizacion: cot.numero_cotizacion, version: { $gt: cot.version } }).sort({ version: -1 });
  if (posterior?.estado === "borrador") return res.json(await detalle(posterior._id));
  if (posterior) return res.status(409).json({ msg: "Ya existe una versión más reciente" });
  const hoja = JSON.parse(JSON.stringify(await hojaDe(cot.toObject())));
  hoja.enc.numero = `${cot.numero_cotizacion}V${cot.version + 1}`;
  hoja.enc.fecha = hoyBogota();
  const nueva = await Cotizacion.create({
    id_solicitud: cot.id_solicitud, id_plantilla: cot.id_plantilla, numero_cotizacion: cot.numero_cotizacion, version: cot.version + 1, estado: "borrador",
    fecha_emision: hoyBogota(), fecha_validez: cot.fecha_validez, plazo_entrega_dias_habiles: cot.plazo_entrega_dias_habiles,
    observaciones_propuesta: cot.observaciones_propuesta, alcance: cot.alcance, elaborada_por: req.usuario._id, valor_total: cot.valor_total, hoja,
  });
  await auditar(req, { tipo_accion: "nueva_version_cotizacion", requerimiento: "RF-02", tabla_afectada: "Cotizaciones", id_registro: String(nueva._id), id_solicitud: cot.id_solicitud, valor_anterior: { version: cot.version }, valor_nuevo: { version: nueva.version } });
  res.status(201).json(await detalle(nueva._id));
};

async function detalle(id) {
  const cot = await Cotizacion.findById(id).populate("elaborada_por", "nombre cargo").lean();
  const sol = await Solicitud.findById(cot.id_solicitud).populate("id_cliente").lean();
  const reclamos = await Reclamo.find({ id_solicitud: cot.id_solicitud }).sort({ fecha: 1 }).select("-atendido_por").lean();
  return { ...cot, solicitud: sol, etiqueta: etiqueta(cot), reclamos };
}
export const obtener = async (req, res) => {
  const cot = await cargar(req, res); if (!cot) return;
  const d = await detalle(cot._id);
  if (req.usuario.esCliente) { delete d.snapshot; delete d.dispositivo_ip; delete d.hash_pdf; }
  res.json(d);
};
export const listar = async (req, res) => {
  const f = {};
  if (req.query.id_solicitud) f.id_solicitud = req.query.id_solicitud;
  if (req.query.estado) f.estado = req.query.estado;
  if (req.usuario.esCliente) {
    const sols = await Solicitud.find({ id_cliente: req.usuario.id_cliente }).select("_id").lean();
    f.id_solicitud = { $in: sols.map((s) => s._id) }; f.estado = { $ne: "borrador" };
  }
  const cots = await Cotizacion.find(f).select("-snapshot").sort({ numero_cotizacion: -1, version: -1 }).limit(300).lean();
  res.json(cots.map((c) => ({ ...c, etiqueta: etiqueta(c) })));
};

/** El cliente no pago a tiempo: la cotizacion queda bloqueada y se genera otra con NUMERO NUEVO (que puede tener V2, V3...). */
export const nuevaCotizacion = async (req, res) => {
  const cot = await cargar(req, res, ["bloqueada"]);
  if (!cot) return;
  const otra = await Cotizacion.findOne({ id_solicitud: cot.id_solicitud, numero_cotizacion: { $ne: cot.numero_cotizacion }, estado: { $in: ["borrador", "enviada", "firmada"] } }).sort({ _id: -1 });
  if (otra) return res.json(await detalle(otra._id));
  const hoy = hoyBogota(), anio = hoy.slice(0, 4);
  const numero = await siguienteNumeroCotizacion(anio);
  const validez = cot.fecha_validez >= hoy ? cot.fecha_validez : `${anio}-12-31`;
  const hoja = JSON.parse(JSON.stringify(await hojaDe(cot.toObject())));
  hoja.enc.numero = `${numero}V1`; hoja.enc.fecha = hoy; hoja.datos[5][1] = validez;
  const nueva = await Cotizacion.create({
    id_solicitud: cot.id_solicitud, id_plantilla: cot.id_plantilla, numero_cotizacion: numero, version: 1, estado: "borrador",
    fecha_emision: hoy, fecha_validez: validez, plazo_entrega_dias_habiles: cot.plazo_entrega_dias_habiles,
    observaciones_propuesta: cot.observaciones_propuesta, alcance: cot.alcance, elaborada_por: req.usuario._id, valor_total: cot.valor_total, hoja,
  });
  await auditar(req, { tipo_accion: "nueva_cotizacion_por_vencimiento", requerimiento: "RF-25", tabla_afectada: "Cotizaciones", id_registro: String(nueva._id), id_solicitud: cot.id_solicitud, valor_anterior: { numero: etiqueta(cot) }, valor_nuevo: { numero: etiqueta(nueva) } });
  res.status(201).json(await detalle(nueva._id));
};

/* ---------- PDF ---------- */
export const verPdf = async (req, res) => {
  const cot = await cargar(req, res); if (!cot) return;
  let buf = ["firmada", "bloqueada"].includes(cot.estado) ? await leerArchivo(cot.pdf_firmado) : cot.estado === "borrador" ? null : await leerArchivo(cot.pdf_enviado);
  if (!buf && cot.estado === "reemplazada") buf = await leerArchivo(cot.pdf_enviado);
  if (!buf) buf = await generarPdfCotizacion(cot._id); // borrador: vista previa en vivo
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${nombrePdf(cot, ["firmada", "bloqueada"].includes(cot.estado))}"`, "Cache-Control": "no-store" });
  res.send(buf);
};

/* ---------- RF-03: enviar ---------- */
export const enviar = async (req, res) => {
  const cot = await cargar(req, res, ["borrador"]); if (!cot) return;
  const sol = await Solicitud.findById(cot.id_solicitud);
  const cliente = await Cliente.findById(sol.id_cliente).lean();
  const hoja = await hojaDe(cot.toObject());
  if (!hoja.items.some((i) => i.filas.some((x) => x.ensayo.trim()))) return res.status(400).json({ msg: "Agregue al menos un ensayo a la cotización" });
  if (await Cotizacion.exists({ numero_cotizacion: cot.numero_cotizacion, estado: "firmada" })) return res.status(409).json({ msg: "El cliente ya firmó una versión de esta cotización; no se puede enviar otra" });
  if (!cot.hoja) { cot.hoja = hoja; await cot.save(); }
  if (cliente.sena_estado === "pendiente") return res.status(409).json({ msg: MSG_PENDIENTE });
  const cuentaCliente = await Usuario.findOne({ id_cliente: cliente._id });

  const pdf = await generarPdfCotizacion(cot._id);
  cot.pdf_enviado = await guardarArchivo(pdf, `Cotizacion_${etiqueta(cot)}.pdf`, "application/pdf", { id_cotizacion: String(cot._id), tipo: "enviada", sha256: sha256(pdf) });
  cot.snapshot = { enviada_el: new Date(), cliente, hoja, valor_total: cot.valor_total, fecha_emision: cot.fecha_emision, fecha_validez: cot.fecha_validez, plazo_entrega_dias_habiles: cot.plazo_entrega_dias_habiles, observaciones_propuesta: cot.observaciones_propuesta, observaciones_servicio: cot.observaciones_servicio, sha256_pdf: sha256(pdf) };
  cot.estado = "enviada"; cot.fecha_envio = new Date();
  await cot.save();
  await Cotizacion.updateMany({ numero_cotizacion: cot.numero_cotizacion, version: { $lt: cot.version }, estado: "enviada" }, { estado: "reemplazada" });
  await Cliente.updateOne({ _id: cliente._id }, { fecha_ultima_interaccion: new Date() });

  const actualizada = cot.version > 1;
  if (actualizada) await Reclamo.updateMany({ id_solicitud: sol._id, estado: "abierto" }, { estado: "actualizado", atendido_por: req.usuario._id, fecha_atencion: new Date() });
  const prot = await adjuntoCliente(nombrePdf(cot), pdf, cliente.cedula_nit);
  const n = await enviarCorreo({
    para: cliente.correo,
    asunto: actualizada ? `LABFICAT: cotización actualizada ${etiqueta(cot)}` : `Su cotización ${etiqueta(cot)} está disponible - LABFICAT`,
    titulo: actualizada ? "Cotización actualizada" : "Tiene una cotización para revisar",
    parrafos: [actualizada ? `LABFICAT actualizó su cotización. La versión vigente es <b>${etiqueta(cot)}</b>; es la que debe revisar y firmar.` : `LABFICAT preparó la cotización <b>${etiqueta(cot)}</b>. Ingrese al sistema para verla, firmarla o descargarla.`, prot.nota],
    boton: { texto: "Ver mi cotización", url: urlSistema(`#/cotizacion/${cot._id}`) },
    tipo: "envio_cotizacion", adjuntos: prot.adjuntos, id_cliente: cliente._id, id_usuario: cuentaCliente?._id, tabla_referencia: "Cotizaciones", id_referencia: cot._id,
  });
  await enviarCorreo({ para: labCorreo(), asunto: `LABFICAT: cotización ${etiqueta(cot)} enviada con éxito`, titulo: "Envío exitoso",
    parrafos: [n.estado_envio === "fallido" ? `La cotización ${etiqueta(cot)} quedó registrada, pero el correo al cliente falló.` : `La cotización <b>${etiqueta(cot)}</b> fue enviada al cliente. Se adjunta la copia enviada.`],
    tipo: "envio_cotizacion_laboratorio", adjuntos: adjunto(cot, pdf), incluirContacto: false, tabla_referencia: "Cotizaciones", id_referencia: cot._id });
  await auditar(req, { tipo_accion: "enviar_cotizacion", requerimiento: "RF-03", tabla_afectada: "Cotizaciones", id_registro: String(cot._id), id_solicitud: sol._id, id_cliente: cliente._id, valor_anterior: { estado: "borrador" }, valor_nuevo: { estado: "enviada", correo: n.estado_envio } });
  res.json({ msg: n.estado_envio === "fallido" ? "Cotización marcada como enviada, pero el correo falló. Reintente o avise al cliente" : "Cotización enviada al cliente", correo: n.estado_envio, cotizacion: await detalle(cot._id) });
};

/* ---------- RF-03: aceptacion presencial u otro medio (sube el laboratorista) ---------- */
export const subirFirmada = async (req, res) => {
  const cot = await cargar(req, res, ["enviada"]); if (!cot) return;
  if (await hayReclamo(cot)) return res.status(409).json({ msg: MSG_RECLAMO });
  if (!req.file) return res.status(400).json({ msg: "Adjunte el PDF de la cotización firmada" });
  if (req.file.buffer.slice(0, 5).toString() !== "%PDF-") return res.status(400).json({ msg: "El archivo no es un PDF válido" });
  if (!MEDIOS.includes(req.body.medio_aceptacion)) return res.status(400).json({ msg: `Indique el medio de aceptación: ${MEDIOS.join(", ")}` });
  const hash = sha256(req.file.buffer);
  const id = await guardarArchivo(req.file.buffer, `Cotizacion_${etiqueta(cot)}_firmada.pdf`, "application/pdf", { id_cotizacion: String(cot._id), tipo: "firmada_subida", sha256: hash });
  const r = await Cotizacion.findOneAndUpdate({ _id: cot._id, estado: "enviada" }, { estado: "firmada", pdf_firmado: id, medio_aceptacion: req.body.medio_aceptacion, subida_por: req.usuario._id, fecha_subida: new Date(), hash_pdf: hash, nombre_firmante: req.body.nombre_firmante || undefined, cc_firmante: req.body.cc_firmante || undefined }, { new: true });
  if (!r) return res.status(409).json({ msg: "La cotización ya fue firmada" });
  const sol = await Solicitud.findById(cot.id_solicitud).lean();
  await Cliente.updateOne({ _id: sol.id_cliente }, { fecha_ultima_interaccion: new Date() });
  await despuesDeFirma(sol, r._id, new Date());
  await auditar(req, { tipo_accion: "subir_cotizacion_firmada", requerimiento: "RF-03", tabla_afectada: "Cotizaciones", id_registro: String(cot._id), id_solicitud: sol._id, id_cliente: sol.id_cliente, valor_anterior: { estado: "enviada" }, valor_nuevo: { estado: "firmada", medio_aceptacion: req.body.medio_aceptacion, sha256: hash } });
  await avisarFirmada(r, sol, req.file.buffer);
  res.json({ msg: "Cotización firmada registrada", cotizacion: await detalle(cot._id) });
};

/* ---------- Reclamos (solicitud de revision) ---------- */
export const reclamar = async (req, res) => {
  const cot = await cargar(req, res, ["enviada"]); if (!cot) return;
  if (!req.usuario.esCliente) return res.status(403).json({ msg: "Solo el cliente puede solicitar una revisión" });
  const texto = String(req.body.texto || "").trim();
  if (texto.length < 5 || texto.length > 1000) return res.status(400).json({ msg: "Explique qué quiere que se revise (5 a 1000 caracteres)" });
  if (await hayReclamo(cot)) return res.status(409).json({ msg: "Ya tiene una solicitud de revisión pendiente" });
  const sol = await Solicitud.findById(cot.id_solicitud).lean();
  const cliente = await Cliente.findById(sol.id_cliente).lean();
  await Reclamo.create({ id_cotizacion: cot._id, id_solicitud: sol._id, id_cliente: cliente._id, etiqueta: etiqueta(cot), texto });
  await Cliente.updateOne({ _id: cliente._id }, { fecha_ultima_interaccion: new Date() });
  const boton = { texto: "Abrir en el sistema", url: urlSistema(`#/cotizacion/${cot._id}`) };
  const comun = { boton, tabla_referencia: "Cotizaciones", id_referencia: cot._id };
  await enviarCorreo({ ...comun, para: cliente.correo, asunto: `LABFICAT: solicitud de revisión recibida (${etiqueta(cot)})`, titulo: "Solicitud de revisión enviada con éxito", parrafos: [`El laboratorio revisará la cotización <b>${etiqueta(cot)}</b>. Mientras tanto no es necesario firmarla.`], tipo: "reclamo_cliente", id_cliente: cliente._id });
  await enviarCorreo({ ...comun, para: labCorreo(), asunto: `LABFICAT: solicitud de revisión de ${etiqueta(cot)}`, titulo: "Nueva solicitud de revisión", parrafos: [`${esc(cliente.nombre)} pide revisar la cotización <b>${etiqueta(cot)}</b>:`, esc(texto)], tipo: "reclamo_laboratorio", incluirContacto: false });
  await auditar(req, { tipo_accion: "crear_reclamo", requerimiento: "RF-03", tabla_afectada: "Cotizaciones", id_registro: String(cot._id), id_solicitud: sol._id, id_cliente: cliente._id });
  res.status(201).json({ msg: "Solicitud de revisión enviada con éxito" });
};

/** El laboratorio responde sin cambiar la cotizacion: el cliente puede firmar o reclamar otra vez. */
export const responderReclamo = async (req, res) => {
  const cot = await cargar(req, res, ["enviada"]); if (!cot) return;
  const respuesta = String(req.body.respuesta || "").trim();
  if (respuesta.length < 5 || respuesta.length > 1000) return res.status(400).json({ msg: "Escriba la explicación (5 a 1000 caracteres)" });
  const r = await Reclamo.findOneAndUpdate({ id_cotizacion: cot._id, estado: "abierto" }, { estado: "respondido", respuesta, atendido_por: req.usuario._id, fecha_atencion: new Date() });
  if (!r) return res.status(409).json({ msg: "No hay una solicitud de revisión abierta" });
  const cliente = await Cliente.findById(r.id_cliente).lean();
  await enviarCorreo({ para: cliente.correo, asunto: `LABFICAT: respuesta a su solicitud de revisión (${etiqueta(cot)})`, titulo: "Respuesta del laboratorio",
    parrafos: [`Sobre la cotización <b>${etiqueta(cot)}</b>:`, esc(respuesta), "La cotización no cambió. Puede firmarla o solicitar otra revisión."],
    boton: { texto: "Ver mi cotización", url: urlSistema(`#/cotizacion/${cot._id}`) }, tipo: "respuesta_reclamo", id_cliente: cliente._id, tabla_referencia: "Cotizaciones", id_referencia: cot._id });
  await auditar(req, { tipo_accion: "responder_reclamo", requerimiento: "RF-03", tabla_afectada: "Cotizaciones", id_registro: String(cot._id), id_solicitud: cot.id_solicitud, id_cliente: r.id_cliente });
  res.json({ msg: "Respuesta enviada al cliente" });
};

export const reclamosAbiertos = async (req, res) => {
  if (req.usuario.esCliente) return res.status(403).json({ msg: "No autorizado" });
  res.json(await Reclamo.find({ estado: "abierto" }).sort({ fecha: 1 }).populate("id_cliente", "nombre").lean());
};

export const firmar = async (req, res) => {
  const cot = await cargar(req, res, ["enviada"]); if (!cot) return;
  if (cot.fecha_validez < hoyBogota()) return res.status(409).json({ msg: "La cotización venció. Pida al laboratorio una nueva versión." });
  if (await hayReclamo(cot)) return res.status(409).json({ msg: MSG_RECLAMO });
  const { firma_png, nombre, cc, acepta } = req.body;
  if (acepta !== true) return res.status(400).json({ msg: "Debe aceptar las condiciones de la oferta" });
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(firma_png || ""));
  const png = m && Buffer.from(m[1], "base64");
  if (!png || png.length > 400000 || png.slice(0, 4).toString("hex") !== "89504e47") return res.status(400).json({ msg: "La firma no es válida (PNG de máximo 400 KB)" });
  if (String(nombre || "").trim().length < 3) return res.status(400).json({ msg: "Escriba su nombre completo" });
  if (!/^[0-9A-Za-z.\-]{5,20}$/.test(String(cc || "").trim())) return res.status(400).json({ msg: "Escriba su C.C. o NIT (5 a 20 caracteres)" });

  const fecha = new Date();
  const pdf = await generarPdfCotizacion(cot._id, { firmaCliente: png, acepta: { nombre: nombre.trim(), cc: cc.trim() } });
  const hash = sha256(pdf);
  const idFirma = await guardarArchivo(png, `firma_${etiqueta(cot)}.png`, "image/png", { id_cotizacion: String(cot._id) });
  const idPdf = await guardarArchivo(pdf, `Cotizacion_${etiqueta(cot)}_firmada.pdf`, "application/pdf", { id_cotizacion: String(cot._id), tipo: "firmada_digital", sha256: hash });
  const r = await Cotizacion.findOneAndUpdate({ _id: cot._id, estado: "enviada" }, {
    estado: "firmada", medio_aceptacion: "digital", firma: idFirma, pdf_firmado: idPdf, hash_pdf: hash, fecha_hora_firma: fecha,
    nombre_firmante: nombre.trim(), cc_firmante: cc.trim(), dispositivo_ip: ipDe(req), dispositivo: String(req.headers["user-agent"] || "").slice(0, 300),
  }, { new: true });
  if (!r) return res.status(409).json({ msg: "La cotización ya fue firmada" });
  const sol = await Solicitud.findById(cot.id_solicitud).lean();
  await Cliente.updateOne({ _id: sol.id_cliente }, { fecha_ultima_interaccion: fecha });
  await despuesDeFirma(sol, r._id, new Date());
  await auditar(req, { tipo_accion: "firmar_cotizacion", requerimiento: "RF-03", tabla_afectada: "Cotizaciones", id_registro: String(cot._id), id_solicitud: sol._id, id_cliente: sol.id_cliente, valor_anterior: { estado: "enviada" }, valor_nuevo: { estado: "firmada", medio: "digital", sha256: hash, fecha_hora_firma: fecha }, canal_origen: "web" });
  await avisarFirmada(r, sol, pdf);
  res.json({ msg: "Cotización firmada correctamente", sha256: hash, cotizacion: await detalle(cot._id) });
};

/** Comprueba que el PDF guardado no fue alterado (recalcula la huella SHA-256). */
export const verificarIntegridad = async (req, res) => {
  const cot = await cargar(req, res, ["firmada"]); if (!cot) return;
  const buf = await leerArchivo(cot.pdf_firmado);
  const actual = buf ? sha256(buf) : null;
  res.json({ integro: !!actual && actual === cot.hash_pdf, sha256_guardado: cot.hash_pdf, sha256_actual: actual });
};
