"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");

// data.js und bankcsv.js sind Browser-Skripte mit gemeinsamen Globals → ein gemeinsamer Kontext
const ctx = { TextDecoder }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../js/data.js"), "utf8") + "\n"
  + fs.readFileSync(path.join(__dirname, "../js/bankcsv.js"), "utf8")
  + "\n;globalThis.B={parseBankCsv,decodeBankFile,guessCategory,isLikelyDuplicate,monthIdx};", ctx);
const B = ctx.B;
const plain = (x) => JSON.parse(JSON.stringify(x));
const parse = (text) => plain(B.parseBankCsv(text));

const SPARKASSE = [
  '"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Glaeubiger ID";"Mandatsreferenz";"Kundenreferenz (End-to-End)";"Sammlerreferenz";"Lastschrift Ursprungsbetrag";"Auslagenersatz Ruecklastschrift";"Beguenstigter/Zahlungspflichtiger";"Kontonummer/IBAN";"BIC (SWIFT-Code)";"Betrag";"Waehrung";"Info"',
  '"DE00123";"28.11.24";"28.11.24";"KARTENZAHLUNG";"REWE SAGT DANKE";"";"";"";"";"";"";"REWE Markt";"DE02";"BIC";"-23,45";"EUR";"Umsatz gebucht"',
  '"DE00123";"01.12.2024";"01.12.2024";"GEHALT";"Gehalt November";"";"";"";"";"";"";"Firma GmbH";"DE03";"BIC";"2.500,00";"EUR";"Umsatz gebucht"',
].join("\r\n");

const ING = [
  "Umsatzanzeige;Datei erstellt am: 28.11.2024 10:15",
  ";Letztes Update: aktuell",
  "",
  "IBAN;DE12 3456 7890",
  "Kontoname;Girokonto",
  "Bank;ING",
  "Zeitraum;01.11.2024 - 28.11.2024",
  "Saldo;1.234,56;EUR",
  "",
  "Sortierung;Datum absteigend",
  "",
  "Buchung;Wertstellungsdatum;Auftraggeber/Empfänger;Buchungstext;Verwendungszweck;Saldo;Währung;Betrag;Währung",
  "27.11.2024;27.11.2024;Vermieter Huber;Dauerauftrag;Miete November;1.234,56;EUR;-650,00;EUR",
  "26.11.2024;26.11.2024;Firma AG;Gehalt/Rente;Lohn 11/2024;1.884,56;EUR;2.000,00;EUR",
].join("\n");

const DKB = [
  '"Konto";"Girokonto"',
  '"Zeitraum:";"01.11.2024 - 28.11.2024"',
  '"Kontostand vom 28.11.2024:";"1.234,56 €"',
  "",
  '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
  '"28.11.24";"28.11.24";"Gebucht";"Max Mustermann";"REWE Markt GmbH";"Einkauf";"Ausgang";"DE02";"-23,45";"";"";""',
  '"27.11.24";"27.11.24";"Gebucht";"Firma AG";"Max Mustermann";"Lohn";"Eingang";"DE03";"2.000,00";"";"";""',
].join("\n");

const COMDIRECT = [
  ";",
  '"Umsatzübersicht";"Zeitraum: 01.11.2024 - 28.11.2024";',
  ";",
  '"Buchungstag";"Wertstellung (Valuta)";"Vorgang";"Buchungstext";"Umsatz in EUR";',
  '"28.11.2024";"28.11.2024";"Lastschrift / Belastung";"Buchungstext: REWE SAGT DANKE Ref. XYZ";"-23,45";',
  '"27.11.2024";"27.11.2024";"Übertrag / Überweisung";"Auftraggeber: Firma Buchungstext: Lohn";"2.000,00";',
  "",
  '"Alter Kontostand";"";"";"";"1.000,00 EUR";',
  '"Neuer Kontostand";"";"";"";"2.976,55 EUR";',
].join("\n");

test("Sparkasse: Datum, Betrag, Gegenseite, Zweck; Ursprungsbetrag wird nicht genommen", () => {
  const r = parse(SPARKASSE);
  assert.equal(r.error, null);
  assert.deepEqual(r.rows, [
    { date: "2024-11-28", amount: -2345, payee: "REWE Markt", purpose: "REWE SAGT DANKE", cat: "" },
    { date: "2024-12-01", amount: 250000, payee: "Firma GmbH", purpose: "Gehalt November", cat: "" },
  ]);
});

test("ING: Metadaten vor der Kopfzeile, Saldo nie als Betrag", () => {
  const r = parse(ING);
  assert.equal(r.error, null);
  assert.deepEqual(r.rows, [
    { date: "2024-11-27", amount: -65000, payee: "Vermieter Huber", purpose: "Miete November", cat: "" },
    { date: "2024-11-26", amount: 200000, payee: "Firma AG", purpose: "Lohn 11/2024", cat: "" },
  ]);
});

