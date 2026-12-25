// Marche sans réseau (magasin) : l'appli et les dernières données restent en mémoire.
// Changer CACHE à CHAQUE modification de l'appli : sans ça, les téléphones gardent l'ancienne version.
// - fichiers de l'appli : servis depuis la mémoire, tous de la même version (une nouvelle version s'affiche à la 2e ouverture) ;
// - données (.json) : réseau d'abord, mémoire si le réseau manque, se trompe ou met plus de 4 secondes.
const CACHE = "repas-v7";
const COQUILLE = ["./", "index.html", "css/app.css", "js/app.js", "js/planif.js", "js/crypto.js", "js/liste.js", "manifest.json", "icons/icone-192.png"];
const DONNEES = ["data/donnees.enc.json", "etat.json"];
const PATIENCE_MS = 4000;
const frais = (u) => new Request(u, { cache: "reload" }); // sans passer par le cache du navigateur

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then(async (c) => {
    await c.addAll(COQUILLE.map(frais));
    await Promise.all(DONNEES.map((u) => c.add(frais(u)).catch(async () => { // réseau coupé en route : on garde le dernier menu connu
      const ancien = await caches.match(new URL(u, location).href, { ignoreSearch: true });
      if (ancien) await c.put(u, ancien);
    }))); // le menu est en mémoire dès la 1re ouverture
  }).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  // Seulement nos anciennes mémoires : les autres applis de Nico partagent la même adresse github.io.
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("repas-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const cle = u.origin + u.pathname; // sans ?… ni #… : le code de la famille n'est jamais rangé dans la mémoire
    const memoire = await c.match(cle);
    if (memoire && !/\.json$/.test(u.pathname)) return memoire;
    const reseau = fetch(e.request).then(async (r) => {
      if (!r.ok) throw new Error(String(r.status));
      const copie = new Response(await r.blob(), { headers: r.headers }); // lue en entier : une réponse coupée est refusée
      // Toujours rangée (une autre appli de la même adresse a pu vider nos mémoires : elles se remplissent à nouveau) ;
      // mémoire du téléphone pleine : la réponse fraîche sert quand même.
      await c.put(cle, copie.clone()).catch(() => {});
      return copie;
    });
    if (!memoire) return reseau;
    reseau.catch(() => {});
    return Promise.race([reseau, new Promise((ok) => setTimeout(ok, PATIENCE_MS, null))]).then((r) => r || memoire, () => memoire);
  })());
});
