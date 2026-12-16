/** Las 19 columnas de ensayos del formato CAT-ST-MI-F-003 (en su orden) y como reconocerlas por nombre. */
export const ENSAYOS = [["Humedad", /humedad/], ["Cenizas", /ceniza/], ["Grasas", /grasa/], ["Proteína", /protein/], ["Fenoles Totales", /fenol/], ["° Brix", /brix/], ["Sacarosa", /sacarosa/], ["Glucosa", /glucosa/],
  ["Fructosa", /fructosa/], ["Azúcares Reductores", /reductor/], ["Azúcares Totales", /azucares totales/], ["Hierro", /hierro/], ["Calcio", /calcio/], ["Arsénico", /arsenico/], ["Plomo", /plomo/],
  ["Azúcares totales UV-Vis", /azucares totales.*uv|uv.*azucares totales/], ["Capacidad Antioxidante", /antioxidante/], ["Colorantes", /colorante/], ["Sulfitos", /sulfito/]];
export const ESTADOS_ENSAYO = ["-", "En proceso", "Analizada"];

const plano = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Indice de la columna F-003 que corresponde a un ensayo, o -1 si no esta en el formato. */
export function columnaDe(p) {
  const t = plano(`${p.nombre} ${p.tecnica} ${p.metodo}`);
  if (/azucares totales/.test(plano(p.nombre)) && /uv|923\.09|espectrofot/.test(t)) return 15;
  const n = plano(p.nombre);
  return ENSAYOS.findIndex(([, re], i) => i !== 15 && re.test(n));
}
