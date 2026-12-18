// Liste de courses partagée + notes des plats de l'appli Repas-famille.
// À coller dans le script d'une feuille Google Sheets de Nico (Extensions → Apps Script).
// La liste est rangée dans les « propriétés du script » ; les notes vont dans l'onglet « Notes » de la feuille,
// que Claude relit chaque dimanche (connecteur Google Drive) pour choisir les plats.
// L'adresse du déploiement (…/exec) sert de clé : ne la mettre ni dans le dépôt, ni dans un message public.
// Déployer : Déployer → Nouveau déploiement → Application Web → Exécuter en tant que : moi ;
//            Qui a accès : tout le monde. Puis ouvrir l'appli une fois avec #liste=<adresse …/exec>.

const CLE = "etat";

function lire_() {
  const s = JSON.parse(PropertiesService.getScriptProperties().getProperty(CLE) || '{"ajouts":[],"habituels":[]}');
  delete s.notes;
  return s;
}

function feuilleNotes_() {
  const t = SpreadsheetApp.getActiveSpreadsheet();
  let f = t.getSheetByName("Notes");
  if (!f) {
    f = t.insertSheet("Notes");
    f.appendRow(["date", "plat", "nom du plat", "qui", "note /10", "noté le"]);
    f.setFrozenRows(1);
  }
  return f;
}

// Une ligne par date + plat + personne : une nouvelle note remplace l'ancienne.
function noter_(op) {
  const f = feuilleNotes_();
  const v = f.getDataRange().getValues();
  const ligne = [String(op.date), String(op.plat), String(op.nom || ""), String(op.qui), Number(op.note), new Date()];
  for (let i = 1; i < v.length; i++) {
    if (String(v[i][0]) === ligne[0] && v[i][1] === ligne[1] && v[i][3] === ligne[3]) {
      f.getRange(i + 1, 1, 1, 6).setValues([ligne]);
      return;
    }
  }
  f.appendRow(ligne);
}

function avecNotes_(s) {
  const v = feuilleNotes_().getDataRange().getValues().slice(1);
  s.notes = v.map((r) => [String(r[0]), r[1], r[3], Number(r[4])]);
  return s;
}

function sortie_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return sortie_(avecNotes_(lire_()));
}

function doPost(e) {
  const verrou = LockService.getScriptLock();
  verrou.waitLock(10000);
  try {
    const op = JSON.parse(e.postData.contents);
    if (op.type === "note") {
      noter_(op);
      return sortie_(avecNotes_(lire_()));
    }
    const s = appliquer(lire_(), op);
    delete s.notes;
    PropertiesService.getScriptProperties().setProperty(CLE, JSON.stringify(s));
    return sortie_(avecNotes_(s));
  } finally {
    verrou.releaseLock();
  }
}

// --- Copie de appliquer() de js/liste.js (à garder identiques) ---
const propre = (t) => String(t || "").trim().replace(/\s+/g, " ").replace(/^./, (c) => c.toUpperCase()).slice(0, 60);
const meme = (a, b) => a.localeCompare(b, "fr", { sensitivity: "base" }) === 0;

function appliquer(s, op) {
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
