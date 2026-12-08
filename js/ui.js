/* Kassenbuch – Speicher, Monats-/Gesamtansicht, Erfassen & Bearbeiten. Braucht js/data.js. */
"use strict";
const $ = (s) => document.querySelector(s);
const eur = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const eur0 = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const fmt = (c) => eur.format(c / 100);
const fmtIn = (c) => (c / 100).toFixed(2).replace(".", ",");          // für Eingabefelder
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const monthLabel = (t) => new Date(Math.floor(t / 12), t % 12, 1).toLocaleDateString("de-DE", { month: "long", year: "numeric" });
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
const cmpHtml = (p) => (p === null ? "" : ` <small class="${p > 0 ? "up" : "down"}">${p > 0 ? "+" : ""}${p} %</small>`);

// Android-App (Capacitor)? Dann Datei-Speicher, APK-Updates, App-Sperre – sonst Web/PWA mit Service Worker.
const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const PLUGINS = (NATIVE && window.Capacitor.Plugins) || {};
window.APP_VERSION = "";   // wird beim APK-Build durch scripts/build-www.js gesetzt
const KEY = "kassenbuch", DATA_FILE = "kassenbuch.json";

/* ================= Speichern & Laden ================= */
// localStorage der WebView wird verzögert geschrieben → in der App zusätzlich eine Datei (maßgeblich).
let state = (() => { try { return migrate(JSON.parse(localStorage.getItem(KEY) || "{}")); } catch { return migrate({}); } })();
let writeChain = Promise.resolve();
let fileBroken = false;   // Datei vorhanden, aber nicht lesbar → niemals überschreiben
function save() {
  const json = JSON.stringify({ schemaVersion: SCHEMA, ...state });
  let ok = true;
  try { localStorage.setItem(KEY, json); } catch { ok = false; }
  if (PLUGINS.Filesystem && !fileBroken) {
    writeChain = writeChain
      .then(() => PLUGINS.Filesystem.writeFile({ path: DATA_FILE, data: json, directory: "DATA", encoding: "utf8" }))
      .catch(() => toast("Speichern fehlgeschlagen!"));
  } else if (!ok) toast("Speichern fehlgeschlagen – Speicher voll?");
}
// Laden beim Start und automatische Sicherungen: siehe js/backup.js (startupLoad)
const setState = (patch) => { state = { ...state, ...patch }; save(); render(); };

let cur = monthIdx(today());        // angezeigter Monat
let view = "month";                 // month | year | search | budget | accounts | settings | fixed
let form = { type: "out", repeat: "none", edit: null };
const catIcon = (type, name) => ((state.cats[type] || []).find(([n]) => n === name) || [])[1] || "•";

/* ================= Hinweise & Auswahl-Dialog ================= */
let toastTimer;
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 2800);
}
/** Zeigt eine Frage mit Auswahlknöpfen. options: [[wert, text], …] → Promise<wert | null> */
function ask(text, options) {
  return new Promise((resolve) => {
    const d = $("#ask");
    let result = null;
    $("#askText").textContent = text;
    $("#askBtns").innerHTML = options.map(([, label], i) => `<button data-i="${i}">${esc(label)}</button>`).join("")
      + `<button data-i="-1">Abbrechen</button>`;
    $("#askBtns").onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      result = +b.dataset.i >= 0 ? options[+b.dataset.i][0] : null; d.close();
    };
    d.onclose = () => resolve(result);
    d.showModal();
  });
}
/** Eingabedialog mit vorausgefüllten Feldern (ersetzt prompt(), das in der Android-App keinen Vorgabewert zeigt).
    fields: [{label, value, mode}] (mode = inputmode, z. B. "decimal") → Promise<string[] | null> */
