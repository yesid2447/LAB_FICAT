/** Duracion de un "dia" del negocio. Oficial: 86400 s. Se puede acortar con SEGUNDOS_POR_DIA en el .env; la logica no cambia. */
export const diaMs = () => (Number(process.env.SEGUNDOS_POR_DIA) || 86400) * 1000;
export const diasTranscurridos = (desde) => Math.floor((Date.now() - new Date(desde).getTime()) / diaMs());

/** Plazo de reclamacion: 5 dias calendario, hasta el final del quinto dia (hora de Colombia). */
export function venceReclamo(desde, n = 5) {
  const d = new Date(desde.getTime() + n * diaMs());
  if (diaMs() < 864e5) return d;   // modo de prueba con dias cortos
  return new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota" }).format(d)}T23:59:59-05:00`);
}
