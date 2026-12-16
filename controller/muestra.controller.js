import path from "path";
import { fileURLToPath } from "url";
import ExcelJS from "exceljs";
import { Muestra, Solicitud, Cliente, Cotizacion } from "../models/negocio.js";
import { Contador, Usuario } from "../models/seguridad.js";
import { auditar } from "../helpers/auditoria.js";
import { esc, hoyBogota, ipDe, sha256 } from "../helpers/utils.js";
import { guardarArchivo, leerArchivo } from "../services/archivos.js";
import { enviarCorreo, urlSistema } from "../services/correo.js";
import { adjuntoCliente } from "../services/pdfClave.js";
import { labCorreo } from "../services/cuentas.js";
import { esLab, esPrincipal } from "../services/laboratorio.js";
import { construirHoja002, imagenes002, pdf002, rotuloPdf, fechaHora } from "../services/recepcion.js";
import { PREESTABLECIDAS } from "../public/js/formato002.js";

const texto = (v, n = 300) => String(v ?? "").trim().slice(0, n);
const nombre = (m, firmada) => `Recepcion ${m.codigo}${firmada ? " firmada" : ""}.pdf`;
const abierta = (m) => m.revisiones.find((r) => r.estado === "abierta");
const boton = (m) => ({ texto: "Abrir en el sistema", url: urlSistema(`#/muestra/${m._id}`) });

async function cargar(req, res, estados) {
  const m = await Muestra.findById(req.params.id);
  const propia = m && (esLab(req.usuario) || (req.usuario.esCliente && String(m.id_cliente) === String(req.usuario.id_cliente) && m.estado !== "borrador"));
  if (!propia) { res.status(404).json({ msg: "Muestra no encontrada" }); return null; }
  if (estados && !estados.includes(m.estado)) { res.status(409).json({ msg: "La muestra no permite esta acción en su estado actual" }); return null; }
  return m;
}
const correoCliente = async (m, datos) => {
  const c = await Cliente.findById(m.id_cliente).lean();
  return enviarCorreo({ para: c.correo, id_cliente: c._id, tabla_referencia: "Muestras", id_referencia: m._id, ...(await datos(c)) });
};
const correoLab = (m, datos) => enviarCorreo({ para: labCorreo(), incluirContacto: false, tabla_referencia: "Muestras", id_referencia: m._id, boton: boton(m), ...datos });

/** Solicitudes habilitadas para recibir muestra (pagadas, o SENA con cotizacion firmada). */
export const pendientes = async (req, res) => {
  const sols = await Solicitud.find({ estado_flujo: "listo para muestra" }).populate("id_cliente", "nombre cedula_nit").sort({ fecha_creacion: -1 }).lean();
  const ids = sols.map((s) => s._id);
  const [cots, muestras] = await Promise.all([Cotizacion.find({ id_solicitud: { $in: ids }, estado: "firmada" }).sort({ _id: -1 }).lean(), Muestra.find({ id_solicitud: { $in: ids } }).lean()]);
  res.json(sols.map((s) => {
    const cot = cots.find((c) => String(c.id_solicitud) === String(s._id)); if (!cot) return null;
    const items = (cot.hoja?.items || []).map((it, i) => ({ n: i + 1, titulo: it.titulo, ensayos: it.filas.filter((f) => f.ensayo?.trim()).map((f) => ({ nombre: f.ensayo, metodo: f.metodo, tecnica: f.tecnica })) }));
    return { id_solicitud: s._id, cliente: s.id_cliente?.nombre, cedula_nit: s.id_cliente?.cedula_nit, descripcion: s.descripcion_muestra, cotizacion: `${cot.numero_cotizacion}V${cot.version}`, items,
      muestras: muestras.filter((m) => String(m.id_solicitud) === String(s._id)).map((m) => ({ _id: m._id, codigo: m.codigo, estado: m.estado, item: m.item })) };
  }).filter(Boolean));
};

