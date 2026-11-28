/* Kassenbuch – Kontoauszug (CSV aus dem Online-Banking) importieren: Vorschau mit Kategorie-Vorschlag,
   wahrscheinlich doppelte Buchungen sind abgewählt. Braucht js/data.js, js/bankcsv.js, js/ui.js, js/backup.js. */
"use strict";

const IMPORT_MAX = 1000;   // mehr Zeilen auf einmal machen die Vorschau auf dem Handy zäh
let impRows = [];

/** CSV-Zeile → Import-Vorschlag {type, amount, date, note, cat, dup} */
function toCandidate(r) {
  const type = r.amount < 0 ? "out" : "in", amount = Math.abs(r.amount);
  const note = (r.payee || r.purpose || "").slice(0, 80);
  const own = r.cat && state.cats[type].some(([n]) => n === r.cat) ? r.cat : "";
  const cat = own || guessCategory(`${r.payee} ${r.purpose}`.trim(), type, state.entries, state.cats);
  return { type, amount, date: r.date, note, cat, dup: isLikelyDuplicate(state.entries, { type, amount, date: r.date }) };
}
function impRow(c, i) {
  const opts = state.cats[c.type].map(([n, ic]) => `<option value="${esc(n)}"${n === c.cat ? " selected" : ""}>${esc(ic)} ${esc(n)}</option>`).join("");
  return `<li class="${c.dup ? "dup" : ""}" data-i="${i}"><input type="checkbox" aria-label="Übernehmen"${c.dup ? "" : " checked"}>`
    + `<div class="txt"><div>${esc(c.note || "(ohne Text)")}</div>`
    + `<div class="mut">${fmtDate(c.date)}${c.dup ? " · schon vorhanden?" : ""}</div>`
    + `<select aria-label="Kategorie">${opts}</select></div>`
    + `<span class="amt ${c.type === "in" ? "in" : ""}">${c.type === "in" ? "+" : "−"}${fmt(c.amount)}</span></li>`;
}
function updateImpInfo() {
  const n = $("#impList").querySelectorAll("input:checked").length;
  $("#impOk").textContent = `${n} importieren`;
  $("#impOk").disabled = !n;
}
function showImport(rows) {
  impRows = rows.slice(0, IMPORT_MAX).map(toCandidate).sort((a, b) => b.date.localeCompare(a.date));
  const dups = impRows.filter((c) => c.dup).length;
  $("#impInfo").textContent = `${impRows.length} Umsätze gefunden${rows.length > IMPORT_MAX ? ` (die ersten ${IMPORT_MAX})` : ""}.`
    + (dups ? ` ${dups} davon sind wahrscheinlich schon erfasst und abgewählt.` : "")
    + " Kategorie bei Bedarf ändern.";
  $("#impList").innerHTML = impRows.map(impRow).join("");
  updateImpInfo();
  $("#imp").showModal();
}
$("#impList").addEventListener("change", updateImpInfo);
$("#impCancel").onclick = () => $("#imp").close();
$("#impOk").onclick = async () => {
  const chosen = [...$("#impList").querySelectorAll("li[data-i]")].filter((li) => li.querySelector("input").checked)
    .map((li) => ({ ...impRows[+li.dataset.i], cat: li.querySelector("select").value }));
  if (!chosen.length) return;
  await backup(currentJson(), "vor-import");   // Stand vor dem Import sichern
  const entries = chosen.map((c) => ({ id: uid(), type: c.type, amount: c.amount, cat: c.cat, note: c.note, date: c.date,
    repeat: "none", end: null, skip: [], schemaVersion: SCHEMA })).filter(isValid);
  $("#imp").close();
  cur = monthIdx(chosen.reduce((m, c) => (c.date > m ? c.date : m), chosen[0].date));
  view = "month";
  setState({ entries: [...state.entries, ...entries] });
  toast(`${entries.length} Buchungen importiert`);
};

$("#btnBank").onclick = () => $("#bankFile").click();
$("#bankFile").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  try {
    const { rows, error } = parseBankCsv(decodeBankFile(await f.arrayBuffer()));
    if (error) return toast(error);
    showImport(rows);
  } catch { toast("Datei konnte nicht gelesen werden"); }
};
