/* Kassenbuch – Auswertungen: Prognose (Monat & Konten), Fixkosten-Übersicht, Trend je Kategorie.
   Braucht js/data.js und js/ui.js. */
"use strict";

const shortDate = (iso) => new Date(iso + "T12:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" });

/* ================= Prognose ================= */
/** Monatsansicht (nur aktueller Monat): was bis Monatsende noch fällig ist und der Kassenstand danach */
function renderForecast() {
  const el = $("#fcast"), iso = today();
  if (cur !== monthIdx(iso) || !state.entries.length) { el.innerHTML = ""; return; }
  const f = forecast(state, iso);
  const parts = [];
  if (f.count) {
    const sums = [f.pendingIn ? `<b class="in">+${fmt(f.pendingIn)}</b>` : "", f.pendingOut ? `<b>−${fmt(f.pendingOut)}</b>` : ""].filter(Boolean);
    parts.push(`Bis Monatsende noch fällig: ${sums.join(" / ")} (${f.count} ${f.count === 1 ? "Buchung" : "Buchungen"})`);
  } else parts.push("Bis Monatsende ist nichts mehr fällig");
  if (state.opening && f.end !== null) parts.push(`Kassenstand am Monatsende: <b class="${f.end < 0 ? "neg" : ""}">${fmt(f.end)}</b>`);
  el.innerHTML = parts.join("<br>");
}
/** Konten-Reiter: Kassenstand am Ende dieses und der nächsten 3 Monate (mit allen Daueraufträgen) */
function renderAccountsForecast() {
  const el = $("#aFcast");
  const hasSeries = state.entries.some((e) => e.repeat !== "none");
  el.hidden = !hasSeries;
  if (!hasSeries) return;
  const iso = today(), f = forecast(state, iso);
  const rows = [{ t: monthIdx(iso), balance: f.end }, ...forecastMonths(state, iso, 3)];
  el.innerHTML = `<h2>Prognose Kassenbuch</h2><p class="mut">Stand am Monatsende, wenn alle wiederkehrenden Buchungen wie geplant laufen.</p><ul>`
    + rows.map((r) => `<li><div class="txt">${monthLabel(r.t)}</div>`
      + `<span class="amt ${r.balance !== null && r.balance < 0 ? "neg" : ""}">${r.balance === null ? "–" : fmt(r.balance)}</span></li>`).join("")
    + `</ul>${state.opening ? "" : `<p class="mut">Ohne Anfangsbestand ab 0 € gerechnet – oben „Kassenbuch“ antippen zum Abgleichen.</p>`}`;
}

/* ================= Fixkosten ================= */
/** Kurze Karte (Monat/Jahr): Summe der Fixkosten, Antippen öffnet die Übersicht */
function renderFixedLink(el) {
  const fx = fixedCosts(state.entries, today());
  el.hidden = !fx.list.length;
  if (!fx.list.length) return;
  el.innerHTML = `<button class="linkcard"><span><b>Fixkosten</b><br>`
    + `<span class="mut">${fmt(fx.outMonth)} pro Monat · ${fmt(fx.outYear)} pro Jahr · ${fx.list.length} wiederkehrend</span></span>`
    + `<span class="go" aria-hidden="true">›</span></button>`;
  el.querySelector("button").onclick = () => toggleView("fixed");
}
function fixedRow(e) {
  const avg = e.repeat !== "monthly" ? ` · Ø ${fmt(e.perMonth)}/Monat` : "";
  const next = e.next ? `nächste ${shortDate(e.next)}` : "keine weitere";
  return `<li class="tap" data-id="${esc(e.id)}" data-t="${monthIdx(e.next || e.date)}"><span class="ico">${esc(catIcon(e.type, e.cat))}</span>`
    + `<div class="txt"><div>${esc(e.note || e.cat)}</div><div class="mut">${REP_LABEL[e.repeat]} · ${next}${avg}</div></div>`
    + `<span class="amt ${e.type === "in" ? "in" : ""}">${e.type === "in" ? "+" : "−"}${fmt(e.amount)}</span></li>`;
}
function renderFixedView() {
  $("#title").textContent = "Fixkosten";
  const fx = fixedCosts(state.entries, today());
  const free = fx.inMonth - fx.outMonth;
  $("#fxSum").innerHTML = `<div><span class="mut">Fix raus / Monat</span><b>${fmt(fx.outMonth)}</b></div>`
    + `<div><span class="mut">pro Jahr</span><b>${fmt(fx.outYear)}</b></div>`
    + `<div><span class="mut">Fix rein / Monat</span><b class="in">${fmt(fx.inMonth)}</b></div>`
    + `<div><span class="mut">Bleibt frei / Monat</span><b class="${free < 0 ? "neg" : ""}">${fmt(free)}</b></div>`;
  const outs = fx.list.filter((e) => e.type === "out"), ins = fx.list.filter((e) => e.type === "in");
  $("#fxOut").innerHTML = outs.length ? outs.map(fixedRow).join("") : `<li class="mut">Keine wiederkehrenden Ausgaben.</li>`;
  $("#fxInCard").hidden = !ins.length;
  $("#fxIn").innerHTML = ins.map(fixedRow).join("");
}
const openFixed = (ev) => { const li = ev.target.closest("li[data-id]"); if (li) openSheet({ id: li.dataset.id, t: +li.dataset.t }); };
$("#fxOut").onclick = openFixed;
$("#fxIn").onclick = openFixed;

