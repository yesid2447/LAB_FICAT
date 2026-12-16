import { Router } from "express";
import multer from "multer";
import { body } from "express-validator";
import { validar } from "../middlewares/validar.js";
import { validarSesion } from "../middlewares/auth.js";
import { requierePermiso as P, validarHorario } from "../middlewares/permisos.js";
import * as auth from "../controller/auth.controller.js";
import * as cli from "../controller/cliente.controller.js";
import * as sol from "../controller/solicitud.controller.js";
import * as cot from "../controller/cotizacion.controller.js";
import * as cat from "../controller/catalogo.controller.js";
import * as est from "../controller/estado.controller.js";

import * as prod from "../controller/produccion.controller.js";
import * as mue from "../controller/muestra.controller.js";
import * as ana from "../controller/analisis.controller.js";
import * as inf from "../controller/informe.controller.js";
import * as equ from "../controller/equipo.controller.js";
import { soloLab, soloPrincipal, limitarAnalista } from "../services/laboratorio.js";
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const w = (fn) => wrap(fn);
const r = Router();

/* ---- Publico ---- */
r.post("/auth/login", body("correo").isEmail().withMessage("Correo no válido"), body("contrasena").notEmpty().withMessage("Escriba su contraseña"), validar, w(auth.login));
r.get("/auth/tipologias", w(auth.tipologias));
r.post("/auth/registro", body("cedula_nit").trim().notEmpty().withMessage("Escriba la cédula o NIT"), body("nombre").trim().notEmpty().withMessage("Escriba el nombre"), body("correo").isEmail().withMessage("Correo no válido"), body("telefono").trim().notEmpty().withMessage("Escriba el teléfono"), validar, w(auth.registro));
r.post("/auth/recuperar", body("correo").isEmail().withMessage("Correo no válido"), validar, w(auth.recuperar));
r.post("/auth/restablecer", body("correo").isEmail(), body("codigo").isLength({ min: 6, max: 6 }).withMessage("El código tiene 6 dígitos"), body("nueva").isLength({ min: 8 }).withMessage("La contraseña debe tener al menos 8 caracteres"), validar, w(auth.restablecer));

/* ---- Desde aqui todo requiere sesion ---- */
r.use(w(validarSesion));
r.use(limitarAnalista);
r.use((req, res, next) => (req.usuario.debe_cambiar_contrasena && !req.path.startsWith("/auth/") ? res.status(403).json({ msg: "Debe cambiar su contraseña antes de continuar" }) : next()));
r.post("/auth/logout", w(auth.logout));
r.get("/auth/me", w(auth.me));
r.post("/auth/cambiar-clave", body("nueva").isLength({ min: 8 }).withMessage("La contraseña debe tener al menos 8 caracteres"), validar, w(auth.cambiarClave));
r.put("/perfil", P("perfil", "editar_propio", "RF-23"), w(cli.miPerfil));
r.get("/perfil/cliente", w(cli.miCliente));

r.use(w(validarHorario));

/* Clientes (RF-12, RF-23) */
r.get("/clientes/buscar", P("clientes", "ver", "RF-12"), w(cli.buscar));
r.get("/clientes", P("clientes", "ver"), w(cli.listar));
r.get("/clientes-sena", P("clientes", "ver"), w(cli.senaPendientes));
r.post("/clientes/:id/sena", P("clientes", "editar", "RF-23"), w(cli.senaDecidir));
r.get("/clientes/:id", P("clientes", "ver"), w(cli.obtener));
r.put("/clientes/:id", P("clientes", "editar", "RF-23"), w(cli.editar));

/* Solicitudes (RF-01) */
r.post("/solicitudes", P("solicitudes", "crear", "RF-01"),
  body("cedula_nit").trim().notEmpty().withMessage("Escriba la cédula o NIT"), body("nombre").trim().notEmpty().withMessage("Escriba el nombre"),
  body("correo").isEmail().withMessage("Correo no válido"), body("telefono").trim().notEmpty().withMessage("Escriba el teléfono"),
  body("descripcion_muestra").trim().notEmpty().withMessage("Describa la muestra"), body("descripcion_necesidad").trim().notEmpty().withMessage("Describa la necesidad"), validar, w(sol.crear));