test("DKB: zweistelliges Jahr, Ausgabe nimmt Empfänger, Einnahme den Zahlungspflichtigen", () => {
  const r = parse(DKB);
  assert.equal(r.error, null);
  assert.deepEqual(r.rows, [
    { date: "2024-11-28", amount: -2345, payee: "REWE Markt GmbH", purpose: "Einkauf", cat: "" },
    { date: "2024-11-27", amount: 200000, payee: "Firma AG", purpose: "Lohn", cat: "" },
  ]);
});

test("comdirect: Fußzeilen und leere Spalte am Zeilenende werden übersprungen", () => {
  const r = parse(COMDIRECT);
  assert.equal(r.error, null);
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[0].date, "2024-11-28");
  assert.equal(r.rows[0].amount, -2345);
  assert.equal(r.rows[0].purpose, "Buchungstext: REWE SAGT DANKE Ref. XYZ");
  assert.equal(r.rows[1].amount, 200000);
});

test("eigener Export: Notiz wird zur Gegenseite, Kategorie bleibt erhalten", () => {
  const r = parse("Datum;Art;Kategorie;Notiz;Betrag\n2024-11-28;Ausgabe;Lebensmittel;Wocheneinkauf;-12,50\n2024-11-27;Einnahme;Gehalt;Lohn;2000,00\n");
  assert.deepEqual(r.rows, [
    { date: "2024-11-28", amount: -1250, payee: "Wocheneinkauf", purpose: "", cat: "Lebensmittel" },
    { date: "2024-11-27", amount: 200000, payee: "Lohn", purpose: "", cat: "Gehalt" },
  ]);
});

test("englisches CSV mit Komma: Anführungszeichen, Tausendertrenner, Payee und Description", () => {
  const r = parse('Date,Payee,Description,Amount,Balance\n2024-11-28,Cafe,"Coffee, shop",-3.50,100.00\n2024-11-29,ACME,Salary,"1,000.00",1100.00\n');
  assert.equal(r.error, null);
  assert.deepEqual(r.rows, [
    { date: "2024-11-28", amount: -350, payee: "Cafe", purpose: "Coffee, shop", cat: "" },
    { date: "2024-11-29", amount: 100000, payee: "ACME", purpose: "Salary", cat: "" },
  ]);
});

test("Tabulator als Trenner", () => {
  const r = parse("Datum\tBetrag\tVerwendungszweck\n28.11.2024\t-5,00\tKaffee\n");
  assert.deepEqual(r.rows, [{ date: "2024-11-28", amount: -500, payee: "", purpose: "Kaffee", cat: "" }]);
});

test("Feld mit Semikolon, Zeilenumbruch und doppeltem Anführungszeichen", () => {
  const r = parse('"Buchungstag";"Verwendungszweck";"Betrag"\n"28.11.2024";"Zeile eins; mit Semikolon\nZeile ""zwei""";"-5,00"\n');
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].purpose, 'Zeile eins; mit Semikolon Zeile "zwei"');
  assert.equal(r.rows[0].amount, -500);
});

test("Saldo-Spalte wird nie als Betrag benutzt", () => {
  assert.equal(parse("Buchungstag;Saldo;Umsatz\n28.11.2024;1.000,00;-5,00\n").rows[0].amount, -500);
  const r = parse("Datum;Saldo;Text\n28.11.2024;1.000,00;x\n");
  assert.deepEqual(r.rows, []);
  assert.equal(r.error, "Keine Spalten für Datum und Betrag gefunden");
});

test("ungültige Zeilen und Betrag 0 werden übersprungen", () => {
  const r = parse("Datum;Betrag;Verwendungszweck\n31.02.2024;-5,00;ungültiges Datum\n28.11.2024;abc;kein Betrag\n28.11.2024;0,00;null\nSumme;;\n29.11.2024;-1,00;ok\n");
  assert.deepEqual(r.rows.map((x) => x.purpose), ["ok"]);
});

test("Fehlermeldungen: leer, ohne Spalten, ohne Buchungen", () => {
  assert.equal(parse("").error, "Keine Spalten für Datum und Betrag gefunden");
  assert.equal(parse("Name;Alter\nAnna;3\n").error, "Keine Spalten für Datum und Betrag gefunden");
  const r = parse("Datum;Betrag\n");
  assert.deepEqual(r.rows, []);
  assert.ok(r.error);
});

test("decodeBankFile: UTF-8 mit BOM", () => {
  const b = Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from("Müller", "utf8")]);
  assert.equal(B.decodeBankFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), "Müller");
});

test("decodeBankFile: Windows-1252 (Umlaut als Einzelbyte)", () => {
  const b = Buffer.from("Lebensmittelmarkt M\xFCller", "latin1");
  assert.equal(B.decodeBankFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), "Lebensmittelmarkt Müller");
});