/* ================= Trend je Kategorie ================= */
let trendSel = "";   // "out|Lebensmittel"
const trendOptions = (type, label) => `<optgroup label="${label}">` + state.cats[type].map(([n, i]) => {
  const v = `${type}|${n}`;
  return `<option value="${esc(v)}">${esc(i)} ${esc(n)}</option>`;
}).join("") + `</optgroup>`;
/** Vorauswahl: größte Ausgaben-Kategorie der letzten 12 Monate */
function defaultTrend(tEnd) {
  const tot = catTotals(Array.from({ length: 12 }, (_, k) => monthData(state.entries, tEnd - k).items).flat());
  const top = Object.keys(tot).sort((a, b) => tot[b] - tot[a])[0];
  return `out|${top || state.cats.out[0][0]}`;
}
function renderTrend(tEnd) {
  const valid = (v) => { const [ty, c] = v.split("|"); return !!state.cats[ty] && state.cats[ty].some(([n]) => n === c); };
  if (!trendSel || !valid(trendSel)) trendSel = defaultTrend(tEnd);
  $("#trCat").innerHTML = trendOptions("out", "Ausgaben") + trendOptions("in", "Einnahmen");
  $("#trCat").value = trendSel;
  const [type, cat] = trendSel.split("|");
  const tr = catTrend(state.entries, type, cat, tEnd, 12), max = Math.max(1, tr.max);
  const label = (t) => new Date(Math.floor(t / 12), t % 12, 1).toLocaleDateString("de-DE", { month: "short" });
  $("#trChart").classList.toggle("in", type === "in");
  $("#trChart").innerHTML = tr.months.map((m) => `<button class="col" data-t="${m.t}" title="${label(m.t)}: ${eur0.format(m.sum / 100)}">`
    + `<i style="height:${(m.sum / max) * 100}%"></i></button>`).join("");
  $("#trAxis").innerHTML = tr.months.map((m) => `<span>${label(m.t).slice(0, 1)}</span>`).join("");
  const last = tr.months[11].sum;
  $("#trAvg").innerHTML = tr.avg
    ? `Ø <b>${fmt(tr.avg)}</b> pro Monat · ${label(tEnd)}: <b>${fmt(last)}</b>${cmpHtml(pct(last, tr.avg))}`
    : `<span class="mut">In den letzten 12 Monaten keine Buchungen in dieser Kategorie.</span>`;
}
function showTrend(type, cat) {
  trendSel = `${type}|${cat}`;
  render();
  $("#trend").scrollIntoView({ behavior: "smooth", block: "start" });
}
$("#trCat").onchange = () => { trendSel = $("#trCat").value; render(); };
$("#trChart").onclick = (e) => { const b = e.target.closest("button[data-t]"); if (b) { cur = +b.dataset.t; switchView("month"); } };
