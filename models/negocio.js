import mongoose from "mongoose";
const { Schema } = mongoose;
const oid = (ref, extra = {}) => ({ type: Schema.Types.ObjectId, ref, ...extra });

export const Tipologia = mongoose.model("Tipologia", new Schema({
  nombre: { type: String, required: true, unique: true },
  activo: { type: Boolean, default: true },
}, { collection: "Tipologias_SENOVA" }));

export const Cliente = mongoose.model("Cliente", new Schema({
  cedula_nit: { type: String, required: true, unique: true, trim: true },
  nombre: { type: String, required: true, trim: true },
  correo: { type: String, required: true, lowercase: true, trim: true },
  telefono: String,
  tipo_usuario: { type: String, enum: ["interno", "externo"], default: "externo" },
  id_tipologia: oid("Tipologia", { default: null }),
  tipo_persona: { type: String, enum: ["natural", "juridica"], default: "natural" },
  sena_vinculo: { type: String, enum: ["aprendiz", "instructor", "funcionario", "contratista", null], default: null },
  sena_estado: { type: String, enum: ["pendiente", "confirmado", "rechazado", null], default: null },
  tiene_RUT: { type: Boolean, default: false },
  estado: { type: String, enum: ["activo", "inactivo", "sin continuar"], default: "activo" },
  fecha_ultima_interaccion: { type: Date, default: Date.now },
  nombre_contacto: String,
  cargo: String,
  direccion: String,
  ciudad: String,
  departamento: String,
  autoriza_tratamiento_datos: { type: Boolean, default: false }, // Habeas Data, Ley 1581/2012
}, { collection: "Clientes" }));

export const Solicitud = mongoose.model("Solicitud", new Schema({
  id_cliente: oid("Cliente", { required: true, index: true }),
  descripcion_muestra: { type: String, default: "" },
  descripcion_necesidad: { type: String, required: true },
  estado_flujo: { type: String, default: "en tramite" },
  fecha_creacion: { type: Date, default: Date.now },
}, { collection: "Solicitudes" }));

export const Plantilla = mongoose.model("Plantilla", new Schema({
  nombre: { type: String, required: true },
  tipo: { type: String, default: "cotizacion" },
  estructura: Schema.Types.Mixed,   // secciones y textos fijos (identicos al formato oficial)
  campos_variables: [String],
  codigo_formato: String,
  version_formato: Number,
  fecha_aprobacion_formato: String, // se muestra tal cual: 2025-03-25
}, { collection: "Plantillas" }));

export const Servicio = mongoose.model("Servicio", new Schema({
  nombre: { type: String, required: true },
  parametro: String,
  metodologia: String,
  precio: { type: Number, required: true, min: 0 },
  descripcion: String,
  activo: { type: Boolean, default: true },
  codigo_referencia: String,
  unidad: { type: String, default: "%" },
  tecnica: String,
  tercerizado: { type: Boolean, default: false },
  acreditado_res1619: { type: Boolean, default: false },
}, { collection: "Catalogo_servicios" }));

export const Cotizacion = mongoose.model("Cotizacion", new Schema({
  id_solicitud: oid("Solicitud", { required: true, index: true }),
  id_plantilla: oid("Plantilla", { required: true }),
  numero_cotizacion: { type: String, required: true },   // 0039-2026
  version: { type: Number, default: 1 },                  // V1, V2...
  valor_total: { type: Number, default: 0 },
  alcance: String,
  estado: { type: String, enum: ["borrador", "enviada", "firmada", "reemplazada", "bloqueada"], default: "borrador" },
  fecha_emision: { type: String, required: true },        // AAAA-MM-DD
  fecha_validez: { type: String, required: true },
  plazo_entrega_dias_habiles: { type: Number, default: 15 },
  observaciones_propuesta: String,
  observaciones_servicio: String,
  elaborada_por: oid("Usuario", { required: true }),
  fecha_envio: Date,
  hoja: Schema.Types.Mixed,                               // contenido editable del formato 0039
  snapshot: Schema.Types.Mixed,                           // copia fija de lo enviado
  pdf_enviado: { type: Schema.Types.ObjectId, default: null },
  // Aceptacion
  medio_aceptacion: { type: String, enum: ["digital", "presencial", "whatsapp", "correo", "otro", null], default: null },
  firma: { type: Schema.Types.ObjectId, default: null },  // imagen de la firma (GridFS)
  fecha_hora_firma: Date,
  dispositivo_ip: String,
  dispositivo: String,
  hash_pdf: String,                                       // SHA-256 del pdf_firmado
  nombre_firmante: String,
  cc_firmante: String,
  pdf_firmado: { type: Schema.Types.ObjectId, default: null },
  subida_por: oid("Usuario", { default: null }),
  fecha_subida: Date,
}, { collection: "Cotizaciones" }));
Cotizacion.schema.index({ numero_cotizacion: 1, version: 1 }, { unique: true });

