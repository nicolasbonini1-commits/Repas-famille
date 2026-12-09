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
  app.replaceChildren(h("p", { class: "attente" }, "Chargement…"));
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
    h("h2", {}, "Repas de la famille"),
    h("p", {}, "Les données sont chiffrées. Tape le code une seule fois : il reste dans ce téléphone."),
    msg && h("p", { class: "alerte" }, msg), champ, h("button", { class: "principal", onclick: valider }, "Ouvrir")));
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
  const onglet = (id, txt) => h("button", { class: S.vue === id ? "actif" : "", onclick: () => { S.vue = id; rendu(); scrollTo(0, 0); } }, txt);
  app.replaceChildren(
    h("header", {}, h("h1", {}, "Repas"), h("span", { class: "role" }, S.role === "nico" ? "Nico (admin)" : "consultation")),
    h("main", {}, contenu),
    h("nav", {}, onglet("auj", "Jour"), onglet("sem", "Semaine"), onglet("courses", "Courses"), onglet("recettes", "Recettes")),
    h("footer", {}, `Mis à jour le ${S.d.maj} · prix ${S.d.reglages.prix_source}`));
}

function chipsSemaine() {
  return h("div", { class: "chips" }, S.d.semaines.map((s, i) =>
    h("button", { class: i === S.sem ? "actif" : "", onclick: () => { S.sem = i; S.jour = s.jours[0].date; rendu(); } },
      `${s.id.split("-")[1]} · ${s.jours[0].jour.split(" ")[1]}`)));
}

function quiCuisine(j) {
  return `${j.cuisinier} · ${libelleContrainte(j.contrainte)}`;
}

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

  const carteDiner = h("section", { class: "carte" },
    h("h3", {}, "Dîner"),
    plat ? h("p", { class: "plat" }, plat.nom) : h("p", { class: "vide" }, "Pas encore prévu"),
    h("p", { class: "meta" }, quiCuisine(j), plat && ` · ${plat.temps} min`, plat?.enfants && " · ❤️ des petits"),
    plan.deplace && h("p", { class: "info" }, "Déplacé ici à cause du jour des courses."),
    plan.problemes.length > 0 && h("p", { class: "alerte" }, "⚠️ " + plan.problemes.join(" ; ")),
    j.pourquoi && h("p", { class: "pourquoi" }, j.pourquoi),
    h("ul", { class: "raisons" }, j.raisons.map((r) => h("li", {}, r))),
    plat && h("details", {},
      h("summary", {}, `Quantités pour ${nb(j.parts.total * coef, 1)} parts`),
      h("p", { class: "petit" }, `${j.parts.detail} · ×${nb(coef, 2)} (réglage des portions)`),
      h("ul", {}, plat.ingredients.filter((i) => !i.placard).map((i) =>
        h("li", {}, `${i.nom} : ${formate(quantite(i, j.parts.total, coef), i.u)}`))),
      h("ol", {}, plat.etapes.map((e) => h("li", {}, e)))),
    S.role === "nico" && plat && h("div", { class: "actions" },
      ["Trop", "Juste", "Pas assez"].map((t) => h("a", { class: "bouton", target: "_blank", rel: "noopener",
        href: issue(`[retour] portions ${t.toLowerCase()} – ${j.date} ${plan.diner}`,
          `Portions : ${t}\nPlat : ${plat.nom}\nJour : ${j.jour}\nParts prévues : ${nb(j.parts.total * coef, 1)}\n\n(remarque libre :)`) }, t)),
      h("a", { class: "bouton", target: "_blank", rel: "noopener",
        href: issue(`[changer] ${j.date} ${plan.diner}`, `Changer le dîner du ${j.jour} (${plat.nom}).\nPourquoi / envie :`) }, "Changer ce plat")));

  const gam = h("section", { class: "carte" },
    h("h3", {}, "Gamelles"),
    h("p", {}, j.gamelles_midi.length ? `Ce midi : ${j.gamelles_midi.join(" + ")}` : "Ce midi : aucune"),
    h("p", { class: j.gamelles_demain.length ? "fort" : "" },
      j.gamelles_demain.length ? `Ce soir, prévoir pour demain : ${j.gamelles_demain.join(" + ")} (${nb(j.parts.gamelles * coef, 1)} parts)` : "Pas de gamelle demain"));

  const midi = j.midi && (j.midi_plat || (j.midi.note && j.midi.qui.length > 0)) && h("section", { class: "carte" },
    h("h3", {}, "Midi"),
    h("p", {}, j.midi.note),
    j.midi_plat && S.d.plats[j.midi_plat] && h("p", { class: "plat" },
      `${S.d.plats[j.midi_plat].nom} (${nb(partsMidi(j, S.d.reglages) * coef, 1)} parts)`));

  const b = j.besoins;
  const nico = h("section", { class: "carte" },
    h("h3", {}, "Nico"),
    h("p", {}, h("b", {}, `${nb(b.kcal)} kcal`), ` · glucides ${b.g} g · protéines ${b.p} g · lipides ${b.l} g`),
    h("p", { class: "meta" }, `${j.nico_poste ? "Garde " + j.nico_poste + " · " : ""}Sport (${j.sport.source}) : ${j.sport.texte}`),
    j.sport.prevu && j.sport.source !== "prévu" && h("p", { class: "petit" }, `Prévu : ${j.sport.prevu}`),
    h("p", {}, `Ta portion au dîner : ×${nb(j.coef_nico, 1)} une part d'adulte`),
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
    if (items.length) rappel = h("section", { class: "carte rappel" }, h("h3", {}, "Pour demain"), h("ul", {}, items.map((t) => h("li", {}, t))));
  }

  return h("div", {},
    h("div", { class: "navjour" },
      h("button", { onclick: () => aller(-1), disabled: pos === 0, "aria-label": "Jour précédent" }, "‹"),
      h("div", {}, h("b", {}, nomJour(j.date)), j.date === auj ? h("span", { class: "badge" }, "aujourd'hui") : null,
        h("div", { class: "petit" }, [j.nico_poste && `Nico ${j.nico_poste}`, j.manon_travail && `Manon ${j.manon_travail}`, j.vacances, ...j.evenements].filter(Boolean).join(" · ") || "—")),
      h("button", { onclick: () => aller(1), disabled: pos === tous.length - 1, "aria-label": "Jour suivant" }, "›")),
    rappel, carteDiner, gam, midi, nico);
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
    h("label", {}, "🛒 Jour des courses ", sel), libre && h("span", { class: "petit" }, libre),
    nonPartage && h("a", { class: "bouton principal", target: "_blank", rel: "noopener",
      href: issue(`[courses] ${s.id} ${c.valeur}`, "```json\n" + JSON.stringify({ semaine: s.id, courses: c.valeur }) + "\n```\nToucher « Submit » : Manon verra le nouveau jour dans 1 à 2 minutes.") },
    "Partager avec Manon"));
}