const CATS = { out: [["Wohnen", "🏠"], ["Lebensmittel", "🛒"], ["Freizeit", "🎉"], ["Sonstiges", "📦"]],
               in: [["Gehalt", "💼"], ["Sonstiges", "💶"]] };
const hist = (note, cat, date, type = "out") => ({ id: note + date, type, amount: 100, cat, note, date, repeat: "none", end: null, skip: [], schemaVersion: 3 });

test("guessCategory: Verlauf schlägt Stichwort", () => {
  const entries = [hist("REWE Markt", "Freizeit", "2024-10-01")];
  assert.equal(B.guessCategory("REWE Markt Berlin", "out", entries, CATS), "Freizeit");
  assert.equal(B.guessCategory("rewe markt", "out", entries, CATS), "Freizeit");
});

test("guessCategory: jüngste passende Buchung gewinnt, Art muss passen", () => {
  const entries = [hist("Bäckerei Schmidt", "Freizeit", "2024-09-01"), hist("Bäckerei Schmidt", "Wohnen", "2024-10-01"),
    hist("Bäckerei Schmidt", "Gehalt", "2024-11-01", "in")];
  assert.equal(B.guessCategory("Bäckerei Schmidt", "out", entries, CATS), "Wohnen");
});

test("guessCategory: Kategorie aus dem Verlauf, die es nicht mehr gibt, zählt nicht", () => {
  const entries = [hist("REWE Markt", "Gelöscht", "2024-10-01")];
  assert.equal(B.guessCategory("REWE Markt", "out", entries, CATS), "Lebensmittel");
});

test("guessCategory: Stichwort nur, wenn die Kategorie existiert; sonst Sonstiges", () => {
  assert.equal(B.guessCategory("EDEKA Center", "out", [], CATS), "Lebensmittel");
  assert.equal(B.guessCategory("Miete Dezember", "out", [], CATS), "Wohnen");
  assert.equal(B.guessCategory("Netflix", "out", [], CATS), "Sonstiges");   // Abos fehlt in CATS
  assert.equal(B.guessCategory("Lohn November", "in", [], CATS), "Gehalt");
  assert.equal(B.guessCategory("Erstattung Finanzamt", "in", [], CATS), "Sonstiges");   // Erstattung fehlt
  assert.equal(B.guessCategory("Unbekannt GmbH", "out", [], CATS), "Sonstiges");
});

test("guessCategory: kurze Stichwörter nur als ganzes Wort", () => {
  const cats = { out: [["Wohnen", "x"], ["Abos", "x"], ["Sonstiges", "x"]], in: [["Sonstiges", "x"]] };
  assert.equal(B.guessCategory("Gaststätte Adler", "out", [], cats), "Sonstiges");
  assert.equal(B.guessCategory("Skyline Bar", "out", [], cats), "Sonstiges");
  assert.equal(B.guessCategory("Gas Abschlag", "out", [], cats), "Wohnen");
  assert.equal(B.guessCategory("SKY Deutschland", "out", [], cats), "Abos");
});

const MIETE = { id: "m", type: "out", amount: 65000, cat: "Wohnen", note: "Miete", date: "2024-01-01", repeat: "monthly", end: null, skip: [], schemaVersion: 3 };

test("isLikelyDuplicate: Serie am 1., Bankbuchung am 2. → doppelt", () => {
  assert.equal(B.isLikelyDuplicate([MIETE], { type: "out", amount: 65000, date: "2024-11-02" }), true);
  assert.equal(B.isLikelyDuplicate([MIETE], { type: "out", amount: 65000, date: "2024-11-04" }), true);
});

test("isLikelyDuplicate: anderer Betrag, andere Art oder mehr als 3 Tage → nein", () => {
  assert.equal(B.isLikelyDuplicate([MIETE], { type: "out", amount: 65100, date: "2024-11-02" }), false);
  assert.equal(B.isLikelyDuplicate([MIETE], { type: "in", amount: 65000, date: "2024-11-02" }), false);
  assert.equal(B.isLikelyDuplicate([MIETE], { type: "out", amount: 65000, date: "2024-11-05" }), false);
  assert.equal(B.isLikelyDuplicate([], { type: "out", amount: 65000, date: "2024-11-02" }), false);
});

test("isLikelyDuplicate: über die Monatsgrenze hinweg", () => {
  const e = { ...MIETE, date: "2024-01-30", id: "x" };
  assert.equal(B.isLikelyDuplicate([e], { type: "out", amount: 65000, date: "2024-12-01" }), true);   // 30.11. ↔ 01.12.
  assert.equal(B.isLikelyDuplicate([MIETE], { type: "out", amount: 65000, date: "2024-10-29" }), true); // 01.11. ↔ 29.10. = genau 3 Tage
});
