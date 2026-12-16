import { adjuntoCliente } from "./pdfClave.js";
import { Pago, Cupon, PagoAlternativo, Solicitud, Cliente, Cotizacion, Notificacion } from "../models/negocio.js";
import { Contador } from "../models/seguridad.js";
import { auditar } from "../helpers/auditoria.js";
import { hoyBogota } from "../helpers/utils.js";
import { enviarCorreo, urlSistema } from "./correo.js";
import { guardarArchivo } from "./archivos.js";
import { leerArchivo } from "./archivos.js";
import { restantesCupon, PLAZO_DIAS, enviarAProduccion } from "./cupones.js";
import { diaMs, diasTranscurridos } from "./tiempo.js";

const TIPOS_OK = ["application/pdf", "image/png", "image/jpeg"];
const etiqueta = (c) => `${c.numero_cotizacion}V${c.version}`;

/** RF-24: externo con pago confirmado o interno que firmo -> ya puede traer la muestra. */
export async function puntoEncuentro(sol) {
  const cli = await Cliente.findById(sol.id_cliente).lean();
  await Solicitud.updateOne({ _id: sol._id }, { estado_flujo: "listo para muestra" });
  if (cli) await enviarCorreo({ para: cli.correo, asunto: "LABFICAT: ya puede traer su muestra", titulo: "Ya puede traer su muestra",
    parrafos: ["Puede acercarse al laboratorio, en días hábiles de lunes a viernes de 8:00 a 12:00 y de 2:00 a 5:00 p. m. Cantidad mínima: 300 g o 300 ml."],
    boton: { texto: "Ver mi estado", url: urlSistema("#/estado") }, tipo: "punto_encuentro", id_cliente: cli._id, tabla_referencia: "Solicitudes", id_referencia: sol._id });
  await auditar(null, { tipo_accion: "habilitar_entrega_muestra", requerimiento: "RF-24", tabla_afectada: "Solicitudes", id_registro: String(sol._id), id_solicitud: sol._id, id_cliente: sol.id_cliente, resultado: "exitoso", valor_nuevo: { estado_flujo: "listo para muestra" }, canal_origen: "sistema" });
}