function inputBox(title, fields) {
  return new Promise((resolve) => {
    const d = $("#inp");
    let result = null;
    $("#inpTitle").textContent = title;
    $("#inpFields").innerHTML = fields.map((f) => (f.type === "emoji" ? emojiField(f)
      : `<label class="mut">${esc(f.label)}<input value="${esc(f.value ?? "")}"`
        + `${f.mode ? ` inputmode="${f.mode}"` : ""}${f.type ? ` type="${f.type}"` : ""} autocomplete="off"></label>`)).join("");
    $("#inpFields").onclick = (e) => {   // Emoji antippen = auswählen
      const b = e.target.closest(".emojis button"); if (!b) return;
      const box = b.closest(".emojis");
      box.previousElementSibling.value = b.textContent;
      box.querySelectorAll("button").forEach((x) => x.classList.toggle("sel", x === b));
    };
    $("#inpForm").onsubmit = (e) => { e.preventDefault(); result = [...d.querySelectorAll("input")].map((x) => x.value.trim()); d.close(); };
    $("#inpCancel").onclick = () => d.close();
    d.onclose = () => resolve(result);
    d.showModal();
    const first = d.querySelector("input:not([type=hidden])");
    if (first) { first.focus(); first.select(); }
  });
}
// Auswahl für Kategorie-/Konto-Symbole: antippen statt tippen (Handy-Tastaturen bieten Emojis oft nicht an)
const EMOJIS = ["🏠", "🛒", "🍞", "🚗", "⛽", "🚌", "🚆", "✈️", "🎉", "🍽️", "☕", "🍺", "🎬", "🎮", "📺", "📱", "💻", "👕",
  "💊", "🏥", "🦷", "💇", "🐶", "🐱", "👶", "🎓", "📚", "🎁", "💡", "💧", "🔥", "🛡️", "🔧", "🧹", "🏋️", "⚽", "🎵", "🌴",
  "💼", "🧓", "🧰", "↩️", "💶", "💳", "🏦", "🐷", "💰", "📈", "🧾", "📦", "🏷️", "❤️"];
