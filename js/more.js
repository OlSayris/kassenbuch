/* Kassenbuch – Suche, Mehr-Seite (Kontostand, Budget, Kategorien, Sparziele, Sperre, Daten), Updates, Start.
   Braucht js/data.js und js/ui.js. */
"use strict";
const REPO = "OlSayris/kassenbuch";
const LOCK_AFTER_MS = 30000;   // App-Sperre greift, wenn die App länger als 30 s im Hintergrund war

/* ================= Suche ================= */
function renderSearch() {
  $("#title").textContent = "Suche";
  if (!$("#sFrom").value) $("#sFrom").value = today().slice(0, 4) + "-01-01";
  if (!$("#sTo").value) $("#sTo").value = today();
  const names = [...new Set([...state.cats.out, ...state.cats.in].map(([n]) => n))];
  const sel = $("#sCat").value;
  $("#sCat").innerHTML = `<option value="">Alle Kategorien</option>`
    + names.map((n) => `<option value="${esc(n)}"${n === sel ? " selected" : ""}>${esc(n)}</option>`).join("");
  const from = $("#sFrom").value, to = $("#sTo").value;
  const res = from && to && from <= to
    ? search(state.entries, { q: $("#sQ").value, type: $("#sType").value, cat: $("#sCat").value, from, to }) : [];
  const total = (type) => res.filter((e) => e.type === type && !e.xfer).reduce((s, e) => s + e.amount, 0);
  $("#sSum").innerHTML = `<div><span class="mut">${res.length} Treffer · Einnahmen</span><b class="in">${fmt(total("in"))}</b></div>`
    + `<div><span class="mut">Ausgaben</span><b>${fmt(total("out"))}</b></div>`;
  renderList($("#sList"), res.slice(0, 300), false);
}
["#sQ", "#sType", "#sCat", "#sFrom", "#sTo"].forEach((s) => $(s).addEventListener("input", renderSearch));
$("#sList").onclick = (e) => {          // Treffer antippen → Monat öffnen
  const li = e.target.closest("li[data-t]"); if (!li) return;
  cur = +li.dataset.t; switchView("month");
};

/* ================= Einstellungen (Zahnrad) ================= */
let catType = "out";
function renderSettings() {
  $("#title").textContent = "Einstellungen";
  renderCatList();
  renderTemplates();
  $("#lockToggle").checked = state.lock;
  $("#lockToggle").disabled = !PLUGINS.NativeBiometric;
  $("#lockHint").textContent = PLUGINS.NativeBiometric
    ? "Beim Öffnen und nach 30 s im Hintergrund wird nach Fingerabdruck oder Display-PIN gefragt. Die Daten selbst sind nicht verschlüsselt."
    : "Nur in der Android-App verfügbar.";
}

/* ---------- Vorlagen ---------- */
function renderTemplates() {
  $("#tplList").innerHTML = state.templates.length ? state.templates.map((t, i) => {
    const rep = t.repeat !== "none" ? `, ${REP_LABEL[t.repeat]}` : "";
    return `<li data-i="${i}"><span class="ico">${esc(catIcon(t.type, t.cat))}</span>`
      + `<div class="txt"><div>${esc(t.note || t.cat)}</div><div class="mut">${esc(t.cat)}${rep}</div></div>`
      + `<span class="amt ${t.type === "in" ? "in" : ""}">${t.type === "in" ? "+" : "−"}${fmt(t.amount)}</span>`
      + `<button class="del" aria-label="Vorlage löschen">✕</button></li>`;
  }).join("") : `<li class="mut">Noch keine Vorlagen.</li>`;
}
// Ganze Zeile antippen (nicht nur das kleine ✕) → Löschen-Abfrage im App-Dialog
$("#tplList").onclick = async (e) => {
  const li = e.target.closest("li[data-i]"); if (!li) return;
  const t = state.templates[+li.dataset.i];
  if ((await ask(`Vorlage „${t.note || t.cat}“ (${fmt(t.amount)}) löschen?`, [["yes", "🗑️ Löschen"]])) !== "yes") return;
  setState({ templates: state.templates.filter((x) => x.id !== t.id) });
  toast("Vorlage gelöscht");
};