async function numeroRecibo() {
  const anio = hoyBogota().slice(0, 4);
  const c = await Contador.findOneAndUpdate({ _id: `recibo-${anio}` }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  return `R-${String(c.seq).padStart(4, "0")}-${anio}`;
}

/** RF-07: el laboratorista confirma el pago (comprobante del Nequi DEL laboratorio). */
export async function confirmarPago(idPago, { monto, fecha_pago, file, medio, consignacion_numero }, req) {
  const pago = await Pago.findById(idPago);
  if (!pago) return { status: 404, msg: "Pago no encontrado" };
  if (pago.estado_pago === "pagado") return { status: 409, msg: "El pago ya fue confirmado" };
  const cupon = await Cupon.findById(pago.id_cupon);
  if (!cupon || cupon.estado === "vencido" || restantesCupon(cupon) < 0) return { status: 409, msg: "El plazo venció y la cotización quedó bloqueada: genere una cotización nueva" };
  if (!["consignacion", "nequi"].includes(medio)) return { status: 400, msg: "Indique cómo se recibió el pago" };
  if (medio === "consignacion" && !consignacion_numero?.trim()) return { status: 400, msg: "Escriba el número de la consignación" };
  if (!file) return { status: 400, msg: "Adjunte el comprobante del pago" };
  if (!TIPOS_OK.includes(file.mimetype)) return { status: 400, msg: "El comprobante debe ser PDF, PNG o JPG" };
  const m = Number(monto); if (!(m > 0)) return { status: 400, msg: "Escriba el monto pagado" };
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(fecha_pago || "") ? fecha_pago : hoyBogota();
  const sol = await Solicitud.findById(pago.id_solicitud);
  const cot = await Cotizacion.findById(cupon.id_cotizacion).lean();
  const cli = await Cliente.findById(sol.id_cliente).lean();
  const firmado = cot.pdf_firmado ? await leerArchivo(cot.pdf_firmado) : null;
  if (!firmado) return { status: 409, msg: "No se encontró la cotización firmada; no se puede generar el recibo" };
  const numero = await numeroRecibo();
  const recibo = cot.pdf_firmado;
  const soporte = await guardarArchivo(file.buffer, file.originalname, file.mimetype, { tipo: "soporte_pago", id_pago: String(pago._id) });
  pago.set({ estado_pago: "pagado", soporte_pago: soporte, monto: m, fecha_pago: new Date(fecha + "T12:00:00-05:00"), confirmado_por: req.usuario._id, fecha_confirmacion: new Date(), numero_recibo: numero, archivo_recibo: recibo, medio });
  if (medio === "consignacion") pago.set({ consignacion_numero: consignacion_numero.trim(), consignacion_soporte: soporte, consignacion_fecha: pago.fecha_pago });
  await pago.save();
  await PagoAlternativo.create({ id_pago: pago._id, id_cupon: pago.id_cupon });
  await auditar(req, { tipo_accion: "confirmar_pago", requerimiento: "RF-07", tabla_afectada: "Pagos", id_registro: String(pago._id), id_solicitud: sol._id, id_cliente: sol.id_cliente, valor_anterior: { estado_pago: "pendiente" }, valor_nuevo: { estado_pago: "pagado", monto: m, numero_recibo: numero, medio } });
  const prot = await adjuntoCliente(`RECIBO ${etiqueta(cot)}.pdf`, firmado, cli.cedula_nit);
  await enviarCorreo({ para: cli.correo, asunto: "LABFICAT: pago confirmado", titulo: "Pago confirmado", parrafos: ["Su pago fue confirmado. Adjuntamos su cotización firmada como recibo.", prot.nota], adjuntos: prot.adjuntos,
    boton: { texto: "Ver mi recibo", url: urlSistema("#/estado") }, tipo: "recibo_caja", id_cliente: cli._id, tabla_referencia: "Pagos", id_referencia: pago._id });
  await puntoEncuentro(sol);
  await avisosProduccion();
  return { status: 200, pago };
}

/** RF-08: el laboratorista registra el cupon individual entregado y el comprobante de consignacion al SENA. */
export async function registrarCuponIndividual(idEspera, { numero_cupon, file }, req) {
  const esp = await PagoAlternativo.findById(idEspera);
  if (!esp) return { status: 404, msg: "Registro no encontrado" };
  if (!esp.activo) return { status: 409, msg: "El cupón individual ya fue registrado" };
  if (!numero_cupon?.trim()) return { status: 400, msg: "Escriba el número del cupón" };
  if (!file || !TIPOS_OK.includes(file.mimetype)) return { status: 400, msg: "Adjunte el comprobante de consignación (PDF, PNG o JPG)" };
  const id = await guardarArchivo(file.buffer, file.originalname, file.mimetype, { tipo: "consignacion", id_pago: String(esp.id_pago) });
  esp.set({ comprobante_consignacion: id, fecha_consignacion: new Date(), activo: false }); await esp.save();
  const cup = await Cupon.findByIdAndUpdate(esp.id_cupon, { numero_cupon: numero_cupon.trim(), estado: "entregado" }, { new: true });
  await auditar(req, { tipo_accion: "registrar_cupon_individual", requerimiento: "RF-08", tabla_afectada: "Pagos_alternativos", id_registro: String(esp._id), id_solicitud: cup.id_solicitud, valor_nuevo: { numero_cupon: numero_cupon.trim() } });
  return { status: 200, espera: esp };
}

const colorEspera = (desde) => { const d = Math.floor((Date.now() - desde) / 864e5); return d <= 2 ? "verde" : d <= 5 ? "amarillo" : "rojo"; }; // umbrales por validar

/** Recordatorios a Produccion por CUPON: arrancan cuando el laboratorista confirma el pago (o si el laboratorista marca el cupon invalido) y
 *  siguen cada 3 dias (72 horas) hasta que Produccion suba el cupon. Texto neutro: Produccion no sabe del pago. Cada cupon va por su cuenta. */
export async function avisosProduccion() {
  let enviados = 0; const cada = 3 * diaMs();   // cada 72 horas
  for (const c of await Cupon.find({ estado: "solicitado", cupon_estado: { $in: ["pendiente", "invalido"] } })) {
    const pagado = (await Pago.findOne({ id_cupon: c._id }).lean())?.estado_pago === "pagado";
    if (!pagado && c.cupon_estado !== "invalido") continue;
    if (c.ultimo_aviso_prod && Date.now() - c.ultimo_aviso_prod < cada) continue;
    const cot = await Cotizacion.findById(c.id_cotizacion).lean(); if (!cot) continue;
    const n = await enviarAProduccion(cot, c.cupon_estado === "invalido"
      ? { asunto: `LABFICAT: el cupón de la cotización ${etiqueta(cot)} es inválido`, titulo: "Cupón inválido: suba uno nuevo", parrafos: [`El cupón de la cotización ${etiqueta(cot)} es inválido. Motivo: ${c.cupon_motivo}. Se debe registrar un nuevo cupón.`], tipo: "recordatorio_cupon_invalido", idRef: c._id }
      : { asunto: `LABFICAT: se necesita el cupón de la cotización ${etiqueta(cot)}`, titulo: "Se necesita el cupón", parrafos: [`Se necesita el cupón de la cotización ${etiqueta(cot)}. Se adjunta la cotización.`], tipo: "recordatorio_cupon_produccion", idRef: c._id });
    if (n && n.estado_envio !== "fallido") { c.ultimo_aviso_prod = new Date(); c.avisos_prod += 1; await c.save(); enviados++; }
  }
  return { enviados };
}

const LAB = () => process.env.LAB_CORREO || "labficat@sena.edu.co";
const yaEnviado = async (tipo, id) => !!(await Notificacion.exists({ tipo, id_referencia: String(id), estado_envio: { $ne: "fallido" } }));  // un envio fallido se reintenta en la siguiente revision

/** Avisos de los dias 3 y 5 y de vencimiento (dia 6). El aviso del dia 1 (firma) sale desde crearCupon. */
export async function avisosClientes() {
  let enviados = 0; const envia = async (n) => { if (n && n.estado_envio !== "fallido") enviados++; };
  for (const c of await Cupon.find({ estado: { $in: ["solicitado", "vencido"] } }).lean()) {
    const rest = restantesCupon(c);
    const hito = rest < 0 ? 6 : rest <= 1 ? 5 : rest <= 3 ? 3 : 0; if (!hito) continue;
    const pagado = (await Pago.findOne({ id_cupon: c._id }).lean())?.estado_pago === "pagado";
    const sol = await Solicitud.findById(c.id_solicitud).lean(); const cli = sol && await Cliente.findById(sol.id_cliente).lean(); const cot = await Cotizacion.findById(c.id_cotizacion).lean(); if (!cli || !cot) continue;
    const et = etiqueta(cot), cli_ = { id_cliente: cli._id, tabla_referencia: "Cupones", id_referencia: c._id }, btn = { texto: "Ver mi estado", url: urlSistema("#/estado") };
    if (hito === 6) {   // vencio sin pagar: la cotizacion queda bloqueada; un aviso al cliente y otro al laboratorio
      const reciente = diasTranscurridos(c.fecha_solicitud) <= PLAZO_DIAS + 2;
      if (pagado || !reciente) continue;
      if (!(await yaEnviado("cli_hito6", c._id)))
        await envia(await enviarCorreo({ para: cli.correo, asunto: "LABFICAT: su plazo de pago venció", titulo: "Cotización bloqueada por vencimiento",
          parrafos: [`El plazo para pagar la cotización ${et} venció y quedó bloqueada. El laboratorio debe generarle una cotización nueva; comuníquese para continuar.`], boton: btn, tipo: "cli_hito6", ...cli_ }));
      if (!(await yaEnviado("lab_hito6", c._id)))
        await envia(await enviarCorreo({ para: LAB(), asunto: `LABFICAT: cotización ${et} bloqueada`, titulo: "Cotización bloqueada por falta de pago", parrafos: [`Venció el plazo de la cotización ${et}. Si el cliente desea continuar, genere una cotización nueva.`],
          boton: { texto: "Abrir la cotización", url: urlSistema(`#/cotizacion/${c.id_cotizacion}`) }, tipo: "lab_hito6", tabla_referencia: "Cupones", id_referencia: c._id, incluirContacto: false }));
      continue;
    }
    if (c.estado !== "solicitado") continue;
    for (const h of [3, 5].filter((x) => x <= hito)) {
      if (!pagado && !(await yaEnviado(`cli_hito${h}`, c._id)))
        await envia(await enviarCorreo({ para: cli.correo, asunto: h === 3 ? "LABFICAT: le quedan 3 días para pagar" : "LABFICAT: hoy vence su plazo de pago", titulo: h === 3 ? "Le quedan 3 días para pagar" : "Hoy vence su plazo de pago",
          parrafos: [`${h === 3 ? "Le quedan 3 días" : "Le queda hoy"} para pagar la cotización ${et}. Coordine el pago con el laboratorio.`], boton: btn, tipo: `cli_hito${h}`, ...cli_ }));
      if (!pagado && c.cupon_estado === "pendiente" && !(await yaEnviado(`prod_hito${h}`, c._id)))   // antes del pago; al confirmarse el pago toma el relevo avisosProduccion
        await envia(await enviarAProduccion(cot, { asunto: `LABFICAT: se necesita el cupón de la cotización ${et}`, titulo: "Se necesita el cupón",
          parrafos: [`Se necesita el cupón de la cotización ${et}. Se adjunta la cotización.`], tipo: `prod_hito${h}`, idRef: c._id }));
      if (!pagado && !(await yaEnviado(`lab_hito${h}`, c._id)))
        await envia(await enviarCorreo({ para: LAB(), asunto: "LABFICAT: pagos por confirmar", titulo: "Pagos por confirmar", parrafos: ["Revise en la plataforma si hay pagos por confirmar."],
          boton: { texto: "Abrir el sistema", url: urlSistema("#/seguimiento") }, tipo: `lab_hito${h}`, tabla_referencia: "Cupones", id_referencia: c._id, incluirContacto: false }));
    }
  }
  return { enviados };
}


/** Pago recibido por Nequi: se registra despues su consignacion en el cupon Bancolombia. */
export async function registrarConsignacion(idPago, { consignacion_numero, file }, req) {
  const pago = await Pago.findById(idPago);
  if (!pago || pago.estado_pago !== "pagado") return { status: 404, msg: "Pago no encontrado" };
  if (pago.consignacion_numero) return { status: 409, msg: "Este pago ya tiene consignación registrada" };
  if (!consignacion_numero?.trim()) return { status: 400, msg: "Escriba el número de la consignación" };
  if (!file || !TIPOS_OK.includes(file.mimetype)) return { status: 400, msg: "Adjunte el comprobante de consignación (PDF, PNG o JPG)" };
  const id = await guardarArchivo(file.buffer, file.originalname, file.mimetype, { tipo: "consignacion", id_pago: String(pago._id) });
  pago.set({ consignacion_numero: consignacion_numero.trim(), consignacion_soporte: id, consignacion_fecha: new Date() }); await pago.save();
  await auditar(req, { tipo_accion: "registrar_consignacion", requerimiento: "RF-07", tabla_afectada: "Pagos", id_registro: String(pago._id), id_solicitud: pago.id_solicitud, valor_nuevo: { consignacion_numero: pago.consignacion_numero } });
  return { status: 200 };
}
