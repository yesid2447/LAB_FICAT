/** Roles del laboratorio. "Companero de laboratorio" se muestra como Laboratorista. */
export const ROL_LAB = ["Laboratorista", "Companero de laboratorio"];
export const esLab = (u) => ROL_LAB.includes(u.rol_nombre);
export const esPrincipal = (u) => u.rol_nombre === "Laboratorista" && [process.env.LAB_CORREO, process.env.SEED_ADMIN_CORREO].some((c) => c && c.toLowerCase().trim() === u.correo);
export const soloLab = (req, res, next) => (esLab(req.usuario) ? next() : res.status(403).json({ msg: "No tiene permiso para realizar esta acción" }));
export const soloPrincipal = (req, res, next) => (esPrincipal(req.usuario) ? next() : res.status(403).json({ msg: "Solo el laboratorista principal puede hacer esto" }));
/** El analista trabaja a ciegas: solo su sesion y la cola (codigo y ensayos). */
export const limitarAnalista = (req, res, next) =>
  (req.usuario.rol_nombre === "Analista" && !req.path.startsWith("/auth/") && !req.path.startsWith("/perfil") && req.path !== "/cola" && !req.path.startsWith("/analisis/") ? res.status(403).json({ msg: "Su rol solo permite ver la cola de muestras" }) : next());
