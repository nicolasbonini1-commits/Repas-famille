// Textes des dîners pour l'agenda Google « Repas », calculés avec le code de l'appli (js/planif.js) :
// mêmes plats, mêmes parts, mêmes quantités que l'onglet « Jour ». Rien de personnel ici.
//
//   python3 -c "import json,sys; sys.path.insert(0,'scripts'); from chiffre import dechiffre, lire_code;
//     json.dump(dechiffre(json.load(open('data/donnees.enc.json')), lire_code()), open('/tmp/donnees.json','w'), ensure_ascii=False)"
//   node scripts/agenda-repas.mjs /tmp/donnees.json 2027-S01
//
// Sortie JSON : [{date, titre, description}] → un événement « journée entière » par dîner dans l'agenda
// « Repas » (mettre à jour l'existant du même jour, sinon le créer ; couleur 10, disponibilité libre).
import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const ici = dirname(fileURLToPath(import.meta.url));
const { partsSemaine, quantite, formate } = await import(join(ici, "..", "js", "planif.js"));
const [fichier, semaine] = process.argv.slice(2);
const d = JSON.parse(readFileSync(fichier, "utf8"));
const i = d.semaines.findIndex((s) => s.id === semaine);
if (i < 0) { console.error(`Semaine ${semaine} absente des données`); process.exit(1); }
const s = d.semaines[i];
const plan = s.jours.map((j) => ({ diner: j.diner }));
const parts = partsSemaine(s, plan, d.plats, d.reglages, d.semaines[i + 1]?.jours[0]?.besoins?.kcal);
const coef = d.reglages.coef_global;
const nb = (x) => String(Math.round(x * 10) / 10).replace(".", ",");
const v = (x) => String(x).replace(".", ",");
const sortie = s.jours.filter((j) => j.diner).map((j) => {
  const k = s.jours.indexOf(j), p = d.plats[j.diner], pa = parts[k];
  const ings = p.ingredients.map((g) => g.qte == null ? `${g.nom} (placard)`
    : `${g.nom} : ${formate(quantite(g, pa.total, coef), g.u)}${g.placard ? " (placard)" : ""}`);
  const gam = j.gamelles_demain || [];
  const description = (j.pourquoi ? `<b>${j.pourquoi}</b><br><br>` : "")
    + `<b>Pour ${nb(pa.total * coef)} parts</b> (${pa.detail} ; réglage des portions ×${v(coef)}) :<br>`
    + ings.map((x) => "• " + x).join("<br>") + "<br><br>"
    + p.etapes.map((e, n) => `${n + 1}. ${e}`).join("<br>")
    + (gam.length ? `<br><b>Gamelle${gam.length > 1 ? "s" : ""} demain</b> : ${gam.join(", ")} (compris${gam.length > 1 ? "es" : "e"} dans les quantités).` : "")
    + "<br><br>Même contenu que l'appli Repas-famille (onglet Jour).";
  return { date: j.date, titre: `🍽 Dîner : ${p.nom} (≈ ${p.temps}')`, description };
});
console.log(JSON.stringify(sortie, null, 1));
