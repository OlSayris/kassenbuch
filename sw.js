// Service Worker – bei JEDER Änderung an einer Datei VERSION erhöhen!
const VERSION = "1.5.12";
const CACHE = "kassenbuch-" + VERSION;
const FILES = ["./", "./index.html", "./manifest.json", "./sw.js", "./js/data.js", "./js/bankcsv.js", "./js/ui.js", "./js/accounts.js", "./js/budget.js", "./js/backup.js",
  "./js/insights.js", "./js/bankimport.js", "./js/more.js",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/maskable-512.png", "./icons/apple-touch-icon.png",
  "./fonts/atkinson-400.woff2", "./fonts/atkinson-700.woff2"];

// Installieren: alle Dateien frisch vom Server holen (HTTP-Cache umgehen) und sofort aktiv werden
self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FILES.map((u) => new Request(u, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

// Aktivieren: alte Caches löschen und offene Seiten sofort übernehmen
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first: online immer die neueste Version, offline aus dem Cache
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    fetch(req, { cache: "no-cache" })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match("./index.html")))
  );
});

// Die App fragt per MessageChannel nach der Versionsnummer
self.addEventListener("message", (e) => {
  if (e.data === "version" && e.ports[0]) e.ports[0].postMessage(VERSION);
});
