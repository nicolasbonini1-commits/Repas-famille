// Liste de courses partagée (ajouts dictés ou tapés + produits habituels), sans GitHub.
// Stockage : un petit script Google Apps Script de Nico (scripts/liste-partagee.gs), dont l'adresse
// n'est jamais dans le dépôt : elle est donnée une fois par téléphone (#liste=<adresse>) et reste dans le téléphone.
// Sans adresse, ou hors réseau, la liste marche sur le téléphone seul ; les changements faits hors réseau
// sont renvoyés au prochain chargement.

const VIDE = () => ({ ajouts: [], habituels: [], notes: [] });
const lire = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const ecrire = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const propre = (t) => String(t || "").trim().replace(/\s+/g, " ").replace(/^./, (c) => c.toUpperCase()).slice(0, 60);
const meme = (a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }) === 0;

// Même logique que dans scripts/liste-partagee.gs (à garder identiques).
export function appliquer(s, op) {
  const nom = propre(op.nom);
  if (op.type === "ajout" && nom && !s.ajouts.some((a) => !a.fait && meme(a.nom, nom)))
    s.ajouts.push({ id: op.id, nom, fait: false, par: op.par || "" });
  if (op.type === "cocher") s.ajouts.forEach((a) => { if (a.id === op.id) a.fait = !a.fait; });
  if (op.type === "retirer") s.ajouts = s.ajouts.filter((a) => a.id !== op.id);
  if (op.type === "vider_faits") s.ajouts = s.ajouts.filter((a) => !a.fait);
  if (op.type === "hab_ajout" && nom && !s.habituels.some((h) => meme(h, nom))) s.habituels.push(nom);
  if (op.type === "hab_retirer") s.habituels = s.habituels.filter((h) => !meme(h, nom));
  if (op.type === "hab_tout") s.habituels.forEach((h, i) => {
    if (!s.ajouts.some((a) => !a.fait && meme(a.nom, h))) s.ajouts.push({ id: `${op.id}-${i}`, nom: h, fait: false, par: op.par || "" });
  });
  if (op.type === "note") {
    s.notes = (s.notes || []).filter((n) => !(n[0] === op.date && n[1] === op.plat && n[2] === op.qui));
    s.notes.push([op.date, op.plat, op.qui, Number(op.note)]);
  }
  s.ajouts = s.ajouts.slice(-150);
  s.habituels = s.habituels.slice(0, 80);
  return s;
}

export const Liste = {
  url: () => lire("liste_url", null),
  etat: () => lire("liste_etat", VIDE()),
  enAttente: () => lire("liste_file", []).length,
  partagee: () => !!lire("liste_url", null),

  // Récupère la liste commune (et envoie d'abord ce qui a été fait hors réseau).
  async synchroniser() {
    const url = this.url();
    if (!url) return false;
    try {
      const file = lire("liste_file", []);
      let s = null;
      for (const op of file) s = await envoyer(url, op);
      ecrire("liste_file", []);
      s = s || await (await fetch(url, { cache: "no-store" })).json();
      if (s?.ajouts) ecrire("liste_etat", s);
      return true;
    } catch { return false; }
  },

  // Applique tout de suite sur le téléphone, puis envoie ; hors réseau, garde l'opération pour plus tard.
  async faire(op) {
    op.id = op.id || `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    ecrire("liste_etat", appliquer(this.etat(), op));
    const url = this.url();
    if (!url) return;
    try {
      const s = await envoyer(url, op);
      if (s?.ajouts) ecrire("liste_etat", s);
    } catch {
      ecrire("liste_file", [...lire("liste_file", []), op]);
    }
  },
};

// Corps en texte simple : pas de requête préalable du navigateur (CORS), ce que Apps Script ne sait pas gérer.
async function envoyer(url, op) {
  const r = await fetch(url, { method: "POST", body: JSON.stringify(op) });
  return r.json();
}

// Dictée : « lait, 6 œufs et du papier toilette » → 3 articles.
export const dicteeDispo = () => !!(window.SpeechRecognition || window.webkitSpeechRecognition);
export function decouper(texte) {
  return String(texte).split(/\s*(?:,|;|\bet puis\b|\bpuis\b|\bet\b)\s*/i).map(propre).filter(Boolean);
}
export function dicter(quandFini, quandErreur) {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  const r = new R();
  r.lang = "fr-FR";
  r.interimResults = false;
  r.maxAlternatives = 1;
  r.onresult = (e) => quandFini(e.results[0][0].transcript);
  r.onerror = (e) => quandErreur(e.error);
  r.start();
  return r;
}
