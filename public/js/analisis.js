/** Pantallas de la etapa 6: cola, avance y validacion de una muestra, y orden de servicios (F-003). */
const ESTADO = { en_cola: "En turno", en_analisis: "En análisis", por_validar: "Por validar", validada: "Validada", rechazada: "Rechazada" };

export function pantallasAnalisis({ api, marco, act, avisar, e, fecha, yo, panelInforme }) {
  const $ = (s) => document.querySelector(s);
  const todos = (s) => [...document.querySelectorAll(s)];
  const lab = () => yo().rol !== "Analista";
  const vacio = (t) => `<div class="vacio">${t}</div>`;
  const opciones = (lista, sel) => lista.map((x) => `<option ${x === sel ? "selected" : ""}>${x}</option>`).join("");
  const personas = (lista, sel) => `<option value="">—</option>${lista.map((u) => `<option value="${u._id}" ${String(u._id) === String(sel) ? "selected" : ""}>${e(u.nombre)}</option>`).join("")}`;

  async function cola() {
    const l = await api("/cola");
    marco("#/cola", `<h1>Cola de muestras</h1><p class="mini">Por orden de llegada.</p>${l.length ? `<div class="tarjeta tabla-scroll"><table><thead><tr><th>Turno</th><th>Código</th><th>Muestra</th><th>Recepción</th><th>Avance</th><th>Estado</th></tr></thead><tbody>${l.map((m, i) => `<tr><td>${i + 1}</td><td><a href="#/analisis/${m._id}"><b>${e(m.codigo)}</b></a></td><td>${e(m.tipo)} · ${e(m.matriz)}</td><td>${fecha(m.fecha)}</td><td>${m.hechos}/${m.total}${m.mios ? ` · <b>${m.mios} suyos</b>` : ""}</td><td>${ESTADO[m.estado]}</td></tr>`).join("")}</tbody></table></div>` : vacio("No hay muestras en turno.")}`);
  }

  async function analisis(id) {
    const m = await api("/analisis/" + id);
    const abierta = m.ensayos.some((p) => p.editable);
    const celda = (p, i) => `<tr data-i="${i}"><td>${m.estado === "por_validar" && lab() ? `<input type="checkbox" class="dev" checked style="width:auto" aria-label="Devolver ${e(p.nombre)}"> ` : ""}${e(p.nombre)}<div class="mini">${e(p.tecnica)} ${e(p.metodo)}</div></td>
      <td>${lab() && p.editable ? `<select data-k="responsable">${personas(m.equipo, p.responsable)}</select>` : e(p.responsable_nombre || "sin asignar")}</td>
      <td>${p.editable ? `<input data-k="resultado" value="${e(p.resultado)}" aria-label="Resultado">` : e(p.resultado || "—")}</td>
      <td>${p.editable ? `<input data-k="unidad" value="${e(p.unidad_resultado)}" size="6" aria-label="Unidad">` : e(p.unidad_resultado || "")}</td>
      <td>${p.editable ? `<select data-k="estado">${opciones(["-", "En proceso", "Analizada"], p.estado)}</select>` : e(p.estado)}</td></tr>`;
    const devol = m.devoluciones.length ? `<div class="tarjeta"><h2>Devoluciones (${m.devoluciones.length} de ${m.maximo})</h2>${m.devoluciones.map((d) => `<p><b>V${d.version}</b> ${e(d.motivo)} <span class="mini">${e(d.nombre)} · ${fecha(d.fecha)}<br>${d.resultados.map((r) => `${e(r.nombre)}: ${e(r.resultado || "—")} ${e(r.unidad || "")}`).join("; ")}</span></p>`).join("")}</div>` : "";
    marco("#/cola", `<div class="cab"><div><span class="numero-cot">${e(m.codigo)}</span><div class="mini">${e(m.tipo)} · ${e(m.matriz)} · ${ESTADO[m.estado]} · versión ${m.version}</div></div><a class="boton" href="#/cola">Volver</a></div>
      <div id="informe"></div>
      <form id="av"><div class="tarjeta tabla-scroll"><table><thead><tr><th>Ensayo</th><th>Responsable</th><th>Resultado</th><th>Unidad</th><th>Estado</th></tr></thead><tbody id="ens">${m.ensayos.map(celda).join("")}</tbody></table></div>
      ${abierta ? `<div class="tarjeta"><h2>Avance</h2><div class="rejilla"><div><label>Etapa</label><input name="etapa" list="etapas"><datalist id="etapas">${["Preparación", "Análisis", "Cálculo de resultados", "Revisión"].map((x) => `<option value="${x}">`).join("")}</datalist></div>
        <div><label>Fecha</label><input name="fecha" type="date" value="${new Date().toLocaleDateString("en-CA", { timeZone: "America/Bogota" })}"></div><div><label>Observaciones</label><input name="observaciones"></div></div><button class="primario" id="gu">Guardar avance</button></div>` : ""}</form>
      ${lab() && ["en_cola", "en_analisis", "por_validar"].includes(m.estado) ? `<div class="tarjeta"><h2>${m.estado === "por_validar" ? "Validación" : "Rechazo anticipado"}</h2><textarea id="mot" rows="2" aria-label="Motivo" placeholder="Motivo (para devolver o rechazar)"></textarea><div class="acciones">${m.estado === "por_validar" ? `<button class="primario" data-v="validar">Validar resultados</button><button data-v="devolver">Devolver (nueva versión)</button>` : ""}<button data-v="rechazar">Rechazar muestra</button></div>${m.estado === "por_validar" ? `<p class="mini">Al devolver, se repiten los ensayos marcados.</p>` : ""}</div>` : ""}
      ${devol}<div class="tarjeta"><h2>Bitácora</h2>${m.bitacora.length ? [...m.bitacora].reverse().map((b) => `<p><b>${e(b.etapa)}</b> ${e(b.observaciones)} <span class="mini">${e(b.fecha_etapa)} · ${e(b.nombre)} (${e(b.rol)})</span></p>`).join("") : `<p class="mini">Sin registros.</p>`}</div>`);
    await panelInforme(id, $("#informe"));
    const tocados = {};
    $("#ens").oninput = (ev) => { const k = ev.target.dataset.k; if (k) (tocados[ev.target.closest("tr").dataset.i] ||= {})[k] = ev.target.value; };
    if (abierta) $("#av").onsubmit = (ev) => { ev.preventDefault(); act($("#gu"), async () => { const r = await api("/analisis/" + id, { method: "PUT", body: { ...Object.fromEntries(new FormData(ev.target)), ensayos: tocados } }); avisar(r.msg); analisis(id); }); };
    todos("[data-v]").forEach((b) => (b.onclick = () => {
      if (b.dataset.v === "rechazar" && !confirm("¿Rechazar la muestra y enviar la constancia al cliente?")) return;
      act(b, async () => { const sel = todos(".dev:checked").map((x) => Number(x.closest("tr").dataset.i));
        if (b.dataset.v === "devolver" && !sel.length) throw new Error("Marque al menos un ensayo para devolver");
        const r = await api(`/analisis/${id}/validar`, { method: "POST", body: { accion: b.dataset.v, motivo: $("#mot").value, ensayos: sel } }); avisar(r.msg); analisis(id); });
    }));
  }

  async function orden() {
    const d = await api("/orden");
    const th = (t, extra = "") => `<th ${extra} style="border:1px solid #bbb;background:#39a900;color:#fff;padding:4px">${t}</th>`;
    const td = (t) => `<td style="border:1px solid #bbb;padding:3px">${t}</td>`;
    const par = (f, c) => !c ? td("") + td("-") : ["por_validar", "validada"].includes(f.estado) ? td(e(c.nombre)) + td(e(c.estado))
      : td(`<select data-m="${f._id}" data-i="${c.i}" data-k="responsable" style="min-width:8rem">${personas(d.equipo, c.responsable)}</select>`) + td(`<select data-m="${f._id}" data-i="${c.i}" data-k="estado" style="min-width:7rem">${opciones(d.estados, c.estado)}</select>`);
    marco("#/orden", `<div class="cab"><h1>Orden de servicios</h1><a class="boton primario" href="/api/orden.xlsx">Descargar Excel</a></div><p class="mini">CAT–ST–MI–F–003. Asigne responsable y estado; se guarda al cambiar. Los resultados se escriben abriendo el código.</p>
      ${d.filas.length ? `<div class="tarjeta" style="overflow:auto;max-height:70vh"><table style="font-size:.75rem;border-collapse:collapse;white-space:nowrap"><thead><tr>${["Fecha de ingreso", "Código", "Tipo", "Matriz"].map((t) => th(t, 'rowspan="2"')).join("")}${d.ensayos.map((n, i) => th(`${i + 1}. ${e(n)}`, 'colspan="2"')).join("")}${["Otros ensayos", "Realizado por", "Supervisado por", "Observaciones"].map((t) => th(t, 'rowspan="2"')).join("")}</tr><tr>${d.ensayos.map(() => th("Responsable") + th("Estado")).join("")}</tr></thead>
      <tbody>${d.filas.map((f) => `<tr>${td(f.fecha)}${td(`<a href="#/analisis/${f._id}">${e(f.codigo)}</a>`)}${td(e(f.tipo))}${td(e(f.matriz))}${f.celdas.map((c) => par(f, c)).join("")}${td(f.otros.map((o) => `${e(o.ensayo)} (${e(o.estado)})`).join("<br>"))}${td(e(f.realizado))}${td(e(f.supervisado))}<td contenteditable="plaintext-only" data-obs="${f._id}" style="border:1px solid #bbb;min-width:10rem">${e(f.observaciones)}</td></tr>`).join("")}</tbody></table></div>` : vacio("No hay muestras en análisis.")}`);
    todos("select[data-m]").forEach((s) => (s.onchange = async () => {
      try { const r = await api("/analisis/" + s.dataset.m, { method: "PUT", body: { ensayos: { [s.dataset.i]: { [s.dataset.k]: s.value } } } }); avisar(r.msg); }
      catch (x) { avisar(x.message, "error"); }
      orden();
    }));
    todos("[data-obs]").forEach((c) => { const antes = c.textContent; c.onblur = () => { if (c.textContent !== antes) api(`/orden/${c.dataset.obs}`, { method: "PUT", body: { observaciones: c.textContent } }).then(() => avisar("Guardado")).catch((x) => avisar(x.message, "error")); }; });
  }

  return [[/^#\/cola$/, cola], [/^#\/analisis\/([a-f0-9]{24})/, analisis], [/^#\/orden$/, orden]];
}
