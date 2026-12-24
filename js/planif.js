// Calculs faits dans le téléphone : replacer les dîners selon le jour des courses, et la liste de courses.
// Aucune donnée n'est envoyée : tout se calcule à partir du fichier déchiffré.

const JOUR_MS = 86400000;
export const ecart = (a, b) => Math.round((new Date(a) - new Date(b)) / JOUR_MS); // a − b en jours
export const ajoute = (iso, n) => new Date(new Date(iso).getTime() + n * JOUR_MS).toISOString().slice(0, 10);

// Données trop vieilles pour la semaine affichée : faites avant le vendredi qui la précède (le menu se prépare
// le vendredi depuis le 20/12/2026 : une publication du vendredi vaut jusqu'au dimanche de la semaine suivante).
// maj = « AAAA-MM-JJ HH:MM ». Renvoie l'âge en jours, ou null si les données sont récentes.
export function ageSiAnciennes(maj, aujourdhui) {
  const jour = String(maj || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) return null;
  const age = ecart(aujourdhui, jour);
  const lundi = ajoute(aujourdhui, -((new Date(aujourdhui).getUTCDay() + 6) % 7));
  return jour < ajoute(lundi, -3) ? age : null;
}

const LIB_CONTRAINTE = { simple: "plat simple", avance_ou_simple: "prêt d'avance ou simple", libre: "temps libre" };
export const libelleContrainte = (c) => LIB_CONTRAINTE[c] || c;

// Pourquoi ce plat ne va pas ce jour-là (liste vide = il va).
export function problemes(plat, jour, coursesDate, coursesAvant) {
  const p = [];
  if (!plat) return p;
  if (jour.contrainte === "simple" && !plat.simple) p.push(`trop long un soir « plat simple » (${plat.temps} min)`);
  if (jour.contrainte === "avance_ou_simple" && !plat.simple && !plat.avance) p.push("ni simple ni préparable d'avance");
  if ((jour.gamelles_demain || []).length && !plat.se_garde) p.push("ne se garde pas pour les gamelles");
  const derniere = coursesDate && jour.date >= coursesDate ? coursesDate : coursesAvant;
  if (derniere) {
    const age = ecart(jour.date, derniere);
    if (age > plat.conservation_j) p.push(`produits frais achetés ${age} j avant (max ${plat.conservation_j} j) : les congeler à l'achat`);
  }
  return p;
}

// Replace les dîners des jours à venir pour respecter les contraintes en bougeant le moins de plats possible.
// aujourdhui = le jour où le changement a été décidé (pas la date du jour, sinon le menu se recalcule chaque soir
// à partir du menu d'origine : un plat servi deux fois, un autre jamais).
// reorganiser = faux : on garde le menu tel quel et on signale seulement les problèmes.
export function planifier(semaine, plats, coursesDate, coursesAvant, aujourdhui, reorganiser = true) {
  const jours = semaine.jours;
  const mobiles = reorganiser ? jours.map((j, i) => i).filter((i) => jours[i].diner && jours[i].date >= aujourdhui) : [];
  const platsMobiles = mobiles.map((i) => jours[i].diner);
  const cout = (perm) => {
    let deplaces = 0, viol = 0;
    perm.forEach((pid, k) => {
      const i = mobiles[k];
      if (pid !== jours[i].diner) deplaces++;
      viol += problemes(plats[pid], jours[i], coursesDate, coursesAvant).length;
    });
    return viol * 100 + deplaces;
  };
  let meilleur = platsMobiles.slice(), meilleurCout = cout(meilleur);
  if (meilleurCout > 0 && mobiles.length <= 7) {
    const perm = (arr, n = arr.length) => {
      if (n <= 1) { const c = cout(arr); if (c < meilleurCout) { meilleurCout = c; meilleur = arr.slice(); } return; }
      for (let i = 0; i < n; i++) {
        perm(arr, n - 1);
        const j = n % 2 ? 0 : i;
        [arr[j], arr[n - 1]] = [arr[n - 1], arr[j]];
      }
    };
    perm(platsMobiles.slice());
  }
  const diners = jours.map((j) => j.diner);
  mobiles.forEach((i, k) => { diners[i] = meilleur[k]; });
  const resultat = jours.map((j, i) => ({
    date: j.date,
    diner: diners[i],
    deplace: diners[i] !== j.diner,
    problemes: problemes(plats[diners[i]], j, coursesDate, coursesAvant),
  }));
  return resultat;
}