/** RF-09 / RF-09.1: el laboratorista evalua la muestra y decide. RF-10: codigo solo a las aceptadas. */
export const recibir = async (req, res) => {
  const b = req.body;
  const sol = await Solicitud.findById(b.id_solicitud);
  const cot = sol && await Cotizacion.findOne({ id_solicitud: sol._id, estado: "firmada" }).sort({ _id: -1 });
  if (!sol || sol.estado_flujo !== "listo para muestra" || !cot) return res.status(409).json({ msg: "Esta solicitud no está habilitada para recibir muestra" });
  const observaciones = [...new Set((Array.isArray(b.observaciones) ? b.observaciones : []).map(Number))].filter((n) => n >= 1 && n <= 7);
  const datos = { id_solicitud: sol._id, id_cotizacion: cot._id, id_cliente: sol.id_cliente, item: Number(b.item) || 1, tipo: texto(b.tipo), matriz: texto(b.matriz),
    cantidad: Number(b.cantidad), unidad: b.unidad === "ml" ? "ml" : "g", descripcion: texto(b.descripcion, 1000), observaciones, motivo: texto(b.motivo, 500), recibida_por: req.usuario._id };
  if (!datos.tipo || !datos.matriz || !(datos.cantidad > 0)) return res.status(400).json({ msg: "Escriba tipo, matriz y cantidad de la muestra" });
  datos.id_muestra_origen = (await Muestra.findOne({ id_solicitud: sol._id, item: datos.item, estado: "rechazada" }).sort({ _id: -1 }))?._id || null;

  if (b.aceptar !== true) {
    if (!observaciones.length && !datos.motivo) return res.status(400).json({ msg: "Indique el motivo del rechazo" });
    const m = await Muestra.create({ ...datos, estado: "rechazada" });
    const motivos = [...observaciones.map((n) => `${n}. ${PREESTABLECIDAS[n - 1]}`), datos.motivo].filter(Boolean);
    await correoCliente(m, () => ({ asunto: "LABFICAT: muestra rechazada", titulo: "Constancia de rechazo de muestra", tipo: "muestra_rechazada", boton: boton(m),
      parrafos: [`La muestra entregada el ${fechaHora(m.fecha_recepcion)} (${esc(m.tipo)}, ${esc(m.matriz)}) no fue aceptada:`, ...motivos.map(esc), "Puede traer una nueva muestra para la misma solicitud, sin nueva cotización."] }));
    await auditar(req, { tipo_accion: "rechazar_muestra", requerimiento: "RF-09", tabla_afectada: "Muestras", id_registro: String(m._id), id_muestra: m._id, id_solicitud: sol._id });
    return res.status(201).json({ _id: m._id, msg: "Rechazo registrado; se envió la constancia al cliente" });
  }

  const parametros = (Array.isArray(b.parametros) ? b.parametros : []).map((p) => ({ nombre: texto(p.nombre), metodo: texto(p.metodo), tecnica: texto(p.tecnica) })).filter((p) => p.nombre).slice(0, 40);
  if (!parametros.length) return res.status(400).json({ msg: "Seleccione al menos un ensayo" });
  const anio = hoyBogota().slice(0, 4);
  const n = await Contador.findOneAndUpdate({ _id: `muestra-${anio}` }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  const m = new Muestra({ ...datos, parametros, codigo: `${String(n.seq).padStart(4, "0")}-${anio}` });
  m.hoja = await construirHoja002(m, { municipio: texto(b.municipio), direccion_toma: texto(b.direccion_toma), lugar_toma: texto(b.lugar_toma), recolectada_por: texto(b.recolectada_por), procedimiento: texto(b.procedimiento), fecha_recoleccion: texto(b.fecha_recoleccion).replace("T", " ") }, req.usuario);
  await m.save();
  await auditar(req, { tipo_accion: "recibir_muestra", requerimiento: "RF-10", tabla_afectada: "Muestras", id_registro: String(m._id), id_muestra: m._id, id_solicitud: sol._id, valor_nuevo: { codigo: m.codigo } });
  res.status(201).json({ _id: m._id, msg: `Muestra aceptada con código ${m.codigo}` });
};

export const listar = async (req, res) => {
  if (!req.usuario.esCliente && !esLab(req.usuario)) return res.status(403).json({ msg: "No autorizado" });
  const f = req.usuario.esCliente ? { id_cliente: req.usuario.id_cliente, estado: { $ne: "borrador" } } : {};
  const l = await Muestra.find(f).sort({ _id: -1 }).limit(300).populate("id_cliente", "nombre").lean();
  res.json(l.map((m) => ({ _id: m._id, codigo: m.codigo, tipo: m.tipo, matriz: m.matriz, estado: m.estado, cliente: m.id_cliente?.nombre, fecha: m.fecha_recepcion, revision: !!abierta(m) })));
};
export const obtener = async (req, res) => {
  const m = await cargar(req, res); if (!m) return;
  const o = m.toObject(); delete o.dispositivo_ip; delete o.listado; delete o.hoja_enviada;
  if (req.usuario.esCliente) {   // los resultados solo salen en el informe (etapa 7)
    if (m.estado === "por_firmar") o.hoja = m.hoja_enviada;
    for (const k of ["bitacora", "devoluciones", "validada", "orden_obs", "informe", "reclamos_informe"]) delete o[k];
    o.parametros = o.parametros.map(({ nombre, metodo, tecnica }) => ({ nombre, metodo, tecnica }));
  }
  res.json({ ...o, imagenes: await imagenes002(m, m.firma ? await leerArchivo(m.firma) : null, esPrincipal(req.usuario) || !!m.pdf_enviado) });
};

/** Edita la hoja F-002: conserva la forma y solo cambia textos. */
export const guardar = async (req, res) => {
  const m = await cargar(req, res, ["borrador", "por_firmar"]); if (!m) return;
  if (m.estado === "por_firmar" && !abierta(m)) return res.status(409).json({ msg: "Ya fue enviada a firma; solo se modifica si el cliente pide revisión" });
  m.hoja = m.hoja.map((f, i) => f.map((x, j) => (typeof req.body.hoja?.[i]?.[j]?.v === "string" && !x.img ? { ...x, v: req.body.hoja[i][j].v.slice(0, 3000) } : x)));
  m.markModified("hoja"); await m.save();
  await auditar(req, { tipo_accion: "editar_recepcion", requerimiento: "RF-09", tabla_afectada: "Muestras", id_registro: String(m._id), id_muestra: m._id });
  res.json({ msg: "Guardado" });
};

export const enviar = async (req, res) => {
  const m = await cargar(req, res, ["borrador", "por_firmar"]); if (!m) return;
  const rev = abierta(m);
  if (!esPrincipal(req.usuario)) return res.status(403).json({ msg: "Solo el laboratorista principal envía el acta, porque lleva su firma" });
  if (m.estado === "por_firmar" && !rev) return res.status(409).json({ msg: "Ya fue enviada a firma" });
  const pdf = await pdf002(m);
  m.pdf_enviado = await guardarArchivo(pdf, nombre(m), "application/pdf", { tipo: "recepcion", id_muestra: String(m._id), sha256: sha256(pdf) });
  if (rev) rev.estado = "actualizada";
  m.estado = "por_firmar"; m.hoja_enviada = m.hoja; await m.save();
  const n = await correoCliente(m, async (c) => { const p = await adjuntoCliente(nombre(m), pdf, c.cedula_nit);
    return { asunto: `LABFICAT: recepción de la muestra ${m.codigo}${rev ? " actualizada" : ""}`, titulo: "Revise y firme la recepción de su muestra", tipo: "recepcion_muestra", boton: boton(m), adjuntos: p.adjuntos,
      parrafos: [`Registramos su muestra con el código <b>${m.codigo}</b>. Ingrese al sistema para firmar el acta o solicitar una revisión.`, p.nota] }; });
  res.json({ msg: n.estado_envio === "fallido" ? "Guardado, pero el correo al cliente falló" : "Enviada al cliente para firma" });
};

export const revision = async (req, res) => {
  const m = await cargar(req, res, ["por_firmar"]); if (!m) return;
  if (!req.usuario.esCliente) return res.status(403).json({ msg: "Solo el cliente puede solicitar una revisión" });
  const t = texto(req.body.texto, 1000);
  if (t.length < 5) return res.status(400).json({ msg: "Explique qué quiere que se revise" });
  if (abierta(m)) return res.status(409).json({ msg: "Ya tiene una solicitud de revisión pendiente" });
  m.revisiones.push({ texto: t }); await m.save();
  await correoCliente(m, () => ({ asunto: `LABFICAT: solicitud de revisión recibida (${m.codigo})`, titulo: "Solicitud de revisión enviada con éxito", tipo: "revision_muestra", parrafos: [`El laboratorio revisará el acta de la muestra ${m.codigo}.`], boton: boton(m) }));
  await correoLab(m, { asunto: `LABFICAT: revisión del acta ${m.codigo}`, titulo: "Nueva solicitud de revisión", tipo: "revision_muestra_lab", parrafos: [`Piden revisar el acta de la muestra ${m.codigo}:`, esc(t)] });
  res.json({ msg: "Solicitud de revisión enviada con éxito" });
};

export const responder = async (req, res) => {
  const m = await cargar(req, res, ["por_firmar"]); if (!m) return;
  const rev = abierta(m), t = texto(req.body.respuesta, 1000);
  if (!rev || t.length < 5) return res.status(400).json({ msg: "Escriba la explicación de una solicitud pendiente" });
  rev.respuesta = t; rev.estado = "respondida"; m.hoja = m.hoja_enviada; m.markModified("hoja"); await m.save();   // vale la version enviada
  await correoCliente(m, () => ({ asunto: `LABFICAT: respuesta sobre el acta ${m.codigo}`, titulo: "Respuesta del laboratorio", tipo: "respuesta_revision_muestra", parrafos: [esc(t), "El acta no cambió. Puede firmarla o solicitar otra revisión."], boton: boton(m) }));
  res.json({ msg: "Respuesta enviada al cliente" });
};

export const firmar = async (req, res) => {
  const m = await cargar(req, res, ["por_firmar"]); if (!m) return;
  if (!req.usuario.esCliente) return res.status(403).json({ msg: "Solo el cliente puede firmar" });
  if (abierta(m)) return res.status(409).json({ msg: "Hay una solicitud de revisión abierta" });
  if (req.body.acepta !== true) return res.status(400).json({ msg: "Debe aceptar las condiciones del servicio" });
  const x = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body.firma_png || ""));
  const png = x && Buffer.from(x[1], "base64");
  if (!png || png.length > 400000 || png.slice(0, 4).toString("hex") !== "89504e47") return res.status(400).json({ msg: "La firma no es válida" });
  const pdf = await pdf002(m, png);
  m.firma = await guardarArchivo(png, `firma_${m.codigo}.png`, "image/png", { id_muestra: String(m._id) });
  m.pdf_firmado = await guardarArchivo(pdf, nombre(m, true), "application/pdf", { tipo: "recepcion_firmada", id_muestra: String(m._id), sha256: sha256(pdf) });
  m.set({ estado: "en_cola", fecha_firma: new Date(), dispositivo_ip: ipDe(req) }); await m.save();
  await correoLab(m, { asunto: `LABFICAT: acta de la muestra ${m.codigo} firmada`, titulo: "Acta firmada: muestra en cola", tipo: "recepcion_firmada_lab", parrafos: [`La muestra ${m.codigo} quedó en la cola de análisis.`], adjuntos: [{ nombre: nombre(m, true), buffer: pdf }] });
  await correoCliente(m, async (c) => { const p = await adjuntoCliente(nombre(m, true), pdf, c.cedula_nit);
    return { asunto: `LABFICAT: acta de recepción ${m.codigo} firmada`, titulo: "Acta de recepción firmada", tipo: "recepcion_firmada", parrafos: [`Su muestra ${m.codigo} quedó en turno de análisis.`, p.nota], adjuntos: p.adjuntos, boton: boton(m) }; });
  await auditar(req, { tipo_accion: "firmar_recepcion", requerimiento: "RF-11", tabla_afectada: "Muestras", id_registro: String(m._id), id_muestra: m._id });
  res.json({ msg: "Acta firmada. Su muestra quedó en turno" });
};

