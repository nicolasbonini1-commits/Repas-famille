// Liste de courses partagée de l'appli Repas-famille — à coller dans script.google.com (compte Google de Nico).
// Aucune donnée ici : la liste est rangée dans les « propriétés du script », dans le compte de Nico.
// L'adresse du déploiement (…/exec) sert de clé : ne la mettre ni dans le dépôt, ni dans un message public.
// Déployer : Déployer → Nouveau déploiement → Application Web → Exécuter en tant que : moi ;
//            Qui a accès : tout le monde. Puis ouvrir l'appli une fois avec #liste=<adresse …/exec>.

const CLE = "etat";

function lire_() {
  return JSON.parse(PropertiesService.getScriptProperties().getProperty(CLE) || '{"ajouts":[],"habituels":[]}');
}

function sortie_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return sortie_(lire_());
}

function doPost(e) {
  const verrou = LockService.getScriptLock();
  verrou.waitLock(10000);
  try {
    const s = appliquer(lire_(), JSON.parse(e.postData.contents));
    PropertiesService.getScriptProperties().setProperty(CLE, JSON.stringify(s));
    return sortie_(s);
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
  s.ajouts = s.ajouts.slice(-150);
  s.habituels = s.habituels.slice(0, 80);
  return s;
}