export const CotizacionServicio = mongoose.model("CotizacionServicio", new Schema({
  id_cotizacion: oid("Cotizacion", { required: true }),
  numero_item: { type: Number, required: true },
  id_servicio: oid("Servicio", { required: true }),
  descripcion_item: String,            // descripcion de la muestra del item
  cantidad: { type: Number, required: true, min: 0 },
  precio_unitario: { type: Number, required: true, min: 0 },   // COPIADO del catalogo
  costo_ensayo: { type: Number, required: true },
  // Datos congelados del catalogo al momento de cotizar
  nombre_ensayo: String, codigo_referencia: String, unidad: String,
  metodo: String, tecnica: String, tercerizado: Boolean, acreditado_res1619: Boolean,
}, { collection: "Cotizacion_servicios" }));
CotizacionServicio.schema.index({ id_cotizacion: 1, numero_item: 1, id_servicio: 1 }, { unique: true });

export const Reclamo = mongoose.model("Reclamo", new Schema({
  id_cotizacion: oid("Cotizacion", { required: true, index: true }),
  id_solicitud: oid("Solicitud", { required: true, index: true }),
  id_cliente: oid("Cliente", { required: true }),
  etiqueta: String,
  texto: { type: String, required: true, maxlength: 1000 },
  estado: { type: String, enum: ["abierto", "respondido", "actualizado"], default: "abierto" },
  respuesta: { type: String, maxlength: 1000 },
  atendido_por: oid("Usuario"),
  fecha: { type: Date, default: Date.now },
  fecha_atencion: Date,
}));

export const Notificacion = mongoose.model("Notificacion", new Schema({
  tipo: String,
  id_cliente: oid("Cliente", { default: null }),
  id_usuario: oid("Usuario", { default: null }),
  destinatario_correo: String,
  id_plantilla: oid("Plantilla", { default: null }),
  canal: { type: String, default: "correo" },
  asunto: String,
  tabla_referencia: String,
  id_referencia: String,
  fecha_envio: { type: Date, default: Date.now },
  estado_envio: { type: String, enum: ["enviado", "simulado", "fallido"], default: "enviado" },
  error: String,
}, { collection: "Notificaciones" }));

/* ---- Fase 2: cupones y pagos (RF-05 a RF-08, FK del diagrama Workbench) ---- */
export const Cupon = mongoose.model("Cupon", new Schema({
  id_cotizacion: oid("Cotizacion", { required: true, index: true }),
  id_solicitud: oid("Solicitud", { required: true, index: true }),
  id_cupon_anterior: oid("Cupon", { default: null }),
  numero_cupon: { type: String, default: null },
  fecha_solicitud: { type: Date, default: Date.now },
  fecha_limite_pago: { type: String, required: true },    // AAAA-MM-DD (firma + 5 dias calendario)
  estado: { type: String, enum: ["solicitado", "vencido", "entregado"], default: "solicitado" },
  estado_alerta: { type: String, enum: ["verde", "amarillo", "rojo"], default: "verde" },
  solicitado_por: oid("Usuario", { default: null }),
  // cupon individual subido por Produccion y revisado por el laboratorista
  cupon_archivo: Schema.Types.Mixed, cupon_subido_el: Date, cupon_motivo: { type: String, default: null },
  cupon_estado: { type: String, enum: ["pendiente", "subido", "valido", "invalido"], default: "pendiente" },
  ultimo_aviso_prod: Date, avisos_prod: { type: Number, default: 0 },
}, { collection: "Cupones" }));

