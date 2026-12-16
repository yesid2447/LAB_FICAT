// npm run seed -> roles, permisos, laboratorista, Produccion, tipologias, catalogo, plantilla y contador (se puede repetir)
import "dotenv/config";
import fs from "fs";
import path from "path";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { fileURLToPath } from "url";
import { Rol, Permiso, RolPermiso, Usuario, Contador } from "../models/seguridad.js";
import { Tipologia, Cliente, Solicitud, Plantilla, Servicio, Cotizacion, CotizacionServicio , Cupon, Pago, PagoAlternativo } from "../models/negocio.js";
import { guardarArchivo } from "../services/archivos.js";
import { generarClave, hoyBogota } from "../helpers/utils.js";
import { TEXTOS_0039, OBS_SERVICIO_TEXTO } from "../helpers/textosPlantilla.js";

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const PERMISOS = [
  ["clientes", "ver"], ["clientes", "editar"], ["solicitudes", "crear"], ["cotizaciones", "ver"], ["cotizaciones", "crear"], ["cotizaciones", "editar"],
  ["cotizaciones", "enviar"], ["cotizaciones", "subir_firmada"], ["cotizaciones", "firmar"], ["pagos", "ver"], ["pagos", "confirmar"], ["pagos", "registrar_cupon"], ["cupones", "ver"], ["cupones", "renovar"], ["cupones", "subir_cupon"], ["cupones", "revisar_cupon"], ["catalogo", "administrar"], ["tipologias", "administrar"],
  ["plantillas", "ver"], ["plantillas", "administrar"], ["usuarios", "crear_cuenta"], ["auditoria", "ver"], ["perfil", "editar_propio"],
  ["estado", "consultar_todo"], ["estado", "consultar_propio"],
];
const TODOS_PERSONAL = PERMISOS.filter(([m, a]) => !(m === "cotizaciones" && a === "firmar") && a !== "consultar_propio" && a !== "subir_cupon");
const ROLES = {
  "Laboratorista": { d: "Titular del laboratorio. Realiza todas las acciones.", p: TODOS_PERSONAL },
  "Companero de laboratorio": { d: "Compañero del laboratorista. Realiza todas las acciones.", p: TODOS_PERSONAL },
  "Recepcion": { d: "Atiende clientes y consulta cotizaciones.", p: [["clientes", "ver"], ["cotizaciones", "ver"], ["perfil", "editar_propio"], ["estado", "consultar_todo"]] },
  "Analista": { d: "Analiza muestras (fases posteriores).", p: [["perfil", "editar_propio"]] },
  "Produccion": { d: "Produccion: unico rol que sube los cupones individuales.", p: [["cupones", "subir_cupon"], ["perfil", "editar_propio"]] },
  "Cliente": { d: "Cliente del laboratorio.", p: [["cotizaciones", "firmar"], ["perfil", "editar_propio"], ["estado", "consultar_propio"]] },
};
// Lista PROVISIONAL: reemplazar por las 12 tipologias oficiales de SENOVA (editables luego en RF-30).
const TIPOLOGIAS = ["Empresas", "Emprendedores", "Instituciones educativas", "Entidades públicas", "Gremios y asociaciones", "Cooperativas", "Productores agropecuarios",
  "Aprendices SENA", "Instructores SENA", "Investigadores", "Personas naturales", "Otros"];

const SERVICIOS = [
  { codigo_referencia: "*", nombre: "Fibra Cruda", parametro: "Fibra cruda", unidad: "%", metodologia: "INTERNO -GOMEFC.01 V02 2024-09-23", tecnica: "Hidròlisis Acida y Bàsica", precio: 133900, tercerizado: true, acreditado_res1619: false },
  { codigo_referencia: "2", nombre: "Cenizas", parametro: "Cenizas", unidad: "%", metodologia: "AOAC 900.02 C:2023 Modificado", tecnica: "Gravimetría", precio: 15000, acreditado_res1619: true },
  { codigo_referencia: "4", nombre: "Proteína", parametro: "Proteína", unidad: "%", metodologia: "AOAC 981.10:2023 Modificado", tecnica: "Volumetría (Kjeldhal)", precio: 15000, acreditado_res1619: true },
  { codigo_referencia: "3", nombre: "Grasas", parametro: "Grasas", unidad: "%", metodologia: "AOAC 920.39 C:2023 Modificado", tecnica: "Gravimetría (Soxhlet)", precio: 15000, acreditado_res1619: true },
  { codigo_referencia: "1", nombre: "Humedad", parametro: "Humedad", unidad: "%", metodologia: "AOAC 925.45 B:2023 Modificado", tecnica: "Gravimetría", precio: 15000, acreditado_res1619: true },
];

