/** Etapa 6: orden de servicios (F-003), avance por etapas (RF-15) y validacion de resultados (RF-16). */
import path from "path";
import { fileURLToPath } from "url";
import ExcelJS from "exceljs";
import { Muestra, Cliente } from "../models/negocio.js";
import { Usuario, Rol } from "../models/seguridad.js";
import { auditar } from "../helpers/auditoria.js";
import { esc, hoyBogota } from "../helpers/utils.js";
import { enviarCorreo, urlSistema } from "../services/correo.js";
import { esLab, ROL_LAB } from "../services/laboratorio.js";
import { ENSAYOS, ESTADOS_ENSAYO, columnaDe } from "../services/orden.js";

export const EN_ANALISIS = ["en_cola", "en_analisis", "por_validar", "validada"];
const ABIERTA = ["en_cola", "en_analisis"];
export const MAX_DEVOLUCIONES = 5;
const texto = (v, n = 500) => String(v ?? "").trim().slice(0, n);
const firmaDe = (u) => ({ usuario: u._id, nombre: u.nombre, rol: u.rol_nombre === "Analista" ? "Analista" : "Laboratorista", fecha: new Date() });   // RF-35
const anotar = (m, u, etapa, observaciones = "", fechaEtapa = hoyBogota()) => m.bitacora.push({ ...firmaDe(u), etapa, observaciones, fecha_etapa: fechaEtapa });
const puedeVer = (req) => esLab(req.usuario) || req.usuario.rol_nombre === "Analista";

/** El estado general sale del de sus ensayos. */
function recalcular(m) {
  const p = m.parametros;
  if (p.every((x) => x.estado === "Analizada")) m.estado = "por_validar";
  else m.estado = p.some((x) => x.responsable || x.estado !== "-") ? "en_analisis" : "en_cola";
}

async function equipo() {
  const roles = await Rol.find({ nombre: { $in: [...ROL_LAB, "Analista"] } }).lean();
  return Usuario.find({ id_rol: { $in: roles.map((r) => r._id) }, activo: true }).select("nombre").sort({ nombre: 1 }).lean();
}

/** RF-11 / RF-13: cola por orden de llegada. Solo codigo y ensayos (el analista no ve al cliente). */
export const cola = async (req, res) => {
  if (!puedeVer(req)) return res.status(403).json({ msg: "No autorizado" });
  const l = await Muestra.find({ estado: { $in: ["en_cola", "en_analisis", "por_validar"] } }).sort({ fecha_recepcion: 1 }).select("codigo tipo matriz parametros fecha_recepcion estado").lean();
  res.json(l.map((m) => ({ _id: m._id, codigo: m.codigo, tipo: m.tipo, matriz: m.matriz, fecha: m.fecha_recepcion, estado: m.estado,
    hechos: m.parametros.filter((p) => p.estado === "Analizada").length, total: m.parametros.length,
    mios: m.parametros.filter((p) => String(p.responsable) === String(req.usuario._id) && p.estado !== "Analizada").length })));
};

export const obtener = async (req, res) => {
  if (!puedeVer(req)) return res.status(403).json({ msg: "No autorizado" });
  const m = await Muestra.findOne({ _id: req.params.id, codigo: { $ne: null }, estado: { $in: [...EN_ANALISIS, "rechazada"] } }).lean();
  if (!m) return res.status(404).json({ msg: "Muestra no encontrada" });
  const lab = esLab(req.usuario), gente = await equipo();
  res.json({ _id: m._id, codigo: m.codigo, tipo: m.tipo, matriz: m.matriz, estado: m.estado, version: m.version_analisis || 1, equipo: lab ? gente : [], maximo: MAX_DEVOLUCIONES,
    ensayos: m.parametros.map((p) => ({ ...p, estado: p.estado || "-", responsable_nombre: gente.find((u) => String(u._id) === String(p.responsable))?.nombre || "", editable: ABIERTA.includes(m.estado) && (lab || String(p.responsable) === String(req.usuario._id)) })),
    bitacora: m.bitacora || [], devoluciones: m.devoluciones || [] });
};