export const verPdf = async (req, res) => {
  const m = await cargar(req, res); if (!m || !m.hoja) return m && res.status(404).json({ msg: "Sin acta" });
  // el cliente solo ve lo que se le envio; el laboratorio ve su borrador actual
  const guardado = m.pdf_firmado || (req.usuario.esCliente ? m.pdf_enviado : null);
  const buf = guardado ? await leerArchivo(guardado) : await pdf002(m, null, esPrincipal(req.usuario) || !!m.pdf_enviado);
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${nombre(m, !!m.pdf_firmado)}"`, "Cache-Control": "no-store" }).send(buf);
};
export const rotulo = async (req, res) => {
  const m = await cargar(req, res); if (!m) return;
  if (!m.codigo) return res.status(404).json({ msg: "La muestra no tiene código" });
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="Rotulo ${m.codigo}.pdf"` }).send(await rotuloPdf(m));
};

/* ---------- Listado maestro F-001 ---------- */
const PLANTILLA = path.join(path.dirname(fileURLToPath(import.meta.url)), "../assets/formatos/F-001.xlsx");
export const COLUMNAS = ["Fecha de ingreso", "Código", "Solicitante", "NIT / C.C.", "Dirección", "Ciudad", "Departamento", "Contacto", "Teléfono", "Correo", "Municipio de recolección", "Dirección de toma", "Lugar de toma", "Recolectada por",
  "Procedimiento", "Tipo", "Matriz", "Fecha de recolección", "Cotización", "Ítem", "Recepción", "Emisión del informe", "Entrega de resultados", "Seguimiento", "Estado", "Diligenciado por", "Supervisado por", "Observaciones"];

async function filasListado() {
  const l = await Muestra.find({ codigo: { $ne: null } }).sort({ fecha_recepcion: 1 }).lean();
  const usuarios = await Usuario.find({ _id: { $in: l.map((m) => m.recibida_por) } }).select("nombre").lean();
  return l.map((m) => {
    const h = m.hoja, v = (i, j) => h?.[i]?.[j]?.v ?? "";   // se toma del acta F-002, ya corregida si hizo falta
    const ingreso = hoyBogota(m.fecha_recepcion);
    const auto = [ingreso, m.codigo, v(5, 1), v(6, 1), v(7, 1), v(8, 1), v(5, 3), v(6, 3), v(7, 3), v(8, 3), ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((j) => v(11, j)), v(20, 3), m.informe?.fecha_emision ? hoyBogota(m.informe.fecha_emision) : "", m.fecha_entrega ? hoyBogota(m.fecha_entrega) : "", "", m.estado !== "validada" ? "En proceso" : m.fecha_entrega ? "Entregada" : "Analizada",
      usuarios.find((u) => String(u._id) === String(m.recibida_por))?.nombre || "", m.validada?.nombre || "", m.estado === "rechazada" ? `Rechazada: ${m.motivo || ""}` : v(11, 11)];
    const celdas = auto.map((x, i) => String(m.listado?.[i] ?? x));
    if (!m.listado?.[23] && celdas[22]) celdas[23] = hoyBogota();
    return { _id: m._id, auto: auto.map(String), celdas };
  });
}
export const listado = async (req, res) => res.json({ columnas: COLUMNAS, filas: (await filasListado()).map(({ _id, celdas }) => ({ _id, celdas })) });
export const corregirListado = async (req, res) => {
  const fila = (await filasListado()).find((f) => String(f._id) === req.params.id);
  if (!fila) return res.status(404).json({ msg: "Fila no encontrada" });
  const cambios = {};
  fila.auto.forEach((a, i) => { const v = req.body.celdas?.[i]; if (typeof v === "string" && v !== a && i !== 1) cambios[i] = v.slice(0, 500); });
  await Muestra.updateOne({ _id: fila._id }, { listado: cambios });
  await auditar(req, { tipo_accion: "editar_listado_maestro", requerimiento: "RF-10", tabla_afectada: "Muestras", id_registro: req.params.id, valor_nuevo: cambios });
  res.json({ msg: "Guardado" });
};
export const listadoExcel = async (req, res) => {
  const libro = new ExcelJS.Workbook(); await libro.xlsx.readFile(PLANTILLA);
  const hoja = libro.worksheets[0];
  (await filasListado()).forEach((f, i) => { const fila = hoja.getRow(8 + i); f.celdas.forEach((v, j) => (fila.getCell(j + 1).value = v)); });
  res.set({ "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="CAT-ST-MI-F-001 Listado maestro de muestras.xlsx"' });
  res.send(Buffer.from(await libro.xlsx.writeBuffer()));
};