export const Pago = mongoose.model("Pago", new Schema({
  id_solicitud: oid("Solicitud", { required: true, index: true }),
  id_cupon: oid("Cupon", { required: true }),
  estado_pago: { type: String, enum: ["pendiente", "pagado"], default: "pendiente" },
  soporte_pago: Schema.Types.Mixed, monto: Number, fecha_pago: Date,        // se usan en la pasada 3 (RF-07)
  confirmado_por: oid("Usuario", { default: null }), fecha_confirmacion: Date,
  numero_recibo: String, archivo_recibo: Schema.Types.Mixed,
  medio: { type: String, enum: ["consignacion", "nequi", null], default: null },
  consignacion_numero: String, consignacion_soporte: Schema.Types.Mixed, consignacion_fecha: Date,   // consignacion en el cupon Bancolombia
}, { collection: "Pagos" }));

/* ---- Pasada 3: pago a la espera del cupon individual (RF-08 / RF-08.1 / RF-26) ---- */
export const PagoAlternativo = mongoose.model("PagoAlternativo", new Schema({
  id_pago: oid("Pago", { required: true, index: true }),
  id_cupon: oid("Cupon", { required: true }),
  fecha_ingreso_espera: { type: Date, default: Date.now },
  estado_color: { type: String, enum: ["verde", "amarillo", "rojo"], default: "verde" },
  comprobante_consignacion: Schema.Types.Mixed,
  fecha_consignacion: Date,
  activo: { type: Boolean, default: true },       // false cuando Produccion entrego el cupon
  ultimo_aviso: Date,
  avisos_enviados: { type: Number, default: 0 },
}, { collection: "Pagos_alternativos" }));

/* ---- Muestras (RF-09 a RF-11, formatos CAT-ST-MI-F-001 y F-002) ---- */
export const Muestra = mongoose.model("Muestra", new Schema({
  codigo: { type: String, default: null },               // 0001-2026 (solo muestras aceptadas)
  id_solicitud: oid("Solicitud", { required: true, index: true }),
  id_cotizacion: oid("Cotizacion", { required: true }),
  id_cliente: oid("Cliente", { required: true, index: true }),
  id_muestra_origen: oid("Muestra", { default: null }),  // RF-31: reemplaza a una rechazada
  item: Number, tipo: String, matriz: String, cantidad: Number, unidad: { type: String, enum: ["g", "ml"], default: "g" },
  descripcion: String, observaciones: [Number], motivo: String,
  parametros: [{ _id: false, nombre: String, metodo: String, tecnica: String,
    responsable: oid("Usuario", { default: null }), estado: { type: String, default: "-" }, resultado: String, unidad_resultado: String }],
  version_analisis: { type: Number, default: 1 }, devoluciones: [Schema.Types.Mixed], validada: Schema.Types.Mixed, orden_obs: String,
  bitacora: [Schema.Types.Mixed],                        // RF-15: solo se agregan registros
  informe: Schema.Types.Mixed, version_informe: { type: Number, default: 1 }, fecha_entrega: Date, reclamos_informe: [Schema.Types.Mixed],
  estado: { type: String, enum: ["borrador", "por_firmar", "en_cola", "en_analisis", "por_validar", "validada", "rechazada"], default: "borrador" },
  hoja: Schema.Types.Mixed, hoja_enviada: Schema.Types.Mixed, // filas editables del formato F-002 y la version enviada a firma
  listado: Schema.Types.Mixed,                           // celdas corregidas a mano en el F-001
  revisiones: [{ _id: false, texto: String, respuesta: String, estado: { type: String, default: "abierta" }, fecha: { type: Date, default: Date.now } }],
  recibida_por: oid("Usuario", { required: true }),
  fecha_recepcion: { type: Date, default: Date.now },
  firma: Schema.Types.Mixed, pdf_enviado: Schema.Types.Mixed, pdf_firmado: Schema.Types.Mixed, fecha_firma: Date, dispositivo_ip: String,
}, { collection: "Muestras" }));

/* ---- Encuesta de satisfaccion (RF-18) ---- */
export const Encuesta = mongoose.model("Encuesta", new Schema({
  id_muestra: oid("Muestra", { required: true, unique: true }), id_cliente: oid("Cliente"), codigo: String,
  consentimiento: Boolean, respuestas: Schema.Types.Mixed, fecha: { type: Date, default: Date.now },
}, { collection: "Encuestas_satisfaccion" }));
