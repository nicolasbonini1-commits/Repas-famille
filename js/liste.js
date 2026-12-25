// Liste de courses partagée (ajouts dictés ou tapés + produits habituels), notes, avis sur les portions, demandes de
// changement et jour des courses, sans GitHub.
// Stockage : un petit script Google Apps Script de Nico (scripts/liste-partagee.gs), dont l'adresse
// n'est jamais dans le dépôt : elle est donnée une fois par téléphone (#liste=<adresse>) et reste dans le téléphone.
// Sans adresse, ou hors réseau, tout marche sur le téléphone seul. Chaque action passe par une file d'attente envoyée
// dans l'ordre, une par une : une action n'en sort que quand le script a répondu.

const VIDE = () => ({ ajouts: [], habituels: [], notes: [], retours: [], courses: {} });
const lire = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const ecrire = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const propre = (t) => String(t || "").trim().replace(/\s+/g, " ").replace(/^./, (c) => c.toUpperCase()).slice(0, 60);
const meme = (a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }) === 0;
const cleRetour = (r) => `${r[0]}|${r[1]}|${r[2]}|${r[3] === "changer" ? "changer" : "portions"}`;

// Même logique que dans scripts/liste-partagee.gs (à garder identiques).
export function appliquer(s, op) {
  const nom = propre(op.nom);
  if (op.type === "ajout" && nom && !s.ajouts.some((a) => a.id === op.id || (!a.fait && meme(a.nom, nom))))
    s.ajouts.push({ id: op.id, nom, fait: false, par: op.par || "" });
  if (op.type === "cocher") s.ajouts.forEach((a) => { if (a.id === op.id) a.fait = op.fait == null ? !a.fait : !!op.fait; });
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
  if (op.type === "retour") {
    const r = [op.date, op.plat, op.qui, op.avis, String(op.texte || "").slice(0, 200)];
    s.retours = (s.retours || []).filter((x) => cleRetour(x) !== cleRetour(r));
    s.retours.push(r);
  }
  if (op.type === "courses") s.courses = { ...(s.courses || {}), [op.semaine]: { date: op.date, le: op.le } };
  // Au plus 80 articles (le script Google ne garde que 9 Ko) : les cochés partent les premiers.
  while (s.ajouts.length > 80) { const i = s.ajouts.findIndex((a) => a.fait); s.ajouts.splice(i < 0 ? 0 : i, 1); }
  s.habituels = s.habituels.slice(0, 80);
  return s;
}

// La feuille Google transforme « 2026-12-14 » en vraie date et le script la renvoie en toutes lettres
// (« Mon Dec 14 2026 … ») : on la remet en clair, et on garde la dernière note de chacun pour un même plat.
export function notesPropres(notes) {
  const m = new Map();
  for (const n of Array.isArray(notes) ? notes : []) {
    if (!Array.isArray(n)) continue;
    let d = String(n[0]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { const x = new Date(d); d = isNaN(x) ? d : x.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }); }
    const cle = `${d}|${n[1]}|${n[2]}`;
    m.delete(cle);
    m.set(cle, [d, n[1], n[2], Number(n[3])]);
  }
  return [...m.values()];
}

const NOUVEAUX = ["retour", "courses"]; // actions que l'ancienne version du script Google ignorait sans rien dire
let envoiEnCours = null;