// ---------- portions ----------
const arrondi1 = (x) => Math.round(x * 10) / 10;

// Portion de Nico : 0,3 × besoins du jour ÷ (kcal réelles d'une part × coefficient global), bornée 1,0–1,3.
// Les enfants et Manon ne changent jamais.
export function coefNico(besoinsKcal, plat, reglages) {
  const n = reglages.nico;
  const kcal = plat?.nutrition?.kcal;
  if (!kcal || !besoinsKcal) return n.coef_min;
  return Math.max(n.coef_min, Math.min(n.coef_max, arrondi1((n.part_diner * besoinsKcal) / (kcal * reglages.coef_global))));
}

const sommeEnfants = (reglages) => reglages.enfants.reduce((s, e) => s + e.portion, 0);

// Parts d'un dîner : Nico (coef) + Manon 1 + enfants, plus les gamelles du lendemain faites avec le même plat.
export function partsDiner(jour, plat, besoinsDemainKcal, reglages) {
  const coef = coefNico(jour.besoins.kcal, plat, reglages);
  const coefGam = coefNico(besoinsDemainKcal || jour.besoins.kcal, plat, reglages);
  const enfants = sommeEnfants(reglages);
  const diner = coef + 1 + enfants;
  const gam = (jour.gamelles_demain || []).reduce((s, g) => s + (g === "Nico" ? coefGam : 1), 0);
  const v = (x) => String(arrondi1(x)).replace(".", ",");
  return {
    coef, coefGam, diner, gamelles: gam, total: diner + gam,
    detail: `Nico ${v(coef)} + Manon 1 + enfants ${v(enfants)}` + (gam ? ` + gamelles ${jour.gamelles_demain.join(", ")} ${v(gam)}` : ""),
  };
}

// Parts de chaque jour d'une semaine selon le plan (dîners éventuellement déplacés).
export function partsSemaine(semaine, plan, plats, reglages, besoinsApresKcal) {
  const jours = semaine.jours;
  return jours.map((j, i) => partsDiner(j, plats[plan[i].diner], i + 1 < jours.length ? jours[i + 1].besoins.kcal : besoinsApresKcal, reglages));
}

// Nombre de parts d'un midi (« parts » écrit dans le menu quand il y a des invités).
export function partsMidi(jour, plat, reglages) {
  if (jour.midi?.parts) return jour.midi.parts;
  const qui = (jour.midi && jour.midi.qui) || [];
  const enfants = Object.fromEntries(reglages.enfants.map((e) => [e.nom, e.portion]));
  let n = 0;
  for (const q of qui) {
    if (q === "Nico") n += coefNico(jour.besoins.kcal, plat, reglages);
    else if (q === "Manon") n += 1;
    else if (q === "famille") n += coefNico(jour.besoins.kcal, plat, reglages) + 1 + sommeEnfants(reglages);
    else if (q === "enfants") n += sommeEnfants(reglages);
    else n += enfants[q] || 1;
  }
  return n;
}

// Ce qui reste à couvrir pour Nico ce jour-là (pour lui seul, jamais pour les enfants).
// midi = {kcal, p, texte} ce que Nico mange à midi (gamelle ou plat), ou null si non compté.
export function aCompleter(jour, plat, coef, midi, reglages) {
  const n = reglages.nico;
  const part = (x) => (plat?.nutrition ? plat.nutrition[x] * reglages.coef_global * coef : 0);
  const diner = { kcal: part("kcal"), p: part("p") };
  const fond = n.fond.kcal;
  const reste = jour.besoins.kcal - fond - diner.kcal - (midi ? midi.kcal : 0);
  const manqueP = n.prot_diner_g - diner.p;
  const proteines = manqueP >= n.seuil_g ? n.proteines.map((a) => {
    const nb = Math.max(1, Math.ceil(manqueP / a.p));
    return { texte: `${nb} ${nb > 1 ? a.pluriel : a.nom}`, p: nb * a.p, kcal: nb * a.kcal };
  }) : [];
  const nom = (plat?.nom || "").toLowerCase();
  const feculent = n.energie_100g.find((e) => e.mots.some((m) => nom.includes(m))) || n.energie_100g[n.energie_100g.length - 1];
  return { diner, fond, midi, reste, cibleP: n.prot_diner_g, manqueP, proteines,
    repere: { nom: feculent.nom, g: 50, kcal: Math.round(feculent.kcal / 2), p: feculent.p / 2 } };
}

