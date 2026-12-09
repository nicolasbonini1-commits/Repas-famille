import { dechiffre } from "./crypto.js";
import { planifier, listeCourses, quantite, formate, partsMidi, libelleContrainte, ajoute } from "./planif.js";

const DEPOT = "nicolasbonini1-commits/Repas-famille";
const LS = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
  set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
};
const app = document.getElementById("app");
const S = { d: null, partage: { semaines: {} }, vue: LS.get("vue", "auj"), sem: null, jour: null, role: "manon" };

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
  const auj = aujourdhuiIso();
  const idx = S.d.semaines.findIndex((s) => s.jours.some((j) => j.date === auj));
  S.sem = S.sem ?? (idx >= 0 ? idx : S.d.semaines.length - 1);
  S.jour = S.jour ?? (idx >= 0 ? auj : S.d.semaines[S.sem].jours[0].date);
  rendu();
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

// ---------- rendu ----------
function rendu() {
  LS.set("vue", S.vue);
  const vues = { auj: vueJour, sem: vueSemaine, courses: vueCourses, recettes: vueRecettes };
  const contenu = (vues[S.vue] || vueJour)();
  const onglet = (id, ico, txt) => h("button", { class: S.vue === id ? "actif" : "", onclick: () => { S.vue = id; rendu(); scrollTo(0, 0); } },
    h("span", { class: "ico", "aria-hidden": "true" }, ico), txt);
  const heure = new Date().getHours();
  const salut = heure < 12 ? "Bonjour" : heure < 18 ? "Bon après-midi" : "Bonsoir";
  app.replaceChildren(
    h("header", {}, h("div", { class: "logo", "aria-hidden": "true" }, "🍽️"),
      h("div", { class: "titres" }, h("h1", {}, `${salut} ${S.role === "nico" ? "Nico" : "Manon"} 👋`),
        h("div", { class: "role" }, S.role === "nico" ? "Les repas de la famille · tu peux tout régler" : "Les repas de la famille"))),
    h("main", {}, contenu),
    h("nav", {}, onglet("auj", "🍽️", "Jour"), onglet("sem", "📅", "Semaine"), onglet("courses", "🛒", "Courses"), onglet("recettes", "📖", "Recettes")),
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
const perso = (nom) => h("span", { class: `perso ${nom.toLowerCase()}` }, h("i", { "aria-hidden": "true" }, nom[0]), nom);

function vueJour() {
  const auj = aujourdhuiIso();
  const semaines = S.d.semaines;
  const tous = semaines.flatMap((s, si) => s.jours.map((j, ji) => ({ j, si, ji })));
  let pos = tous.findIndex((x) => x.j.date === S.jour);
  if (pos < 0) pos = 0;
  const { j, si, ji } = tous[pos];
  S.sem = si;
  const plan = planDe(si)[ji];
  const plat = S.d.plats[plan.diner];
  const coef = S.d.reglages.coef_global;
  const aller = (d) => { const n = tous[pos + d]; if (n) { S.jour = n.j.date; rendu(); } };
  const demain = tous[pos + 1];

  const carteDiner = h("section", { class: `carte hero ${j.contrainte}` },
    h("div", { class: "haut" },
      h("div", { class: "bulle", "aria-hidden": "true" }, icone(plat)),
      h("div", {}, h("div", { class: "etiquette" }, "Ce soir"),
        plat ? h("p", { class: "plat" }, plat.nom) : h("p", { class: "vide" }, "Pas encore prévu"))),
    h("div", { class: "puces" },
      h("span", { class: "puce" }, `👩‍🍳 ${j.cuisinier}`),
      plat && h("span", { class: "puce" }, `⏱ ${plat.temps} min`),
      puceContrainte(j.contrainte),
      plat?.enfants && h("span", { class: "puce coeur" }, "❤️ les petits adorent")),
    plan.deplace && h("p", { class: "info" }, "↔️ Déplacé ici à cause du jour des courses."),
    plan.problemes.length > 0 && h("p", { class: "alerte" }, "⚠️ " + plan.problemes.join(" ; ")),
    j.pourquoi && h("p", { class: "dit" }, "💬 " + j.pourquoi),
    h("ul", { class: "raisons" }, j.raisons.map((r) => h("li", {}, r))),
    plat && h("details", {},
      h("summary", {}, `Quantités pour ${nb(j.parts.total * coef, 1)} parts`),
      h("p", { class: "petit" }, `${j.parts.detail} · ×${nb(coef, 2)} (réglage des portions)`),
      h("ul", {}, plat.ingredients.filter((i) => !i.placard).map((i) =>
        h("li", {}, `${i.nom} : ${formate(quantite(i, j.parts.total, coef), i.u)}`))),
      h("ol", {}, plat.etapes.map((e) => h("li", {}, e)))),
    S.role === "nico" && plat && h("div", { class: "actions" },
      h("div", { class: "titre" }, "Les portions, c'était…"),
      [["Trop", "😮‍💨"], ["Juste", "👌"], ["Pas assez", "🍽️"]].map(([t, e]) => h("a", { class: "bouton", target: "_blank", rel: "noopener",
        href: issue(`[retour] portions ${t.toLowerCase()} – ${j.date} ${plan.diner}`,
          `Portions : ${t}\nPlat : ${plat.nom}\nJour : ${j.jour}\nParts prévues : ${nb(j.parts.total * coef, 1)}\n\n(remarque libre :)`) }, `${e} ${t}`)),
      h("a", { class: "bouton", target: "_blank", rel: "noopener",
        href: issue(`[changer] ${j.date} ${plan.diner}`, `Changer le dîner du ${j.jour} (${plat.nom}).\nPourquoi / envie :`) }, "🔄 Changer ce plat")));

  const gam = h("section", { class: "carte" },
    titre("🥡", "Gamelles"),
    h("div", { class: "ligne-gam" }, h("span", { class: "petit" }, "Ce midi"),
      h("div", { class: "gens" }, j.gamelles_midi.length ? j.gamelles_midi.map(perso) : h("span", { class: "petit" }, "personne"))),
    h("div", { class: "ligne-gam" }, h("span", { class: j.gamelles_demain.length ? "fort" : "petit" }, "À préparer ce soir"),
      h("div", { class: "gens" }, j.gamelles_demain.length ? [...j.gamelles_demain.map(perso), h("span", { class: "petit" }, `${nb(j.parts.gamelles * coef, 1)} parts`)]
        : h("span", { class: "petit" }, "rien pour demain"))));

  const midi = j.midi && (j.midi_plat || (j.midi.note && j.midi.qui.length > 0)) && h("section", { class: "carte" },
    titre("☀️", "Midi"),
    h("p", {}, j.midi.note),
    j.midi_plat && S.d.plats[j.midi_plat] && h("p", { class: "plat" },
      `${S.d.plats[j.midi_plat].nom} (${nb(partsMidi(j, S.d.reglages) * coef, 1)} parts)`));

  const b = j.besoins;
  const kc = { g: b.g * 4, p: b.p * 4, l: b.l * 9 };
  const totKc = kc.g + kc.p + kc.l || 1;
  const nico = h("section", { class: "carte" },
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
      h("span", { class: "puce libre" }, `🍽️ Ta portion ×${nb(j.coef_nico, 1)}`)),
    h("p", { class: "petit" }, `Sport : ${j.sport.source}`, j.sport.prevu && j.sport.source !== "prévu" ? ` · prévu : ${j.sport.prevu}` : ""),
    j.sans_seance && h("p", { class: "info" },
      `Si la séance n'a pas lieu : ${nb(j.sans_seance.kcal)} kcal, glucides ${j.sans_seance.g} g, portion ×${nb(j.sans_seance.coef_nico, 1)}.`),
    b.alerte && h("p", { class: "petit" }, b.alerte),
    h("details", {}, h("summary", {}, "Calcul"), h("p", { class: "petit" }, b.detail),
      h("p", { class: "petit" }, `Poids : ${S.d.semaines[si].poids.kg} kg (${S.d.semaines[si].poids.source}). Confiance moyenne.`)));

  let rappel = null;
  if (demain) {
    const pd = S.d.plats[planDe(demain.si)[demain.ji].diner];
    const items = [];
    if (pd) {
      const surg = pd.ingredients.filter((i) => i.rayon === "Surgelés" && /saumon|cabillaud|colin|poulet|bœuf|viande/i.test(i.nom));
      if (surg.length) items.push(`Sortir du congélateur ce soir : ${surg.map((i) => i.nom).join(", ")}`);
      if (demain.j.contrainte !== "libre" && pd.avance && !pd.simple) items.push(`À préparer d'avance pour demain (${demain.j.jour}) : ${pd.nom}`);
    }
    if (items.length) rappel = h("section", { class: "carte rappel" }, titre("🔔", "Pour demain"), h("ul", {}, items.map((t) => h("li", {}, t))));
  }

  return h("div", {},
    h("div", { class: "navjour" },
      h("button", { onclick: () => aller(-1), disabled: pos === 0, "aria-label": "Jour précédent" }, "‹"),
      h("div", {}, h("span", { class: "jour" }, nomJour(j.date)), j.date === auj ? h("span", { class: "badge" }, "aujourd'hui") : null,
        h("div", { class: "petit" }, [j.nico_poste && `Nico ${j.nico_poste}`, j.manon_travail && `Manon ${j.manon_travail}`, j.vacances, ...j.evenements].filter(Boolean).join(" · ") || "—")),
      h("button", { onclick: () => aller(1), disabled: pos === tous.length - 1, "aria-label": "Jour suivant" }, "›")),
    carteDiner, rappel, gam, midi, nico);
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
      return h("li", { class: j.date === aujourdhuiIso() ? "auj" : "", onclick: () => { S.jour = j.date; S.vue = "auj"; rendu(); scrollTo(0, 0); } },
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

function vueCourses() {
  const i = S.sem;
  const s = S.d.semaines[i];
  const c = coursesDe(i);
  const plan = planDe(i);
  const L = listeCourses(s, plan, S.d.plats, S.d.reglages, c.date);
  const cles = LS.get("coches", {});
  const coches = new Set(cles[s.id] || []);
  const basculer = (k) => { coches.has(k) ? coches.delete(k) : coches.add(k); cles[s.id] = [...coches]; LS.set("coches", cles); rendu(); };
  const bloc = (rayons, cochable) => Object.keys(rayons).sort().map((r) => h("section", { class: "carte" },
    titre(RAYON[r] || "🛍️", r),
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
  return h("div", {}, chipsSemaine(), choixCourses(i),
    c.date ? h("section", { class: "carte" },
      h("div", { class: "total" }, h("span", { class: "fort" }, "Total estimé"), h("b", {}, `${nb(L.total, 0)} €`)),
      h("div", { class: "progres", role: "img", "aria-label": `${nbCoches} sur ${nbLignes} cochés` }, barre),
      h("div", { class: "petit" }, `${nbCoches} / ${nbLignes} dans le panier · prix ${S.d.reglages.prix_source} ; huile, épices, sel non comptés`))
      : h("p", { class: "info" }, "Pas de courses cette semaine : tout doit être à la maison."),
    bloc(L.rayons, true),
    Object.keys(L.avant).length > 0 && h("details", { class: "carte" },
      h("summary", {}, "Déjà à la maison (repas avant le jour des courses)"), bloc(L.avant, false)),
    coches.size > 0 && h("button", { class: "doux-btn", onclick: () => { delete cles[s.id]; LS.set("coches", cles); rendu(); } }, "Tout décocher"));
}

function vueRecettes() {
  const i = S.sem;
  const s = S.d.semaines[i];
  const plan = planDe(i);
  const coef = S.d.reglages.coef_global;
  return h("div", {}, chipsSemaine(), s.jours.map((j, k) => {
    const plat = S.d.plats[plan[k].diner];
    if (!plat) return null;
    return h("details", { class: "carte" },
      h("summary", {}, `${icone(plat)} `, h("b", {}, j.jour), ` · ${plat.nom}`),
      h("p", { class: "meta" }, `${plat.temps} min · ${plat.simple ? "simple" : plat.avance ? "se prépare d'avance" : "à faire le soir"} · ${nb(j.parts.total * coef, 1)} parts`),
      h("ul", {}, plat.ingredients.map((ing) => h("li", {}, ing.placard ? `${ing.nom} (placard)` : `${ing.nom} : ${formate(quantite(ing, j.parts.total, coef), ing.u)}`))),
      h("ol", {}, plat.etapes.map((e) => h("li", {}, e))));
  }));
}

lireAdresse();
charger();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
