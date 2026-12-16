/** Formato CAT-ST-MI-F-002 (Recepcion de muestras) como rejilla de celdas. Lo usan el PDF y el editor. */
const ANCHOS = [13, 22, 17, 17, 16, 14, 15, 13, 18, 11, 9, 8, 8];
export const LETRAS = "ABCDEFGHIJKLM";
export const PREESTABLECIDAS = ["Recipientes de recolección inadecuados.", "Envase roto, abierto o agujereado.", "Evidencias visibles de microrganismos.", "Evidencias de fermentación.",
  "Cantidad de muestra sea insuficiente.", "Falta de información o incongruencias en la identificación de los recipientes.", "Otro (explique la situación presentada):"];
const CONDICIONES = `El solicitante al firmar la presente acta de recepción de muestras acepta lo siguiente:
1. Que a las muestras se le realicen todos los ensayos de acuerdo al ítem de la cotización indicado en el presente formato y los mismos sean reportados en el respectivo informe de resultados.
2. Que la totalidad de la información registrada a las muestras sea reportada en el respectivo informe de resultados.
3. Todas las observaciones y anexos descritos en el formato Oferta de servicios CAT–ST–OC–F–002 correspondiente a la versión de la cotización aceptada.`;

const c = (v, s = 1, k = "", x = {}) => ({ v: String(v ?? ""), s, k, ...x });
export function filas002(d) {
  const barra = (t) => [c(t, 13, "barra")];
  const par = (a, va, b, vb) => [c(a, 2, "rot"), c(va, 3), c(b, 2, "rot"), c(vb, 6)];
  const cab = ["Código de muestra", "Municipio de recolección", "Dirección de toma de muestra", "Lugar de toma de muestra", "Muestra recolectada por", "Procedimiento de muestreo", "Tipo de muestra", "Matriz de la muestra", "Fecha y hora de recolección", "Cotización", "Ítem de la cotización"];
  return [
    [c("", 1, "", { r: 4, img: "logo" }), c("RECEPCIÓN DE MUESTRAS", 12, "tit")],
    [c("CENTRO AGROTURÍSTICO – SAN GIL, SANTANDER", 12, "tit")],
    [c("LABORATORIO LABFICAT", 12, "tit")],
    [c("CÓDIGO\nCAT–ST–MI–F–002", 4, "tit"), c("APROBACIÓN\n2022-04-01", 5, "tit"), c("VERSIÓN:\n2", 3, "tit")],
    barra("Datos del solicitante"),
    par("Solicitante", d.solicitante, "Departamento", d.departamento), par("NIT / C.C.", d.nit, "Contacto", d.contacto),
    par("Dirección", d.direccion, "Teléfono", d.telefono), par("Ciudad", d.ciudad, "Correo electrónico", d.correo),
    barra("Datos de la muestra"),
    [...cab.map((t) => c(t, 1, "rot")), c("Observaciones*", 2, "rot")],
    [c(d.codigo, 1, "fuerte"), ...[d.municipio, d.direccion_toma, d.lugar_toma, d.recolectada_por, d.procedimiento, d.tipo, d.matriz, d.fecha_recoleccion, d.cotizacion, d.item].map((v) => c(v)), c(d.observaciones, 2)],
    [c("*Observaciones preestablecidas", 7, "barra"), c("Condiciones del servicio", 6, "barra")],
    ...PREESTABLECIDAS.map((t, i) => [c(i + 1), c(t, 6), ...(i === 0 ? [c(CONDICIONES, 6, "izq", { r: 7 })] : [])]),
    [c("Quien entrega las muestras", 2, "rot"), c(d.entrega_nombre, 5), c("Fecha y hora de recepción de muestras", 2, "rot"), c(d.fecha_recepcion, 4)],
    [c("C.C.", 2, "rot"), c(d.entrega_cc, 5), c("Quien recibe las muestras", 2, "rot"), c(d.recibe_nombre, 4)],
    [c("Firma", 2, "rot"), c("", 5, "", { img: "firmaCliente" }), c("Firma", 2, "rot"), c("", 4, "", { img: "firmaLab" })],
  ];
}

const esc = (s) => String(s).replace(/[&<>"]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[x]));
export function tabla002(filas, { editor = false, imagenes = {} } = {}) {
  const total = ANCHOS.reduce((a, b) => a + b, 0);
  const cols = `${editor ? '<col style="width:3%">' : ""}${ANCHOS.map((a) => `<col style="width:${(a / total) * (editor ? 97 : 100)}%">`).join("")}`;
  const letras = editor ? `<tr><th></th>${[...LETRAS].map((l) => `<th>${l}</th>`).join("")}</tr>` : "";
  return `<table><colgroup>${cols}</colgroup>${letras}${filas.map((f, i) => `<tr>${editor ? `<th>${i + 1}</th>` : ""}${f.map((x, j) => `<td class="${x.k}" colspan="${x.s}" rowspan="${x.r || 1}">${
    x.img ? (imagenes[x.img] ? `<img class="${x.img}" src="${imagenes[x.img]}" alt="">` : "") : editor ? `<div contenteditable="plaintext-only" data-p="${i}.${j}">${esc(x.v)}</div>` : `<div>${esc(x.v)}</div>`}</td>`).join("")}</tr>`).join("")}</table>`;
}
export const ESTILOS002 = `@page{size:Letter landscape;margin:12mm 10mm}
body{margin:0;font-family:Calibri,Carlito,Arial,sans-serif;font-size:7.4pt;color:#000}
table{width:100%;border-collapse:collapse;table-layout:fixed;background:#fff}
td{border:.6pt solid #000;text-align:center;vertical-align:middle;padding:1.5pt 2pt;height:11pt;overflow-wrap:break-word}
td div{white-space:pre-wrap;min-height:9pt}
.tit{font-weight:bold}.fuerte{font-weight:bold}.izq{text-align:left}
.barra,.rot{background:#39a900;color:#fff;font-weight:bold;-webkit-print-color-adjust:exact}
.logo{max-width:100%;max-height:44pt}.firmaCliente,.firmaLab{max-height:34pt;max-width:90%}
th{background:#f3f3f3;border:.4pt solid #bbb;font-weight:normal;font-size:6pt;color:#444}
[contenteditable]{outline:0;cursor:cell}[contenteditable]:focus{box-shadow:inset 0 0 0 1pt #107c41;background:#fff;color:#000}`;
