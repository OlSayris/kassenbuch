/* Kassenbuch – Kontoauszug-CSV einlesen (ohne DOM, auch in Node testbar).
   Wird nach data.js geladen und nutzt dessen Globals: parseSigned, monthData, monthIdx, addDays. */
"use strict";

/* ---------- Datei → Text ---------- */
/** Bytes → Text: erst UTF-8 (streng), sonst Windows-1252 (alte Bank-Exporte). BOM wird entfernt. */
function decodeBankFile(arrayBuffer) {
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(arrayBuffer); }
  catch { text = new TextDecoder("windows-1252").decode(arrayBuffer); }
  return text.replace(/^﻿/, "");
}

/* ---------- CSV zerlegen ---------- */
/** Text → Zeilen aus Zellen. Anführungszeichen, "" als Escape, Trenner/Zeilenumbrüche in Zellen. Leere Zeilen entfallen. */
function csvSplit(text, delim) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  const endCell = () => { row.push(cell); cell = ""; };
  const endRow = () => { endCell(); if (row.some((c) => c.trim() !== "")) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delim) endCell();
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; endRow(); }
    else cell += ch;
  }
  if (cell !== "" || row.length) endRow();
  return rows;
}

/* ---------- Kopfzeile erkennen ---------- */
const csvNorm = (s) => String(s).toLowerCase().replace(/\s+/g, " ").trim();
/** Datumsspalte: Buchungstag vor Datum vor Wertstellung/Valuta */
function csvDateScore(h) {
  if (/^buchung(stag|sdatum)?$/.test(h)) return 3;
  if (/wertstellung|valuta/.test(h)) return 1;
  return /datum|\bdate\b/.test(h) ? 2 : 0;
}
/** Betragsspalte: nie Saldo/Kontostand */
function csvAmountScore(h) {
  if (/saldo|balance|ursprung/.test(h)) return 0;
  if (/^(betrag|amount|umsatz)(\s+in\s+\S+)?(\s*\(.*\))?$/.test(h)) return 2;
  return /betrag|amount/.test(h) ? 1 : 0;
}
/** Index der Spalte mit der höchsten Wertung (bei Gleichstand die erste), sonst -1 */
function csvBest(heads, score) {
  let best = -1, top = 0;
  heads.forEach((h, i) => { const s = score(h); if (s > top) { top = s; best = i; } });
  return best;
}
/** Alle übrigen Spalten (Zahlungspartner, Zweck, Kategorie) zu einer Kopfzeile zuordnen */
function csvColumns(heads, date, amount) {
  const idxs = (re) => heads.map((h, i) => (re.test(h) && i !== date && i !== amount ? i : -1)).filter((i) => i >= 0);
  return {
    date, amount,
    payees: idxs(/beg[uü]nstigt|beguenstigt|empf[aä]nger|auftraggeber|zahlungspflicht|\bname\b|payee|gegen[uü]ber|notiz/),
    out: idxs(/empf[aä]nger|beg[uü]nstigt|beguenstigt/),
    in: idxs(/zahlungspflicht|auftraggeber/),
    purposes: [/verwendungszweck/, /beschreibung|description|memo/, /buchungstext/, /vorgang/].flatMap(idxs),
    cat: heads.findIndex((h) => /^(kategorie|category)$/.test(h)),
  };
}
/** Erste Zeile mit Datums- und Betragsspalte (Metadaten davor werden übersprungen) */
function csvFindHeader(rows) {
  for (let i = 0; i < rows.length; i++) {
    const heads = rows[i].map(csvNorm);
    const date = csvBest(heads, csvDateScore), amount = csvBest(heads, csvAmountScore);
    if (date >= 0 && amount >= 0 && date !== amount) return { index: i, cols: csvColumns(heads, date, amount) };
  }
  return null;
}

/* ---------- Zellen lesen ---------- */
/** "28.11.2024" | "28.11.24" | "2024-11-28" → ISO-Datum oder "" */
function csvDate(s) {
  let x, y, m, d;
  if ((x = /^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})$/.exec(s))) { d = +x[1]; m = +x[2]; y = x[3].length === 2 ? 2000 + +x[3] : +x[3]; }
  else if ((x = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(s))) { y = +x[1]; m = +x[2]; d = +x[3]; }
  else return "";
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return "";
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}
/** Betrag mit Vorzeichen in Cent, 0 bei ungültig (auch englisch "1,234.56") */
function csvAmount(s) {
  let v = s.replace(/^\+/, "").replace(/\s*(EUR|€)\s*/gi, "");
  if (/^-?\d{1,3}(,\d{3})+\.\d{1,2}$/.test(v)) v = v.replace(/,/g, "");
  const n = parseSigned(v);
  return Number.isFinite(n) ? n : 0;
}
const csvCell = (r, i) => (i >= 0 && r[i] != null ? String(r[i]).replace(/\s+/g, " ").trim() : "");
const csvFirst = (r, idxs) => idxs.map((i) => csvCell(r, i)).find((v) => v) || "";

