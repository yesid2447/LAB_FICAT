import { Cotizacion, Cliente } from "../models/negocio.js";
import { Usuario } from "../models/seguridad.js";
import { leerArchivo } from "./archivos.js";
import { htmlAPdf } from "./pdf.js";
import { readFileSync } from "fs";
import { esc, hoyBogota } from "../helpers/utils.js";
import { filas002, tabla002, ESTILOS002 } from "../public/js/formato002.js";

export const fechaHora = (d) => new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d).replace(",", "");

/** Hoja F-002 inicial con los datos del cliente, la cotizacion y lo registrado en la recepcion. */
export async function construirHoja002(m, datos, receptor) {
  const c = await Cliente.findById(m.id_cliente).lean(), cot = await Cotizacion.findById(m.id_cotizacion).lean();
  return filas002({
    solicitante: c.nombre, departamento: c.departamento, nit: c.cedula_nit, contacto: c.nombre_contacto, direccion: c.direccion, telefono: c.telefono, ciudad: c.ciudad, correo: c.correo,
    codigo: m.codigo, municipio: datos.municipio, direccion_toma: datos.direccion_toma, lugar_toma: datos.lugar_toma, recolectada_por: datos.recolectada_por,
    procedimiento: datos.procedimiento || "No reporta", tipo: m.tipo, matriz: m.matriz, fecha_recoleccion: datos.fecha_recoleccion,
    cotizacion: `${cot.numero_cotizacion}V${cot.version}`, item: m.item, observaciones: m.observaciones.join(", ") + (m.motivo ? ` ${m.motivo}` : "") || "-",
    entrega_nombre: c.nombre, entrega_cc: c.cedula_nit, fecha_recepcion: fechaHora(m.fecha_recepcion), recibe_nombre: (await firmaPrincipal()).nombre || receptor.nombre,
  });
}

/** Logo SENA del proyecto. */
export const logoSena = () => `data:image/png;base64,${readFileSync(new URL("../assets/logo.png", import.meta.url)).toString("base64")}`;

/** Laboratorista principal: es quien firma el acta y el informe. */
export const firmaPrincipal = async () => {
  const correos = [process.env.LAB_CORREO, process.env.SEED_ADMIN_CORREO].filter(Boolean).map((c) => c.toLowerCase().trim());
  const usuarios = await Usuario.find({ correo: { $in: correos }, activo: true }).lean();
  const u = usuarios.find((x) => x.firma_imagen) || usuarios[0];
  const img = u?.firma_imagen ? await leerArchivo(u.firma_imagen) : null;
  return { nombre: u?.nombre || "", imagen: img ? `data:image/png;base64,${img.toString("base64")}` : null };
};

export async function imagenes002(m, firmaCliente = null, conFirma = true) {
  return { logo: logoSena(), firmaLab: conFirma ? (await firmaPrincipal()).imagen : null,
    firmaCliente: firmaCliente ? `data:image/png;base64,${firmaCliente.toString("base64")}` : null };
}

export async function pdf002(m, firmaCliente = null, conFirma = true) {
  return htmlAPdf(`<!doctype html><meta charset="utf-8"><style>${ESTILOS002}</style><body>${tabla002(m.hoja, { imagenes: await imagenes002(m, firmaCliente, conFirma) })}</body>`);
}

/** Rotulo del envase: sin datos del cliente. */
export const rotuloPdf = (m) => htmlAPdf(`<!doctype html><meta charset="utf-8"><style>@page{size:80mm 50mm;margin:0}body{margin:0;width:80mm;height:49mm;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:Calibri,Arial,sans-serif}
  b{font-size:26pt}div{font-size:11pt;margin:1mm 0}</style><body><div>LABFICAT</div><b>${esc(m.codigo)}</b><div>Ingreso: ${esc(hoyBogota(m.fecha_recepcion).split("-").reverse().join("/"))}</div><div>Tipo: ${esc(m.tipo)} · Matriz: ${esc(m.matriz)}</div></body>`, { pie: false });
