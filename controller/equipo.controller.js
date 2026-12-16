import bcrypt from "bcryptjs";
import { Usuario, Rol } from "../models/seguridad.js";
import { auditar } from "../helpers/auditoria.js";
import { esc } from "../helpers/utils.js";
import { enviarCorreo, urlSistema } from "../services/correo.js";

const ROLES = { laboratorista: "Companero de laboratorio", analista: "Analista" };

export const listar = async (req, res) => {
  const roles = await Rol.find({ nombre: { $in: Object.values(ROLES) } }).lean();
  const l = await Usuario.find({ id_rol: { $in: roles.map((r) => r._id) } }).select("nombre correo activo id_rol").sort({ nombre: 1 }).lean();
  res.json(l.map((u) => ({ _id: u._id, nombre: u.nombre, correo: u.correo, activo: u.activo, rol: roles.find((r) => String(r._id) === String(u.id_rol)).nombre === ROLES.analista ? "analista" : "laboratorista" })));
};

/** Igual que Produccion: clave inicial = el mismo correo y debe cambiarla al entrar. La clave no se envia por correo. */
export const crear = async (req, res) => {
  const nombre = String(req.body.nombre || "").trim(), correo = String(req.body.correo || "").toLowerCase().trim();
  const rol = await Rol.findOne({ nombre: ROLES[req.body.rol] });
  if (!nombre || !/^\S+@\S+\.\S+$/.test(correo) || !rol) return res.status(400).json({ msg: "Escriba nombre, correo y rol" });
  if (await Usuario.exists({ correo })) return res.status(409).json({ msg: "Ya existe una cuenta con ese correo" });
  const u = await Usuario.create({ nombre, correo, id_rol: rol._id, contrasena_hash: await bcrypt.hash(correo, 10), debe_cambiar_contrasena: true });
  await enviarCorreo({ para: correo, asunto: "LABFICAT: se creó su usuario del laboratorio", titulo: "Bienvenido a LABFICAT", parrafos: [`${esc(nombre)}, ya tiene usuario. Ingrese con este correo y la contraseña inicial que le indique el laboratorista principal. Al entrar deberá cambiarla.`],
    boton: { texto: "Ingresar", url: urlSistema("#/login") }, tipo: "usuario_laboratorio", id_usuario: u._id, incluirContacto: false });
  await auditar(req, { tipo_accion: "crear_usuario_laboratorio", requerimiento: "RF-28", tabla_afectada: "Usuarios_sistema", id_registro: String(u._id), valor_nuevo: { correo, rol: req.body.rol } });
  res.status(201).json({ msg: "Usuario creado. Su contraseña inicial es su mismo correo" });
};

export const editar = async (req, res) => {
  const equipo = await Rol.find({ nombre: { $in: Object.values(ROLES) } }).lean();
  const u = await Usuario.findOne({ _id: req.params.id, id_rol: { $in: equipo.map((r) => r._id) } });
  if (!u) return res.status(404).json({ msg: "Usuario no encontrado" });
  if (req.body.rol) u.id_rol = equipo.find((r) => r.nombre === ROLES[req.body.rol])?._id || u.id_rol;
  if (typeof req.body.activo === "boolean") u.activo = req.body.activo;
  await u.save();
  await auditar(req, { tipo_accion: "editar_usuario_laboratorio", requerimiento: "RF-28", tabla_afectada: "Usuarios_sistema", id_registro: String(u._id), valor_nuevo: { rol: req.body.rol, activo: req.body.activo } });
  res.json({ msg: "Guardado" });
};