/** Asignacion (laboratorio), estado y resultado (responsable o laboratorio). */
export const guardar = async (req, res) => {
  if (!puedeVer(req)) return res.status(403).json({ msg: "No autorizado" });
  const m = await Muestra.findById(req.params.id);
  if (!m || !ABIERTA.includes(m.estado)) return res.status(409).json({ msg: "La muestra no está en análisis" });
  const lab = esLab(req.usuario), ids = new Set((await equipo()).map((u) => String(u._id))), cambios = [];
  if (!lab && !m.parametros.some((p) => String(p.responsable) === String(req.usuario._id))) return res.status(403).json({ msg: "No tiene ensayos asignados en esta muestra" });
  for (const [i, c] of Object.entries(req.body.ensayos || {})) {
    const p = m.parametros[i];
    if (!p) continue;
    if (!lab && String(p.responsable) !== String(req.usuario._id)) return res.status(403).json({ msg: "Solo puede actualizar los ensayos asignados a usted" });
    if (lab && c.responsable !== undefined) p.responsable = ids.has(String(c.responsable)) ? c.responsable : null;
    if (c.resultado !== undefined) p.resultado = texto(c.resultado, 200);
    if (c.unidad !== undefined) p.unidad_resultado = texto(c.unidad, 40);
    if (ESTADOS_ENSAYO.includes(c.estado)) p.estado = c.estado;
    if (p.estado === "Analizada" && !p.resultado) return res.status(400).json({ msg: `Escriba el resultado de ${p.nombre} antes de marcarlo como analizado` });
    cambios.push({ ensayo: p.nombre, estado: p.estado, resultado: p.resultado, responsable: p.responsable });
  }
  const etapa = texto(req.body.etapa, 100), obs = texto(req.body.observaciones, 1000);
  if (etapa) anotar(m, req.usuario, etapa, obs, texto(req.body.fecha, 10) || hoyBogota());
  if (!cambios.length && !etapa) return res.status(400).json({ msg: "No hay cambios" });
  recalcular(m); await m.save();
  await auditar(req, { tipo_accion: "avance_muestra", requerimiento: "RF-15", tabla_afectada: "Muestras", id_registro: String(m._id), id_muestra: m._id, valor_nuevo: { cambios, etapa } });
  res.json({ msg: m.estado === "por_validar" ? "Guardado. La muestra pasó a validación" : "Guardado" });
};

async function rechazarConConstancia(req, m, motivo) {
  m.estado = "rechazada"; m.motivo = motivo;
  anotar(m, req.usuario, "Muestra rechazada", motivo); await m.save();
  const c = await Cliente.findById(m.id_cliente).lean();
  await enviarCorreo({ para: c.correo, id_cliente: c._id, tabla_referencia: "Muestras", id_referencia: m._id, tipo: "muestra_rechazada", asunto: `LABFICAT: muestra ${m.codigo} rechazada`, titulo: "Constancia de rechazo de muestra",
    parrafos: [`La muestra ${m.codigo} (${esc(m.tipo)}, ${esc(m.matriz)}) fue rechazada durante el análisis:`, esc(motivo), "Puede traer una nueva muestra para la misma solicitud, sin nueva cotización."],
    boton: { texto: "Ver mis muestras", url: urlSistema("#/muestras") } });
  await auditar(req, { tipo_accion: "rechazar_muestra", requerimiento: "RF-16", tabla_afectada: "Muestras", id_registro: String(m._id), id_muestra: m._id, detalle: motivo });
}

/** RF-16: validar, devolver (nueva version, hasta 5) o rechazar anticipadamente. */
export const validar = async (req, res) => {
  const m = await Muestra.findById(req.params.id);
  const accion = req.body.accion, motivo = texto(req.body.motivo, 1000);
  if (!m || !(accion === "rechazar" ? EN_ANALISIS.slice(0, 3) : ["por_validar"]).includes(m.estado)) return res.status(409).json({ msg: "La muestra no permite esta acción en su estado actual" });
  if (accion !== "validar" && motivo.length < 5) return res.status(400).json({ msg: "Escriba el motivo" });

  if (accion === "rechazar") { await rechazarConConstancia(req, m, motivo); return res.json({ msg: "Muestra rechazada; se envió la constancia" }); }
  if (accion === "validar") {
    m.estado = "validada"; m.validada = firmaDe(req.usuario);
    anotar(m, req.usuario, "Resultados validados"); await m.save();
    await auditar(req, { tipo_accion: "validar_resultado", requerimiento: "RF-16", tabla_afectada: "Muestras", id_registro: String(m._id), id_muestra: m._id });
    return res.json({ msg: "Resultados validados" });
  }
  if (accion !== "devolver") return res.status(400).json({ msg: "Acción no válida" });
  const version = m.version_analisis || 1;
  m.devoluciones.push({ ...firmaDe(req.usuario), version, motivo, resultados: m.parametros.map((p) => ({ nombre: p.nombre, resultado: p.resultado, unidad: p.unidad_resultado })) });
  if (m.devoluciones.length > MAX_DEVOLUCIONES) {
    await rechazarConConstancia(req, m, `Más de ${MAX_DEVOLUCIONES} devoluciones. ${motivo}`);
    return res.json({ msg: "Superó las 5 devoluciones: la muestra quedó rechazada y se envió la constancia" });
  }
  const sel = Array.isArray(req.body.ensayos) && req.body.ensayos.length ? req.body.ensayos.map(Number) : m.parametros.map((_, i) => i);
  sel.forEach((i) => { if (m.parametros[i]) m.parametros[i].estado = "En proceso"; });
  m.version_analisis = version + 1; m.estado = "en_analisis";
  anotar(m, req.usuario, `Devuelta (versión ${version + 1})`, motivo); await m.save();
  await auditar(req, { tipo_accion: "devolver_resultado", requerimiento: "RF-16", tabla_afectada: "Muestras", id_registro: String(m._id), id_muestra: m._id, detalle: motivo });
  res.json({ msg: `Devuelta para una nueva versión (V${version + 1})` });
};

