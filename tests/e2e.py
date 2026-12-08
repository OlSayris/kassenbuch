"""Ende-zu-Ende-Test der Kassenbuch-App im Handyformat (Playwright, Chromium headless).

Aufruf (startet den Server automatisch):
  python <skills>/webapp-testing/scripts/with_server.py --server "node scripts/serve.js 8137" --port 8137 -- python tests/e2e.py
Screenshots landen in tests/screenshots/.
"""
import os
import sys
from playwright.sync_api import sync_playwright, expect

URL = os.environ.get("KB_URL", "http://localhost:8137/")
SHOTS = os.path.join(os.path.dirname(__file__), "screenshots")
os.makedirs(SHOTS, exist_ok=True)
errors = []


def step(name):
    print(f"  ✓ {name}")


def L(page, sel):
    """Monatsliste: erst alle Summen-Zeilen (gleiche Kategorie) aufklappen, dann suchen."""
    while page.locator("#list li.grp:not(.open)").count():
        page.locator("#list li.grp:not(.open)").first.click()
    return page.locator("#list " + sel)


def add_entry(page, amount, category, note="", repeat=None):
    page.click("#fab")
    page.fill("#amount", amount)
    if repeat:
        page.click(f"#repSeg [data-rep={repeat}]")
    if note:
        page.fill("#note", note)                     # Notizfeld ist direkt sichtbar
    page.click(f"#tiles button:has-text('{category}')")   # Kategorie nur auswählen …
    page.click("#btnSave")                           # … gespeichert wird mit dem Knopf


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    ctx = browser.new_context(viewport={"width": 360, "height": 780}, locale="de-DE", has_touch=True)
    page = ctx.new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())          # confirm() bestätigen
    page.goto(URL)
    page.wait_for_load_state("networkidle")

    expect(page.locator("#list .empty")).to_contain_text("Tippe unten rechts auf")
    step("Leere Monatsansicht zeigt Hinweis")

    add_entry(page, "12,50", "Lebensmittel", "Bäcker")
    expect(L(page, "li[data-id]")).to_have_count(1)
    expect(page.locator("#sumOut")).to_have_text("12,50 €")
    step("Ausgabe erfassen (Betrag + Kachel)")

    page.click("#fab")
    page.fill("#amount", "9")
    page.click("#tiles button:has-text('Freizeit')")
    expect(page.locator("#sheet")).to_have_attribute("open", "")     # Kachel allein speichert nicht
    page.keyboard.press("Escape")
    expect(L(page, "li[data-id]")).to_have_count(1)
    page.click("#fab")
    page.fill("#amount", "9")
    page.click("#btnSave")
    expect(page.locator("#sheet")).to_have_attribute("open", "")     # ohne Kategorie kein Speichern
    page.keyboard.press("Escape")
    step("Kategorie wählt nur aus, Speichern-Knopf nötig, Kategorie Pflicht")

    page.click("#fab")
    page.click("#typeSeg [data-type=in]")
    page.fill("#amount", "2.500")
    page.click("#tiles button:has-text('Gehalt')")
    page.click("#btnSave")
    expect(page.locator("#saldo")).to_have_text("2.487,50 €")
    step("Einnahme erfassen, „Übrig“ stimmt (Tausenderpunkt)")

    page.click("#list li:has-text('Bäcker')")
    expect(page.locator("#sheetTitle")).to_have_text("Buchung bearbeiten")
    page.fill("#amount", "15")
    page.click("#btnSave")
    expect(page.locator("#sumOut")).to_have_text("15,00 €")
    step("Buchung bearbeiten")

    page.click("#list li:has-text('Bäcker')")
    page.click("#btnDelete")
    expect(L(page, "li:has-text('Bäcker')")).to_have_count(0)
    step("Buchung löschen (im Bearbeiten-Dialog)")

    # Tastatur-Simulation: bei 480 px Höhe muss „Speichern“ sichtbar bleiben (klebt unten im Dialog)
    page.set_viewport_size({"width": 360, "height": 480})
    page.click("#fab")
    bottom = page.evaluate("document.querySelector('#btnSave').getBoundingClientRect().bottom")
    assert bottom <= 480, f"Speichern-Knopf verdeckt (unten bei {bottom}px)"
    page.screenshot(path=os.path.join(SHOTS, "erfassen-tastatur.png"))
    page.keyboard.press("Escape")
    page.set_viewport_size({"width": 360, "height": 780})
    step("Speichern-Knopf bei offener Tastatur sichtbar")

    add_entry(page, "60", "Versicherung", "Haftpflicht", repeat="halfyearly")
    expect(L(page, "li:has-text('Haftpflicht')")).to_contain_text("halbjährlich")
    step("Halbjährliche Buchung")

    page.click("#list li:has-text('Haftpflicht')")
    page.click("#btnCopy")
    expect(page.locator("#sheetTitle")).to_contain_text("Kopie")
    expect(page.locator("#amount")).to_have_value("60,00")
    expect(page.locator("#tiles button.sel")).to_contain_text("Versicherung")
    page.click("#btnSave")
    expect(L(page, "li:has-text('Haftpflicht')")).to_have_count(2)
    step("Buchung kopieren")

    page.click("#fab")
    expect(page.locator("#noteChips button").first).to_be_visible()
    page.click("#noteChips button:has-text('Haftpflicht')")
    expect(page.locator("#note")).to_have_value("Haftpflicht")
    page.fill("#note", "Bäck")
    expect(page.locator("#noteChips button")).to_have_count(0)        # filtert beim Tippen
    page.fill("#note", "Bäcker")
    page.fill("#amount", "3,40")
    page.click("#tiles button:has-text('Lebensmittel')")
    page.click("#btnTemplate")
    assert page.evaluate("state.templates.length") == 1, "Vorlage nicht gespeichert"
    page.keyboard.press("Escape")
    step("Notiz-Vorschläge (letzte Eingaben) und „Als Vorlage“ speichern")

    page.click("#fab")
    page.click("#quick button:has-text('⭐')")
    expect(page.locator("#amount")).to_have_value("3,40")
    expect(page.locator("#tiles button.sel")).to_contain_text("Lebensmittel")
    page.click("#btnSave")
    expect(L(page, "li:has-text('Bäcker')")).to_have_count(1)
    step("Vorlage beim Erfassen einfügen und speichern")

    page.click("#fab")
    page.click("#quick .tplEdit")
    page.click("#askBtns button:has-text('Bäcker')")
    page.click("#askBtns button:has-text('Löschen')")
    expect(page.locator("#quick .tplEdit")).to_have_count(0)  # wartet, bis der Dialog zu ist
    assert page.evaluate("state.templates.length") == 0, "Vorlage im Dialog nicht gelöscht"
    page.fill("#amount", "3,40")
    page.fill("#note", "Bäcker")
    page.click("#tiles button:has-text('Lebensmittel')")
    page.click("#btnTemplate")
    page.keyboard.press("Escape")
    page.click("#gear")
    page.click("#tplList li:has-text('Bäcker')")
    page.click("#askBtns button:has-text('Löschen')")
    expect(page.locator("#tplList li")).to_have_text("Noch keine Vorlagen.")
    page.click("#gear")
    step("Vorlagen löschen: im Erfassen-Dialog (✎ Vorlagen) und unter ⚙ → Vorlagen")

    page.click("#fab")
    page.fill("#amount", "4,20")
    page.click("#tiles .newcat")
    page.fill("#inpFields input:not([type=hidden])", "Kaffee")
    page.click("#inpFields .emojis button:has-text('☕')")
    page.click("#inpForm button[type=submit]")
    expect(page.locator("#tiles button.sel")).to_contain_text("Kaffee")
    page.click("#btnSave")
    expect(L(page, "li:has-text('Kaffee')")).to_contain_text("☕")
    step("Neue Kategorie direkt beim Erfassen, Symbol per Antippen")

    for view, title in [("year", "Jahr"), ("budget", "Budget"), ("accounts", "Konten"), ("month", "")]:
        page.click(f"#tabbar [data-view={view}]")
        expect(page.locator(f"#{view}View")).to_be_visible()
        if title:
            expect(page.locator("#title")).to_contain_text(title)
        page.screenshot(path=os.path.join(SHOTS, f"{view}.png"), full_page=True)
    step("Untere Leiste: alle Bereiche erreichbar")

    page.click("#searchBtn")
    page.fill("#sQ", "gehalt")
    expect(page.locator("#sList li[data-id]")).to_have_count(1)
    page.click("#searchBtn")
    expect(page.locator("#monthView")).to_be_visible()
    step("Suche über Lupe, zweiter Tipp führt zurück")

    add_entry(page, "30", "Lebensmittel")              # Ausgabe, die das Budget überschreitet
    page.click("#tabbar [data-view=budget]")
    page.fill("#bList input[data-i='1']", "10")
    page.press("#bList input[data-i='1']", "Enter")
    expect(page.locator("#bList .bitem").nth(1)).to_contain_text("überschritten")
    step("Budget je Kategorie, Überschreitung wird angezeigt")

    width = page.evaluate("document.documentElement.scrollWidth")
    assert width <= 360, f"Horizontales Scrollen: {width}px"
    step("Kein horizontales Scrollen bei 360 px")

    page.reload()
    page.wait_for_load_state("networkidle")
    expect(L(page, "li[data-id]")).to_have_count(6)
    step("Daten nach Neuladen erhalten")

    # Datenverlust simulieren: Hauptdaten weg → App stellt die automatische Sicherung wieder her
    backups = page.evaluate("Object.keys(JSON.parse(localStorage.getItem('kassenbuch-backups') || '{}'))")
    assert backups, "Keine automatische Sicherung angelegt"
    page.evaluate("localStorage.removeItem('kassenbuch')")
    page.reload()
    page.wait_for_load_state("networkidle")
    expect(L(page, "li[data-id]").first).to_be_visible()
    step(f"Automatische Sicherung vorhanden ({len(backups)}) und Wiederherstellung nach Datenverlust")

    # ---------- Neue Funktionen (1.5.10) in frischem Kontext ----------
    ctx2 = browser.new_context(viewport={"width": 360, "height": 780}, locale="de-DE", has_touch=True, accept_downloads=True)
    page = ctx2.new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    page.goto(URL + "?neu=in")                          # PWA-Kurzbefehl „Neue Einnahme“
    page.wait_for_load_state("networkidle")
    expect(page.locator("#sheet")).to_have_attribute("open", "")
    expect(page.locator("#typeSeg button.on")).to_have_text("Einnahme")
    assert "neu=" not in page.url, "Kurzbefehl-Parameter bleibt in der Adresse"
    page.fill("#amount", "2000")
    page.click("#repSeg [data-rep=monthly]")
    page.click("#tiles button:has-text('Gehalt')")
    page.click("#btnSave")
    step("Kurzbefehl ?neu=in öffnet direkt „Neue Einnahme“")

    page.click("#fab")
    page.fill("#amount", "80")
    page.fill("#note", "Großeinkauf")
    page.click("#tiles button:has-text('Lebensmittel')")
    page.click("#btnSplit")
    page.click("#askBtns button:has-text('Freizeit')")
    page.fill("#inpFields input", "20")
    page.click("#inpForm button[type=submit]")
    expect(L(page, "li:has-text('Großeinkauf')")).to_have_count(2)
    expect(L(page, "li:has-text('Großeinkauf')").first).to_contain_text("60,00")
    expect(page.locator("#sumOut")).to_have_text("80,00 €")
    step("Buchung aufteilen: 60 € Lebensmittel + 20 € Freizeit")

    add_entry(page, "750", "Wohnen", "Miete", repeat="monthly")
    expect(page.locator("#fixedLinkM")).to_contain_text("750,00 € pro Monat")
    page.click("#fixedLinkM button")
    expect(page.locator("#fixedView")).to_be_visible()
    expect(page.locator("#title")).to_have_text("Fixkosten")
    expect(page.locator("#fxOut li")).to_contain_text("Miete")
    expect(page.locator("#fxSum")).to_contain_text("9.000,00 €")
    page.screenshot(path=os.path.join(SHOTS, "fixkosten.png"), full_page=True)
    page.click("#fxOut li:has-text('Miete')")
    expect(page.locator("#sheetTitle")).to_have_text("Buchung bearbeiten")
    page.keyboard.press("Escape")
    page.evaluate("handleBack()")                      # Android-Zurück-Taste
    expect(page.locator("#monthView")).to_be_visible()
    step("Fixkosten-Übersicht (Monat/Jahr), Antippen öffnet die Serie, Zurück")

    page.click("#tabbar [data-view=accounts]")
    page.click("#btnAccAdd")
    inputs = page.locator("#inpFields input:not([type=hidden])")
    inputs.nth(0).fill("Sparbuch")
    inputs.nth(1).fill("1000")
    page.click("#inpForm button[type=submit]")
    page.click("#btnXfer")
    page.click("#askBtns button:has-text('Kassenbuch')")
    page.click("#askBtns button:has-text('Sparbuch')")
    page.fill("#inpFields input", "100")
    page.click("#inpForm button[type=submit]")
    expect(page.locator("#accList li:has-text('Sparbuch')")).to_contain_text("1.100,00 €")
    expect(page.locator("#aFcast")).to_contain_text("Prognose Kassenbuch")
    page.screenshot(path=os.path.join(SHOTS, "konten-prognose.png"), full_page=True)
    page.click("#tabbar [data-view=month]")
    expect(L(page, "li:has-text('Sparbuch')")).to_contain_text("↔️")
    expect(page.locator("#sumOut")).to_have_text("830,00 €")      # Umbuchung zählt nicht als Ausgabe
    step("Umbuchung Kassenbuch → Sparbuch, keine Ausgabe, Prognose im Konten-Reiter")

    page.click("#tabbar [data-view=year]")
    expect(page.locator("#trAvg")).to_contain_text("Ø")
    page.select_option("#trCat", "in|Gehalt")
    expect(page.locator("#trAvg")).to_contain_text("2.000,00 €")
    page.screenshot(path=os.path.join(SHOTS, "trend.png"), full_page=True)
    step("Trend je Kategorie (12 Monate) im Jahr")

    page.click("#gear")
    with page.expect_download() as dl:
        page.click("#btnCsv")
        page.click("#askBtns button:has-text('Dieses Jahr')")
    csv = open(dl.value.path(), encoding="utf-8-sig").read()
    assert csv.startswith("Datum;Art;Kategorie;Notiz;Betrag"), csv[:60]
    assert "Ausgabe;Lebensmittel;Großeinkauf;-60,00" in csv, csv
    assert "Umbuchung;Umbuchung" in csv, csv
    step("CSV-Export (Excel) mit Umlauten und negativen Ausgaben")

    bank = os.path.join(SHOTS, "sparkasse-test.csv")
    d1 = page.evaluate("today().split('-').reverse().join('.')")
    with open(bank, "w", encoding="cp1252") as f:
        f.write('"Auftragskonto";"Buchungstag";"Valutadatum";"Buchungstext";"Verwendungszweck";"Beguenstigter/Zahlungspflichtiger";"Betrag";"Waehrung"\n')
        f.write(f'"DE1";"{d1}";"{d1}";"LASTSCHRIFT";"Einkauf";"REWE Markt Müller";"-23,45";"EUR"\n')
        f.write(f'"DE1";"{d1}";"{d1}";"GUTSCHRIFT";"Lohn";"Firma GmbH";"2000,00";"EUR"\n')
        f.write(f'"DE1";"{d1}";"{d1}";"KARTE";"Kino";"Cinema";"-9,00";"EUR"\n')
    page.set_input_files("#bankFile", bank)
    expect(page.locator("#imp")).to_have_attribute("open", "")
    expect(page.locator("#impList li")).to_have_count(3)
    rewe = page.locator("#impList li:has-text('REWE')")
    expect(rewe.locator("select")).to_have_value("Lebensmittel")
    expect(page.locator("#impList li:has-text('Firma')")).to_have_class("dup")   # Gehalt ist schon als Serie da
    page.screenshot(path=os.path.join(SHOTS, "bank-import.png"))
    page.click("#impOk")
    expect(L(page, "li:has-text('REWE Markt Müller')")).to_have_count(1)
    expect(L(page, "li:has-text('Cinema')")).to_have_count(1)
    expect(L(page, "li:has-text('Firma')")).to_have_count(0)
    step("Kontoauszug-Import (Sparkasse, Windows-1252): Vorschlag, Duplikat abgewählt")

    page.reload()                                      # alle Summen-Zeilen wieder zugeklappt
    page.wait_for_load_state("networkidle")
    grp = page.locator("#list li.grp:has-text('Lebensmittel')")
    expect(grp).to_contain_text("2 Buchungen")
    expect(grp).to_contain_text("83,45 €")             # 60,00 + 23,45
    expect(page.locator("#list li.sub")).to_have_count(0)
    grp.click()
    expect(page.locator("#list li.sub")).to_have_count(2)
    grp.click()
    page.click("#fab")
    page.fill("#amount", "5")
    page.fill("#note", "Markt einzeln")
    page.click("#tiles button:has-text('Lebensmittel')")
    page.check("#single")
    page.click("#btnSave")
    expect(page.locator("#list li[data-id]:not(.sub):has-text('Markt einzeln')")).to_have_count(1)
    expect(grp).to_contain_text("83,45 €")             # einzelne Buchung nicht mitsummiert
    page.screenshot(path=os.path.join(SHOTS, "monat-summen.png"), full_page=True)
    step("Monatsliste: gleiche Kategorie summiert (aufklappbar), „Einzeln anzeigen“ bleibt separat")

    width = page.evaluate("document.documentElement.scrollWidth")
    assert width <= 360, f"Horizontales Scrollen: {width}px"
    page.screenshot(path=os.path.join(SHOTS, "monat-neu.png"), full_page=True)
    step("Monatsansicht mit Prognose, kein horizontales Scrollen")

    browser.close()

if errors:
    print("FEHLER in der Konsole:\n  " + "\n  ".join(errors))
    sys.exit(1)
print("Alle E2E-Schritte bestanden.")
