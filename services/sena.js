/** Usuarios del SENA: no pagan. El vinculo declarado lo confirma el laboratorista. */
export const VINCULOS = ["aprendiz", "instructor", "funcionario", "contratista"];
export const MSG_PENDIENTE = "Primero confirme o rechace el vínculo SENA de este cliente (en Solicitudes)";

/** Deja en $0 todos los valores de la hoja. El laboratorista puede editarlos despues. */
export function sinCobro(h) {
  h.items.forEach((it) => { it.costoItem = ""; it.filas.forEach((f) => { f.valor = "$ 0"; f.costo = ""; }); });
  h.subtotal = ""; h.total = ""; h.sinCobro = true;
  return h;
}