function emojiField(f) {
  const v = f.value || EMOJIS[0], list = EMOJIS.includes(v) ? EMOJIS : [v, ...EMOJIS];
  return `<p class="mut" style="margin-top:10px">${esc(f.label)}</p><input type="hidden" value="${esc(v)}">`
    + `<div class="emojis" role="listbox">${list.map((e) => `<button type="button" class="${e === v ? "sel" : ""}">${e}</button>`).join("")}</div>`;
}
const shake = (el) => { el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake"); el.focus(); };
function setSeg(sel, attr, value) {
  document.querySelectorAll(`${sel} button`).forEach((b) => b.classList.toggle("on", b.dataset[attr] === value));
}
function setMoney(sel, cents) {
  const el = $(sel);
  el.textContent = cents === null ? "–" : fmt(cents);
  el.classList.toggle("neg", cents !== null && cents < 0);
}

/* ================= Gesamt-Render ================= */
function render() {
  ["month", "year", "search", "budget", "accounts", "settings", "fixed"].forEach((v) => { $(`#${v}View`).hidden = view !== v; });
  const nav = view === "month" || view === "year";
  $("#prev").hidden = !nav; $("#next").hidden = !nav;
  $("#fab").hidden = view !== "month" && view !== "year";
  $("#gear").classList.toggle("on", view === "settings");
  $("#searchBtn").classList.toggle("on", view === "search");
  setSeg("#tabbar", "view", view);
  if (view === "month") renderMonth();
  else if (view === "year") renderYear();
  else if (view === "search") renderSearch();
  else if (view === "budget") renderBudgetView();
  else if (view === "accounts") renderAccounts();
  else if (view === "fixed") renderFixedView();
  else renderSettings();
}

/* ================= Monatsansicht ================= */
function renderMonth() {
  const md = monthData(state.entries, cur), prev = monthData(state.entries, cur - 1);
  $("#title").textContent = monthLabel(cur);
  $("#sumIn").textContent = fmt(md.sumIn);
  $("#sumOut").textContent = fmt(md.sumOut);
  $("#cmpOut").innerHTML = prev.sumOut ? "vs. Vormonat" + cmpHtml(pct(md.sumOut, prev.sumOut)) : "";
  setMoney("#saldo", md.sumIn - md.sumOut);
  renderBudget(md.sumOut);
  renderForecast();
  renderFixedLink($("#fixedLinkM"));
  renderCatBars($("#cats"), catTotals(md.items), catTotals(prev.items), true, "Ausgaben nach Kategorie");
  renderList($("#list"), md.items, true);
}
function renderBudget(sumOut) {
  const b = state.budget, el = $("#budget");
  if (!b) { el.innerHTML = ""; return; }
  const rest = b - sumOut;
  el.className = "cat" + (rest < 0 ? " over" : sumOut >= b * 0.8 ? " warn" : "");
  el.innerHTML = `<div class="row"><span>Budget ${fmt(b)}</span><span class="${rest < 0 ? "neg" : ""}">`
    + `${rest < 0 ? "überschritten um " + fmt(-rest) : "übrig " + fmt(rest)}</span></div>`
    + `<div class="track"><div class="fill" style="width:${Math.min(100, (sumOut / b) * 100)}%"></div></div>`;
}
/** Kategorie-Balken mit Vergleich zur Vorperiode; withBudget: Budget je Kategorie anzeigen und per Tipp setzen */
function renderCatBars(el, totals, prevTotals, withBudget, title) {
  const budgets = withBudget ? state.catBudgets : {};
  const names = [...new Set([...Object.keys(totals), ...Object.keys(budgets)])]
    .sort((a, b) => (totals[b] || 0) - (totals[a] || 0));
  const max = Math.max(1, ...names.map((n) => totals[n] || 0));
  el.hidden = !names.length;
  el.innerHTML = `<div class="mut">${title}</div>` + names.map((c, i) => {
    const v = totals[c] || 0, b = budgets[c] || 0, ratio = b ? v / b : v / max;
    const cls = b && v > b ? " over" : b && v >= b * 0.8 ? " warn" : "";
    const right = b ? `${fmt(v)} / ${fmt(b)}` : fmt(v);
    return `<button class="cat${cls}" data-i="${i}" data-c="${esc(c)}"><div class="row"><span>${esc(catIcon("out", c))} ${esc(c)}</span>`
      + `<span>${right}${v ? cmpHtml(pct(v, prevTotals[c] || 0)) : ""}</span></div>`
      + `<div class="track"><div class="fill" style="width:${Math.min(100, ratio * 100)}%"></div></div></button>`;
  }).join("");
  // Tippen auf eine Kategorie → Reiter „Budget“
  el.onclick = withBudget ? (e) => { if (e.target.closest("button[data-i]")) switchView("budget"); } : null;
}
/** Eine Buchungszeile; withDate: Datum mit anzeigen (Suche), sonst steht es in der Tagesüberschrift */
function entryRow(e, withDate) {
  const rep = e.repeat !== "none" ? `, ↻ ${REP_LABEL[e.repeat]}` : "";
  const date = withDate ? new Date(e.day + "T12:00:00").toLocaleDateString("de-DE", { dateStyle: "medium" }) + ", " : "";
  const ico = e.xfer ? "↔️" : catIcon(e.type, e.cat);
  return `<li class="tap" data-id="${esc(e.id)}" data-t="${e.t}"><span class="ico">${esc(ico)}</span>`
    + `<div class="txt"><div>${esc(e.note || e.cat)}</div><div class="mut">${date}${esc(e.cat)}${rep}</div></div>`
    + `<span class="amt ${e.type === "in" ? "in" : ""}">${e.type === "in" ? "+" : "−"}${fmt(e.amount)}</span></li>`;
}
/** Aufgeklappte Summen-Zeilen ("Monat|Art|Kategorie") */
let openGroups = new Set();
/** Summen-Zeile einer Kategorie (Tippen klappt die einzelnen Buchungen auf/zu) */
function groupHtml(g) {
  const k = `${cur}|${g.key}`, open = openGroups.has(k);
  const head = `<li class="tap grp${open ? " open" : ""}" data-g="${esc(k)}" aria-expanded="${open}">`
    + `<span class="ico">${esc(catIcon(g.type, g.cat))}</span><div class="txt"><div>${esc(g.cat)}</div>`
    + `<div class="mut">${g.items.length} Buchungen · ${open ? "zuklappen ▴" : "aufklappen ▾"}</div></div>`
    + `<span class="amt ${g.type === "in" ? "in" : ""}">${g.type === "in" ? "+" : "−"}${fmt(g.sum)}</span></li>`;
  return head + (open ? g.items.map((e) => entryRow(e, true).replace('<li class="tap"', '<li class="tap sub"')).join("") : "");
}
/** Kassenbuch-Seite: nach Tagen gruppiert; gleiche Kategorie als Summe (beim neuesten Tag), außer „einzeln“ */
function ledgerHtml(items) {
  const rows = groupLedger(items), dayOf = (r) => (r.g ? r.g.day : r.e.day);
  const days = [...new Set(rows.map(dayOf))];
  return days.map((d) => {
    const list = rows.filter((r) => dayOf(r) === d);
    const label = new Date(d + "T12:00:00").toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long" });
    // Tagessumme nur bei mehreren Einzel-Buchungen (Summen-Zeilen umfassen auch andere Tage)
    const sum = list.reduce((s, r) => s + (r.e ? (r.e.type === "in" ? r.e.amount : -r.e.amount) : 0), 0);
    const total = list.length > 1 && list.every((r) => r.e)
      ? `<span class="amt">${sum > 0 ? "+" : sum < 0 ? "−" : ""}${fmt(Math.abs(sum))}</span>` : "";
    return `<li class="day"><span>${label}</span>${total}</li>`
      + list.map((r) => (r.g ? groupHtml(r.g) : entryRow(r.e, false))).join("");
  }).join("");
}
/** Buchungsliste. editable (Monat): Kassenbuch-Seite, Tippen = bearbeiten/löschen; sonst (Suche): Tippen = zum Monat springen */
function renderList(el, items, editable) {
  el.innerHTML = items.length ? (editable ? ledgerHtml(items) : items.map((e) => entryRow(e, true)).join("")) : editable
    ? `<li class="empty">Noch keine Buchungen in diesem Monat.<br>Tippe unten rechts auf <b>+</b>, um eine Ausgabe oder Einnahme zu erfassen.</li>`
    : `<li class="empty">Keine Treffer.</li>`;
}
$("#list").addEventListener("click", (ev) => {
  const g = ev.target.closest("li[data-g]");
  if (g) { const k = g.dataset.g; if (!openGroups.delete(k)) openGroups.add(k); return renderMonth(); }
  const li = ev.target.closest("li[data-id]"); if (!li) return;
  openSheet({ id: li.dataset.id, t: +li.dataset.t });
});
/** Löschen aus dem Bearbeiten-Dialog; bei Serien wählen: nur dieser Monat / ab jetzt / alle */
async function deleteEditing() {
  const { id, t } = form.edit, e = state.entries.find((x) => x.id === id);
  if (!e) return $("#sheet").close();
  const name = `„${e.note || e.cat}“ (${fmt(e.amount)})`;
  let scope = "all";
  if (e.repeat === "none") { if (!confirm(`${name} wirklich löschen?`)) return; }
  else {
    scope = await ask(`Wiederkehrende Buchung ${name} löschen:`,
      [["this", "Nur in diesem Monat"], ["future", "Ab diesem Monat"], ["all", "Ganze Serie (auch frühere Monate)"]]);
    if (!scope) return;
  }
  $("#sheet").close();
  setState({ entries: deleteOcc(state.entries, id, t, scope) });
  toast("Gelöscht");
}
$("#btnDelete").onclick = deleteEditing;

/* ================= Gesamtübersicht ================= */
function renderYear() {
  const y = Math.floor(cur / 12), now = monthIdx(today());
  const months = Array.from({ length: 12 }, (_, m) => monthData(state.entries, y * 12 + m));
  const prevYear = Array.from({ length: 12 }, (_, m) => monthData(state.entries, (y - 1) * 12 + m));
  const sum = (arr, k) => arr.reduce((s, m) => s + m[k], 0);
  const yIn = sum(months, "sumIn"), yOut = sum(months, "sumOut"), pOut = sum(prevYear, "sumOut");
  $("#title").textContent = "Jahr " + y;
  $("#yIn").textContent = fmt(yIn);
  $("#yOut").textContent = fmt(yOut);
  $("#yCmp").innerHTML = pOut ? "vs. Vorjahr" + cmpHtml(pct(yOut, pOut)) : "";
  setMoney("#ySaldo", yIn - yOut);
  const short = (m) => new Date(y, m.t % 12, 1).toLocaleDateString("de-DE", { month: "short" });
  // Diagramm: Einnahmen/Ausgaben je Monat als Balkenpaar (Tippen öffnet den Monat)
  const max = Math.max(1, ...months.flatMap((m) => [m.sumIn, m.sumOut]));
  $("#chart").innerHTML = months.map((m) => `<button class="col${m.t === now ? " now" : ""}" data-t="${m.t}" `
    + `title="${short(m)}: Ein ${eur0.format(m.sumIn / 100)} · Aus ${eur0.format(m.sumOut / 100)}">`
    + `<i class="ci" style="height:${(m.sumIn / max) * 100}%"></i><i class="co" style="height:${(m.sumOut / max) * 100}%"></i></button>`).join("");
  $("#axis").innerHTML = months.map((m) => `<span>${short(m).slice(0, 1)}</span>`).join("");
  $("#yMonths").innerHTML = `<div class="yrow mut"><span></span><span>Ein</span><span>Aus</span><span>Übrig</span></div>`
    + months.map((m) => {
      const s = m.sumIn - m.sumOut;
      return `<button class="yrow${m.t === now ? " now" : ""}" data-t="${m.t}"><span>${short(m)}</span>`
        + `<span class="in">${eur0.format(m.sumIn / 100)}</span><span>${eur0.format(m.sumOut / 100)}</span>`
        + `<span class="${s < 0 ? "neg" : ""}">${eur0.format(s / 100)}</span></button>`;
    }).join("");
  renderCatBars($("#yCats"), catTotals(months.flatMap((m) => m.items)), catTotals(prevYear.flatMap((m) => m.items)),
    false, `Ausgaben ${y} nach Kategorie (vs. Vorjahr)`);
  // Kategorie antippen → deren Trend unten anzeigen
  $("#yCats").onclick = (e) => { const b = e.target.closest("button[data-c]"); if (b) showTrend("out", b.dataset.c); };
  renderTrend(Math.min(now, y * 12 + 11));
  renderFixedLink($("#fixedLinkY"));
}
$("#chart").onclick = (e) => { const b = e.target.closest("button[data-t]"); if (b) { cur = +b.dataset.t; switchView("month"); } };
$("#yMonths").onclick = (e) => {
  const b = e.target.closest("button[data-t]"); if (!b) return;
  cur = +b.dataset.t; switchView("month");
};
/* ================= Navigation: untere Leiste, Lupe, Zahnrad, Zurück-Taste ================= */
function switchView(v) { view = v; window.scrollTo(0, 0); render(); }
$("#tabbar").onclick = (e) => { const b = e.target.closest("button"); if (b) switchView(b.dataset.view); };
let lastView = "month";   // Lupe/Zahnrad: öffnen, erneut tippen = zurück zur vorherigen Ansicht
const SIDE_VIEWS = ["search", "settings", "fixed"];   // Nebenansichten: „zurück“ führt zur vorherigen Ansicht
const toggleView = (v) => { if (view === v) switchView(lastView); else { if (!SIDE_VIEWS.includes(view)) lastView = view; switchView(v); } };
$("#gear").onclick = () => toggleView("settings");
$("#searchBtn").onclick = () => toggleView("search");
/** Android-Zurück-Taste: oberster Dialog zu → Lupe/Zahnrad zurück → zur Monatsansicht → App beenden.
    Gibt false zurück, wenn nichts mehr zu schließen ist. */
function handleBack() {
  const open = [...document.querySelectorAll("dialog[open]")].pop();   // im DOM zuletzt = oben
  if (open) { open.close(); return true; }
  if (!$("#lock").hidden) return false;
  if (SIDE_VIEWS.includes(view)) { switchView(lastView); return true; }
  if (view !== "month") { switchView("month"); return true; }
  return false;
}
if (PLUGINS.App) PLUGINS.App.addListener("backButton", () => { if (!handleBack()) PLUGINS.App.exitApp(); });
const go = (d) => { if (view !== "month" && view !== "year") return; cur += view === "year" ? d * 12 : d; render(); };
$("#prev").onclick = () => go(-1);
$("#next").onclick = () => go(1);
let touch = null;
$("#main").addEventListener("touchstart", (e) => { touch = e.touches[0]; }, { passive: true });
$("#main").addEventListener("touchend", (e) => {
  if (!touch) return;
  const dx = e.changedTouches[0].clientX - touch.clientX, dy = e.changedTouches[0].clientY - touch.clientY;
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
  touch = null;
});

/* ================= Erfassen & Bearbeiten ================= */
// Kategorie antippen = nur auswählen; gespeichert wird erst mit „Speichern“.
function renderTiles(selected) {
  form = { ...form, cat: selected || null };
  $("#tiles").innerHTML = state.cats[form.type].map(([n, i], idx) =>
    `<button data-i="${idx}" class="${n === selected ? "sel" : ""}" aria-pressed="${n === selected}"><span>${esc(i)}</span>${esc(n)}</button>`).join("")
    + `<button class="newcat" aria-label="Neue Kategorie anlegen"><span>＋</span>Neu</button>`;
}
/** Neue Kategorie direkt beim Erfassen anlegen (vor „Sonstiges“) und gleich auswählen */
async function quickNewCategory() {
  const r = await inputBox(form.type === "in" ? "Neue Einnahme-Kategorie" : "Neue Ausgabe-Kategorie",
    [{ label: "Name", value: "" }, { label: "Symbol", value: "🏷️", type: "emoji" }]);
  if (!r) return;
  const name = r[0].slice(0, 30);
  if (!name) return toast("Name darf nicht leer sein");
  const list = state.cats[form.type];
  if (!list.some(([n]) => n === name)) {
    const at = list.findIndex(([n]) => n === "Sonstiges");
    state = { ...state, cats: { ...state.cats, [form.type]: [...list.slice(0, at), [name, r[1] || "🏷️"], ...list.slice(at)] } };
    save();
  }
  renderTiles(name);
}
/** edit = {id, t}: Buchung bearbeiten. copy = Buchung als Vorlage für eine neue (Datum heute). Sonst leer;
    type = "in" | "out" für eine neue Buchung (App-Kurzbefehl). */
function openSheet(edit, copy, type) {
  const e = edit && state.entries.find((x) => x.id === edit.id);
  const src = e || copy || null;
  form = { type: src ? src.type : type === "in" ? "in" : "out", repeat: e ? e.repeat : "none", edit: e ? edit : null };
  setSeg("#typeSeg", "type", form.type); setSeg("#repSeg", "rep", form.repeat);
  renderTiles(src ? src.cat : null);
  $("#sheetTitle").textContent = e ? "Buchung bearbeiten" : copy ? "Kopie – Datum prüfen und speichern" : "Neue Buchung";
  $("#amount").value = src ? fmtIn(src.amount) : "";
  $("#note").value = src ? src.note : "";
  $("#single").checked = !!(src && src.single);
  $("#date").value = e ? occDay(e, edit.t) : copy ? today() : (monthIdx(today()) === cur ? today() : toIso(cur, 1));
  form = { ...form, shownDate: $("#date").value };   // um zu erkennen, ob das Datum geändert wurde
  renderQuick(!src);
  renderNoteChips();
  $("#btnCopy").hidden = !e; $("#btnDelete").hidden = !e;   // „Als Vorlage“ gibt es immer
  $("#btnSplit").hidden = !!e && (e.repeat !== "none" || !!e.xfer);   // Serien und Umbuchungen nicht aufteilen
  $("#btnSave").textContent = e ? "Änderung speichern" : "Speichern";
  if (!$("#sheet").open) $("#sheet").showModal();
  $("#sheet").scrollTop = 0;
  if (!src) $("#amount").focus();
}
/** Vorlagen (⭐) und häufige Buchungen als Vorschlag: Antippen füllt das Formular (gespeichert wird mit „Speichern“) */
function renderQuick(show) {
  const tpls = show ? state.templates.map((t) => ({ ...t, star: true })) : [];
  const auto = show ? quickSuggestions(state.entries, today()).filter((q) => !tpls.some((t) => sameTemplate(t, { ...q, repeat: "none" }))) : [];
  const list = [...tpls, ...auto];
  $("#quick").innerHTML = list.map((q, i) => `<button data-i="${i}">${q.star ? "⭐ " : ""}${esc(catIcon(q.type, q.cat))} ${esc(q.note || q.cat)} `
    + `${q.type === "in" ? "+" : ""}${fmt(q.amount)}</button>`).join("")
    + (tpls.length ? `<button class="tplEdit" aria-label="Vorlagen löschen">✎ Vorlagen</button>` : "");
  $("#quick").onclick = (ev) => {
    if (ev.target.closest(".tplEdit")) return deleteTemplateFromSheet();
    const b = ev.target.closest("button[data-i]"); if (!b) return;
    const q = list[+b.dataset.i];
    form = { ...form, type: q.type, repeat: q.repeat || "none" };
    setSeg("#typeSeg", "type", q.type); setSeg("#repSeg", "rep", form.repeat);
    renderTiles(q.cat);
    $("#amount").value = fmtIn(q.amount);
    $("#note").value = q.note;
    renderNoteChips();
  };
}
const tplLabel = (t) => `${catIcon(t.type, t.cat)} ${t.note || t.cat} ${t.type === "in" ? "+" : "−"}${fmt(t.amount)}`;
/** Vorlage direkt im Erfassen-Dialog löschen (auch unter ⚙ → Vorlagen möglich) */
async function deleteTemplateFromSheet() {
  const id = await ask("Welche Vorlage löschen?", state.templates.map((t) => [t.id, tplLabel(t)]));
  if (!id) return;
  const t = state.templates.find((x) => x.id === id);
  if (!t || (await ask(`Vorlage „${t.note || t.cat}“ löschen?`, [["yes", "🗑️ Löschen"]])) !== "yes") return;
  state = { ...state, templates: state.templates.filter((x) => x.id !== id) };
  save();
  renderQuick(true);
  toast("Vorlage gelöscht");
}
/** Letzte 5 Notizen als Auswahl unter dem Notizfeld; beim Tippen passend gefiltert */
function renderNoteChips() {
  const typed = $("#note").value.trim().toLowerCase();
  const list = recentNotes(state.entries, 5).filter((n) => n.toLowerCase() !== typed && (!typed || n.toLowerCase().includes(typed)));
  $("#noteChips").innerHTML = list.map((n) => `<button type="button">${esc(n)}</button>`).join("");
}
$("#note").addEventListener("input", renderNoteChips);
$("#noteChips").onclick = (ev) => {
  const b = ev.target.closest("button"); if (!b) return;
  $("#note").value = b.textContent;
  renderNoteChips();
};
/** Aktuelle Eingaben als Vorlage speichern */
$("#btnTemplate").onclick = () => {
  const amount = parseAmount($("#amount").value);
  if (isNaN(amount)) { toast("Für eine Vorlage zuerst einen Betrag eingeben"); return shake($("#amount")); }
  if (!form.cat) { toast("Für eine Vorlage zuerst eine Kategorie wählen"); return shake($("#tiles")); }
  const tpl = { id: uid(), type: form.type, amount, cat: form.cat, note: $("#note").value.trim().slice(0, 80), repeat: form.repeat };
  if (state.templates.some((t) => sameTemplate(t, tpl))) return toast("Diese Vorlage gibt es schon");
  state = { ...state, templates: [...state.templates, tpl] };
  save();
  toast("⭐ Als Vorlage gespeichert – beim Erfassen oben auswählbar");
};
/** Aufteilen: Teilbetrag in eine zweite Kategorie, Rest bleibt in der gewählten (z. B. Einkauf: Lebensmittel + Haushalt) */
$("#btnSplit").onclick = async () => {
  const amount = parseAmount($("#amount").value), date = $("#date").value || today();
  if (isNaN(amount)) { toast("Zuerst den Gesamtbetrag eingeben"); return shake($("#amount")); }
  if (!form.cat) { toast("Zuerst die Haupt-Kategorie wählen"); return shake($("#tiles")); }
  const base = { type: form.type, amount, cat: form.cat, note: $("#note").value.trim(), date, repeat: form.repeat, single: $("#single").checked };
  const others = state.cats[form.type].filter(([n]) => n !== form.cat);
  const cat = await ask(`${fmt(amount)} aufteilen: Welche zweite Kategorie?`, others.map(([n, i]) => [n, `${i} ${n}`]));
  if (!cat) return;
  const r = await inputBox(`Betrag für ${cat}`, [{ label: `Teilbetrag in € (Rest bleibt bei ${form.cat})`, value: "", mode: "decimal" }]);
  if (!r) return;
  const parts = splitEntry(base, parseAmount(r[0]), cat);
  if (!parts) return toast(`Teilbetrag muss zwischen 0 und ${fmt(amount)} liegen`);
  const [main, part] = parts, neu = (p) => ({ id: uid(), ...p, end: null, skip: [], schemaVersion: SCHEMA });
  const entries = form.edit ? [...applyEdit(state.entries, form.edit.id, form.edit.t, main, "all"), neu(part)]
    : [...state.entries, neu(main), neu(part)];
  cur = monthIdx(date);
  $("#sheet").close();
  setState({ entries });
  toast(`Aufgeteilt: ${fmt(main.amount)} ${main.cat} + ${fmt(part.amount)} ${part.cat}`);
};
function addEntry(p) {
  const entry = { id: uid(), ...p, end: null, skip: [], schemaVersion: SCHEMA };
  cur = monthIdx(p.date);
  $("#sheet").close();
  setState({ entries: [...state.entries, entry] });
  toast(`${p.type === "in" ? "Einnahme" : "Ausgabe"} ${fmt(p.amount)} gespeichert`);
}
$("#fab").onclick = () => openSheet(null);
$("#sheet").addEventListener("click", (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
$("#typeSeg").onclick = (e) => {
  const b = e.target.closest("button"); if (!b) return;
  form = { ...form, type: b.dataset.type }; setSeg("#typeSeg", "type", form.type); renderTiles(null);
};
$("#repSeg").onclick = (e) => {
  const b = e.target.closest("button"); if (!b) return;
  form = { ...form, repeat: b.dataset.rep }; setSeg("#repSeg", "rep", form.repeat);
};
$("#tiles").onclick = (ev) => {   // nur auswählen (bzw. „＋ Neu“)
  if (ev.target.closest(".newcat")) return quickNewCategory();
  const b = ev.target.closest("button[data-i]"); if (!b) return;
  renderTiles(state.cats[form.type][+b.dataset.i][0]);
};
$("#btnCopy").onclick = () => {   // Kopie als neue einmalige Buchung, Datum heute
  const e = form.edit && state.entries.find((x) => x.id === form.edit.id);
  if (e) openSheet(null, { type: e.type, amount: e.amount, cat: e.cat, note: e.note });
};
$("#btnSave").onclick = async () => {
  const amount = parseAmount($("#amount").value), date = $("#date").value || today();
  if (isNaN(amount)) return shake($("#amount"));
  if (!form.cat) { toast("Bitte eine Kategorie wählen"); return shake($("#tiles")); }
  const patch = { type: form.type, amount, cat: form.cat, note: $("#note").value.trim(), date, repeat: form.repeat,
    single: $("#single").checked };   // true = in der Monatsliste nicht mit gleicher Kategorie summieren
  if (!form.edit) return addEntry(patch);
  const { id, t } = form.edit, e = state.entries.find((x) => x.id === id);
  if (!e) return $("#sheet").close();
  // Umbuchung bleibt nur Umbuchung, solange Kategorie und Richtung gleich bleiben (sonst normale Ein-/Ausgabe)
  if (e.xfer) patch.xfer = form.cat === UMBUCHUNG && form.type === e.type;
  let scope = "all";
  if (e.repeat !== "none") {
    scope = await ask("Änderung übernehmen für:", [["this", "Nur diesen Monat"], ["future", "Ab diesem Monat"], ["all", "Alle Monate (ganze Serie)"]]);
    if (!scope) return;
  }
  // Serie: Startmonat bleibt; Tag nur übernehmen, wenn das Datum wirklich geändert wurde
  // (sonst würde z. B. der 28.02. einer „31.“-Serie alle Monate auf den 28. setzen)
  const day = date === form.shownDate ? e.date.slice(8) : date.slice(8);
  const p = e.repeat === "none" || scope === "this" ? patch
    : { ...patch, date: (scope === "all" ? e.date.slice(0, 8) : (date === form.shownDate ? ymOf(t) + "-" : date.slice(0, 8))) + day };
  $("#sheet").close();
  cur = monthIdx(scope === "all" ? (e.repeat === "none" ? date : occDay({ ...e, ...p }, t)) : date);
  setState({ entries: applyEdit(state.entries, id, t, p, scope) });
  toast("Änderung gespeichert");
};