/* ---------- Kategorien ---------- */
function renderCatList() {
  $("#catList").innerHTML = state.cats[catType].map(([n, i], idx) => `<li data-i="${idx}"><span class="ico">${esc(i)}</span>`
    + `<div class="txt"><div>${esc(n)}</div></div><button class="ed" aria-label="Bearbeiten">✎</button>`
    + (n === "Sonstiges" ? "" : `<button class="del" aria-label="Löschen">✕</button>`) + `</li>`).join("");
}
$("#catSeg").onclick = (e) => {
  const b = e.target.closest("button"); if (!b) return;
  catType = b.dataset.type; setSeg("#catSeg", "type", catType); renderCatList();
};
$("#catList").onclick = async (e) => {
  const li = e.target.closest("li[data-i]"); if (!li) return;
  const [name, icon] = state.cats[catType][+li.dataset.i];
  if (e.target.closest(".del")) {
    if (!confirm(`Kategorie „${name}“ löschen?\nBestehende Buchungen werden zu „Sonstiges“.`)) return;
    return setState(deleteCat(state, catType, name));
  }
  // Bearbeiten: bisheriger Name und Symbol stehen schon im Feld („Sonstiges“ behält seinen Namen)
  const fields = name === "Sonstiges" ? [{ label: "Symbol", value: icon, type: "emoji" }]
    : [{ label: "Name", value: name }, { label: "Symbol", value: icon, type: "emoji" }];
  const r = await inputBox("Kategorie bearbeiten", fields);
  if (!r) return;
  const [newName, newIcon] = name === "Sonstiges" ? [name, r[0]] : r;
  const next = renameCat(state, catType, name, newName, newIcon.slice(0, 8));
  if (next === state) return toast("Name ungültig oder schon vergeben");
  setState(next);
};
$("#btnCatAdd").onclick = async () => {
  const r = await inputBox("Neue Kategorie", [{ label: "Name", value: "" }, { label: "Symbol", value: "🏷️", type: "emoji" }]);
  if (!r) return;
  const name = r[0].slice(0, 30), icon = (r[1] || "🏷️").slice(0, 8);
  if (!name) return toast("Name darf nicht leer sein");
  if (state.cats[catType].some(([n]) => n === name)) return toast("Kategorie gibt es schon");
  const list = state.cats[catType], at = list.findIndex(([n]) => n === "Sonstiges");
  const next = [...list.slice(0, at), [name, icon], ...list.slice(at)];   // vor „Sonstiges“ einreihen
  setState({ cats: { ...state.cats, [catType]: next } });
};

/* ---------- Sparziele ---------- */
function renderGoals() {
  $("#goalList").innerHTML = state.goals.length ? state.goals.map((g, i) => {
    const p = Math.min(100, Math.max(0, (g.saved / g.target) * 100));
    return `<div class="goal" data-i="${i}"><div class="row"><b>${esc(g.name)}</b><span>${fmt(g.saved)} / ${fmt(g.target)}</span></div>`
      + `<div class="track"><div class="fill" style="width:${p}%"></div></div>`
      + `<div class="row"><span class="mut">${g.saved >= g.target ? "🎉 Ziel erreicht!" : "noch " + fmt(g.target - g.saved)}</span>`
      + `<span><button class="link" data-a="pay">± Betrag</button><button class="link" data-a="del">Löschen</button></span></div></div>`;
  }).join("") : `<p class="mut">Noch keine Sparziele.</p>`;
}
$("#goalList").onclick = async (e) => {
  const b = e.target.closest("button[data-a]"); if (!b) return;
  const i = +b.closest(".goal").dataset.i, g = state.goals[i];
  if (b.dataset.a === "del") {
    if (confirm(`Sparziel „${g.name}“ löschen?`)) setState({ goals: state.goals.filter((_, k) => k !== i) });
    return;
  }
  const r = await inputBox(`Sparziel „${g.name}“`, [{ label: "Betrag einzahlen (negativ = entnehmen)", value: "", mode: "decimal" }]);
  if (!r) return;
  const c = parseSigned(r[0]);
  if (isNaN(c) || !c) return toast("Ungültiger Betrag");
  setState({ goals: state.goals.map((x, k) => (k === i ? { ...x, saved: x.saved + c } : x)) });
};
$("#btnGoalAdd").onclick = async () => {
  const r = await inputBox("Neues Sparziel", [{ label: "Wofür? (z. B. Urlaub)", value: "" }, { label: "Zielbetrag in €", value: "", mode: "decimal" }]);
  if (!r) return;
  const name = r[0].slice(0, 30), target = parseAmount(r[1]);
  if (!name) return toast("Name darf nicht leer sein");
  if (isNaN(target)) return toast("Ungültiger Zielbetrag");
  setState({ goals: [...state.goals, { id: uid(), name, target, saved: 0 }] });
};

/* ---------- App-Sperre (Fingerabdruck / Display-PIN, nur Android-App) ---------- */
let verifying = false, hiddenAt = 0, ignoreVisUntil = 0, pendingNew = null;
const BIO = { reason: "Kassenbuch entsperren", title: "Kassenbuch", subtitle: "Fingerabdruck oder Display-PIN",
              negativeButtonText: "Abbrechen", useFallback: true, maxAttempts: 5 };
/** true = Identität bestätigt, false = nicht bestätigt (erneut versuchen).
    null = am Handy ist gar keine Displaysperre (PIN/Muster/Fingerabdruck) mehr eingerichtet. */
