/** Etapa 7: informe (RF-17), encuesta como candado de descarga (RF-18), correo con enlace (RF-19) y reclamo en 5 dias calendario. */
import ExcelJS from "exceljs";
import { Muestra, Cliente, Encuesta } from "../models/negocio.js";
import { Usuario } from "../models/seguridad.js";
import { auditar } from "../helpers/auditoria.js";
import { esc, sha256, hoyBogota } from "../helpers/utils.js";
import { guardarArchivo, leerArchivo } from "../services/archivos.js";
import { enviarCorreo, urlSistema } from "../services/correo.js";
import { labCorreo } from "../services/cuentas.js";
import { esLab, esPrincipal } from "../services/laboratorio.js";
import { pdfInforme } from "../services/informe.js";
import { venceReclamo } from "../services/tiempo.js";
import { PREGUNTAS, aplica } from "../public/js/encuesta.js";

const texto = (v, n = 1000) => String(v ?? "").trim().slice(0, n);
const nombrePdf = (m) => `Informe ${m.codigo}V${m.informe.version}.pdf`;
/** Informe enviado y al dia (tras una reclamacion hay que emitir la nueva version). */
const vigente = (m) => m.estado === "validada" && !!m.informe?.pdf && m.informe.version === (m.version_informe || 1);
const abierto = (m) => (m.reclamos_informe || []).find((r) => r.estado === "abierta");

async function cargar(req, res) {
  const m = await Muestra.findById(req.params.id);
  const propia = m && (esLab(req.usuario) || (req.usuario.esCliente && String(m.id_cliente) === String(req.usuario.id_cliente)));
  if (!propia) { res.status(404).json({ msg: "Muestra no encontrada" }); return null; }
  return m;
}
const correoCliente = async (m, datos) => {
  const c = await Cliente.findById(m.id_cliente).lean();
  return enviarCorreo({ para: c.correo, id_cliente: c._id, tabla_referencia: "Muestras", id_referencia: m._id, boton: { texto: "Abrir en el sistema", url: urlSistema(`#/muestra/${m._id}`) }, ...datos });
};
async function generar(m, firmar) {
  const c = await Cliente.findById(m.id_cliente).lean();
  const ids = [...m.parametros.map((p) => p.responsable), m.validada?.usuario].filter(Boolean);
  const us = await Usuario.find({ _id: { $in: ids } }).select("nombre").lean();
  const nombre = (id) => us.find((u) => String(u._id) === String(id))?.nombre || "";
  return pdfInforme(m, c, { realizado: [...new Set(m.parametros.map((p) => nombre(p.responsable)).filter(Boolean))].join(", "), supervisado: m.validada?.nombre || "", version: m.version_informe || 1, firmar });
}

export const estado = async (req, res) => {
  const m = await cargar(req, res); if (!m) return;
  const vence = m.fecha_entrega ? venceReclamo(m.fecha_entrega) : null;
  res.json({ emitido: vigente(m), listo: m.estado === "validada", version: m.informe?.version, encuesta: !!m.fecha_entrega, observaciones: esLab(req.usuario) ? m.informe?.observaciones || "" : undefined,
    reclamos: m.reclamos_informe || [], puede_reclamar: req.usuario.esCliente && vigente(m) && !!vence && Date.now() <= vence && !abierto(m), vence });
};

/** Vista previa (solo laboratorio): no guarda ni envia. */
export const previa = async (req, res) => {
  const m = await cargar(req, res); if (!m) return;
  if (m.estado !== "validada") return res.status(409).json({ msg: "Primero valide los resultados" });
  m.informe = { observaciones: texto(req.query.observaciones) };
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": 'inline; filename="Vista previa.pdf"', "Cache-Control": "no-store" }).send(await generar(m, esPrincipal(req.usuario)));
};