/* ---------- Orden de servicios F-003 ---------- */
async function datosOrden() {
  const l = await Muestra.find({ codigo: { $ne: null }, estado: { $in: EN_ANALISIS } }).sort({ fecha_recepcion: 1 }).lean();
  const ids = l.flatMap((m) => [...m.parametros.map((p) => p.responsable), m.validada?.usuario]).filter(Boolean);
  const usuarios = await Usuario.find({ _id: { $in: ids } }).select("nombre").lean();
  const nombre = (id) => usuarios.find((u) => String(u._id) === String(id))?.nombre || "";
  return l.map((m) => {
    const celdas = ENSAYOS.map(() => null), otros = [];
    m.parametros.forEach((p, i) => { const c = columnaDe(p); const d = { i, responsable: p.responsable || "", nombre: nombre(p.responsable), estado: p.estado || "-" };
      if (c >= 0 && !celdas[c]) celdas[c] = d; else otros.push({ ...d, ensayo: p.nombre }); });
    return { _id: m._id, fecha: hoyBogota(m.fecha_recepcion), codigo: m.codigo, tipo: m.tipo, matriz: m.matriz, estado: m.estado, celdas, otros,
      realizado: [...new Set(m.parametros.map((p) => nombre(p.responsable)).filter(Boolean))].join(", "), supervisado: m.validada?.nombre || "", observaciones: m.orden_obs || "" };
  });
}
export const orden = async (req, res) => res.json({ ensayos: ENSAYOS.map(([n]) => n), estados: ESTADOS_ENSAYO, equipo: await equipo(), filas: await datosOrden() });
export const observarOrden = async (req, res) => {
  await Muestra.updateOne({ _id: req.params.id }, { orden_obs: texto(req.body.observaciones, 500) });
  await auditar(req, { tipo_accion: "editar_orden_servicio", requerimiento: "RF-15", tabla_afectada: "Muestras", id_registro: req.params.id });
  res.json({ msg: "Guardado" });
};
const PLANTILLA = path.join(path.dirname(fileURLToPath(import.meta.url)), "../assets/formatos/F-003.xlsx");
export const ordenExcel = async (req, res) => {
  const libro = new ExcelJS.Workbook(); await libro.xlsx.readFile(PLANTILLA);
  const hoja = libro.worksheets[0];
  (await datosOrden()).forEach((f, i) => {
    const fila = hoja.getRow(8 + i);
    [f.fecha, f.codigo, f.tipo, f.matriz].forEach((v, j) => (fila.getCell(j + 1).value = v));
    f.celdas.forEach((c, j) => { fila.getCell(5 + 2 * j).value = c?.nombre || ""; fila.getCell(6 + 2 * j).value = c?.estado || "-"; });
    const extra = f.otros.map((o) => `${o.ensayo}: ${o.nombre || "sin responsable"} (${o.estado})`);
    [f.realizado, f.supervisado, [f.observaciones, ...extra].filter(Boolean).join(" | ")].forEach((v, j) => (fila.getCell(43 + j).value = v));
  });
  res.set({ "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="CAT-ST-MI-F-003 Orden de servicios.xlsx"' });
  res.send(Buffer.from(await libro.xlsx.writeBuffer()));
};