async function verify() {
  verifying = true;
  try {
    const a = await PLUGINS.NativeBiometric.isAvailable({ useFallback: true });
    if (!a.isAvailable && !a.deviceIsSecure) return null;   // nur dann – vorübergehende Biometrie-Sperren zählen nicht
    await PLUGINS.NativeBiometric.verifyIdentity(BIO);
    return true;
  } catch { return false; }
  finally { verifying = false; ignoreVisUntil = Date.now() + 1500; }   // Rückkehr aus dem System-Dialog ≠ „Hintergrund“
}
function showLock() {
  document.querySelectorAll("dialog[open]").forEach((d) => d.close());
  $("#lock").hidden = false;
  unlock();
}
async function unlock() {
  if (verifying) return;
  const ok = await verify();
  if (ok === null) {   // kein Fingerabdruck/PIN mehr am Gerät: nicht aussperren, Sperre abschalten
    setState({ lock: false });
    toast("App-Sperre deaktiviert – am Handy ist keine Displaysperre eingerichtet");
  }
  if (ok !== false) {
    $("#lock").hidden = true;
    if (pendingNew) { const t = pendingNew; pendingNew = null; openSheet(null, null, t); }
  }
}
$("#btnUnlock").onclick = unlock;
$("#lockToggle").onchange = async (e) => {
  const want = e.target.checked;
  const ok = await verify();
  if (ok === null) { e.target.checked = false; return toast("Bitte zuerst am Handy Fingerabdruck oder Displaysperre einrichten"); }
  if (!ok) { e.target.checked = !want; return toast("Nicht bestätigt"); }
  setState({ lock: want });
  toast(want ? "App-Sperre aktiviert" : "App-Sperre deaktiviert");
};
document.addEventListener("visibilitychange", () => {
  if (!state.lock || !PLUGINS.NativeBiometric || verifying || Date.now() < ignoreVisUntil) return;
  if (document.visibilityState === "hidden") hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > LOCK_AFTER_MS && $("#lock").hidden) showLock();
  if (document.visibilityState === "visible") hiddenAt = 0;
});

/* ---------- Export & Import ---------- */
/** Datei weitergeben: in der App über den Teilen-Dialog, im Browser als Download */
async function shareFile(name, text, mime, title) {
  if (PLUGINS.Filesystem && PLUGINS.Share) {
    try {
      const r = await PLUGINS.Filesystem.writeFile({ path: name, data: text, directory: "CACHE", encoding: "utf8" });
      await PLUGINS.Share.share({ title, url: r.uri });
    } catch (err) { if (!/cancel/i.test(String(err && err.message))) toast("Export fehlgeschlagen"); }
    return;
  }
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type: mime })), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
$("#btnExport").onclick = () => shareFile(`kassenbuch-${today()}.json`, JSON.stringify({ schemaVersion: SCHEMA, ...state }, null, 2),
  "application/json", "Kassenbuch-Backup");
/** CSV für Excel/Steuer: Zeitraum wählen, nur Buchungen bis heute */
$("#btnCsv").onclick = async () => {
  const y = +today().slice(0, 4), first = state.entries.reduce((m, e) => (e.date < m ? e.date : m), today());
  const span = await ask("Welchen Zeitraum als CSV exportieren?",
    [[`${y}`, `Dieses Jahr (${y})`], [`${y - 1}`, `Letztes Jahr (${y - 1})`], ["all", "Alles"]]);
  if (!span) return;
  const from = span === "all" ? first : `${span}-01-01`, end = span === "all" ? today() : `${span}-12-31`;
  const to = end < today() ? end : today();
  const items = search(state.entries, { from, to });
  if (!items.length) return toast("Keine Buchungen in diesem Zeitraum");
  // BOM (U+FEFF), damit Excel Umlaute richtig liest
  await shareFile(`kassenbuch-${span === "all" ? "alles" : span}.csv`, String.fromCharCode(0xfeff) + toCsv(items), "text/csv", "Kassenbuch als CSV");
};
$("#btnImport").onclick = () => $("#file").click();
$("#file").onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  try {
    const raw = JSON.parse(await f.text()), data = migrate(raw);
    const total = Array.isArray(raw) ? raw.length : (raw && Array.isArray(raw.entries) ? raw.entries.length : 0);
    const dropped = total - data.entries.length;
    if (!confirm(`${data.entries.length} Buchungen importieren?` + (dropped ? `\nAchtung: ${dropped} fehlerhafte Einträge werden übersprungen.` : "")
      + `\nDie aktuellen ${state.entries.length} Buchungen werden ersetzt (vorher besser exportieren).`)) return;
    await backup(currentJson(), "vor-import");   // aktuellen Stand sichern, bevor er ersetzt wird
    state = { ...data, lock: state.lock };   // Sperr-Einstellung des Geräts behalten
    save(); render(); toast("Import erfolgreich");
  } catch { toast("Datei konnte nicht gelesen werden"); }
};

