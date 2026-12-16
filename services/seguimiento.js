import { Cotizacion, Solicitud, Cliente } from "../models/negocio.js";
import { auditar } from "../helpers/auditoria.js";
import { hoyBogota } from "../helpers/utils.js";
import { enviarCorreo, urlSistema } from "./correo.js";
import { crearCupon, actualizarSemaforo } from "./cupones.js";
import { diaMs } from "./tiempo.js";
import { puntoEncuentro, avisosProduccion, avisosClientes } from "./pagos.js";

/** RF-04: tras la aceptacion, decide el camino segun tipo de usuario. */
export async function despuesDeFirma(sol, idCotizacion, fechaFirma) {
  const cli = await Cliente.findById(sol.id_cliente).lean();
  if (!cli) return;
  const flujo = cli.tipo_usuario === "interno" ? "listo para muestra" : "pendiente de cupon";
  await Solicitud.updateOne({ _id: sol._id }, { estado_flujo: flujo });
  await Cliente.updateOne({ _id: cli._id }, { estado: "activo" });
  if (cli.tipo_usuario !== "interno" && idCotizacion) await crearCupon(sol, idCotizacion, fechaFirma);
  if (cli.tipo_usuario === "interno") await puntoEncuentro(sol);
  await auditar(null, { tipo_accion: "definir_camino_tipo_usuario", requerimiento: "RF-04", tabla_afectada: "Solicitudes", id_registro: String(sol._id), id_solicitud: sol._id, id_cliente: cli._id, resultado: "exitoso", valor_anterior: { estado_flujo: sol.estado_flujo }, valor_nuevo: { estado_flujo: flujo, tipo_usuario: cli.tipo_usuario }, canal_origen: "sistema" });
}

/** RF-20 / RF-21: cotizaciones enviadas cuya validez ya paso -> cliente "sin continuar" + aviso por correo. Es idempotente. */
export async function revisarVencidas() {
  const hoy = hoyBogota();
  const vencidas = await Cotizacion.find({ estado: "enviada", fecha_validez: { $lt: hoy } }).lean();
  let marcadas = 0;
  for (const cot of vencidas) {
    const sol = await Solicitud.findById(cot.id_solicitud);
    if (!sol || sol.estado_flujo === "sin continuar") continue;
    const cli = await Cliente.findById(sol.id_cliente);
    if (!cli) continue;
    const anterior = { cliente: cli.estado, estado_flujo: sol.estado_flujo };
    sol.estado_flujo = "sin continuar"; await sol.save();
    // el cliente solo pasa a "sin continuar" si no tiene otra solicitud vigente
    const otra = await Cotizacion.exists({ estado: "firmada", id_solicitud: { $in: (await Solicitud.find({ id_cliente: cli._id }).select("_id").lean()).map((s) => s._id) } });
    if (!otra) { cli.estado = "sin continuar"; await cli.save(); }
    await enviarCorreo({ para: cli.correo, asunto: "Su cotización de LABFICAT venció", titulo: "Su cotización venció",
      parrafos: ["La validez de su cotización terminó sin que fuera aceptada. Si aún desea el servicio, ingrese al sistema o comuníquese con el laboratorio para renovarla."],
      boton: { texto: "Ir al sistema", url: urlSistema() }, tipo: "seguimiento_cotizacion", id_cliente: cli._id, tabla_referencia: "Cotizaciones", id_referencia: cot._id });
    await auditar(null, { tipo_accion: "marcar_sin_continuar", requerimiento: "RF-20", tabla_afectada: "Clientes", id_registro: String(cli._id), id_solicitud: sol._id, id_cliente: cli._id, resultado: "exitoso", valor_anterior: anterior, valor_nuevo: { cliente: cli.estado, estado_flujo: "sin continuar", motivo: "cotizacion vencida " + cot.fecha_validez }, canal_origen: "sistema" });
    marcadas++;
  }
  return { revisadas: vencidas.length, marcadas };
}

/** Todas las tareas periodicas. Cada una es idempotente (dedupe por dia / por 3 dias). */
export async function tareasDiarias() {
  const r = {};
  for (const [k, f] of [["vencidas", revisarVencidas], ["semaforo", actualizarSemaforo], ["avisos_clientes", avisosClientes], ["espera_cupon", avisosProduccion]]) {
    try { r[k] = await f(); } catch (e) { r[k] = { error: e.message }; console.error("[tareas]", k, e.message); }
  }
  return r;
}

/** Corre al arrancar y luego varias veces por "dia" (entre 10 s y 1 h). */
export function iniciarTareas() {
  let ocupado = false;
  const correr = async () => {
    if (ocupado) return;
    ocupado = true;
    try { await tareasDiarias(); } finally { ocupado = false; }
  };
  setTimeout(correr, 5000);
  setInterval(correr, Math.min(Math.max(diaMs() / 6, 10000), 3600000)).unref();
}
