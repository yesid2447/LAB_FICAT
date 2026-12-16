/**
 * Formato 0039 (CAT–ST–OC–F–002). UNA sola plantilla para la hoja editable (navegador) y para el PDF (servidor),
 * con las medidas en puntos tomadas del PDF oficial (Carta 612x792).
 */
export const ANCHOS = [52.2, 105.6, 84.8, 87.9, 87.8, 44.1, 44, 44.1]; // columnas A..H

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const marcas = (s) => esc(s).replace(/°/g, '<b class="r">°</b>').replace(/Simbolog[ií]a:/g, "<b><i><u>$&</u></i></b>");

export function num(v) {
  let s = String(v ?? "").replace(/[$\s]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}
export const moneda = (n) => "$ " + Math.round(n).toLocaleString("es-CO");
export const cantidad = (n) => Number(n).toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Valores calculados. Un texto escrito en la celda (no vacio) tiene prioridad sobre el calculo. */
export function calcular(h) {
  const r = {};
  let sub = 0;
  h.items.forEach((it, i) => {
    let costoItem = 0;
    it.filas.forEach((f, j) => {
      const auto = f.cantidad !== "" && f.valor !== "" ? Math.round(num(f.cantidad) * num(f.valor)) : 0;
      r[`items.${i}.filas.${j}.costo`] = f.cantidad !== "" && f.valor !== "" ? moneda(auto) : "";
      costoItem += f.costo ? num(f.costo) : auto;
    });
    r[`items.${i}.costoItem`] = moneda(costoItem);
    sub += it.costoItem ? num(it.costoItem) : costoItem;
  });
  r.subtotal = moneda(sub);
  r.total = moneda(h.subtotal ? num(h.subtotal) : sub);
  return r;
}
export const totalHoja = (h) => num(h.total || calcular(h).total);

export const filaVacia = () => ({ id_servicio: "", codigo: "", ensayo: "", unidad: "%", metodo: "", tecnica: "", cantidad: "1,00", valor: "", costo: "" });
export const itemVacio = (n) => ({ titulo: `Ítem ${n} - Descripción de la muestra a ensayar`, filas: [filaVacia()], costoLabel: "Costo del ítem", costoItem: "" });

/** Llena una fila con un ensayo del catalogo. */
export function filaDeCatalogo(c, previa = {}) {
  const cant = previa.cantidad || "1,00";
  return { ...filaVacia(), id_servicio: String(c._id), codigo: c.codigo_referencia || "*", ensayo: `${c.nombre}${c.tercerizado ? "**" : ""}${c.acreditado_res1619 ? "°" : ""}`,
    unidad: c.unidad || "%", metodo: c.metodologia || "", tecnica: c.tecnica || "", cantidad: cant, valor: moneda(c.precio || 0) };
}

/* ---------- Dibujo ---------- */
export function cuerpoHoja(h, o = {}) {
  const auto = calcular(h);
  const ancho = (a, b) => ANCHOS.slice(a, b + 1).reduce((s, x) => s + x, 0).toFixed(1);
  // celda editable
  const t = (p, v, extra = "") => `<span class="t${extra}" data-p="${p}"${o.editor ? ' contenteditable="plaintext-only" spellcheck="false"' : ""}>${o.editor ? esc(v) : marcas(v)}</span>`;
  const calc = (p, v) => (o.sinPrecios ? t(p, "") : t(p, v || auto[p], o.editor && v ? " manual" : " calc"));
  const c = (a, b, html, cls = "") => `<div class="c ${cls}" style="width:${ancho(a, b)}pt">${html}</div>`;
  const f = (alto, html, cls = "", attr = "") => `<div class="f ${cls}" style="min-height:${alto}pt"${attr}>${html}</div>`;
  const barra = (alto, p, v, cls = "") => f(alto, c(0, 7, t(p, v), "v b " + cls));
  const bloque = (alto, p, v) => f(alto, c(0, 7, t(p, v), "txt"));

  const x0 = [0, 52.2, 157.8, 242.6, 330.5, 418.3, 462.4, 506.4];
  const abs = (col, fin, top, size, p, v, cls = "") => `<div class="abs ${cls}" style="left:${x0[col]}pt;width:${ancho(col, fin)}pt;top:${top}pt;font-size:${size}pt;line-height:${size + 1.4}pt">${t(p, v)}</div>`;
  const e = h.enc;
  const encabezado = `<div class="enc">
    ${o.logo ? `<img class="logo" src="${o.logo}" alt="">` : ""}
    <div class="caja" style="left:${x0[4]}pt;width:${ancho(4, 7)}pt"></div>
    ${abs(1, 3, 3, 9.6, "enc.titulo", e.titulo, "bi u")}
    ${abs(1, 3, 22.2, 4.8, "enc.lab", e.lab, "bi pre lab")}
    ${abs(4, 5, 0.9, 6.7, "enc.cotLabel", e.cotLabel, "bi")}${abs(4, 5, 15.9, 6.7, "enc.numero", e.numero, "b r")}
    ${abs(4, 5, 29.6, 6.7, "enc.fechaLabel", e.fechaLabel, "bi")}${abs(4, 5, 44.3, 6.7, "enc.fecha", e.fecha, "b r")}
    ${abs(6, 7, 5.4, 4.8, "enc.codigoLabel", e.codigoLabel, "b")}${abs(6, 7, 11.7, 4.8, "enc.codigo", e.codigo, "b")}
    ${abs(6, 7, 24.2, 4.8, "enc.aprobLabel", e.aprobLabel, "b")}${abs(6, 7, 30.4, 4.8, "enc.aprob", e.aprob, "b")}
    ${abs(6, 7, 42.9, 4.8, "enc.verLabel", e.verLabel, "b")}${abs(6, 7, 49.1, 4.8, "enc.version", e.version, "b")}
  </div>`;

  const datos = h.datos.map((d, i) => f(6.95, c(0, 0, t(`datos.${i}.0`, d[0]), "v b") + c(1, 2, t(`datos.${i}.1`, d[1])) + c(3, 3, t(`datos.${i}.2`, d[2]), "v b") + c(4, 7, t(`datos.${i}.3`, d[3])))).join("");

  const items = h.items.map((it, i) => {
    const filas = it.filas.map((x, j) => {
      const p = `items.${i}.filas.${j}`;
      return f(j === 0 ? 13.6 : 6.95, ["codigo", "ensayo", "unidad", "metodo", "tecnica", "cantidad", "valor"].map((k, n) => c(n, n, t(`${p}.${k}`, o.sinPrecios && (k === "cantidad" || k === "valor") ? "" : x[k]))).join("")
        + c(7, 7, calc(`${p}.costo`, x.costo)), "fila", ` data-fila="${i}.${j}"`);
    }).join("");
    return barra(6.95, `items.${i}.titulo`, it.titulo)
      + f(13.9, h.cab.map((v, n) => c(n, n, t(`cab.${n}`, v), "v b med")).join(""))
      + filas
      + (o.editor ? `<div class="solo-editor"><button type="button" data-acc="addFila" data-i="${i}">+ Agregar ensayo</button>${h.items.length > 1 ? `<button type="button" data-acc="delItem" data-i="${i}">✕ Quitar ítem</button>` : ""}</div>` : "")
      + f(6.95, c(0, 5, "", "v") + c(6, 6, t(`items.${i}.costoLabel`, it.costoLabel), "v b") + c(7, 7, calc(`items.${i}.costoItem`, it.costoItem)));
  }).join("");

  const firmaCli = o.firmaCliente ? `<img class="firma-cli" src="${o.firmaCliente}" alt="">` : "";
  return `<div class="hoja">
  ${encabezado}
  ${barra(10.8, "t1", h.t1, "bi")}${datos}
  ${barra(10.8, "t2", h.t2, "bi")}
  ${items}
  ${o.editor ? '<div class="solo-editor"><button type="button" data-acc="addItem">+ Agregar ítem (otra muestra)</button></div>' : ""}
  ${f(6.95, c(0, 5, t("obsPropTitulo", h.obsPropTitulo), "v b") + c(6, 6, t("subtotalLabel", h.subtotalLabel), "v b") + c(7, 7, calc("subtotal", h.subtotal)))}
  ${f(6.95, c(0, 5, t("obsProp", h.obsProp), "b izq pre") + c(6, 6, t("totalLabel", h.totalLabel), "v b") + c(7, 7, calc("total", h.total)))}
  ${barra(6.95, "obsServTitulo", h.obsServTitulo)}${bloque(39.8, "obsServ", h.obsServ)}
  ${barra(6.95, "elabTitulo", h.elabTitulo)}
  <div class="f elab"><div class="c" style="width:550.5pt">
    ${o.firmaLab ? `<img class="firma-lab" src="${o.firmaLab}" alt="">` : ""}
    <div class="firmante">${t("linea", h.linea)}${t("firmante", h.firmante, " pre")}</div></div></div>
  ${barra(6.95, "aceptoTitulo", h.aceptoTitulo)}
  ${f(6.95, c(0, 1, t("nombreLabel", h.nombreLabel), "v b") + c(2, 7, t("nombre", o.acepta?.nombre ?? h.nombre)))}
  ${f(6.95, c(0, 1, t("firmaLabel", h.firmaLabel), "v b") + c(2, 7, firmaCli))}
  ${f(6.95, c(0, 1, t("ccLabel", h.ccLabel), "v b") + c(2, 7, t("cc", o.acepta?.cc ?? h.cc)))}
  ${barra(9.4, "anexoTitulo", h.anexoTitulo)}
  ${h.anexos.map((a, i) => barra(6.95, `anexos.${i}.titulo`, a.titulo) + bloque([67.8, 52.7, 55.6, 41.7, 34.4][i] || 34.4, `anexos.${i}.texto`, a.texto)).join("")}
  </div>`;
}

export const ESTILOS = `
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: Calibri, Carlito, "Liberation Sans", Arial, sans-serif; font-size: 5.3pt; line-height: 6.4pt; color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.hoja { width: 550.5pt; border-left: .5pt solid #000; position: relative; background: #fff; }
.enc { height: 59.1pt; position: relative; }
.enc .caja { position: absolute; top: 0; height: 59.1pt; border-top: .5pt solid #000; border-right: .5pt solid #000; }
.logo { position: absolute; left: -.2pt; top: -.3pt; width: 58.8pt; height: 52.9pt; }
.abs { position: absolute; text-align: center; }
.abs .t { display: block; }
.lab { line-height: 6.25pt !important; }
.f { display: flex; width: 550.5pt; break-inside: avoid; }
.c { display: flex; flex-direction: column; justify-content: flex-end; align-items: stretch; text-align: center; border-right: .5pt solid #000; border-bottom: .5pt solid #000; padding: 0 1pt; overflow: hidden; overflow-wrap: anywhere; }
.c .t { display: block; min-height: 6.4pt; }
.fila .c { justify-content: center; }
.v { background: #39a900; color: #fff; justify-content: center; }
.med { justify-content: center; }
.b { font-weight: bold; } .bi { font-weight: bold; font-style: italic; } .u { text-decoration: underline; }
.r { color: #e00; } .pre { white-space: pre-wrap; } .izq { text-align: left; }
.txt { justify-content: center; text-align: left; padding: 2pt 1pt; }
.txt .t { white-space: pre-wrap; line-height: 6.95pt; }
.elab { min-height: 88pt; }
.elab .c { position: relative; justify-content: flex-end; font-weight: bold; }
.elab .t { line-height: 6.95pt; }
.firmante { position: relative; }
.firma-lab { position: absolute; left: 256.2pt; top: 40.1pt; width: 51.4pt; height: 33.1pt; }
.firma-cli { display: block; margin: 0 auto; max-height: 22pt; max-width: 180pt; }
`;

/** Documento completo para el PDF. */
export const documentoHoja = (h, o) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
@page { size: Letter; margin: 57.5pt 0 40pt 0; } ${ESTILOS} .hoja { margin-left: 30.1pt; }
</style></head><body>${cuerpoHoja(h, { ...o, editor: false })}</body></html>`;
