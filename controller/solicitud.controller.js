import { VINCULOS } from "../services/sena.js";
import { enviarCorreo, urlSistema } from "../services/correo.js";
import { Cliente, Solicitud, Cotizacion, Tipologia } from "../models/negocio.js";
import { Usuario } from "../models/seguridad.js";
import { auditar } from "../helpers/auditoria.js";
import { crearCuentaCliente, datosCliente, buscarPorCedula, errorClave, labCorreo } from "../services/cuentas.js";
import { generarPdfSolicitud } from "../services/cotizacionPdf.js";
import { esc } from "../helpers/utils.js";

async function avisarSolicitud(sol, cliente) {
  const ref = { tabla_referencia: "Solicitudes", id_referencia: sol._id };
  await enviarCorreo({ para: cliente.correo, asunto: "LABFICAT: solicitud enviada con éxito", titulo: "Solicitud enviada con éxito",
    parrafos: ["Recibimos su solicitud. El laboratorio le enviará la cotización para su revisión y firma."],
    boton: { texto: "Ver mi estado", url: urlSistema("#/estado") }, tipo: "solicitud_cliente", id_cliente: cliente._id, ...ref });
  let adjuntos = [];
  try { adjuntos = [{ nombre: "Solicitud_0039.pdf", buffer: await generarPdfSolicitud(sol._id) }]; }
  catch (e) { console.error("[solicitud] no se pudo generar el PDF:", e.message); }
  await enviarCorreo({ para: labCorreo(), asunto: "LABFICAT: nueva solicitud", titulo: "Nueva solicitud",
    parrafos: [`El cliente <b>${esc(cliente.nombre)}</b> envió una solicitud. ${adjuntos.length ? "Se adjunta en el formato 0039." : "Ábrala en la plataforma para ver el formato 0039."}`],
    boton: { texto: "Abrir el sistema", url: urlSistema("#/solicitudes") }, tipo: "solicitud_laboratorio", adjuntos, incluirContacto: false, ...ref });
}

async function guardarSolicitud(req, cliente) {
  const muestra = String(req.body.descripcion_muestra || "").trim(), necesidad = String(req.body.descripcion_necesidad || "").trim();
  const sol = await Solicitud.create({ id_cliente: cliente._id, descripcion_muestra: muestra, descripcion_necesidad: necesidad, estado_flujo: "en tramite" });
  cliente.fecha_ultima_interaccion = new Date(); await cliente.save();
  await auditar(req, { tipo_accion: "crear_solicitud", requerimiento: "RF-01", tabla_afectada: "Solicitudes", id_registro: String(sol._id), id_solicitud: sol._id, id_cliente: cliente._id, valor_nuevo: { estado_flujo: "en tramite" } });
  avisarSolicitud(sol, cliente).catch((e) => console.error("[solicitud] correo:", e.message));   // no demora la respuesta
  return sol;
}

/** El propio cliente envia su solicitud desde su panel. */
export const crearPropia = async (req, res) => {
  if (!req.usuario.esCliente) return res.status(403).json({ msg: "Solo para clientes" });
  const cliente = await Cliente.findById(req.usuario.id_cliente);
  if (!cliente) return res.status(404).json({ msg: "Cliente no encontrado" });
  res.status(201).json({ solicitud: await guardarSolicitud(req, cliente) });
};

/** El laboratorista registra la solicitud de quien llega en persona. Si no tiene cuenta, la persona escribe su contraseña. */
export const crear = async (req, res) => {
  const b = req.body, datos = datosCliente(b);
  let cliente = await buscarPorCedula(datos.cedula_nit), clienteNuevo = false;
  const conCuenta = cliente && await Usuario.exists({ id_cliente: cliente._id });
  if (!conCuenta) {
    const error = errorClave(b.contrasena, b.confirmacion);
    if (error) return res.status(400).json({ msg: error });
    if (await Usuario.exists({ correo: cliente ? cliente.correo : datos.correo })) return res.status(409).json({ msg: "Ya existe una cuenta con ese correo" });
  }
  if (!cliente) {
    if (b.autoriza_tratamiento_datos !== true) return res.status(400).json({ msg: "Debe confirmar la autorización de tratamiento de datos (Ley 1581 de 2012)" });
    if (b.id_tipologia && !(await Tipologia.exists({ _id: b.id_tipologia, activo: true }))) return res.status(400).json({ msg: "Tipología no válida" });
    cliente = await Cliente.create({ ...datos, nombre_contacto: datos.nombre_contacto || datos.nombre, id_tipologia: b.id_tipologia || null,
      tipo_usuario: b.tipo_usuario === "interno" ? "interno" : "externo",
      ...(b.tipo_usuario === "interno" && VINCULOS.includes(b.sena_vinculo) ? { sena_vinculo: b.sena_vinculo, sena_estado: "confirmado" } : {}), autoriza_tratamiento_datos: true });
    clienteNuevo = true;
    await auditar(req, { tipo_accion: "crear_cliente", requerimiento: "RF-01", tabla_afectada: "Clientes", id_registro: String(cliente._id), id_cliente: cliente._id, valor_nuevo: { cedula_nit: cliente.cedula_nit, nombre: cliente.nombre } });
  }
  if (!conCuenta) {
    const u = await crearCuentaCliente(cliente, b.contrasena);
    await auditar(req, { tipo_accion: "crear_cuenta_cliente", requerimiento: "RF-28", tabla_afectada: "Usuarios_sistema", id_registro: String(u._id), id_cliente: cliente._id });
  }
  res.status(201).json({ solicitud: await guardarSolicitud(req, cliente), cliente, cliente_nuevo: clienteNuevo });
};

/** Formato 0039 de la solicitud (sin numero, ensayos ni precios). */
export const formato = async (req, res) => {
  const s = await Solicitud.findById(req.params.id).lean();
  if (!s) return res.status(404).json({ msg: "Solicitud no encontrada" });
  const propio = req.usuario.esCliente ? String(s.id_cliente) === String(req.usuario.id_cliente) : req.usuario.permisos.has("cotizaciones.ver");
  if (!propio) return res.status(403).json({ msg: "No autorizado" });
  res.type("application/pdf").send(await generarPdfSolicitud(s._id));
};

export const listar = async (req, res) => {
  const f = req.usuario.esCliente ? { id_cliente: req.usuario.id_cliente } : {};
  if (req.query.estado_flujo) f.estado_flujo = req.query.estado_flujo;
  const sols = await Solicitud.find(f).populate("id_cliente", "nombre cedula_nit correo").sort({ fecha_creacion: -1 }).limit(300).lean();
  const cots = await Cotizacion.find({ id_solicitud: { $in: sols.map((s) => s._id) } }).select("id_solicitud numero_cotizacion version estado valor_total").sort({ version: 1 }).lean();
  res.json(sols.map((s) => ({ ...s, cotizaciones: cots.filter((c) => String(c.id_solicitud) === String(s._id)).filter((c) => !req.usuario.esCliente || c.estado !== "borrador") })));
};

export const obtener = async (req, res) => {
  const s = await Solicitud.findById(req.params.id).populate("id_cliente").lean();
  if (!s) return res.status(404).json({ msg: "Solicitud no encontrada" });
  if (req.usuario.esCliente && String(s.id_cliente._id) !== String(req.usuario.id_cliente)) return res.status(403).json({ msg: "No autorizado" });
  const cotizaciones = await Cotizacion.find({ id_solicitud: s._id }).sort({ version: 1 }).lean();
  res.json({ ...s, cotizaciones: req.usuario.esCliente ? cotizaciones.filter((c) => c.estado !== "borrador") : cotizaciones });
};