/* ================= Updates ================= */
// Fallback: feste Kopie der neuesten APK; normalerweise wird die versionierte Datei geladen (kassenbuch-1.5.4.apk)
let apkUrl = `https://github.com/${REPO}/releases/latest/download/kassenbuch.apk`;
const newer = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function checkApkUpdate(manual) {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const rel = await r.json(), latest = String(rel.tag_name || "").replace(/^v/, "");
    if (latest && newer(latest, window.APP_VERSION)) {
      const asset = (rel.assets || []).find((a) => a.name === `kassenbuch-${latest}.apk`);
      if (asset) apkUrl = asset.browser_download_url;
      $("#updText").textContent = `Neue Version ${latest} verfügbar`;
      $("#updBar").hidden = false;
    } else if (manual) toast(`Du hast die neueste Version (${window.APP_VERSION})`);
  } catch { if (manual) toast("Update-Prüfung nicht möglich – keine Verbindung?"); }
}
$("#updBtn").onclick = () => {   // Capacitor öffnet externe Links im System-Browser → APK laden → installieren
  toast("Download startet – danach die APK öffnen und „Aktualisieren“ tippen");
  setTimeout(() => { location.href = apkUrl; }, 600);
};
let swReg = null;
async function checkWebUpdate() {
  if (!swReg) return toast("Updates werden hier nicht unterstützt");
  try {
    await swReg.update();
    if (!swReg.installing && !swReg.waiting) toast("Du hast die neueste Version");
  } catch { toast("Update-Prüfung nicht möglich – keine Verbindung?"); }
}
$("#btnUpdate").onclick = () => (NATIVE ? checkApkUpdate(true) : checkWebUpdate());
function initUpdates() {
  if (NATIVE) {
    $("#version").textContent = "Version " + window.APP_VERSION;
    checkApkUpdate(false);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkApkUpdate(false); });
    return;
  }
  if (!("serviceWorker" in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;   // false beim allerersten Start
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {   // neue Version aktiv → einmal neu laden
    if (!hadController || reloading) return;
    reloading = true; sessionStorage.setItem("kb-updated", "1");
    // Nicht mitten in einer Eingabe neu laden: warten, bis kein Dialog mehr offen ist
    const tryReload = () => (document.querySelector("dialog[open]") ? setTimeout(tryReload, 1000) : location.reload());
    tryReload();
  });
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((reg) => {
    swReg = reg;
    const check = () => reg.update().catch(() => {});
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
    check();
  }).catch(() => {});
  navigator.serviceWorker.ready.then((reg) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => {
      $("#version").textContent = "Version " + e.data;
      if (sessionStorage.getItem("kb-updated")) { sessionStorage.removeItem("kb-updated"); toast("App aktualisiert auf Version " + e.data); }
    };
    reg.active.postMessage("version", [ch.port2]);
  });
}

/* ================= App-Kurzbefehle („Neue Ausgabe“ / „Neue Einnahme“) ================= */
// Android: langes Drücken aufs App-Symbol → kassenbuch://neu/out | in. PWA: ./?neu=out | in (manifest.json „shortcuts“).
function shortcutType(url) {
  const m = /^kassenbuch:\/\/neu\/(in|out)\b/.exec(String(url || ""));
  return m ? m[1] : null;
}
function openNew(type) {
  if (!type) return;
  if (!$("#lock").hidden) { pendingNew = type; return; }   // erst nach dem Entsperren öffnen
  if (view !== "month" && view !== "year") switchView("month");
  openSheet(null, null, type);
}
async function initShortcuts() {
  const web = new URLSearchParams(location.search).get("neu");
  if (web === "in" || web === "out") { history.replaceState(null, "", location.pathname); openNew(web); }
  if (!PLUGINS.App) return;
  // Kurz warten: Rückkehr aus dem Hintergrund kann zuerst die App-Sperre zeigen (die schließt offene Dialoge)
  PLUGINS.App.addListener("appUrlOpen", (e) => setTimeout(() => openNew(shortcutType(e.url)), 400));
  try { const r = await PLUGINS.App.getLaunchUrl(); if (r && r.url) openNew(shortcutType(r.url)); } catch { /* kein Start-Link */ }
}

/* ================= Start ================= */
(async () => {
  await startupLoad();   // erst laden (mit Sicherung vor Updates), dann Sperre prüfen, dann anzeigen
  if (state.lock && PLUGINS.NativeBiometric) showLock();
  render();
  initUpdates();
  initShortcuts();
  if (!NATIVE && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
})();