export const emitir = async (req, res) => {
  const m = await cargar(req, res); if (!m) return;
  if (m.estado !== "validada") return res.status(409).json({ msg: "Primero valide los resultados" });
  if (!esPrincipal(req.usuario)) return res.status(403).json({ msg: "Solo el laboratorista principal envía el informe, porque lleva su firma" });
  if (vigente(m)) return res.status(409).json({ msg: "Este informe ya fue enviado" });
  const version = m.version_informe || 1;
  m.informe = { version, observaciones: texto(req.body.observaciones), fecha_emision: new Date() };
  const pdf = await generar(m, true);
  m.informe = { ...m.informe, pdf: await guardarArchivo(pdf, `Informe ${m.codigo}V${version}.pdf`, "application/pdf", { tipo: "informe", id_muestra: String(m._id), sha256: sha256(pdf) }) };
  if (m.fecha_entrega) m.fecha_entrega = new Date();   // version corregida: ya contesto la encuesta, el plazo vuelve a correr
  await m.save();
  const n = await correoCliente(m, { asunto: `LABFICAT: informe de resultados de la muestra ${m.codigo}${version > 1 ? ` V${version}` : ""}`, titulo: "Su informe de resultados está listo", tipo: "informe_listo",
    parrafos: [`El informe de la muestra ${m.codigo} ya está disponible.`, m.fecha_entrega ? "Ingrese al sistema para descargarlo." : "Ingrese al sistema y responda la encuesta de satisfacción para habilitar la descarga."] });
  await auditar(req, { tipo_accion: "emitir_informe", requerimiento: "RF-17", tabla_afectada: "Muestras", id_registro: String(m._id), id_muestra: m._id });
  res.json({ msg: n.estado_envio === "fallido" ? "Informe generado, pero el correo al cliente falló" : "Informe enviado al cliente" });
};

export const descargar = async (req, res) => {
  const m = await cargar(req, res); if (!m) return;
  if (!vigente(m)) return res.status(404).json({ msg: "El informe no está disponible" });
  if (req.usuario.esCliente && !m.fecha_entrega) return res.status(403).json({ msg: "Responda la encuesta de satisfacción para descargar el informe" });
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${nombrePdf(m)}"`, "Cache-Control": "no-store" }).send(await leerArchivo(m.informe.pdf));
};

export const encuestar = async (req, res) => {
  const m = await cargar(req, res); if (!m) return;
  if (!req.usuario.esCliente) return res.status(403).json({ msg: "La encuesta la responde el cliente" });
  if (!vigente(m)) return res.status(409).json({ msg: "El informe aún no está disponible" });
  if (m.fecha_entrega) return res.status(409).json({ msg: "Ya respondió la encuesta de esta muestra" });
  const acepta = req.body.consentimiento === "Si";
  if (!acepta && req.body.consentimiento !== "No") return res.status(400).json({ msg: "Responda el consentimiento informado" });
  const respuestas = {};
  for (const p of PREGUNTAS.filter((x) => aplica(x, acepta, req.body.respuestas?.[5]))) {   // sin autorizacion: no se guarda ninguna respuesta
    const v = texto(req.body.respuestas?.[p.n]);
    const valido = v && (!p.op || p.op.includes(v)) && (p.tipo !== "estrellas" || /^[1-5]$/.test(v)) && (p.tipo !== "numero" || /^\d+$/.test(v)) && (p.tipo !== "correo" || /^\S+@\S+\.\S+$/.test(v));
    if (!valido) return res.status(400).json({ msg: `Revise la pregunta ${p.n}: ${p.t}` });
    respuestas[p.n] = v;
  }
  await Encuesta.create({ id_muestra: m._id, id_cliente: acepta ? m.id_cliente : null, codigo: m.codigo, consentimiento: acepta, respuestas });
  m.fecha_entrega = new Date(); await m.save();
  await auditar(req, { tipo_accion: "responder_encuesta", requerimiento: "RF-18", tabla_afectada: "Encuestas_satisfaccion", id_registro: String(m._id), id_muestra: m._id });
  res.json({ msg: "Gracias. Ya puede descargar su informe" });
};