function vueSemaine() {
  const i = S.sem;
  const s = S.d.semaines[i];
  const plan = planDe(i);
  const coef = S.d.reglages.coef_global;
  return h("div", {}, chipsSemaine(),
    h("p", {}, h("span", { class: `badge ${s.statut === "validé" ? "ok" : ""}` }, s.statut)),
    choixCourses(i),
    h("ul", { class: "semaine" }, s.jours.map((j, k) => {
      const p = plan[k];
      const plat = S.d.plats[p.diner];
      return h("li", { class: j.date === aujourdhuiIso() ? "auj" : "", onclick: () => { S.jour = j.date; S.vue = "auj"; rendu(); } },
        h("div", { class: "ligne1" }, h("b", {}, j.jour), h("span", { class: `cont ${j.contrainte}` }, libelleContrainte(j.contrainte))),
        h("div", { class: "plat" }, plat ? plat.nom : "—", p.deplace ? " ↔" : ""),
        h("div", { class: "petit" },
          `🍳 ${j.cuisinier}`,
          j.gamelles_demain.length ? ` · 🥡 demain ${j.gamelles_demain.join("+")}` : "",
          ` · Nico ${nb(j.besoins.kcal)} kcal (${j.sport.source === "prévu" ? "prévu" : j.sport.source.startsWith("réalisé") ? "réalisé" : "sans séance"})`,
          j.midi_plat ? ` · midi : ${S.d.plats[j.midi_plat]?.nom}` : ""),
        p.problemes.length > 0 && h("div", { class: "alerte petit" }, "⚠️ " + p.problemes.join(" ; ")));
    })),
    s.notes?.length > 0 && h("section", { class: "carte" }, h("h3", {}, "Notes"), h("ul", {}, s.notes.map((n) => h("li", {}, n)))),
    h("p", { class: "petit" }, `Portions : ×${nb(coef, 2)} — ${S.d.reglages.coef_note}`));
}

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
    h("h3", {}, r),
    h("ul", { class: "liste" }, rayons[r].map((l) => {
      const k = `${l.nom}|${l.u}`;
      return h("li", { class: cochable && coches.has(k) ? "coche" : "", onclick: cochable ? () => basculer(k) : null },
        cochable && h("span", { class: "case" }, coches.has(k) ? "☑" : "☐"),
        h("span", { class: "nom" }, l.nom), h("span", { class: "q" }, formate(l.q, l.u)),
        h("span", { class: "petit pour" }, [...l.pour].join(" ")));
    }))));
  return h("div", {}, chipsSemaine(), choixCourses(i),
    c.date ? h("p", {}, `Total estimé : `, h("b", {}, `${nb(L.total, 0)} €`), h("span", { class: "petit" }, ` (prix ${S.d.reglages.prix_source} ; huile, épices, sel non comptés)`))
      : h("p", { class: "info" }, "Pas de courses cette semaine : tout doit être à la maison."),
    bloc(L.rayons, true),
    Object.keys(L.avant).length > 0 && h("details", { class: "carte" },
      h("summary", {}, "Déjà à la maison (repas avant le jour des courses)"), bloc(L.avant, false)),
    coches.size > 0 && h("button", { onclick: () => { delete cles[s.id]; LS.set("coches", cles); rendu(); } }, "Tout décocher"));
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
      h("summary", {}, h("b", {}, j.jour), ` · ${plat.nom}`),
      h("p", { class: "meta" }, `${plat.temps} min · ${plat.simple ? "simple" : plat.avance ? "se prépare d'avance" : "à faire le soir"} · ${nb(j.parts.total * coef, 1)} parts`),
      h("ul", {}, plat.ingredients.map((ing) => h("li", {}, ing.placard ? `${ing.nom} (placard)` : `${ing.nom} : ${formate(quantite(ing, j.parts.total, coef), ing.u)}`))),
      h("ol", {}, plat.etapes.map((e) => h("li", {}, e))));
  }));
}

lireAdresse();
charger();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