export const Liste = {
  surChangement: () => {},
  url: () => lire("liste_url", null),
  etat: () => {
    const s = lire("liste_etat", null) || {};
    return { ajouts: Array.isArray(s.ajouts) ? s.ajouts : [], habituels: Array.isArray(s.habituels) ? s.habituels : [], notes: notesPropres(s.notes),
      retours: Array.isArray(s.retours) ? s.retours : [], courses: s.courses && typeof s.courses === "object" ? s.courses : {} };
  },
  file: () => {
    const f = lire("liste_file", []);
    return Array.isArray(f) ? f.map((o, i) => (o.oid ? o : { ...o, oid: `ancien-${i}-${o.type}-${o.id}` })) : [];
  },
  // Actions en attente d'envoi (sans celles qui attendent la nouvelle version du script Google).
  enAttente() { return this.file().filter((o) => this.complet() || !NOUVEAUX.includes(o.type)).length; },
  partagee: () => !!lire("liste_url", null),
  // Le script Google en place sait-il ranger les avis et le jour des courses ? (vu à sa dernière réponse)
  complet: () => lire("liste_complet", false) === true,

  // Range la réponse du script, puis remet par-dessus ce qui n'est pas encore parti.
  recevoir(s) {
    if (!s || !Array.isArray(s.ajouts) || !Array.isArray(s.habituels)) throw new Error("réponse illisible");
    const avant = this.etat();
    const complet = Array.isArray(s.retours);
    ecrire("liste_complet", complet);
    const neuf = { ajouts: s.ajouts, habituels: s.habituels, notes: notesPropres(s.notes),
      retours: complet ? s.retours : avant.retours, courses: complet ? s.courses || {} : avant.courses };
    ecrire("liste_etat", this.file().reduce(appliquer, neuf));
  },

  // Envoie la file dans l'ordre, puis relit la liste commune. Un seul envoi à la fois.
  synchroniser() {
    if (!this.url()) return Promise.resolve(false);
    envoiEnCours ??= this._envoyer().finally(() => { envoiEnCours = null; });
    return envoiEnCours;
  },
  async _envoyer() {
    const url = this.url();
    const avant = JSON.stringify([this.etat(), this.enAttente()]);
    let ok = false, relu = false;
    try {
      if (!this.complet() && this.file().some((o) => NOUVEAUX.includes(o.type))) { this.recevoir(await repondre(fetch(url, { cache: "no-store", signal: delai() }))); relu = true; }
      for (;;) {
        const op = this.file().find((o) => (this.complet() || !NOUVEAUX.includes(o.type)));
        if (!op) break;
        let s;
        try { s = await repondre(fetch(url, { method: "POST", body: JSON.stringify(op), signal: delai() })); }
        catch (e) {
          if (!(e instanceof Refus)) throw e; // panne passagère : on s'arrête là, l'ordre des actions est gardé
          ecrire("liste_file", this.file().filter((o) => o.oid !== op.oid)); // refusée pour de bon : elle ne bloque pas les suivantes
          continue;
        }
        ecrire("liste_file", this.file().filter((o) => o.oid !== op.oid));
        this.recevoir(s);
        relu = true;
      }
      if (!relu) this.recevoir(await repondre(fetch(url, { cache: "no-store", signal: delai() })));
      ok = true;
    } catch { /* pas de réseau : la file attend le prochain essai */ }
    if (JSON.stringify([this.etat(), this.enAttente()]) !== avant) this.surChangement();
    return ok;
  },

  // Applique tout de suite sur le téléphone, puis envoie ; hors réseau, l'action reste dans la file.
  faire(op) {
    const neuf = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    op.id = op.id || neuf();
    if (op.type === "cocher" && op.fait == null) op.fait = !this.etat().ajouts.find((a) => a.id === op.id)?.fait;
    try {
      ecrire("liste_etat", appliquer(this.etat(), op));
      if (!this.url() && !NOUVEAUX.includes(op.type)) return Promise.resolve();
      op.oid = neuf(); // numéro de l'action : le script ignore une action déjà traitée (réponse perdue en route)
      ecrire("liste_file", [...this.file(), op].slice(-200));
    } catch { // on le dit, au lieu de casser la page
      alert("Pas enregistré : la mémoire du téléphone est pleine ou bloquée.");
      return Promise.resolve();
    }
    return this.url() ? (envoiEnCours || Promise.resolve()).then(() => this.synchroniser()) : Promise.resolve();
  },
};

// Le script a répondu « refus » : cette action ne passera jamais, inutile de la renvoyer.
class Refus extends Error {}
const delai = () => AbortSignal.timeout?.(30000); // un réseau muet ne bloque pas la file pour toujours
// Corps en texte simple : pas de requête préalable du navigateur (CORS), ce que Apps Script ne sait pas gérer.
async function repondre(promesse) {
  const texte = await (await promesse).text();
  let s;
  try { s = JSON.parse(texte); } catch { throw new Error("page d'erreur"); }
  if (s?.refus) throw new Refus("refusée");
  if (!Array.isArray(s?.ajouts)) throw new Error("réponse illisible");
  return s;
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
