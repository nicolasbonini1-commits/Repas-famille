// Marche sans réseau (magasin) : l'appli et les dernières données restent en mémoire.
// Changer CACHE à chaque modification de l'appli.
const CACHE = "repas-v5";
const COQUILLE = ["./", "index.html", "css/app.css", "js/app.js", "js/planif.js", "js/crypto.js", "js/liste.js", "manifest.json", "icons/icone-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(COQUILLE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Réseau d'abord (données fraîches), mémoire si pas de réseau.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copie = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copie)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
