import { Cliente, Solicitud, Tipologia, CotizacionServicio, Plantilla } from "../models/negocio.js";
import { TEXTOS_0039, OBS_SERVICIO_TEXTO } from "../helpers/textosPlantilla.js";
import { hoyBogota } from "../helpers/utils.js";
import { sinCobro } from "./sena.js";
import { filaDeCatalogo, itemVacio, filaVacia, moneda, cantidad } from "../public/js/hoja0039.js";

const plano = (s) => String(s || "").replace(/<[^>]+>/g, "");

/** Hoja inicial: datos del cliente y textos del formato. Si la cotizacion ya tiene filas guardadas, las usa. */
export async function construirHoja({ cot = null, solicitud, elaborador = null }) {
  const sol = solicitud || await Solicitud.findById(cot.id_solicitud).lean();
  const c = (cot?.snapshot?.cliente) || await Cliente.findById(sol.id_cliente).lean();
  const tip = c.id_tipologia ? await Tipologia.findById(c.id_tipologia).lean() : null;
  const plantilla = cot ? await Plantilla.findById(cot.id_plantilla).lean() : await Plantilla.findOne({ codigo_formato: "CAT–ST–OC–F–002" }).sort({ version_formato: -1 }).lean();
  const T = plantilla.estructura.textos;
  const [cargo1, cargo2] = String(elaborador?.cargo || "").split("/").map((s) => s.trim());

  const filas = cot?._id ? await CotizacionServicio.find({ id_cotizacion: cot._id }).sort({ numero_item: 1 }).lean() : [];
  const grupos = {};
  filas.forEach((x) => (grupos[x.numero_item] ||= []).push(x));
  let items = Object.keys(grupos).sort((a, b) => a - b).map((n) => ({ ...itemVacio(n), titulo: `Ítem ${n} - ${grupos[n][0].descripcion_item || "Descripción de la muestra a ensayar"}`,
    filas: grupos[n].map((x) => ({ ...filaDeCatalogo({ _id: x.id_servicio, codigo_referencia: x.codigo_referencia, nombre: x.nombre_ensayo, tercerizado: x.tercerizado, acreditado_res1619: x.acreditado_res1619, unidad: x.unidad, metodologia: x.metodo, tecnica: x.tecnica, precio: x.precio_unitario }), cantidad: cantidad(x.cantidad) })) }));
  if (!items.length) items = [{ ...itemVacio(1), titulo: `Ítem 1 - ${sol.descripcion_muestra || "Descripción de la muestra a ensayar"}`, filas: [{ ...filaVacia(), cantidad: "" }] }];

  const hoy = hoyBogota();
  const hoja = {
    enc: { titulo: "Oferta de servicios", lab: T.encabezado_laboratorio.join("\n"), cotLabel: "Cotización No.", numero: cot ? `${cot.numero_cotizacion}V${cot.version}` : "Pendiente",
      fechaLabel: "Fecha de emisión:", fecha: cot?.fecha_emision || hoy, codigoLabel: "Código", codigo: plantilla.codigo_formato, aprobLabel: "Aprobación", aprob: plantilla.fecha_aprobacion_formato, verLabel: "Versión", version: String(plantilla.version_formato) },
    t1: "1. Datos del cliente",
    datos: [["Cliente", c.nombre, "Departamento", c.departamento], ["NIT / C.C.", c.cedula_nit, "Persona de contacto", c.nombre_contacto], ["Dirección", c.direccion, "Clasificación/Tipología", tip?.nombre],
      ["Ciudad", c.ciudad, "Correo electrónico", c.correo], ["Cargo", c.cargo, "Celular y/o Teléfono", c.telefono],
      ["Validez de la oferta", cot?.fecha_validez || `${hoy.slice(0, 4)}-12-31`, "Entrega de resultados", `${cot?.plazo_entrega_dias_habiles || 15} días hábiles contados a partir de la fecha de recepción de la muestra`]].map((f) => f.map((v) => String(v ?? ""))),
    t2: "2. Propuesta técnica y económica",
    cab: ["Código de referencia", "Ensayo", "Unidades", "Método", "Técnica", "Cantidad", "Valor unitario", "Costo del ensayo"],
    items,
    obsPropTitulo: "Observaciones de la propuesta técnica y económica", subtotalLabel: "Subtotal", totalLabel: "Total", subtotal: "", total: "",
    obsProp: cot?.observaciones_propuesta ?? (filas.some((x) => x.tercerizado) ? T.observacion_tercerizado : ""),
    obsServTitulo: "Observaciones del servicio", obsServ: plano(cot?.observaciones_servicio || OBS_SERVICIO_TEXTO || T.observaciones_servicio.join("\n")),
    elabTitulo: "Elaborada y emitida por", linea: "______________________________", firmante: [elaborador?.nombre, cargo1, cargo2].filter(Boolean).join("\n"),
    aceptoTitulo: T.titulo_acepto, nombreLabel: "Nombre", firmaLabel: "Firma de aceptación", ccLabel: "C.C.", nombre: String(c.nombre || ""), cc: String(c.cedula_nit || ""),
    anexoTitulo: "3. Anexo de cotizaciones",
    anexos: T.secciones.map((s) => ({ titulo: s.titulo, texto: s.lineas.map(plano).join("\n") })),
  };
  return c.tipo_usuario === "interno" ? sinCobro(hoja) : hoja;
}

/** Acepta del navegador solo textos, con la misma forma de la hoja y limites de tamano. */
export function normalizarHoja(nueva, base) {
  const texto = (v, b) => String(v ?? b ?? "").slice(0, 6000);
  const forma = (v, b) => {
    if (typeof b === "string") return texto(v, b);
    if (Array.isArray(b)) return b.map((x, i) => forma(v?.[i], x));
    return Object.fromEntries(Object.entries(b).map(([k, x]) => [k, forma(v?.[k], x)]));
  };
  const h = forma(nueva, base);
  const items = Array.isArray(nueva?.items) && nueva.items.length ? nueva.items.slice(0, 20) : base.items;
  h.items = items.map((it, i) => ({
    ...forma(it, { ...itemVacio(i + 1), filas: [] }),
    filas: (Array.isArray(it.filas) ? it.filas.slice(0, 60) : []).map((x) => forma(x, { ...filaVacia(), cantidad: "", unidad: "" })),
  }));
  h.sinCobro = !!base.sinCobro;
  return h;
}
export { moneda };