r.post("/mis-solicitudes", P("estado", "consultar_propio", "RF-01"), body("descripcion_muestra").trim().notEmpty().withMessage("Describa la muestra"), body("descripcion_necesidad").trim().notEmpty().withMessage("Describa la necesidad"), validar, w(sol.crearPropia));
r.get("/solicitudes/:id/formato", w(sol.formato));
r.get("/solicitudes", w(sol.listar));
r.get("/solicitudes/:id", w(sol.obtener));

/* Catalogos (RF-30) */
r.get("/catalogo", w(cat.servicios.listar));
r.post("/catalogo", P("catalogo", "administrar", "RF-30"), w(cat.servicios.crear));
r.put("/catalogo/:id", P("catalogo", "administrar", "RF-30"), w(cat.servicios.actualizar));
r.get("/tipologias", w(cat.tipologias.listar));
r.post("/tipologias", P("tipologias", "administrar", "RF-30"), w(cat.tipologias.crear));
r.put("/tipologias/:id", P("tipologias", "administrar", "RF-30"), w(cat.tipologias.actualizar));
r.get("/plantillas", P("plantillas", "ver"), w(cat.plantillas.listar));
r.get("/plantillas/:id", P("plantillas", "ver"), w(cat.plantillas.obtener));
r.put("/plantillas/:id", P("plantillas", "administrar", "RF-30"), w(cat.plantillas.actualizar));

/* Cotizaciones (RF-02, RF-03) */
r.get("/cotizaciones", w(cot.listar));
r.post("/cotizaciones", P("cotizaciones", "crear", "RF-02"), body("id_solicitud").isMongoId().withMessage("Solicitud no válida"), validar, w(cot.crear));
r.get("/cotizaciones/:id", w(cot.obtener));
r.get("/cotizaciones/:id/pdf", w(cot.verPdf));
r.get("/cotizaciones/:id/hoja", P("cotizaciones", "editar", "RF-02"), w(cot.obtenerHoja));
r.put("/cotizaciones/:id", P("cotizaciones", "editar", "RF-02"), w(cot.actualizar));
r.post("/cotizaciones/:id/nueva-version", P("cotizaciones", "editar", "RF-02"), w(cot.nuevaVersion));
r.post("/cotizaciones/:id/nueva-cotizacion", P("cotizaciones", "crear", "RF-02"), w(cot.nuevaCotizacion));
r.post("/cotizaciones/:id/enviar", P("cotizaciones", "enviar", "RF-03"), w(cot.enviar));
r.post("/cotizaciones/:id/subir-firmada", P("cotizaciones", "subir_firmada", "RF-03"), upload.single("archivo"), w(cot.subirFirmada));
r.get("/cotizaciones/:id/integridad", P("cotizaciones", "ver"), w(cot.verificarIntegridad));
r.get("/reclamos", P("cotizaciones", "editar", "RF-02"), w(cot.reclamosAbiertos));
r.post("/cotizaciones/:id/reclamos", P("cotizaciones", "firmar", "RF-03"), w(cot.reclamar));
r.post("/cotizaciones/:id/reclamos/responder", P("cotizaciones", "editar", "RF-02"), w(cot.responderReclamo));
r.post("/cotizaciones/:id/firmar", P("cotizaciones", "firmar", "RF-03"), w(cot.firmar));

