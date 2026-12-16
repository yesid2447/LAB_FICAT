import nodemailer from "nodemailer";
import { Notificacion } from "../models/negocio.js";
import { esc } from "../helpers/utils.js";

let transporte;
const configurado = () => process.env.BREVO_API_KEY || (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);

/** Envio por HTTPS (Brevo). Sirve donde el hosting bloquea SMTP (p. ej. Render gratis). */
async function enviarPorBrevo({ para, asunto, html, adjuntos = [] }) {
  const remitente = process.env.MAIL_FROM || process.env.GMAIL_USER;
  const r = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { "api-key": process.env.BREVO_API_KEY, "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({ sender: { name: "LABFICAT SENA", email: remitente }, to: [{ email: para }], replyTo: { email: process.env.MAIL_REPLY_TO || remitente }, subject: asunto, htmlContent: html, ...(adjuntos.length ? { attachment: adjuntos.map((a) => ({ name: a.nombre, content: a.buffer.toString("base64") })) } : {}) }),
    signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`Brevo ${r.status}: ${(await r.text()).slice(0, 200)}`);
}

function getTransporte() {
  if (!transporte) transporte = nodemailer.createTransport({ service: "gmail", auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD } });
  return transporte;
}
export const urlSistema = (hash = "") => `${process.env.BASE_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:4500"}/${hash}`;

/** Bloque con los datos de contacto del laboratorio (van en los correos al cliente). */
const contactoLab = () => `
  <p style="color:#555;font-size:13px;margin-top:24px">Contacto del laboratorio:<br>
  ${esc(process.env.LAB_NOMBRE || "LABFICAT")}<br>
  ${esc(process.env.LAB_CORREO || "labficat@sena.edu.co")}${process.env.LAB_TELEFONO ? " · " + esc(process.env.LAB_TELEFONO) : ""}</p>`;

/**
 * Envia un correo (unico canal) y guarda una fila en Notificaciones.
 * El cuerpo es SOLO un aviso con enlace: nunca cedula, valores, resultados ni adjuntos.
 * Excepciones permitidas por diseno: clave inicial, codigos de verificacion y la cotizacion PDF en todos los correos a Produccion de Centro.
 * Modo simulado si faltan las claves de correo (imprime en consola).
 */
/** Fecha y hora al final del asunto: evita que el correo agrupe varios avisos en una sola conversacion. */
const sello = () => new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date()).replace(",", "");

export async function enviarCorreo({ para, asunto, titulo, parrafos = [], boton, tipo, id_cliente = null, id_usuario = null, tabla_referencia, id_referencia, incluirContacto = true, adjuntos = [] }) {
  asunto = `${asunto} · ${sello()}`;
  const html = `<div style="font-family:Arial,sans-serif;max-width:520px;color:#1b2a22">
    <h2 style="color:#2e7d00;margin:0 0 12px">${esc(titulo)}</h2>
    ${parrafos.map((p) => `<p style="line-height:1.5">${p}</p>`).join("")}
    ${boton ? `<p><a href="${esc(boton.url)}" style="background:#39a900;color:#fff;padding:10px 18px;border-radius:4px;text-decoration:none;display:inline-block">${esc(boton.texto)}</a></p>` : ""}
    ${incluirContacto ? contactoLab() : ""}</div>`;
  const noti = { tipo, id_cliente, id_usuario, destinatario_correo: para, canal: "correo", asunto, tabla_referencia, id_referencia: id_referencia ? String(id_referencia) : undefined };
  try {
    if (!configurado()) {
      console.log(`\n[CORREO SIMULADO] Para: ${para}\nAsunto: ${asunto}\n${html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")}\n${boton ? "Enlace: " + boton.url : ""}\n`);
      return await Notificacion.create({ ...noti, estado_envio: "simulado" });
    }
    if (process.env.BREVO_API_KEY) await enviarPorBrevo({ para, asunto, html, adjuntos });
    else await getTransporte().sendMail({
      from: `"LABFICAT SENA" <${process.env.GMAIL_USER}>`, to: para, subject: asunto, html,
      replyTo: process.env.MAIL_REPLY_TO || "labficat@sena.edu.co",
      attachments: adjuntos.map((a) => ({ filename: a.nombre, content: a.buffer })),
    });
    return await Notificacion.create({ ...noti, estado_envio: "enviado" });
  } catch (e) {
    console.error("Fallo el envio de correo:", e.message);
    return await Notificacion.create({ ...noti, estado_envio: "fallido", error: e.message });
  }
}
