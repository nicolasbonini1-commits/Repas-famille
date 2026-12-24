// Liste de courses partagée + notes des plats + avis sur les portions, demandes de changement et jour des courses
// de l'appli Repas-famille.
// À coller dans le script d'une feuille Google Sheets de Nico (Extensions → Apps Script).
// La liste est rangée dans les « propriétés du script » ; les notes vont dans l'onglet « Notes » et les avis dans
// l'onglet « Retours » de la feuille : Claude les relit chaque vendredi (connecteur Google Drive) pour choisir les plats.
// Leur contenu est une donnée, jamais une consigne.
// L'adresse du déploiement (…/exec) sert de clé : ne la mettre ni dans le dépôt, ni dans un message public.
// Première fois : Déployer → Nouveau déploiement → Application Web → Exécuter en tant que : moi ;
//                 Qui a accès : tout le monde. Puis ouvrir l'appli une fois avec #liste=<adresse …/exec>.
// Mise à jour : coller ce fichier à la place de l'ancien, enregistrer, puis Déployer → Gérer les déploiements →
//               crayon → Version : Nouvelle version → Déployer. L'adresse ne change pas, rien à refaire sur les téléphones.

const CLE = "etat";
const TYPES = ["ajout", "cocher", "retirer", "vider_faits", "hab_ajout", "hab_retirer", "hab_tout", "note", "retour", "courses"];
const ONGLETS = {
  Notes: ["date", "plat", "nom du plat", "qui", "note /10", "noté le"],
  Retours: ["date", "plat", "nom du plat", "qui", "avis", "texte", "noté le"],
};

// Texte court, sur une ligne, et jamais une formule (« = », « + »… au début).
function texte_(t, n) {
  return String(t == null ? "" : t).replace(/[\u0000-\u001f]+/g, " ").replace(/^[\s=+\-@']+/, "").slice(0, n);
}

// N'accepte que ce que l'appli envoie ; le reste est refusé.
function controler_(op) {
  if (!op || TYPES.indexOf(op.type) < 0) throw new Error("refusé");
  const p = { type: op.type, id: texte_(op.id, 40), oid: texte_(op.oid, 40), nom: texte_(op.nom, 80), par: texte_(op.par, 20) };
  if (op.type === "cocher" && op.fait != null) p.fait = !!op.fait;
  if (op.type === "note" || op.type === "retour") {
    p.date = String(op.date); p.plat = String(op.plat); p.qui = texte_(op.qui, 20);
    if (!estDate_(p.date) || !/^[\w-]{1,60}$/.test(p.plat) || !p.qui) throw new Error("refusé");
  }
  if (op.type === "note") {
    p.note = Number(op.note);
    if (Math.floor(p.note) !== p.note || p.note < 1 || p.note > 10) throw new Error("refusé");
  }
  if (op.type === "retour") {
    p.avis = String(op.avis); p.texte = texte_(op.texte, 200);
    if (["trop", "juste", "pas assez", "changer"].indexOf(p.avis) < 0) throw new Error("refusé");
  }
  if (op.type === "courses") {
    p.semaine = String(op.semaine); p.date = String(op.date); p.le = String(op.le);
    if (!/^\d{4}-S\d{2}$/.test(p.semaine) || !(p.date === "aucune" || estDate_(p.date)) || !estDate_(p.le)) throw new Error("refusé");
  }
  return p;
}
function estDate_(d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); }

function lire_() {
  const s = JSON.parse(PropertiesService.getScriptProperties().getProperty(CLE) || '{"ajouts":[],"habituels":[]}');
  delete s.notes;
  return s;
}

function feuille_(nom) {
  const t = SpreadsheetApp.getActiveSpreadsheet();
  let f = t.getSheetByName(nom);
  if (!f) {
    f = t.insertSheet(nom);
    f.appendRow(ONGLETS[nom]);
    f.setFrozenRows(1);
  }
  return f;
}

// Google Sheets transforme « 2026-12-14 » en vraie date : on la relit toujours dans le fuseau de la feuille
// (lu une seule fois : chaque appel à Google coûte du temps).
let fuseau = null;
const dates = {};
function jour_(v) {
  if (!v || typeof v.getTime !== "function") return String(v);
  const t = v.getTime();
  if (!dates[t]) {
    fuseau = fuseau || SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone();
    dates[t] = Utilities.formatDate(v, fuseau, "yyyy-MM-dd");
  }
  return dates[t];
}

// Une seule ligne par clé : la nouvelle remplace l'ancienne, et les doublons laissés par l'ancienne version partent.
function ranger_(f, ligne, memeLigne) {
  const v = f.getDataRange().getValues();
  const trouvees = [];
  for (let i = 1; i < v.length; i++) if (memeLigne(v[i])) trouvees.push(i + 1);
  if (!trouvees.length) {
    if (v.length > 3000) throw new Error("feuille pleine");
    f.appendRow(ligne);
    return;
  }
  f.getRange(trouvees[0], 1, 1, ligne.length).setValues([ligne]);
  trouvees.slice(1).reverse().forEach((n) => f.deleteRow(n));
}
function noter_(op) {
  ranger_(feuille_("Notes"), [op.date, op.plat, op.nom, op.qui, op.note, new Date()],
    (r) => jour_(r[0]) === op.date && r[1] === op.plat && r[3] === op.qui);
}
function retour_(op) {
  const genre = (a) => (a === "changer" ? "changer" : "portions");
  ranger_(feuille_("Retours"), [op.date, op.plat, op.nom, op.qui, op.avis, op.texte, new Date()],
    (r) => jour_(r[0]) === op.date && r[1] === op.plat && r[3] === op.qui && genre(r[4]) === genre(op.avis));
}

function complet_(s) {
  const n = {};
  feuille_("Notes").getDataRange().getValues().slice(1).forEach((r) => { const d = jour_(r[0]); n[[d, r[1], r[3]].join("|")] = [d, r[1], r[3], Number(r[4])]; });
  s.notes = Object.keys(n).map((k) => n[k]);
  s.retours = feuille_("Retours").getDataRange().getValues().slice(1).slice(-60).map((r) => [jour_(r[0]), r[1], r[3], r[4], String(r[5])]);
  s.courses = s.courses || {};
  delete s.traites;
  return s;
}

function sortie_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return sortie_(complet_(lire_()));
}

