import bcrypt from "bcryptjs";
import { Usuario, Rol } from "../models/seguridad.js";
import { Cliente } from "../models/negocio.js";
import { esc } from "../helpers/utils.js";
import { enviarCorreo, urlSistema } from "./correo.js";

export const CLAVE_MINIMA = 8;
export const labCorreo = () => process.env.LAB_CORREO || "labficat@sena.edu.co";

export function errorClave(clave, confirmacion) {
  if (String(clave || "").length < CLAVE_MINIMA) return `La contraseña debe tener al menos ${CLAVE_MINIMA} caracteres`;
  if (clave !== confirmacion) return "Las contraseñas no coinciden";
  return null;
}

/** La contrasena la escribe el propio usuario; nunca se envia por correo. */
export async function crearCuentaCliente(cliente, clave) {
  const rol = await Rol.findOne({ nombre: "Cliente" });
  const u = await Usuario.create({
    nombre: cliente.nombre, correo: cliente.correo, telefono: cliente.telefono, id_rol: rol._id,
    id_cliente: cliente._id, contrasena_hash: await bcrypt.hash(clave, 10), debe_cambiar_contrasena: false,
  });
  const ref = { id_cliente: cliente._id, id_usuario: u._id, tabla_referencia: "Usuarios_sistema", id_referencia: u._id };
  await enviarCorreo({ para: u.correo, asunto: "LABFICAT: registro exitoso", titulo: "Registro exitoso",
    parrafos: ["Su cuenta fue creada. Ya puede ingresar con su correo y la contraseña que escribió."],
    boton: { texto: "Ingresar", url: urlSistema("#/login") }, tipo: "registro_cliente", ...ref });
  await enviarCorreo({ para: labCorreo(), asunto: "LABFICAT: usuario nuevo", titulo: "Usuario nuevo",
    parrafos: [`Se registró un usuario nuevo: <b>${esc(cliente.nombre)}</b>. Revise en la plataforma.`],
    boton: { texto: "Abrir el sistema", url: urlSistema("#/clientes") }, tipo: "usuario_nuevo", incluirContacto: false, ...ref });
  return u;
}

const CAMPOS = ["nombre_contacto", "cargo", "direccion", "ciudad", "departamento"];
export const datosCliente = (b) => ({
  cedula_nit: String(b.cedula_nit || "").trim(), nombre: String(b.nombre || "").trim(), correo: String(b.correo || "").toLowerCase().trim(),
  telefono: String(b.telefono || "").trim(), tipo_persona: b.tipo_persona === "juridica" ? "juridica" : "natural",
  ...Object.fromEntries(CAMPOS.map((k) => [k, String(b[k] || "").trim()])),
});
export const buscarPorCedula = (cedula) => Cliente.findOne({ cedula_nit: String(cedula || "").trim() });
