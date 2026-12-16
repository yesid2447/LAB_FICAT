import { Solicitud, Cotizacion, Cliente, Notificacion, Cupon, Pago, PagoAlternativo } from "../models/negocio.js";
import { vistaCupon, restantesCupon } from "../services/cupones.js";
import { confirmarPago as confirmar, registrarCuponIndividual, registrarConsignacion } from "../services/pagos.js";
import { leerArchivo } from "../services/archivos.js";
import { tareasDiarias } from "../services/seguimiento.js";
import { enviarCorreo, urlSistema } from "../services/correo.js";
import { auditar } from "../helpers/auditoria.js";
import { Auditoria } from "../models/seguridad.js";

/** RF-27 (basico): el cliente ve el estado de sus solicitudes y cotizaciones. */
export const miEstado = async (req, res) => {
  const sols = await Solicitud.find({ id_cliente: req.usuario.id_cliente }).sort({ fecha_creacion: -1 }).lean();
  const cots = await Cotizacion.find({ id_solicitud: { $in: sols.map((s) => s._id) }, estado: { $ne: "borrador" } }).select("id_solicitud numero_cotizacion version estado fecha_envio fecha_hora_firma medio_aceptacion fecha_validez").sort({ version: -1 }).lean();
  const cups = await Cupon.find({ id_solicitud: { $in: sols.map((x) => x._id) } }).sort({ fecha_solicitud: -1 }).lean();
  const pagos = await Pago.find({ id_solicitud: { $in: sols.map((x) => x._id) } }).lean();
  const cuponDe = (id) => { const c = cups.find((x) => String(x.id_solicitud) === String(id)); if (!c) return null; const p = pagos.find((x) => String(x.id_cupon) === String(c._id)); return { estado: c.estado, fecha_limite_pago: c.fecha_limite_pago, estado_pago: p?.estado_pago || "pendiente", id_pago: p?._id, tiene_recibo: !!p?.archivo_recibo, ...vistaCupon(c) }; };
  const paso = (c) => (c.estado === "bloqueada" ? "Bloqueada: venció el plazo de pago" : c.estado === "firmada" ? "Cotización firmada" : c.estado === "enviada" ? "Cotización enviada: falta su firma" : "Reemplazada por una versión nueva");
  res.json(sols.map((s) => {
    const cs = cots.filter((c) => String(c.id_solicitud) === String(s._id));
    const vigente = cs.find((c) => !["reemplazada", "bloqueada"].includes(c.estado)) || cs.find((c) => c.estado !== "reemplazada");
    return { cupon: cuponDe(s._id), id: s._id, necesidad: s.descripcion_necesidad, fecha: s.fecha_creacion, estado_flujo: s.estado_flujo,
      etapa: vigente ? paso(vigente) : "En trámite: el laboratorio prepara su cotización", cotizaciones: cs.map((c) => ({ ...c, etiqueta: `${c.numero_cotizacion}V${c.version}`, paso: paso(c) })) };
  }));
};

export const resumen = async (req, res) => {
  const [porEstado, porFlujo, clientes] = await Promise.all([
    Cotizacion.aggregate([{ $group: { _id: "$estado", n: { $sum: 1 } } }]),
    Solicitud.aggregate([{ $group: { _id: "$estado_flujo", n: { $sum: 1 } } }]),
    Cliente.countDocuments(),
  ]);
  res.json({ cotizaciones: Object.fromEntries(porEstado.map((x) => [x._id, x.n])), solicitudes: Object.fromEntries(porFlujo.map((x) => [x._id, x.n])), clientes });
};

export const notificaciones = async (req, res) => {
  const f = req.usuario.esCliente ? { id_cliente: req.usuario.id_cliente } : {};
  res.json(await Notificacion.find(f).sort({ fecha_envio: -1 }).limit(200).lean());
};

export const auditoria = async (req, res) => {
  const f = {};
  ["tipo_accion", "resultado", "requerimiento", "tabla_afectada"].forEach((k) => { if (req.query[k]) f[k] = req.query[k]; });
  if (req.query.id_cliente) f.id_cliente = req.query.id_cliente;
  if (req.query.id_solicitud) f.id_solicitud = req.query.id_solicitud;
  res.json(await Auditoria.find(f).sort({ fecha_hora: -1 }).limit(Math.min(Number(req.query.limit) || 200, 1000)).lean());
};