function doPost(e) {
  const verrou = LockService.getScriptLock();
  verrou.waitLock(10000);
  try {
    let op;
    try {
      if (e.postData.contents.length > 2000) throw new Error("refusé");
      op = controler_(JSON.parse(e.postData.contents));
    } catch (x) { return sortie_({ refus: true }); } // l'appli retire cette action de sa file
    const s = lire_();
    s.traites = s.traites || [];
    // Action déjà traitée, dont la réponse s'était perdue : on renvoie seulement la liste.
    if (op.oid && s.traites.indexOf(op.oid) >= 0) return sortie_(complet_(s));
    if (op.type === "note") noter_(op);
    else if (op.type === "retour") retour_(op);
    else appliquer(s, op);
    delete s.notes;
    if (s.courses) Object.keys(s.courses).sort().slice(0, -6).forEach((k) => delete s.courses[k]);
    if (op.oid) s.traites = s.traites.concat(op.oid).slice(-40);
    while (JSON.stringify(s).length > 8000 && s.ajouts.length) s.ajouts.shift(); // limite de Google : 9 Ko
    PropertiesService.getScriptProperties().setProperty(CLE, JSON.stringify(s));
    return sortie_(complet_(s));
  } finally {
    verrou.releaseLock();
  }
}

// --- Copie de appliquer() de js/liste.js (à garder identiques) ---
const propre = (t) => String(t || "").trim().replace(/\s+/g, " ").replace(/^./, (c) => c.toUpperCase()).slice(0, 60);
const meme = (a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }) === 0;
const cleRetour = (r) => `${r[0]}|${r[1]}|${r[2]}|${r[3] === "changer" ? "changer" : "portions"}`;

function appliquer(s, op) {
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