export function quantite(ing, parts, coef) {
  return ing.qte * parts * coef;
}

export function prix(ing, q) {
  if (ing.prix_u != null) return q * ing.prix_u;
  if (ing.prix_kg != null) return (q / 1000) * ing.prix_kg;
  return 0;
}

export function formate(q, u) {
  if (u === "g" || u === "ml") { // toujours arrondi au-dessus : jamais moins que le besoin
    const petit = Math.ceil(q / 10 - 1e-9) * 10;
    if (petit < 1000) return `${petit} ${u}`;
    return `${(Math.ceil(q / 100 - 1e-9) / 10).toFixed(1).replace(".", ",")} ${u === "g" ? "kg" : "L"}`;
  }
  const n = Math.ceil(q * 2) / 2;
  return `${String(n).replace(".", ",")} ${u}${n > 1 ? "s" : ""}`;
}

// Au magasin, on n'achète pas un demi-œuf : pièces et tranches entières.
export const formateAchat = (q, u) => formate(u === "g" || u === "ml" ? q : Math.ceil(q - 1e-9), u);

// Liste de courses : ce qui est consommé à partir du jour des courses, regroupé par rayon.
// Ce qui est mangé avant le jour des courses doit déjà être à la maison (acheté aux courses précédentes).
// suite = {semaine, plan, parts, coursesDate} de la semaine suivante : ses repas jusqu'à la veille de ses
// propres courses sont achetés maintenant (sinon ils ne seraient sur aucune liste).
export function listeCourses(semaine, plan, parts, plats, reglages, coursesDate, suite = null) {
  const coef = reglages.coef_global;
  const lignes = new Map();
  const avant = new Map();
  const ajouteJour = (j, pl, pa, cible, etiquette) => {
    const repas = [];
    if (pl.diner) repas.push([pl.diner, pa.total]);
    if (j.midi_plat) repas.push([j.midi_plat, partsMidi(j, plats[j.midi_plat], reglages)]);
    for (const [pid, n] of repas) {
      const plat = plats[pid];
      if (!plat) continue;
      for (const ing of plat.ingredients) {
        if (ing.placard) continue;
        const cle = `${ing.nom}|${ing.u}`;
        const l = cible.get(cle) || { nom: ing.nom, u: ing.u, rayon: ing.rayon, q: 0, prix: 0, pour: new Set() };
        const q = quantite(ing, n, coef);
        l.q += q;
        l.prix += prix(ing, q);
        l.pour.add(etiquette);
        cible.set(cle, l);
      }
    }
  };
  semaine.jours.forEach((j, i) => {
    ajouteJour(j, plan[i], parts[i], coursesDate && j.date >= coursesDate ? lignes : avant, j.jour.split(" ")[0]);
  });
  if (coursesDate && suite) {
    suite.semaine.jours.forEach((j, i) => {
      if (!suite.coursesDate || j.date < suite.coursesDate) ajouteJour(j, suite.plan[i], suite.parts[i], lignes, j.jour);
    });
  }
  const parRayon = (m) => {
    const r = {};
    for (const l of m.values()) (r[l.rayon] = r[l.rayon] || []).push(l);
    for (const k in r) r[k].sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
    return r;
  };
  const total = [...lignes.values()].reduce((s, l) => s + l.prix, 0);
  return { rayons: parRayon(lignes), avant: parRayon(avant), total };
}
