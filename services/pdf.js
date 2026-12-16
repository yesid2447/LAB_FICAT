import puppeteer from "puppeteer";
import fs from "fs";

let navegador;
async function getNavegador() {
  if (navegador?.connected) return navegador;
  navegador = await puppeteer.launch({
    headless: true,
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || (fs.existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });
  return navegador;
}

/** Convierte HTML en PDF tamano Carta (Puppeteer + Chromium). */
export async function htmlAPdf(html, { pie = true } = {}) {
  const page = await (await getNavegador()).newPage();
  try {
    await page.setContent(html, { waitUntil: "load" });
    return Buffer.from(await page.pdf({ format: "Letter", printBackground: true, preferCSSPageSize: true, displayHeaderFooter: pie, headerTemplate: "<span></span>",
      footerTemplate: `<style>#footer{padding:0 0 12pt 0!important}</style><div style="width:100%;text-align:right;padding-right:29pt;font-family:Calibri,Carlito,Arial;font-size:5.3pt"><span class="pageNumber"></span> de <span class="totalPages"></span></div>` }));
  } finally {
    await page.close();
  }
}
export const cerrarNavegador = async () => { if (navegador) await navegador.close(); };
