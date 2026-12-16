/** Informe de resultados PROVISIONAL, armado sobre el F-003 mientras llega el formato oficial. */
import { htmlAPdf } from "./pdf.js";
import { logoSena, firmaPrincipal } from "./recepcion.js";
import { esc, hoyBogota } from "../helpers/utils.js";

export async function pdfInforme(m, cliente, { realizado, supervisado, version, firmar }) {
  const logo = logoSena(), lab = await firmaPrincipal();
  const fila = (a, b, c, d) => `<tr><th>${a}</th><td>${esc(b)}</td><th>${c}</th><td>${esc(d)}</td></tr>`;
  const f = (d) => hoyBogota(d).split("-").reverse().join("/");
  return htmlAPdf(`<!doctype html><meta charset="utf-8"><style>@page{size:Letter;margin:14mm}body{font-family:Calibri,Carlito,Arial,sans-serif;font-size:9.5pt;margin:0}
  table{width:100%;border-collapse:collapse;margin-bottom:8pt}td,th{border:.6pt solid #000;padding:3pt 5pt;text-align:center;overflow-wrap:break-word}th{background:#39a900;color:#fff;-webkit-print-color-adjust:exact}
  .cab td{font-weight:bold}.cab img{max-height:46pt}</style><body>
  <table class="cab"><tr><td rowspan="3" style="width:14%">${logo ? `<img src="${logo}" alt="">` : ""}</td><td colspan="3">INFORME DE RESULTADOS (formato provisional)</td></tr><tr><td colspan="3">CENTRO AGROTURÍSTICO – SAN GIL, SANTANDER · LABORATORIO LABFICAT</td></tr><tr><td>Base: CAT–ST–MI–F–003</td><td>Emisión: ${f(new Date())}</td><td>Informe V${version}</td></tr></table>
  <table>${fila("Solicitante", cliente.nombre, "NIT / C.C.", cliente.cedula_nit)}${fila("Código de muestra", m.codigo, "Fecha de ingreso", f(m.fecha_recepcion))}${fila("Tipo de muestra", m.tipo, "Matriz de la muestra", m.matriz)}</table>
  <table><tr><th>Ensayo</th><th>Método</th><th>Técnica</th><th>Resultado</th><th>Unidad</th></tr>${m.parametros.map((p) => `<tr><td>${esc(p.nombre)}</td><td>${esc(p.metodo || "-")}</td><td>${esc(p.tecnica || "-")}</td><td><b>${esc(p.resultado || "-")}</b></td><td>${esc(p.unidad_resultado || "-")}</td></tr>`).join("")}</table>
  <table>${fila("Realizado por", realizado, "Supervisado por", supervisado)}<tr><th>Observaciones</th><td colspan="3">${esc(m.informe?.observaciones || "-")}</td></tr></table>
  <table style="width:45%;margin-top:28pt"><tr><td style="height:52pt">${firmar && lab.imagen ? `<img src="${lab.imagen}" alt="" style="max-height:48pt;max-width:90%">` : ""}</td></tr><tr><td><b>${esc(lab.nombre)}</b><br>Laboratorista</td></tr></table></body>`);
}
