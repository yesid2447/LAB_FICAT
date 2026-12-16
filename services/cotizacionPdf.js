import { Cotizacion, Cliente, Solicitud, Plantilla, Tipologia } from "../models/negocio.js";
import { Usuario } from "../models/seguridad.js";
import { leerArchivo } from "./archivos.js";
import { documentoHoja } from "../public/js/hoja0039.js";
import { construirHoja } from "./hoja.js";
import { htmlAPdf } from "./pdf.js";

const dataUri = (buf, tipo = "image/png") => (buf ? `data:${tipo};base64,${buf.toString("base64")}` : null);

/** Logo del formato y firma del laboratorista que elabora. */
export async function imagenesCotizacion(cot) {
  const plantilla = await Plantilla.findById(cot.id_plantilla).lean();
  const elab = await Usuario.findById(cot.elaborada_por).lean();
  const [logo, firma] = await Promise.all([leerArchivo(plantilla.estructura.logo_id), elab?.firma_imagen ? leerArchivo(elab.firma_imagen) : null]);
  return { logo: dataUri(logo), firmaLab: dataUri(firma) };
}
export async function hojaDe(cot) {
  return cot.hoja || construirHoja({ cot, elaborador: await Usuario.findById(cot.elaborada_por).lean() });
}

export async function generarPdfCotizacion(idCotizacion, { firmaCliente = null, acepta = null } = {}) {
  const cot = await Cotizacion.findById(idCotizacion).lean();
  return htmlAPdf(documentoHoja(await hojaDe(cot), { ...(await imagenesCotizacion(cot)), firmaCliente: dataUri(firmaCliente), acepta }));
}

/** El mismo formato 0039, con los datos del cliente y su muestra, sin numero ni precios. */
export async function generarPdfSolicitud(idSolicitud) {
  const solicitud = await Solicitud.findById(idSolicitud).lean();
  const h = await construirHoja({ solicitud });
  h.obsProp = `Necesidad del cliente: ${solicitud.descripcion_necesidad}`;
  const plantilla = await Plantilla.findOne({ codigo_formato: "CAT–ST–OC–F–002" }).sort({ version_formato: -1 }).lean();
  return htmlAPdf(documentoHoja(h, { sinPrecios: true, logo: dataUri(await leerArchivo(plantilla.estructura.logo_id)) }));
}