/** Eine Datenzeile → Buchung oder null (Fußzeile, ungültig, Betrag 0) */
function csvToRow(r, cols) {
  const date = csvDate(csvCell(r, cols.date)), amount = csvAmount(csvCell(r, cols.amount));
  if (!date || !amount) return null;
  const preferred = amount < 0 ? cols.out : cols.in;
  return { date, amount, payee: csvFirst(r, preferred) || csvFirst(r, cols.payees),
           purpose: csvFirst(r, cols.purposes), cat: csvCell(r, cols.cat) };
}

/** Kontoauszug-CSV → { rows: [{date, amount (Cent, negativ = Ausgabe), payee, purpose, cat}], error } */
function parseBankCsv(text) {
  const src = String(text || "").replace(/^﻿/, "");
  for (const delim of [";", "\t", ","]) {
    const rows = csvSplit(src, delim), head = csvFindHeader(rows);
    if (!head) continue;
    const out = rows.slice(head.index + 1).map((r) => csvToRow(r, head.cols)).filter(Boolean);
    return out.length ? { rows: out, error: null } : { rows: [], error: "Keine Buchungen in der Datei gefunden" };
  }
  return { rows: [], error: "Keine Spalten für Datum und Betrag gefunden" };
}

/* ---------- Kategorie raten ---------- */
const BANK_RULES = {
  out: [
    ["Lebensmittel", ["rewe", "edeka", "aldi", "lidl", "netto", "kaufland", "penny", "norma", "dm-drogerie", "rossmann", "bäcker", "baecker"]],
    ["Mobilität", ["shell", "aral", "esso", "jet ", "tankstelle", "total", "deutsche bahn", "db vertrieb", "bvg", "mvg", "hvv", "uber", "flixbus"]],
    ["Abos", ["netflix", "spotify", "disney", "amazon prime", "apple.com", "google play", "youtube", "dazn", "sky"]],
    ["Wohnen", ["miete", "stadtwerke", "strom", "vattenfall", "e.on", "eon ", "gas", "rundfunk", "telekom", "vodafone", "o2", "1&1"]],
    ["Versicherung", ["versicherung", "allianz", "huk", "ergo", "axa", "devk", "generali"]],
  ],
  in: [
    ["Gehalt", ["lohn", "gehalt", "bezüge"]],
    ["Rente", ["rente", "rentenversicherung"]],
    ["Erstattung", ["erstattung", "rückerstattung", "gutschrift", "finanzamt"]],
  ],
};
const bankIsLetter = (ch) => !!ch && /\p{L}/u.test(ch);
/** Stichwort im Text? Kurze Wörter nur als ganzes Wort, mittellange am Wortanfang, lange irgendwo. */
function bankHasWord(t, kw) {
  for (let i = t.indexOf(kw); i >= 0; i = t.indexOf(kw, i + 1)) {
    const before = kw.length > 5 || !bankIsLetter(t[i - 1]);
    const after = kw.length > 3 || !bankIsLetter(t[i + kw.length]);
    if (before && after) return true;
  }
  return false;
}
/** Jüngste Buchung gleicher Art mit passender Notiz → deren Kategorie (falls es sie noch gibt) */
function bankFromHistory(t, type, entries, names) {
  let best = null;
  for (const e of entries || []) {
    const note = String(e.note || "").trim().toLowerCase();
    if (e.type !== type || !note || !names.includes(e.cat)) continue;
    if (note !== t && !(note.length >= 4 && t.includes(note))) continue;
    if (!best || e.date >= best.date) best = e;
  }
  return best ? best.cat : "";
}
/** Kategorie-Vorschlag für einen Buchungstext; immer ein Name aus cats[type] (sonst "Sonstiges") */
function guessCategory(text, type, entries, cats) {
  const names = ((cats && cats[type]) || []).map((c) => c[0]);
  const t = String(text || "").trim().toLowerCase();
  const fromHistory = t ? bankFromHistory(t, type, entries, names) : "";
  if (fromHistory) return fromHistory;
  for (const [name, words] of BANK_RULES[type] || []) {
    if (names.includes(name) && words.some((w) => bankHasWord(t, w))) return name;
  }
  return "Sonstiges";
}

/* ---------- Doppelte erkennen ---------- */
/** Gibt es schon eine Buchung gleicher Art und gleichen Betrags (±3 Tage)? Serien zählen mit. */
function isLikelyDuplicate(entries, cand) {
  const from = addDays(cand.date, -3), to = addDays(cand.date, 3);
  const months = new Set([monthIdx(from), monthIdx(cand.date), monthIdx(to)]);
  for (const t of months) {
    const hit = monthData(entries, t).items.some((e) => e.type === cand.type && e.amount === cand.amount && e.day >= from && e.day <= to);
    if (hit) return true;
  }
  return false;
}

if (typeof module !== "undefined") module.exports = { parseBankCsv, decodeBankFile, guessCategory, isLikelyDuplicate };