await mongoose.connect(process.env.MONGO_URL);
console.log("Conectado a MongoDB");
// Permisos y roles
for (const [modulo, accion] of PERMISOS) await Permiso.updateOne({ modulo, accion }, { $setOnInsert: { descripcion: `${modulo}: ${accion}` } }, { upsert: true });
const permisos = await Permiso.find().lean();
const idPerm = (m, a) => permisos.find((p) => p.modulo === m && p.accion === a)._id;
const roles = {};
for (const [nombre, def] of Object.entries(ROLES)) {
  const rol = await Rol.findOneAndUpdate({ nombre }, { $setOnInsert: { descripcion: def.d, activo: true } }, { upsert: true, new: true });
  roles[nombre] = rol;
  await RolPermiso.deleteMany({ id_rol: rol._id });
  await RolPermiso.insertMany(def.p.map(([m, a]) => ({ id_rol: rol._id, id_permiso: idPerm(m, a) })));
}
console.log("Roles y permisos listos");

// Tipologias y catalogo
for (const nombre of TIPOLOGIAS) await Tipologia.updateOne({ nombre }, { $setOnInsert: { activo: true } }, { upsert: true });
for (const s of SERVICIOS) await Servicio.updateOne({ nombre: s.nombre }, { $setOnInsert: { ...s, activo: true } }, { upsert: true });

// Plantilla 0039-2026V1 (logo en GridFS)
let plantilla = await Plantilla.findOne({ codigo_formato: "CAT–ST–OC–F–002", version_formato: 5 });
if (!plantilla) {
  const logoId = await guardarArchivo(fs.readFileSync(path.join(raiz, "assets/logo.png")), "logo_sena.png", "image/png", { uso: "plantilla" });
  plantilla = await Plantilla.create({
    nombre: "Oferta de servicios 0039-2026V1", tipo: "cotizacion", codigo_formato: "CAT–ST–OC–F–002", version_formato: 5, fecha_aprobacion_formato: "2025-03-25",
    estructura: { logo_id: logoId, textos: TEXTOS_0039 },
    campos_variables: ["numero_cotizacion", "version", "fecha_emision", "fecha_validez", "plazo_entrega_dias_habiles", "cliente", "items", "observaciones_propuesta", "observaciones_servicio", "elaborada_por", "nombre_aceptacion", "cc_aceptacion", "firma_aceptacion"],
  });
}

// Laboratorista administrador
const correo = (process.env.SEED_ADMIN_CORREO || "").toLowerCase().trim();
if (!correo) console.log("AVISO: defina SEED_ADMIN_CORREO en .env para crear el laboratorista administrador");
else if (!(await Usuario.exists({ correo }))) {
  const clave = process.env.SEED_ADMIN_CLAVE || generarClave(12);
  const firmaId = await guardarArchivo(fs.readFileSync(path.join(raiz, "assets/firma.png")), "firma_manuel.png", "image/png", { uso: "firma_usuario" });
  await Usuario.create({
    nombre: "Manuel Fernando Córdoba Porras", correo, cargo: "Ing. Químico, MSc / Reponsable de la Gestión Técnica y Administrativa del Laboratorio",
    id_rol: roles["Laboratorista"]._id, firma_imagen: firmaId, contrasena_hash: await bcrypt.hash(clave, 10), debe_cambiar_contrasena: false,
  });
  console.log(`Laboratorista creado: ${correo}${process.env.SEED_ADMIN_CLAVE ? "" : "  clave generada (guárdela, no se vuelve a mostrar): " + clave}`);
} else console.log("El laboratorista ya existe");

// Contador: en 2026 la primera cotizacion nueva es la 0039
const anio = hoyBogota().slice(0, 4);
await Contador.updateOne({ _id: `cotizacion-${anio}` }, { $setOnInsert: { seq: anio === "2026" ? 38 : 0 } }, { upsert: true });

// Cuenta unica de Produccion: usuario = correo; clave inicial = el mismo correo (o PRODUCCION_CLAVE). Debe cambiarla al entrar.
const correoProd = (process.env.PRODUCCION_CORREO || "").toLowerCase().trim();
if (correoProd) {
  await Usuario.updateMany({ id_rol: roles["Produccion"]._id, correo: { $ne: correoProd } }, { activo: false });
  const existente = await Usuario.findOne({ correo: correoProd });
  if (!existente) {
    await Usuario.create({ nombre: "Producción", correo: correoProd, cargo: "Producción", id_rol: roles["Produccion"]._id, contrasena_hash: await bcrypt.hash(process.env.PRODUCCION_CLAVE || correoProd, 10), debe_cambiar_contrasena: true });
    console.log(`Usuario de Producción creado: ${correoProd}`);
  } else if (String(existente.id_rol) !== String(roles["Produccion"]._id)) console.log(`AVISO: ${correoProd} ya pertenece a otra cuenta; use otro PRODUCCION_CORREO`);
  else await Usuario.updateOne({ _id: existente._id }, { activo: true });
}
await mongoose.disconnect();