/* Estado, notificaciones, auditoria (RF-27, RF-35) */
r.get("/muestras-pendientes", soloLab, w(mue.pendientes));
r.post("/muestras", soloLab, w(mue.recibir));
r.get("/muestras", w(mue.listar));
r.get("/muestras/:id", w(mue.obtener));
r.put("/muestras/:id", soloLab, w(mue.guardar));
r.post("/muestras/:id/enviar", soloLab, w(mue.enviar));
r.post("/muestras/:id/firmar", w(mue.firmar));
r.post("/muestras/:id/revision", w(mue.revision));
r.post("/muestras/:id/responder", soloLab, w(mue.responder));
r.get("/muestras/:id/pdf", w(mue.verPdf));
r.get("/muestras/:id/rotulo", soloLab, w(mue.rotulo));
r.get("/cola", w(ana.cola));
r.get("/analisis/:id", w(ana.obtener));
r.put("/analisis/:id", w(ana.guardar));
r.post("/analisis/:id/validar", soloLab, w(ana.validar));
r.get("/orden", soloLab, w(ana.orden));
r.get("/orden.xlsx", soloLab, w(ana.ordenExcel));
r.put("/orden/:id", soloLab, w(ana.observarOrden));
r.get("/listado", soloLab, w(mue.listado));
r.get("/listado.xlsx", soloLab, w(mue.listadoExcel));
r.put("/listado/:id", soloLab, w(mue.corregirListado));
r.get("/informe/:id", w(inf.estado));
r.get("/informe/:id/previa", soloLab, w(inf.previa));
r.post("/informe/:id/emitir", soloLab, w(inf.emitir));
r.get("/informe/:id/pdf", w(inf.descargar));
r.post("/informe/:id/encuesta", w(inf.encuestar));
r.post("/informe/:id/reclamo", w(inf.reclamar));
r.post("/informe/:id/resolver", soloLab, w(inf.resolver));
r.get("/encuestas", soloLab, w(inf.encuestas));
r.get("/encuestas.xlsx", soloLab, w(inf.encuestasExcel));
r.get("/equipo", soloPrincipal, w(equ.listar));
r.post("/equipo", soloPrincipal, w(equ.crear));
r.put("/equipo/:id", soloPrincipal, w(equ.editar));
r.get("/estado/mio", P("estado", "consultar_propio", "RF-27"), w(est.miEstado));
r.get("/estado/resumen", P("estado", "consultar_todo", "RF-27"), w(est.resumen));
r.post("/seguimiento/ejecutar", P("estado", "consultar_todo", "RF-21"), w(est.ejecutarSeguimiento));
r.get("/seguimiento/sin-continuar", P("estado", "consultar_todo", "RF-21"), w(est.sinContinuar));
r.get("/cupones", P("cupones", "ver", "RF-05"), w(est.listarCupones));
r.post("/clientes/:id/reenganche", P("clientes", "editar", "RF-21"), w(est.reenganchar));
r.get("/pagos", P("pagos", "ver", "RF-07"), w(est.listarPagos));
r.post("/pagos/:id/confirmar", P("pagos", "confirmar", "RF-07"), upload.single("comprobante"), w(est.confirmarPago));
r.get("/pagos-registro", P("pagos", "ver", "RF-07"), w(est.registroPagos));
r.get("/mis-pagos", P("estado", "consultar_propio", "RF-07"), w(est.misPagos));
r.post("/pagos/:id/consignacion", P("pagos", "confirmar", "RF-07"), upload.single("comprobante"), w(est.consignacion));
r.get("/pagos/:id/soporte", P("pagos", "ver", "RF-07"), w(est.soportePago));
r.get("/pagos/:id/recibo", w(est.reciboPdf));
r.get("/pagos-espera", P("pagos", "ver", "RF-08"), w(est.listarEspera));
r.get("/produccion/cupones", P("cupones", "subir_cupon", "RF-08"), w(prod.listar));
r.post("/produccion/cupones/:id/subir", P("cupones", "subir_cupon", "RF-08"), upload.single("cupon"), w(prod.subir));
r.get("/produccion/cupones/:id/cotizacion", P("cupones", "subir_cupon", "RF-08"), w(prod.cotizacionPdf));
r.get("/cupones/:id/archivo", w(prod.archivo));
r.get("/cupones-por-revisar", P("cupones", "revisar_cupon", "RF-08"), w(prod.porRevisar));
r.post("/cupones/:id/revisar", P("cupones", "revisar_cupon", "RF-08"), w(prod.revisar));
r.get("/notificaciones", w(est.notificaciones));
r.get("/auditoria", P("auditoria", "ver", "RF-35"), w(est.auditoria));

export default r;