export const reclamar = async (req, res) => {
  const m = await cargar(req, res); if (!m) return;
  const t = texto(req.body.texto);
  if (!req.usuario.esCliente || !vigente(m) || !m.fecha_entrega || Date.now() > venceReclamo(m.fecha_entrega) || abierto(m)) return res.status(409).json({ msg: "No es posible registrar la reclamación (el plazo es de 5 días calendario)" });
  if (t.length < 5) return res.status(400).json({ msg: "Explique el motivo de la reclamación" });
  m.reclamos_informe.push({ texto: t, estado: "abierta", fecha: new Date() }); await m.save();
  await correoCliente(m, { asunto: `LABFICAT: reclamación recibida (${m.codigo})`, titulo: "Reclamación registrada", tipo: "reclamo_informe", parrafos: [`El laboratorio revisará su reclamación sobre el informe de la muestra ${m.codigo}.`] });
  await enviarCorreo({ para: labCorreo(), incluirContacto: false, tabla_referencia: "Muestras", id_referencia: m._id, tipo: "reclamo_informe_lab", asunto: `LABFICAT: reclamación del informe ${m.codigo}`, titulo: "Nueva reclamación",
    parrafos: [esc(t)], boton: { texto: "Abrir", url: urlSistema(`#/analisis/${m._id}`) } });
  await auditar(req, { tipo_accion: "registrar_reclamacion", requerimiento: "RF-19", tabla_afectada: "Muestras", id_registro: String(m._id), id_muestra: m._id });
  res.json({ msg: "Reclamación registrada" });
};

/** Si procede, reabre el analisis y luego sale una nueva version del informe. */
export const resolver = async (req, res) => {
  const m = await cargar(req, res); if (!m) return;
  const r = abierto(m), t = texto(req.body.respuesta), procede = req.body.procede === true;
  if (!r || t.length < 5) return res.status(400).json({ msg: "Escriba la respuesta a la reclamación pendiente" });
  Object.assign(r, { estado: procede ? "procede" : "no procede", respuesta: t }); m.markModified("reclamos_informe");
  if (procede) {
    m.estado = "en_analisis"; m.version_analisis = (m.version_analisis || 1) + 1; m.version_informe = (m.version_informe || 1) + 1; m.validada = null;
    m.parametros.forEach((p) => { p.estado = "En proceso"; });
    m.bitacora.push({ usuario: req.usuario._id, nombre: req.usuario.nombre, rol: "Laboratorista", fecha: new Date(), fecha_etapa: hoyBogota(), etapa: "Reabierta por reclamación", observaciones: t });
  }
  await m.save();
  await correoCliente(m, { asunto: `LABFICAT: respuesta a su reclamación (${m.codigo})`, titulo: procede ? "Su reclamación procede" : "Respuesta a su reclamación", tipo: "respuesta_reclamo_informe",
    parrafos: [esc(t), procede ? "Repetiremos el análisis y le avisaremos cuando esté el nuevo informe." : "El informe se mantiene."] });
  await auditar(req, { tipo_accion: "resolver_reclamacion", requerimiento: "RF-19", tabla_afectada: "Muestras", id_registro: String(m._id), id_muestra: m._id, detalle: r.estado });
  res.json({ msg: "Respuesta enviada" });
};

/* ---------- Respuestas de la encuesta (laboratorio) ---------- */
export const encuestas = async (req, res) => res.json(await Encuesta.find().sort({ _id: -1 }).limit(500).lean());
export const encuestasExcel = async (req, res) => {
  const libro = new ExcelJS.Workbook(), hoja = libro.addWorksheet("Encuestas");
  hoja.addRow(["Fecha", "Muestra", "Consentimiento", ...PREGUNTAS.map((p) => (typeof p.n === "number" ? `${p.n}. ${p.t}` : p.t))]).font = { bold: true };
  (await Encuesta.find().sort({ _id: 1 }).lean()).forEach((x) => hoja.addRow([hoyBogota(x.fecha), x.codigo, x.consentimiento ? "Si" : "No", ...PREGUNTAS.map((p) => x.respuestas?.[p.n] || "")]));
  hoja.columns.forEach((c) => { c.width = 24; });
  res.set({ "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="Encuestas de satisfaccion.xlsx"' });
  res.send(Buffer.from(await libro.xlsx.writeBuffer()));
};
