import crypto from "crypto";
import { PDFDocument } from "@cantoo/pdf-lib";

/** Clave del cliente: documento o NIT sin puntos, guiones ni digito de verificacion. */
export const claveDocumento = (doc) => String(doc || "").trim().replace(/-\d$/, "").replace(/[^0-9A-Za-z]/g, "");

export async function protegerPdf(buffer, documento) {
  const clave = claveDocumento(documento);
  if (!clave) throw new Error("El cliente no tiene documento registrado");
  const d = await PDFDocument.load(buffer);
  d.encrypt({ userPassword: clave, ownerPassword: crypto.randomBytes(24).toString("hex"), permissions: { printing: "highResolution", copying: true } });
  return Buffer.from(await d.save());
}

/** Adjunto para el CLIENTE: si no se puede proteger, no se envia el archivo (nunca sale sin clave). */
export async function adjuntoCliente(nombre, buffer, documento) {
  try {
    return { adjuntos: [{ nombre, buffer: await protegerPdf(buffer, documento) }],
      nota: "El archivo está protegido. La clave es su número de documento o NIT registrado, sin puntos, guiones ni dígito de verificación." };
  } catch (e) {
    console.error("No se pudo proteger el PDF:", e.message);
    return { adjuntos: [], nota: "Para ver el archivo ingrese al sistema." };
  }
}
