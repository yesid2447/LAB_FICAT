import { Cupon, Cotizacion, Solicitud, PagoAlternativo, Pago } from "../models/negocio.js";
import { restantesCupon } from "../services/cupones.js";
import { guardarArchivo, leerArchivo } from "../services/archivos.js";
import { enviarCorreo, urlSistema } from "../services/correo.js";
import { auditar } from "../helpers/auditoria.js";

const TIPOS_OK = ["application/pdf", "image/png", "image/jpeg"];
const et = (c) => `${c.numero_cotizacion}V${c.version}`;
const mime = (b) => (b.slice(0, 4).toString() === "%PDF" ? "application/pdf" : b[0] === 0x89 ? "image/png" : "image/jpeg");

/** Produccion: tarjetas con las cotizaciones que esperan cupon (no se muestra nada del pago). */
export const listar = async (req, res) => {
  const cups = await Cupon.find({ estado: "solicitado", cupon_estado: { $in: ["pendiente", "invalido"] } }).sort({ fecha_solicitud: 1 }).lean();
  const [cots, sols] = await Promise.all([
    Cotizacion.find({ _id: { $in: cups.map((c) => c.id_cotizacion) } }).select("numero_cotizacion version").lean(),
    Solicitud.find({ _id: { $in: cups.map((c) => c.id_solicitud) } }).populate("id_cliente", "nombre").lean()]);
  res.json(cups.map((c) => { const cot = cots.find((x) => String(x._id) === String(c.id_cotizacion)); const s = sols.find((x) => String(x._id) === String(c.id_solicitud));
    return { _id: c._id, etiqueta: cot ? et(cot) : "", cliente: s?.id_cliente?.nombre || "", cupon_estado: c.cupon_estado, cupon_motivo: c.cupon_motivo }; }));
};

/** Produccion sube el cupon (PDF, PNG o JPG): paran los correos de ESE cupon; el laboratorista lo revisa. */
export const subir = async (req, res) => {
  const c = await Cupon.findById(req.params.id); if (!c) return res.status(404).json({ msg: "Cupón no encontrado" });
  if (c.estado !== "solicitado" || !["pendiente", "invalido"].includes(c.cupon_estado)) return res.status(409).json({ msg: "Este cupón ya no admite archivo" });
  if (restantesCupon(c) < 0 && !(await Pago.exists({ id_cupon: c._id, estado_pago: "pagado" }))) return res.status(409).json({ msg: "La cotización quedó bloqueada: no se le puede subir cupón" });
  const f = req.file; if (!f || !TIPOS_OK.includes(f.mimetype)) return res.status(400).json({ msg: "Adjunte el cupón en PDF, PNG o JPG" });
  const id = await guardarArchivo(f.buffer, f.originalname, f.mimetype, { tipo: "cupon_individual", id_cupon: String(c._id) });
  c.set({ cupon_archivo: id, cupon_estado: "subido", cupon_motivo: null, cupon_subido_el: new Date() }); await c.save();
  const cot = await Cotizacion.findById(c.id_cotizacion).lean();
  await enviarCorreo({ para: process.env.LAB_CORREO || "labficat@sena.edu.co", asunto: `LABFICAT: Producción subió un cupón (${et(cot)})`, titulo: "Cupón por revisar", parrafos: [`Producción subió el cupón de la cotización ${et(cot)}. Revíselo en la plataforma y marque si es válido o inválido.`],
    boton: { texto: "Abrir el sistema", url: urlSistema("#/seguimiento") }, tipo: "lab_cupon_subido", tabla_referencia: "Cupones", id_referencia: c._id, incluirContacto: false });
  await auditar(req, { tipo_accion: "subir_cupon_produccion", requerimiento: "RF-08", tabla_afectada: "Cupones", id_registro: String(c._id), id_solicitud: c.id_solicitud, valor_nuevo: { cupon_estado: "subido" } });
  res.json({ msg: "Cupón subido. El laboratorista lo revisará." });
};