import { revisarVencidas } from "../services/seguimiento.js";
import { Cliente as _Cli } from "../models/negocio.js";
export const ejecutarSeguimiento = async (req, res) => res.json(await tareasDiarias());
export const sinContinuar = async (req, res) => res.json(await _Cli.find({ estado: "sin continuar" }).select("nombre correo cedula_nit fecha_ultima_interaccion").lean());

export const listarCupones = async (req, res) => {
  const f = req.query.estado ? { estado: req.query.estado } : {};
  const cups = await Cupon.find(f).sort({ fecha_solicitud: -1 }).limit(300).lean();
  const [cots, sols, pagos] = await Promise.all([
    Cotizacion.find({ _id: { $in: cups.map((c) => c.id_cotizacion) } }).select("numero_cotizacion version").lean(),
    Solicitud.find({ _id: { $in: cups.map((c) => c.id_solicitud) } }).populate("id_cliente", "nombre correo").lean(),
    Pago.find({ id_cupon: { $in: cups.map((c) => c._id) } }).lean()]);
  res.json(cups.map((c) => { const cot = cots.find((x) => String(x._id) === String(c.id_cotizacion)); const s = sols.find((x) => String(x._id) === String(c.id_solicitud)); const p = pagos.find((x) => String(x.id_cupon) === String(c._id));
    return { ...c, ...vistaCupon(c), etiqueta: cot ? `${cot.numero_cotizacion}V${cot.version}` : "", cliente: s?.id_cliente?.nombre, id_cotizacion: c.id_cotizacion, estado_pago: p?.estado_pago || "—", renovado: cups.some((x) => String(x.id_cupon_anterior) === String(c._id)) }; }));
};
export const reenganchar = async (req, res) => {
  const cli = await Cliente.findById(req.params.id);
  if (!cli) return res.status(404).json({ msg: "Cliente no encontrado" });
  await enviarCorreo({ para: cli.correo, asunto: "LABFICAT: ¿desea continuar con su servicio?", titulo: "Seguimos a su disposición", parrafos: ["Queremos saber si aún desea el servicio de análisis. Ingrese al sistema o comuníquese con el laboratorio."], boton: { texto: "Ir al sistema", url: urlSistema() }, tipo: "reenganche", id_cliente: cli._id, tabla_referencia: "Clientes", id_referencia: cli._id });
  await auditar(req, { tipo_accion: "reenganchar_cliente", requerimiento: "RF-21", tabla_afectada: "Clientes", id_registro: String(cli._id), id_cliente: cli._id });
  res.json({ msg: "Aviso enviado" });
};

export const listarPagos = async (req, res) => {
  const f = req.query.estado_pago ? { estado_pago: req.query.estado_pago } : {};
  const pagos = await Pago.find(f).sort({ _id: -1 }).limit(300).lean();
  const [cups, sols] = await Promise.all([Cupon.find({ _id: { $in: pagos.map((p) => p.id_cupon) } }).lean(), Solicitud.find({ _id: { $in: pagos.map((p) => p.id_solicitud) } }).populate("id_cliente", "nombre").lean()]);
  const cots = await Cotizacion.find({ _id: { $in: cups.map((c) => c.id_cotizacion) } }).select("numero_cotizacion version valor_total").lean();
  res.json(pagos.map((p) => { const c = cups.find((x) => String(x._id) === String(p.id_cupon)); const s = sols.find((x) => String(x._id) === String(p.id_solicitud)); const cot = cots.find((x) => String(x._id) === String(c?.id_cotizacion));
    return { _id: p._id, estado_pago: p.estado_pago, monto: p.monto, numero_recibo: p.numero_recibo, tiene_recibo: !!p.archivo_recibo, cliente: s?.id_cliente?.nombre, etiqueta: cot ? `${cot.numero_cotizacion}V${cot.version}` : "", valor_cotizado: cot?.valor_total, cupon_estado: c?.estado, ...(c ? vistaCupon(c) : {}) }; }));
};
export const confirmarPago = async (req, res) => { const r = await confirmar(req.params.id, { ...req.body, file: req.file }, req); res.status(r.status).json(r.msg ? { msg: r.msg } : { msg: "Pago confirmado" }); };
export const reciboPdf = async (req, res) => {
  const p = await Pago.findById(req.params.id).lean(); if (!p?.archivo_recibo) return res.status(404).json({ msg: "Recibo no disponible" });
  if (req.usuario.esCliente) { const s = await Solicitud.findById(p.id_solicitud).lean(); if (String(s.id_cliente) !== String(req.usuario.id_cliente)) return res.status(403).json({ msg: "No autorizado" }); }
  const buf = await leerArchivo(p.archivo_recibo); if (!buf) return res.status(404).json({ msg: "Recibo no disponible" });
  const cup = await Cupon.findById(p.id_cupon).lean();
  const c = cup && await Cotizacion.findById(cup.id_cotizacion).select("numero_cotizacion version").lean();
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${c ? `RECIBO ${c.numero_cotizacion}V${c.version}` : p.numero_recibo}.pdf"`, "Cache-Control": "no-store" }); res.send(buf);
};
export const listarEspera = async (req, res) => {
  const l = await PagoAlternativo.find({ activo: true }).sort({ fecha_ingreso_espera: 1 }).lean();
  const cups = await Cupon.find({ _id: { $in: l.map((x) => x.id_cupon) } }).lean();
  const cots = await Cotizacion.find({ _id: { $in: cups.map((c) => c.id_cotizacion) } }).select("numero_cotizacion version").lean();
  res.json(l.map((x) => { const c = cups.find((y) => String(y._id) === String(x.id_cupon)); const cot = cots.find((y) => String(y._id) === String(c?.id_cotizacion)); return { ...x, etiqueta: cot ? `${cot.numero_cotizacion}V${cot.version}` : "" }; }));
};
export const cuponIndividual = async (req, res) => { const r = await registrarCuponIndividual(req.params.id, { ...req.body, file: req.file }, req); res.status(r.status).json(r.msg ? { msg: r.msg } : { msg: "Cupón individual registrado" }); };

