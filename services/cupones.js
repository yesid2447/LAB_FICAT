import { Cupon, Pago, Cliente, Cotizacion } from "../models/negocio.js";
import { auditar } from "../helpers/auditoria.js";
import { hoyBogota } from "../helpers/utils.js";
import { enviarCorreo, urlSistema } from "./correo.js";
import { leerArchivo } from "./archivos.js";
import { diaMs, diasTranscurridos } from "./tiempo.js";

export const PLAZO_DIAS = 5; // calendario, desde la firma (RF-05)
/** Dias que quedan contando desde la firma: 5 (dia 1) ... 1 (dia 5); -1 = vencido (dia 6 en adelante). */
export const restantesCupon = (c) => { const r = PLAZO_DIAS - diasTranscurridos(c.fecha_solicitud); return r > 0 ? r : -1; };
export const fechaLimite = (desde) => hoyBogota(new Date(new Date(desde).getTime() + PLAZO_DIAS * diaMs()));
/** RF-06: verde 3-5 dias, amarillo 0-2, rojo vencido (umbrales por validar). */
export const colorAlerta = (restantes) => (restantes < 0 ? "rojo" : restantes <= 2 ? "amarillo" : "verde");

/** Correo a Produccion de Centro con el PDF de la cotizacion adjunto (SIEMPRE con la cotizacion adjunta, desde que el cliente firma: RF-05, RF-25 y RF-26). */
export async function enviarAProduccion(cot, { asunto, titulo, parrafos, tipo, idRef, adjuntar = true, url = urlSistema("#/produccion") }) {
  const para = process.env.PRODUCCION_CORREO;
  if (!para) return console.warn("[produccion] Defina PRODUCCION_CORREO en las variables de entorno.");
  const buf = adjuntar && cot.pdf_firmado ? await leerArchivo(cot.pdf_firmado) : null;
  if (adjuntar && !buf) return console.error(`[produccion] No hay PDF firmado de ${cot.numero_cotizacion}V${cot.version}; no se envía`);
  return enviarCorreo({ para, asunto, titulo, parrafos, boton: { texto: "Ingresar y subir el cupón", url }, tipo, tabla_referencia: "Cupones", id_referencia: idRef,
    adjuntos: buf ? [{ nombre: `Cotizacion_${cot.numero_cotizacion}V${cot.version}.pdf`, buffer: buf }] : [] });
}
async function avisarProduccion(cupon, cot, nuevo) {
  await enviarAProduccion(cot, { asunto: `LABFICAT: solicitud de cupón individual (${cot.numero_cotizacion}V${cot.version})`, titulo: nuevo ? "Nuevo cupón individual" : "Solicitud de cupón individual",
    parrafos: [`Se necesita el cupón de la cotización ${cot.numero_cotizacion}V${cot.version}. Se adjunta la cotización.`], tipo: "solicitud_cupon_produccion", idRef: cupon._id });
}

/** RF-05: al firmar un cliente EXTERNO se crea el cupon (plazo de 5 dias) y el pago "pendiente". Idempotente. */
export async function crearCupon(sol, idCotizacion, fechaFirma = new Date()) {
  if (await Cupon.exists({ id_cotizacion: idCotizacion })) return null;
  const cot = await Cotizacion.findById(idCotizacion).lean();
  const limite = fechaLimite(fechaFirma);
  const cupon = await Cupon.create({ id_cotizacion: idCotizacion, id_solicitud: sol._id, fecha_solicitud: fechaFirma, fecha_limite_pago: limite, estado_alerta: "verde" });
  await Pago.create({ id_solicitud: sol._id, id_cupon: cupon._id, estado_pago: "pendiente" });
  await auditar(null, { tipo_accion: "crear_cupon_y_pago", requerimiento: "RF-05", tabla_afectada: "Cupones", id_registro: String(cupon._id), id_solicitud: sol._id, id_cliente: sol.id_cliente, resultado: "exitoso", valor_nuevo: { fecha_limite_pago: limite, estado_pago: "pendiente" }, canal_origen: "sistema" });
  await avisarProduccion(cupon, cot, false);
  return cupon;
}

/** RF-06 / RF-25: recalcula el semaforo de cupones vigentes y marca como "vencido" el que paso el dia 5 sin pago. Idempotente. */
export async function actualizarSemaforo() {
  const abiertos = await Cupon.find({ estado: "solicitado" });
  let vencidos = 0, cambios = 0;
  for (const c of abiertos) {
    const pago = await Pago.findOne({ id_cupon: c._id }).lean();
    if (pago?.estado_pago === "pagado") continue;
    const rest = restantesCupon(c), color = colorAlerta(rest);
    if (color === c.estado_alerta && rest >= 0) continue;
    const antes = { estado: c.estado, estado_alerta: c.estado_alerta };
    c.estado_alerta = color; if (rest < 0) { c.estado = "vencido"; vencidos++; }
    await c.save(); cambios++;
    await auditar(null, { tipo_accion: rest < 0 ? "vencer_cupon" : "cambiar_semaforo", requerimiento: rest < 0 ? "RF-25" : "RF-06", tabla_afectada: "Cupones", id_registro: String(c._id), id_solicitud: c.id_solicitud, resultado: "exitoso", valor_anterior: antes, valor_nuevo: { estado: c.estado, estado_alerta: color }, canal_origen: "sistema" });
  }
  // vencido sin pago => cotizacion bloqueada
  const venc = await Cupon.find({ estado: "vencido" }).select("id_cotizacion").lean();
  const pagados = new Set((await Pago.find({ id_cupon: { $in: venc.map((c) => c._id) }, estado_pago: "pagado" }).lean()).map((p) => String(p.id_cupon)));
  await Cotizacion.updateMany({ _id: { $in: venc.filter((c) => !pagados.has(String(c._id))).map((c) => c.id_cotizacion) }, estado: "firmada" }, { estado: "bloqueada" });
  return { revisados: abiertos.length, cambios, vencidos };
}


export const vistaCupon = (c) => { const r = restantesCupon(c); return { dias_restantes: r, estado_alerta: c.estado === "vencido" ? "rojo" : colorAlerta(r) }; };
