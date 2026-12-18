import { dechiffre } from "./crypto.js";
import { Liste, dicteeDispo, dicter, decouper } from "./liste.js";
import { planifier, listeCourses, quantite, formate, partsMidi, partsSemaine, coefNico, aCompleter, libelleContrainte, ajoute, ageSiAnciennes } from "./planif.js";

const DEPOT = "nicolasbonini1-commits/Repas-famille";
const LS = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
};
const app = document.getElementById("app");
const S = { d: null, partage: { semaines: {} }, vue: LS.get("vue", "auj"), sem: null, jour: null, recette: false, role: "manon" };

// ---------- petits outils ----------
function h(tag, attrs = {}, ...enfants) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const e of enfants.flat()) if (e != null && e !== false) el.append(e instanceof Node ? e : String(e));
  return el;
}
const nb = (x, d = 0) => Number(x).toLocaleString("fr-FR", { maximumFractionDigits: d, minimumFractionDigits: d });
const aujourdhuiIso = () => new URLSearchParams(location.search).get("jour") || new Date().toLocaleDateString("sv-SE");
const nomJour = (iso) => new Date(iso + "T12:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const issue = (titre, corps) =>
  `https://github.com/${DEPOT}/issues/new?title=${encodeURIComponent(titre)}&body=${encodeURIComponent(corps)}`;

// ---------- démarrage ----------
function lireAdresse() {
  const hash = new URLSearchParams(location.hash.slice(1));
  let change = false;
  if (hash.has("code")) { LS.set("code", hash.get("code").trim()); change = true; }
  if (hash.has("nico")) { LS.set("role", "nico"); change = true; }
  if (hash.has("manon")) { LS.set("role", "manon"); change = true; }
  if (hash.has("liste")) { LS.set("liste_url", hash.get("liste").trim()); change = true; }
  if (change) history.replaceState(null, "", location.pathname + location.search);
  S.role = LS.get("role", "manon");
}

async function charger() {
  const code = LS.get("code", null);
  if (!code) return ecranCode();
  app.replaceChildren(h("p", { class: "attente" }, "🍽️ On met la table…"));
  let env;
  try {
    env = await (await fetch("data/donnees.enc.json", { cache: "no-cache" })).json();
  } catch {
    return app.replaceChildren(h("p", { class: "alerte" }, "Impossible de charger les données (pas de réseau et rien en mémoire)."));
  }
  try {
    S.d = await dechiffre(env, code);
  } catch {
    return ecranCode("Ce code ne marche pas.");
  }
  try {
    S.partage = await (await fetch("etat.json", { cache: "no-cache" })).json();
  } catch { /* hors ligne : on garde le local */ }
  if (!S.d.semaines?.length || !S.d.semaines[0].jours?.length) {
    return app.replaceChildren(h("section", { class: "carte code" },
      h("div", { class: "bulle", "aria-hidden": "true" }, "🗓️"),
      h("h2", {}, "Pas encore de menu"),
      h("p", {}, "Aucune semaine n'est prête pour l'instant. Reviens après la prochaine mise à jour."),
      h("p", { class: "petit" }, `Données du ${S.d.maj}`)));
  }
  const auj = aujourdhuiIso();
  const idx = S.d.semaines.findIndex((s) => s.jours.some((j) => j.date === auj));
  S.sem = S.sem ?? (idx >= 0 ? idx : S.d.semaines.length - 1);
  S.jour = S.jour ?? (idx >= 0 ? auj : S.d.semaines[S.sem].jours[0].date);
  rendu();
  if (await Liste.synchroniser() && S.vue === "courses") rendu();
}

function ecranCode(msg) {
  const champ = h("input", { type: "password", autocomplete: "off", placeholder: "code de la famille", "aria-label": "Code" });
  const valider = () => { if (champ.value.trim()) { LS.set("code", champ.value.trim()); charger(); } };
  champ.addEventListener("keydown", (e) => e.key === "Enter" && valider());
  app.replaceChildren(h("section", { class: "carte code" },
    h("div", { class: "bulle", "aria-hidden": "true" }, "🍽️"),
    h("h2", {}, "Repas de la famille"),
    h("p", {}, "Les données sont chiffrées. Tape le code une seule fois : il reste dans ce téléphone."),
    msg && h("p", { class: "alerte" }, msg), champ, h("button", { class: "principal", onclick: valider }, "C'est parti")));
}

// ---------- état de la semaine ----------
function coursesDe(i) {
  const s = S.d.semaines[i];
  if (!s) return { date: null };
  const local = LS.get("courses_local", {})[s.id];
  const partage = (S.partage.semaines || {})[s.id];
  if (S.role === "nico" && local !== undefined) return { date: local === "aucune" ? null : local, origine: "local", valeur: local, partage: partage?.courses };
  if (partage?.courses !== undefined) return { date: partage.courses === "aucune" ? null : partage.courses, origine: "partagé", valeur: partage.courses };
  if (s.courses?.date) return { date: s.courses.date, origine: s.courses.faites ? "faites" : "prévu", valeur: s.courses.date };
  if (s.courses?.proposee) return { date: s.courses.proposee, origine: "proposé", valeur: s.courses.proposee };
  return { date: null, origine: "à choisir" };
}
function coursesAvant(i) {
  const prec = coursesDe(i - 1).date;
  if (prec) return prec;
  const c = coursesDe(i).date;
  return c ? ajoute(c, -7) : ajoute(S.d.semaines[i].lundi, -3);
}
function planDe(i) {
  const s = S.d.semaines[i];
  const c = coursesDe(i).date;
  // Le menu a été pensé pour ce jour de courses : on ne réorganise que si le jour change.
  const prevu = s.courses?.date || s.courses?.proposee || null;
  return planifier(s, S.d.plats, c, coursesAvant(i), aujourdhuiIso(), c !== prevu);
}

function partsDe(i) {
  const s = S.d.semaines[i];
  const apres = S.d.semaines[i + 1]?.jours[0]?.besoins?.kcal;
  return partsSemaine(s, planDe(i), S.d.plats, S.d.reglages, apres);
}

// ---------- rendu ----------
function alerteAnciennes() {
  const age = ageSiAnciennes(S.d.maj, aujourdhuiIso());
  return age !== null && h("p", { class: "alerte anciennes", role: "status" },
    `⚠️ Données du ${nomJour(S.d.maj.slice(0, 10))} (il y a ${age} jours) : séances, gardes et menus ont pu changer. Vérifie dans l'agenda.`);
}

function rendu() {
  LS.set("vue", S.vue);
  if (S.vue === "recettes") S.vue = "plus"; // ancien onglet
  const vues = { auj: vueJour, sem: vueSemaine, courses: vueCourses, plus: vuePlus };
  const contenu = (vues[S.vue] || vueJour)();
  const onglet = (id, ico, txt) => h("button", { class: S.vue === id ? "actif" : "", onclick: () => { S.vue = id; rendu(); scrollTo(0, 0); } },
    h("span", { class: "ico", "aria-hidden": "true" }, ico), txt);
  const heure = new Date().getHours();
  const salut = heure < 12 ? "Bonjour" : heure < 18 ? "Bon après-midi" : "Bonsoir";
  app.replaceChildren(
    h("header", {}, h("div", { class: "logo", "aria-hidden": "true" }, "🍽️"),
      h("div", { class: "titres" }, h("h1", {}, `${salut} ${S.role === "nico" ? "Nico" : "Manon"} 👋`),
        h("div", { class: "role" }, S.role === "nico" ? "Les repas de la famille · tu peux tout régler" : "Les repas de la famille"))),
    h("main", {}, alerteAnciennes(), contenu),
    h("nav", {}, onglet("auj", "🍽️", "Jour"), onglet("sem", "📅", "Semaine"), onglet("courses", "🛒", "Courses"), onglet("plus", "✨", "Plus")),
    h("footer", {}, `Mis à jour le ${S.d.maj} · prix ${S.d.reglages.prix_source}`));
}

function chipsSemaine() {
  return h("div", { class: "chips" }, S.d.semaines.map((s, i) =>
    h("button", { class: i === S.sem ? "actif" : "", onclick: () => { S.sem = i; S.jour = s.jours[0].date; rendu(); } },
      `${s.id.split("-")[1]} · ${s.jours[0].jour.split(" ")[1]}`)));
}

// Une image par plat (d'après son nom, sinon son type).
function icone(plat) {
  if (!plat) return "🍽️";
  const n = plat.nom.toLowerCase();
  const regles = [[/lasagne|pâtes|gnocchi/, "🍝"], [/soupe/, "🍲"], [/galette/, "🥞"], [/curry|chili/, "🍛"],
    [/parmentier|gratin/, "🥧"], [/saumon|poisson|cabillaud/, "🐟"], [/riz/, "🍚"], [/saucisse/, "🌭"], [/poulet/, "🍗"]];
  for (const [re, e] of regles) if (re.test(n)) return e;
  const t = plat.type || "";
  return /poisson/.test(t) ? "🐟" : /volaille/.test(t) ? "🍗" : /viande/.test(t) ? "🥩" : /végé/.test(t) ? "🥕" : /œuf/.test(t) ? "🍳" : "🍽️";
}
const ICO_CONTRAINTE = { simple: "⚡ Vite fait", avance_ou_simple: "⏰ Prêt d'avance", libre: "🌿 Tranquille" };
const puceContrainte = (c) => h("span", { class: `puce ${c}`, title: libelleContrainte(c) }, ICO_CONTRAINTE[c] || c);
const titre = (ico, txt) => h("h3", {}, h("span", { class: "ico", "aria-hidden": "true" }, ico), txt);
// Recette complète d'un plat (la même dans « Jour » et dans « Recettes »).
const recette = (plat, parts, coef) => [
  plat.nutrition && h("p", { class: "petit" }, `Une part d'adulte : ${plat.nutrition.kcal} kcal avant réglage · P ${plat.nutrition.p} g · G ${plat.nutrition.g} g · L ${plat.nutrition.l} g (Ciqual 2025)`),
  h("ul", {}, plat.ingredients.map((ing) => h("li", {}, ing.qte == null ? `${ing.nom} (placard)`
    : `${ing.nom} : ${formate(quantite(ing, parts.total, coef), ing.u)}${ing.placard ? " (placard)" : ""}`))),
  h("ol", {}, plat.etapes.map((e) => h("li", {}, e)))];
const perso = (nom) => h("span", { class: `perso ${nom.toLowerCase()}` }, h("i", { "aria-hidden": "true" }, nom[0]), nom);

// Le jour choisi (le même dans « Jour » et dans « Plus »).
function jourChoisi() {
  const tous = S.d.semaines.flatMap((s, si) => s.jours.map((j, ji) => ({ j, si, ji })));
  let pos = tous.findIndex((x) => x.j.date === S.jour);
  if (pos < 0) pos = 0;
  const { j, si, ji } = tous[pos];
  S.sem = si;
  const plan = planDe(si)[ji];
  return { tous, pos, j, si, ji, plan, plat: S.d.plats[plan.diner], parts: partsDe(si)[ji] };
}

function navJour(tous, pos) {
  const j = tous[pos].j;
  const aller = (d) => { const n = tous[pos + d]; if (n) { S.jour = n.j.date; S.recette = false; rendu(); } };
  return h("div", { class: "navjour" },
    h("button", { onclick: () => aller(-1), disabled: pos === 0, "aria-label": "Jour précédent" }, "‹"),
    h("div", {}, h("span", { class: "jour" }, nomJour(j.date)), j.date === aujourdhuiIso() ? h("span", { class: "badge" }, "aujourd'hui") : null,
      h("div", { class: "petit" }, [j.nico_poste && `Nico ${j.nico_poste}`, j.manon_travail && `Manon ${j.manon_travail}`, j.vacances, ...j.evenements].filter(Boolean).join(" · ") || "—")),
    h("button", { onclick: () => aller(1), disabled: pos === tous.length - 1, "aria-label": "Jour suivant" }, "›"));
}

function vueJour() {
  const { tous, pos, j, si, ji, plan, plat, parts } = jourChoisi();
  const coef = S.d.reglages.coef_global;
  const demain = tous[pos + 1];

  // Toucher le plat ouvre ou referme sa recette.
  const bloc = plat && h("details", { class: "recette", open: S.recette, ontoggle: (e) => { S.recette = e.target.open; } },
    h("summary", {}, `Recette et quantités pour ${nb(parts.total * coef, 1)} parts`),
    h("p", { class: "petit" }, `${parts.detail} · ×${nb(coef, 2)} (réglage des portions)`),
    recette(plat, parts, coef));
  const carteDiner = h("section", { class: `carte hero ${j.contrainte}` },
    h(plat ? "button" : "div", { class: plat ? "haut voir-recette" : "haut", type: plat && "button", onclick: plat && (() => { bloc.open = !bloc.open; }) },
      h("span", { class: "bulle", "aria-hidden": "true" }, icone(plat)),
      h("span", {}, h("span", { class: "etiquette" }, "Ce soir"),
        plat ? h("span", { class: "plat" }, plat.nom) : h("span", { class: "vide" }, "Pas encore prévu"),
        plat && h("span", { class: "invite" }, "📖 Voir la recette"))),
    h("div", { class: "puces" },
      h("span", { class: "puce" }, `👩‍🍳 ${j.cuisinier}`),
      plat && h("span", { class: "puce" }, `⏱ ${plat.temps} min`),
      puceContrainte(j.contrainte),
      plat?.enfants && h("span", { class: "puce coeur" }, "❤️ les petits adorent")),
    plan.deplace && h("p", { class: "info" }, "↔️ Déplacé ici à cause du jour des courses."),
    plan.problemes.length > 0 && h("p", { class: "alerte" }, "⚠️ " + plan.problemes.join(" ; ")),
    j.pourquoi && h("p", { class: "dit" }, "💬 " + j.pourquoi),
    h("ul", { class: "raisons" }, j.raisons.map((r) => h("li", {}, r))),
    bloc,
    S.role === "nico" && plat && h("div", { class: "actions" },
      h("div", { class: "titre" }, "Les portions, c'était…"),
      [["Trop", "😮‍💨"], ["Juste", "👌"], ["Pas assez", "🍽️"]].map(([t, e]) => h("a", { class: "bouton", target: "_blank", rel: "noopener",
        href: issue(`[retour] portions ${t.toLowerCase()} – ${j.date} ${plan.diner}`,
          `Portions : ${t}\nPlat : ${plat.nom}\nJour : ${j.jour}\nParts prévues : ${nb(parts.total * coef, 1)} (Nico ×${nb(parts.coef, 1)})\n\n(remarque libre :)`) }, `${e} ${t}`)),
      h("a", { class: "bouton", target: "_blank", rel: "noopener",
        href: issue(`[changer] ${j.date} ${plan.diner}`, `Changer le dîner du ${j.jour} (${plat.nom}).\nPourquoi / envie :`) }, "🔄 Changer ce plat")));

  const gam = h("section", { class: "carte" },
    titre("🥡", "Gamelles"),
    h("div", { class: "ligne-gam" }, h("span", { class: "petit" }, "Ce midi"),
      h("div", { class: "gens" }, j.gamelles_midi.length ? j.gamelles_midi.map(perso) : h("span", { class: "petit" }, "personne"))),
    h("div", { class: "ligne-gam" }, h("span", { class: j.gamelles_demain.length ? "fort" : "petit" }, "À préparer ce soir"),
      h("div", { class: "gens" }, j.gamelles_demain.length ? [...j.gamelles_demain.map(perso), h("span", { class: "petit" }, `${nb(parts.gamelles * coef, 1)} parts`)]
        : h("span", { class: "petit" }, "rien pour demain"))));

  const midi = j.midi && (j.midi_plat || (j.midi.note && j.midi.qui.length > 0)) && h("section", { class: "carte" },
    titre("☀️", "Midi"),
    h("p", {}, j.midi.note),
    j.midi_plat && S.d.plats[j.midi_plat] && h("p", { class: "plat" },
      `${S.d.plats[j.midi_plat].nom} (${nb(partsMidi(j, S.d.plats[j.midi_plat], S.d.reglages) * coef, 1)} parts)`));

  // Énergie de Nico : une ligne, le détail se déplie sur place.
  const energie = h("details", { class: "energie" },
    h("summary", { class: "carte resume-energie" },
      h("span", { class: "ico", "aria-hidden": "true" }, "🏃"),
      h("span", {}, h("b", {}, `Nico : ${nb(j.besoins.kcal)} kcal`), ` · portion ×${nb(parts.coef, 1)}`,
        h("span", { class: "petit bloc" }, `${j.sport.texte === "—" ? "pas de séance" : j.sport.texte}${j.nico_poste ? " · garde " + j.nico_poste : ""}`)),
      h("span", { class: "fleche", "aria-hidden": "true" }, "›")),
    carteEnergie(j, si, plat, parts),
    carteCompleter(j, plat, parts, tous[pos - 1]));


  let rappel = null;
  if (demain) {
    const pd = S.d.plats[planDe(demain.si)[demain.ji].diner];
    const items = [];
    if (pd) {
      const surg = pd.ingredients.filter((i) => i.rayon === "Surgelés" && /saumon|cabillaud|colin|poulet|bœuf|viande/i.test(i.nom));
      if (surg.length) items.push(`Passer ce soir du congélateur au frigo : ${surg.map((i) => i.nom).join(", ")}`);
      if (demain.j.contrainte !== "libre" && pd.avance && !pd.simple) items.push(`À préparer d'avance pour demain (${demain.j.jour}) : ${pd.nom}`);
    }
    if (items.length) rappel = h("section", { class: "carte rappel" }, titre("🔔", "Pour demain"), h("ul", {}, items.map((t) => h("li", {}, t))));
  }

  return h("div", {}, navJour(tous, pos), carteDiner, plat && carteNote(j, plan.diner, plat), rappel, gam, midi, energie);
}

// Carte « L'énergie de Nico » (onglet « Plus »).
function carteEnergie(j, si, plat, parts) {
  const b = j.besoins;
  const kc = { g: b.g * 4, p: b.p * 4, l: b.l * 9 };
  const totKc = kc.g + kc.p + kc.l || 1;
  return h("section", { class: "carte" },
    titre("🏃", "L'énergie de Nico"),
    h("div", { class: "kcal" }, nb(b.kcal), h("small", {}, " kcal")),
    h("div", { class: "barres", role: "img", "aria-label": `glucides ${b.g} g, protéines ${b.p} g, lipides ${b.l} g` },
      ["g", "p", "l"].map((k) => { const s = h("span", { class: `b-${k}` }); s.style.width = `${(kc[k] / totKc) * 100}%`; return s; })),
    h("div", { class: "legende" },
      h("span", {}, h("i", { class: "pt b-g" }), "Glucides ", h("b", {}, `${b.g} g`)),
      h("span", {}, h("i", { class: "pt b-p" }), "Protéines ", h("b", {}, `${b.p} g`)),
      h("span", {}, h("i", { class: "pt b-l" }), "Lipides ", h("b", {}, `${b.l} g`))),
    h("div", { class: "puces" },
      j.nico_poste && h("span", { class: "puce" }, `🏥 Garde ${j.nico_poste}`),
      h("span", { class: "puce" }, `🏃 ${j.sport.texte === "—" ? "pas de séance" : j.sport.texte}`),
      h("span", { class: "puce libre" }, `🍽️ Ta portion ×${nb(parts.coef, 1)}`)),
    h("p", { class: "petit" }, `Sport : ${j.sport.source}`, j.sport.prevu && j.sport.source !== "prévu" ? ` · prévu : ${j.sport.prevu}` : ""),
    j.sans_seance && h("p", { class: "info" },
      `Si la séance n'a pas lieu : ${nb(j.sans_seance.kcal)} kcal, glucides ${j.sans_seance.g} g, portion ×${nb(coefNico(j.sans_seance.kcal, plat, S.d.reglages), 1)}.`),
    b.alerte && h("p", { class: "petit" }, b.alerte),
    h("details", {}, h("summary", {}, "Calcul"), h("p", { class: "petit" }, b.detail),
      h("p", { class: "petit" }, `Portion : ${S.d.reglages.nico.note}`),
      h("p", { class: "petit" }, `Poids : ${nb(S.d.semaines[si].poids.kg, 1)} kg (${S.d.semaines[si].poids.source}). Confiance moyenne.`)));

}

// Ce que Nico mange à midi : sa gamelle (dîner d'hier, sa portion) ou le plat du midi ; sinon non compté.
function midiNico(j, plat, hier) {
  const R = S.d.reglages;
  if (j.gamelles_midi.includes("Nico") && hier) {
    const p = S.d.plats[planDe(hier.si)[hier.ji].diner];
    const c = partsDe(hier.si)[hier.ji].coefGam;
    if (p?.nutrition) return { kcal: p.nutrition.kcal * R.coef_global * c, p: p.nutrition.p * R.coef_global * c, texte: `gamelle (${p.nom})` };
  }
  const qui = j.midi?.qui || [];
  const pm = S.d.plats[j.midi_plat];
  if (pm?.nutrition && (qui.includes("Nico") || qui.includes("famille"))) {
    const c = coefNico(j.besoins.kcal, pm, R);
    return { kcal: pm.nutrition.kcal * R.coef_global * c, p: pm.nutrition.p * R.coef_global * c, texte: pm.nom };
  }
  return null;
}

// Carte « À compléter » : pour Nico seul ; l'assiette des enfants ne change jamais.
function carteCompleter(j, plat, parts, hier) {
  if (!plat?.nutrition) return null;
  const c = aCompleter(j, plat, parts.coef, midiNico(j, plat, hier), S.d.reglages);
  const fond = S.d.reglages.nico.fond;
  const lignes = [
    ["Besoins du jour", `${nb(j.besoins.kcal)} kcal`],
    ["Fond moyen (petit-déj, fromage, compotes…)", `− ${nb(c.fond)}`],
    [c.midi ? `Midi : ${c.midi.texte}` : "Midi à la maison : non compté", c.midi ? `− ${nb(c.midi.kcal, 0)}` : "—"],
    [`Dîner : portion de Nico ×${nb(parts.coef, 1)}`, `− ${nb(c.diner.kcal, 0)}`],
  ];
  return h("section", { class: "carte completer" },
    titre("➕", S.role === "nico" ? "À compléter (pour toi seul)" : "À compléter pour Nico (lui seul)"),
    h("ul", { class: "bilan" }, lignes.map(([a, b]) => h("li", {}, h("span", {}, a), h("b", {}, b)))),
    c.reste > 50
      ? h("p", { class: "fort" }, `Reste ≈ ${nb(Math.round(c.reste / 10) * 10)} kcal à placer dans la journée`)
      : h("p", { class: "fort" }, "Journée couverte : pas de complément d'énergie"),
    c.reste > 50 && h("p", { class: "petit" }, `Repère : +${c.repere.g} g de ${c.repere.nom} ≈ ${c.repere.kcal} kcal. Collation, ravito ou dîner plus copieux : à toi de voir, rien n'est imposé au dîner.`),
    h("p", {}, `Protéines du dîner : ${nb(c.diner.p, 0)} g pour un repère de ${c.cibleP} g.`),
    c.proteines.length > 0
      ? h("div", { class: "puces" }, h("span", { class: "petit" }, `+${nb(c.manqueP, 0)} g : au choix`),
        c.proteines.map((o) => h("span", { class: "puce" }, `${o.texte} (+${nb(o.p, 0)} g, ${nb(o.kcal)} kcal)`)))
      : h("p", { class: "petit" }, "Assez de protéines au dîner."),
    h("details", {}, h("summary", {}, "Fond moyen"), h("ul", {}, fond.detail.map((d) => h("li", {}, `${d.nom} : ${d.kcal} kcal/j`))),
      h("p", { class: "petit" }, fond._note)));
}

function choixCourses(i) {
  const s = S.d.semaines[i];
  const c = coursesDe(i);
  const libre = c.origine === "proposé" ? " (proposé)" : c.origine === "local" ? "" : c.origine === "à choisir" ? " (à choisir)" : "";
  if (S.role !== "nico") {
    return h("p", { class: "courses-jour" }, "🛒 Courses : ",
      h("b", {}, c.date ? nomJour(c.date) : "pas cette semaine"), libre);
  }
  const sel = h("select", { "aria-label": "Jour des courses", onchange: (e) => {
    const m = LS.get("courses_local", {}); m[s.id] = e.target.value; LS.set("courses_local", m); rendu();
  } },
  s.jours.map((j) => h("option", { value: j.date, selected: c.date === j.date }, j.jour)),
  h("option", { value: "aucune", selected: c.valeur === "aucune" }, "pas cette semaine"));
  const nonPartage = c.origine === "local" && c.valeur !== c.partage;
  return h("div", { class: "courses-jour" },
    h("label", {}, "🛒 Courses ", sel), libre && h("span", { class: "petit" }, libre),
    nonPartage && h("a", { class: "bouton principal", target: "_blank", rel: "noopener",
      href: issue(`[courses] ${s.id} ${c.valeur}`, "```json\n" + JSON.stringify({ semaine: s.id, courses: c.valeur }) + "\n```\nToucher « Submit » : Manon verra le nouveau jour dans 1 à 2 minutes.") },
    "📤 Partager avec Manon"));
}

function vueSemaine() {
  const i = S.sem;
  const s = S.d.semaines[i];
  const plan = planDe(i);
  const coef = S.d.reglages.coef_global;
  return h("div", {}, chipsSemaine(),
    h("p", {}, h("span", { class: `badge ${s.statut === "validé" ? "ok" : "prop"}` }, s.statut === "validé" ? "✓ menu validé" : "✏️ " + s.statut)),
    choixCourses(i),
    h("ul", { class: "semaine" }, s.jours.map((j, k) => {
      const p = plan[k];
      const plat = S.d.plats[p.diner];
      const src = j.sport.source === "prévu" ? "prévu" : j.sport.source.startsWith("réalisé") ? "réalisé" : "sans séance";
      return h("li", { class: j.date === aujourdhuiIso() ? "auj" : "", onclick: () => { S.jour = j.date; S.vue = "auj"; S.recette = true; rendu(); scrollTo(0, 0); } },
        h("div", { class: "bulle", "aria-hidden": "true" }, icone(plat)),
        h("div", { class: "corps" },
          h("div", { class: "ligne1" }, h("b", {}, j.jour), puceContrainte(j.contrainte)),
          h("div", { class: "plat" }, plat ? plat.nom : "—", p.deplace ? " ↔️" : ""),
          h("div", { class: "petit" },
            `👩‍🍳 ${j.cuisinier}`,
            j.gamelles_demain.length ? ` · 🥡 ${j.gamelles_demain.join(" + ")}` : "",
            ` · 🏃 ${nb(j.besoins.kcal)} kcal (${src})`,
            j.midi_plat ? ` · ☀️ ${S.d.plats[j.midi_plat]?.nom}` : ""),
          p.problemes.length > 0 && h("div", { class: "alerte petit" }, "⚠️ " + p.problemes.join(" ; "))));
    })),
    s.notes?.length > 0 && h("section", { class: "carte" }, titre("📝", "Notes"), h("ul", {}, s.notes.map((n) => h("li", {}, n)))),
    h("p", { class: "petit" }, `Portions : ×${nb(coef, 2)} — ${S.d.reglages.coef_note}`));
}

const RAYON = { "Fruits et légumes": "🥦", "Viande et poisson": "🥩", "Crèmerie": "🧀", "Surgelés": "🧊", "Épicerie": "🥫", "Boulangerie": "🥖" };

// Ajouts à la liste (dictés ou tapés) et produits habituels : communs à Nico et Manon.
function carteAjouts() {
  const L = Liste.etat();
  const qui = S.role === "nico" ? "Nico" : "Manon";
  const ajouter = (texte) => { decouper(texte).forEach((nom) => Liste.faire({ type: "ajout", nom, par: qui })); rendu(); };
  const champ = h("input", { type: "text", placeholder: "Ajouter un article…", "aria-label": "Article à ajouter", enterkeyhint: "done" });
  champ.addEventListener("keydown", (e) => { if (e.key === "Enter" && champ.value.trim()) ajouter(champ.value); });
  const etat = h("p", { class: "petit", role: "status" });
  const micro = dicteeDispo() && h("button", { class: "micro", type: "button", "aria-label": "Dicter des articles", onclick: () => {
    micro.classList.add("ecoute"); etat.textContent = "🎙️ J'écoute… (ex. « lait, 6 œufs et du papier toilette »)";
    dicter((t) => { micro.classList.remove("ecoute"); ajouter(t); },
      (err) => { micro.classList.remove("ecoute"); etat.textContent = err === "not-allowed" ? "Micro refusé : autorise-le dans Chrome." : "Pas compris, réessaie."; });
  } }, "🎙️");
  const nbAttente = Liste.enAttente();
  const statut = !Liste.partagee() ? "📱 Sur ce téléphone seulement (liste partagée pas encore réglée)"
    : nbAttente ? `⏳ ${nbAttente} changement(s) à envoyer dès le retour du réseau` : "🤝 Partagée avec " + (qui === "Nico" ? "Manon" : "Nico");
  const ligne = (a) => h("li", { class: a.fait ? "coche" : "" },
    h("span", { class: "case", "aria-hidden": "true", onclick: () => { Liste.faire({ type: "cocher", id: a.id }); rendu(); } }, a.fait ? "✓" : ""),
    h("span", { class: "nom", onclick: () => { Liste.faire({ type: "cocher", id: a.id }); rendu(); } }, a.nom),
    !L.habituels.some((x) => x.toLowerCase() === a.nom.toLowerCase()) && h("button", { class: "mini", type: "button", title: "Garder dans mes habituels",
      "aria-label": `Garder ${a.nom} dans les habituels`, onclick: () => { Liste.faire({ type: "hab_ajout", nom: a.nom }); rendu(); } }, "⭐"),
    h("button", { class: "mini", type: "button", "aria-label": `Retirer ${a.nom}`, onclick: () => { Liste.faire({ type: "retirer", id: a.id }); rendu(); } }, "✕"));
  const champHab = h("input", { type: "text", placeholder: "Nouveau produit habituel…", "aria-label": "Produit habituel" });
  champHab.addEventListener("keydown", (e) => { if (e.key === "Enter" && champHab.value.trim()) { decouper(champHab.value).forEach((nom) => Liste.faire({ type: "hab_ajout", nom })); rendu(); } });
  return h("section", { class: "carte ajouts" },
    titre("✍️", "En plus des menus"),
    h("div", { class: "saisie" }, micro, champ),
    etat,
    L.ajouts.length ? h("ul", { class: "liste" }, L.ajouts.map(ligne)) : h("p", { class: "petit" }, "Rien pour l'instant : dicte ou tape (pain de mie, papier toilette…)."),
    h("div", {},
      L.habituels.length > 0 && h("button", { class: "bouton principal", type: "button", onclick: () => { Liste.faire({ type: "hab_tout", par: qui }); rendu(); } }, `⭐ Ajouter mes habituels (${L.habituels.length})`),
      L.ajouts.some((a) => a.fait) && h("button", { class: "doux-btn", type: "button", onclick: () => { Liste.faire({ type: "vider_faits" }); rendu(); } }, "Retirer les cochés")),
    h("details", {}, h("summary", {}, `Mes habituels (${L.habituels.length})`),
      h("p", { class: "petit" }, "Achetés chaque semaine mais absents des menus : petit-déj, goûters… Un seul bouton les met dans la liste."),
      h("div", { class: "habituels" }, L.habituels.map((x) => h("span", { class: "puce" }, x,
        h("button", { class: "mini", type: "button", "aria-label": `Retirer ${x} des habituels`, onclick: () => { Liste.faire({ type: "hab_retirer", nom: x }); rendu(); } }, "✕")))),
      champHab),
    h("p", { class: "petit" }, statut));
}

function vueCourses() {
  const i = S.sem;
  const s = S.d.semaines[i];
  const c = coursesDe(i);
  const plan = planDe(i);
  const suiv = S.d.semaines[i + 1];
  const suite = suiv && { semaine: suiv, plan: planDe(i + 1), parts: partsDe(i + 1), coursesDate: coursesDe(i + 1).date };
  const L = listeCourses(s, plan, partsDe(i), S.d.plats, S.d.reglages, c.date, suite);
  const cles = LS.get("coches", {});
  const coches = new Set(cles[s.id] || []);
  const basculer = (k) => { coches.has(k) ? coches.delete(k) : coches.add(k); cles[s.id] = [...coches]; LS.set("coches", cles); rendu(); };
  const bloc = (rayons, cochable) => Object.keys(rayons).sort().map((r) => h("section", { class: "carte" },
    titre(RAYON[r] || "🛍️", r),
    r === "Surgelés" && S.d.reglages.surgeles_note && h("p", { class: "petit" }, "❄️ " + S.d.reglages.surgeles_note),
    h("ul", { class: "liste" }, rayons[r].map((l) => {
      const k = `${l.nom}|${l.u}`;
      return h("li", { class: cochable && coches.has(k) ? "coche" : "", onclick: cochable ? () => basculer(k) : null },
        cochable && h("span", { class: "case", "aria-hidden": "true" }, coches.has(k) ? "✓" : ""),
        h("span", { class: "nom" }, l.nom), h("span", { class: "q" }, formate(l.q, l.u)),
        h("span", { class: "petit pour" }, [...l.pour].join(" ")));
    }))));
  const lignesCles = Object.values(L.rayons).flat().map((l) => `${l.nom}|${l.u}`);
  const nbLignes = lignesCles.length, nbCoches = lignesCles.filter((k) => coches.has(k)).length;
  const barre = h("span"); barre.style.width = `${nbLignes ? (nbCoches / nbLignes) * 100 : 0}%`;
  return h("div", {}, chipsSemaine(), choixCourses(i), carteAjouts(),
    c.date ? h("section", { class: "carte" },
      h("div", { class: "total" }, h("span", { class: "fort" }, "Total estimé"), h("b", {}, `${nb(L.total, 0)} €`)),
      h("div", { class: "progres", role: "img", "aria-label": `${nbCoches} sur ${nbLignes} cochés` }, barre),
      h("div", { class: "petit" }, `${nbCoches} / ${nbLignes} dans le panier · prix ${S.d.reglages.prix_source} ; huile, beurre, épices, sel : placard`),
      !suite && h("p", { class: "petit" }, "Le menu de la semaine suivante n'est pas encore prêt : ses premiers repas ne sont pas dans cette liste."))
      : h("p", { class: "info" }, "Pas de courses cette semaine : tout doit être à la maison."),
    bloc(L.rayons, true),
    Object.keys(L.avant).length > 0 && h("details", { class: "carte" },
      h("summary", {}, "Déjà à la maison (repas avant le jour des courses)"), bloc(L.avant, false)),
    coches.size > 0 && h("button", { class: "doux-btn", onclick: () => { delete cles[s.id]; LS.set("coches", cles); rendu(); } }, "Tout décocher"));
}

// Plats faisables sans courses : ceux choisis dans les réglages (secours), sinon ceux dont tout vient du placard.
function platsSecours() {
  const ids = S.d.reglages.secours?.length ? S.d.reglages.secours
    : Object.keys(S.d.plats).filter((k) => S.d.plats[k].ingredients.every((i) => i.placard || i.qte == null));
  return ids.filter((k) => S.d.plats[k]);
}

// Choix stable pour un jour donné (le même à chaque ouverture, différent d'un jour à l'autre).
const tirage = (date, n) => [...date].reduce((t, c) => t * 31 + c.charCodeAt(0), 7) % n;

// Midi de Nico un jour sans garde : celui prévu par Claude (courses comprises), sinon un plat rapide du placard,
// différent du dîner, des dîners de la veille et du lendemain et des plats de secours affichés.
function midiSuggere(tous, pos, plan, secours) {
  const { j } = tous[pos];
  if (j.midi_plat && S.d.plats[j.midi_plat]) return { id: j.midi_plat, prevu: true };
  const voisins = [-1, 1].map((d) => tous[pos + d]).filter(Boolean).map((x) => planDe(x.si)[x.ji].diner);
  const exclus = new Set([plan.diner, ...voisins, ...secours]);
  const rapides = Object.keys(S.d.plats).filter((k) => !exclus.has(k) && S.d.plats[k].temps <= 20
    && S.d.plats[k].ingredients.every((i) => i.placard || i.qte == null));
  return rapides.length ? { id: rapides[tirage(j.date, rapides.length)], prevu: false } : null;
}

// Onglet « Plus » : le midi suggéré (jour sans garde) et deux plats de secours.
function vuePlus() {
  const { tous, pos, j, plan, parts } = jourChoisi();
  const coef = S.d.reglages.coef_global;
  const tousSecours = platsSecours();
  const debut = tousSecours.length > 2 ? tirage(j.date, tousSecours.length) : 0;
  const secours = [0, 1].map((i) => tousSecours[(debut + i) % tousSecours.length]).filter((v, i, t) => v && t.indexOf(v) === i);
  const unPlat = (id, nbParts, texte) => { const p = S.d.plats[id]; return h("details", {},
    h("summary", {}, `${icone(p)} ${p.nom} · ${p.temps} min`),
    h("p", { class: "petit" }, texte),
    recette(p, { ...parts, total: nbParts }, coef)); };
  const m = !j.nico_poste && midiSuggere(tous, pos, plan, secours);
  return h("div", {}, navJour(tous, pos),
    h("section", { class: "carte midi-sugg" },
      titre("☀️", "Ton midi"),
      j.nico_poste ? h("p", { class: "petit" }, `Garde ${j.nico_poste} : c'est la gamelle (voir « Jour »).`)
        : m ? [h("p", { class: "petit" }, m.prevu ? "Prévu par Claude, ingrédients dans les courses." : "Idée rapide avec le placard, en plus du dîner (rien à acheter)."),
            (() => { const c = coefNico(j.besoins?.kcal, S.d.plats[m.id], S.d.reglages);
              return unPlat(m.id, c, `Quantités pour toi seul, à ta faim du jour (portion ×${nb(c, 1)}).`); })()]
          : h("p", { class: "info" }, "Pas encore d'idée rapide enregistrée : Claude en ajoutera à la prochaine mise à jour.")),
    h("section", { class: "carte secours" },
      titre("🆘", "Plats de secours"),
      h("p", { class: "petit" }, "Imprévu, courses pas faites, plat raté : ces plats se font avec le placard."),
      secours.length ? secours.map((id) => unPlat(id, parts.total, `Quantités pour ${nb(parts.total * coef, 1)} parts (le dîner de ce jour).`))
        : h("p", { class: "info" }, "Aucun plat 100 % placard enregistré pour l'instant : Claude en ajoutera à la prochaine mise à jour.")));
}

// Note du dîner sur 10, par personne : la base des goûts de la famille, relue par Claude pour choisir les plats.
function carteNote(j, platId, plat) {
  const gens = ["Nico", "Manon", ...S.d.reglages.enfants.map((e) => e.nom)];
  S.noteQui = gens.includes(S.noteQui) ? S.noteQui : (S.role === "nico" ? "Nico" : "Manon");
  const notes = Liste.etat().notes || [];
  const duPlat = notes.filter((n) => n[1] === platId);
  const ici = (qui) => notes.find((n) => n[0] === j.date && n[1] === platId && n[2] === qui)?.[3];
  const moy = duPlat.length ? duPlat.reduce((t, n) => t + n[3], 0) / duPlat.length : null;
  const futur = j.date > aujourdhuiIso();
  return h("section", { class: "carte note" },
    titre("⭐", "Votre note du plat"),
    futur ? h("p", { class: "petit" }, "Se note le jour même, après le repas.") : [
      h("div", { class: "qui" }, gens.map((g) => h("button", { type: "button", class: "puce" + (g === S.noteQui ? " actif" : ""),
        onclick: () => { S.noteQui = g; rendu(); } }, ici(g) ? `${g} · ${ici(g)}` : g))),
      h("div", { class: "notes10" }, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => h("button", { type: "button",
        class: n === ici(S.noteQui) ? "actif" : "", "aria-label": `${S.noteQui} : ${n} sur 10`,
        onclick: () => { Liste.faire({ type: "note", date: j.date, plat: platId, nom: plat.nom, qui: S.noteQui, note: n }); rendu(); } }, String(n))))],
    h("p", { class: "petit" }, moy == null ? "Pas encore noté." : `${plat.nom} : ${nb(moy, Number.isInteger(moy) ? 0 : 1)}/10 en moyenne (${duPlat.length} note${duPlat.length > 1 ? "s" : ""}).`,
      Liste.partagee() ? "" : " Notes gardées sur ce téléphone seulement (liste partagée pas encore réglée)."));
}

lireAdresse();
charger();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