export const consignacion = async (req, res) => { const r = await registrarConsignacion(req.params.id, { ...req.body, file: req.file }, req); res.status(r.status).json({ msg: r.msg || "Consignación registrada" }); };

async function filasPagos(filtro) {
  const pagos = await Pago.find(filtro).sort({ fecha_pago: -1, _id: -1 }).limit(500).populate("confirmado_por", "nombre").lean();
  const cups = await Cupon.find({ _id: { $in: pagos.map((p) => p.id_cupon) } }).lean();
  const [cots, sols] = await Promise.all([
    Cotizacion.find({ _id: { $in: cups.map((c) => c.id_cotizacion) } }).select("numero_cotizacion version valor_total estado").lean(),
    Solicitud.find({ _id: { $in: pagos.map((p) => p.id_solicitud) } }).populate("id_cliente", "nombre").lean()]);
  return pagos.map((p) => { const c = cups.find((x) => String(x._id) === String(p.id_cupon)); const cot = c && cots.find((x) => String(x._id) === String(c.id_cotizacion)); const s = sols.find((x) => String(x._id) === String(p.id_solicitud));
    return { _id: p._id, etiqueta: cot ? `${cot.numero_cotizacion}V${cot.version}` : "", id_cotizacion: cot?._id, cliente: s?.id_cliente?.nombre, fecha_pago: p.fecha_pago, monto: p.monto ?? cot?.valor_total,
      estado: p.estado_pago === "pagado" ? "pagado" : cot?.estado === "bloqueada" || c?.estado === "vencido" ? "vencido" : "pendiente",
      tiene_recibo: !!p.archivo_recibo, medio: p.medio, tiene_soporte: !!p.soporte_pago, consignacion_numero: p.consignacion_numero, confirmado_por: p.confirmado_por?.nombre };
  });
}
export const registroPagos = async (req, res) => res.json(await filasPagos({}));
export const misPagos = async (req, res) => {
  const sols = await Solicitud.find({ id_cliente: req.usuario.id_cliente }).select("_id").lean();
  const filas = await filasPagos({ id_solicitud: { $in: sols.map((s) => s._id) } });
  res.json(filas.map(({ _id, etiqueta, fecha_pago, monto, estado, tiene_recibo, id_cotizacion }) => ({ _id, etiqueta, fecha_pago, monto, estado, tiene_recibo, id_cotizacion })));
};
export const soportePago = async (req, res) => {
  const p = await Pago.findById(req.params.id).lean();
  const id = p && (req.query.tipo === "consignacion" ? p.consignacion_soporte : p.soporte_pago);
  const buf = id && await leerArchivo(id); if (!buf) return res.status(404).json({ msg: "Comprobante no disponible" });
  res.set({ "Content-Type": buf.slice(0, 4).toString() === "%PDF" ? "application/pdf" : buf[0] === 0x89 ? "image/png" : "image/jpeg", "Content-Disposition": "inline", "Cache-Control": "no-store" }); res.send(buf);
};