const puede = (u) => u.permisos.has("cupones.revisar_cupon") || u.permisos.has("cupones.subir_cupon");
/** Archivo del cupon (laboratorista o Produccion). */
export const archivo = async (req, res) => {
  if (!puede(req.usuario)) return res.status(403).json({ msg: "Sin permiso" });
  const c = await Cupon.findById(req.params.id).lean(); const buf = c && await leerArchivo(c.cupon_archivo); if (!buf) return res.status(404).json({ msg: "Archivo no disponible" });
  res.set({ "Content-Type": mime(buf), "Content-Disposition": "inline", "Cache-Control": "no-store" }); res.send(buf);
};
/** PDF de la cotizacion para Produccion. */
export const cotizacionPdf = async (req, res) => {
  const c = await Cupon.findById(req.params.id).lean(); const cot = c && await Cotizacion.findById(c.id_cotizacion).lean(); if (!cot) return res.status(404).json({ msg: "No encontrada" });
  const buf = await leerArchivo(cot.estado === "firmada" ? cot.pdf_firmado : cot.pdf_enviado); if (!buf) return res.status(404).json({ msg: "PDF no disponible" });
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="Cotizacion_${et(cot)}.pdf"`, "Cache-Control": "no-store" }); res.send(buf);
};

/** Laboratorista: cupones subidos por Produccion pendientes de revision. */
export const porRevisar = async (req, res) => {
  const cups = await Cupon.find({ cupon_estado: "subido", estado: { $ne: "vencido" } }).sort({ cupon_subido_el: 1 }).lean();
  const [cots, sols] = await Promise.all([
    Cotizacion.find({ _id: { $in: cups.map((c) => c.id_cotizacion) } }).select("numero_cotizacion version").lean(),
    Solicitud.find({ _id: { $in: cups.map((c) => c.id_solicitud) } }).populate("id_cliente", "nombre").lean()]);
  res.json(cups.map((c) => { const cot = cots.find((x) => String(x._id) === String(c.id_cotizacion)); const s = sols.find((x) => String(x._id) === String(c.id_solicitud));
    return { _id: c._id, etiqueta: cot ? et(cot) : "", cliente: s?.id_cliente?.nombre || "", cupon_subido_el: c.cupon_subido_el }; }));
};

/** Laboratorista: valido (cierra SOLO ese cupon) o invalido con motivo (Produccion vuelve a recibir recordatorios). */
export const revisar = async (req, res) => {
  const c = await Cupon.findById(req.params.id); if (!c) return res.status(404).json({ msg: "Cupón no encontrado" });
  if (c.cupon_estado !== "subido") return res.status(409).json({ msg: "Este cupón no está por revisar" });
  if (req.body.valido === true) {
    c.set({ cupon_estado: "valido", estado: "entregado" }); await c.save();
    await PagoAlternativo.updateMany({ id_cupon: c._id, activo: true }, { activo: false });
  } else {
    const motivo = String(req.body.motivo || "").trim(); if (!motivo) return res.status(400).json({ msg: "Escriba el motivo por el que el cupón es inválido" });
    c.set({ cupon_estado: "invalido", cupon_motivo: motivo, ultimo_aviso_prod: null, avisos_prod: 0 }); await c.save();   // los recordatorios a Produccion vuelven a arrancar
  }
  await auditar(req, { tipo_accion: req.body.valido === true ? "validar_cupon" : "invalidar_cupon", requerimiento: "RF-08", tabla_afectada: "Cupones", id_registro: String(c._id), id_solicitud: c.id_solicitud, valor_nuevo: { cupon_estado: c.cupon_estado, motivo: c.cupon_motivo } });
  res.json({ msg: req.body.valido === true ? "Cupón validado" : "Cupón marcado como inválido; se avisará a Producción" });
};
