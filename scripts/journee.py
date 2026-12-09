#!/usr/bin/env python3
"""Contexte de chaque jour de la semaine : qui cuisine, combien de temps, gamelles, midi, sport, besoins de Nico.

  python3 scripts/journee.py prive/famille.json prive/agenda-AAAA-Sxx.json > prive/contexte-AAAA-Sxx.json

Entrée agenda (écrite par Claude à partir des agendas Google et de Strava, en lecture seule) :
{
  "lundi": "2026-12-14", "aujourdhui": "2026-12-09",
  "nico": [{"date": "2026-12-15", "titre": "J2"}],                 # gardes (Planning famille)
  "manon": [{"titre": "Matin", "debut": "2026-12-14T06:15", "fin": "2026-12-14T13:45"}],
  "evenements": [{"date": "2026-12-18", "titre": "Spectacle", "debut": "18:30", "fin": "19:30"}],
  "sport_prevu": {"2026-12-13": {"type": "SL", "seance": "SL 1h20 Z2", "course_km": 12, "dplus": 275, "course_min": 80}},
  "strava": [{"date": "2026-12-07", "sport": "TrailRun", "km": 15.8, "dplus": 286, "min": 82, "nom": "Fartlek"}],
  "apres": {"nico_poste": "J1", "manon_travail": false}            # le lundi suivant (gamelles du dimanche soir)
}
Règle clé : le réalisé (Strava) remplace le prévu. Un jour passé sans activité Strava = pas de séance,
même si l'agenda en prévoyait une (l'Agenda Sportif n'est pas mis à jour quand Nico change de plan).
"""
import json
import sys
from datetime import date, datetime, timedelta

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from besoins import besoins_jour  # noqa: E402

JOURS = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."]
COURSE = {"Run", "TrailRun", "VirtualRun"}
VELO = {"Ride", "VirtualRide", "GravelRide", "MountainBikeRide", "EBikeRide"}
RANDO = {"Hike", "Walk"}
MUSCU = {"WeightTraining", "Workout", "Crossfit"}


def hm(s):
    h, m = s.split(":")
    return int(h) * 60 + int(m)


def fmt(minutes):
    return f"{minutes // 60}h{minutes % 60:02d}"


def manon_travail(cfg, evts, d):
    """Manon travaille ce jour-là : un événement d'au moins N heures, ou un intitulé de poste connu."""
    m = cfg["manon"]
    for e in evts:
        deb = datetime.fromisoformat(e["debut"])
        fin = datetime.fromisoformat(e["fin"])
        if deb.date() != d:
            continue
        duree_h = (fin - deb).total_seconds() / 3600
        mot = any(k.lower() == e["titre"].split()[0].lower() for k in m["travail_mots_cles"])
        if duree_h >= m["travail_si_duree_min_h"] or mot:
            return f"{e['titre']} {deb:%H:%M}–{fin:%H:%M}"
    return None


def en_vacances(cfg, d):
    for v in cfg.get("vacances_scolaires", []):
        if date.fromisoformat(v["du"]) <= d <= date.fromisoformat(v["au"]):
            return v["nom"]
    return None


def sport_du_jour(ag, d, aujourdhui):
    iso = d.isoformat()
    acts = [a for a in ag.get("strava", []) if a["date"] == iso]
    prevu = ag.get("sport_prevu", {}).get(iso)
    if acts:
        j = {"course_km": 0, "dplus": 0, "course_min": 0, "muscu_min": 0, "velo_min": 0, "rando_min": 0}
        noms, types = [], []
        for a in acts:
            if a["sport"] in COURSE:
                j["course_km"] += a.get("km", 0)
                j["dplus"] += a.get("dplus", 0)
                j["course_min"] += a.get("min", 0)
            elif a["sport"] in VELO:
                j["velo_min"] += a.get("min", 0)
                types.append("vélo")
            elif a["sport"] in RANDO:
                j["rando_min"] += a.get("min", 0)
                types.append("rando")
            elif a["sport"] in MUSCU:
                j["muscu_min"] += a.get("min", 0)
                types.append("muscu")
            noms.append(f"{a.get('nom', a['sport'])} ({round(a.get('km', 0), 1):g} km, {round(a.get('dplus', 0)):g} m D+, {a.get('min', 0)} min)".replace(".", ",")
                        if a["sport"] in COURSE else f"{a.get('nom', a['sport'])} ({a.get('min', 0)} min)")
        if j["course_min"]:
            if prevu and prevu.get("type", "").split()[0] in ("SL", "qualité") and j["course_min"] >= 45:
                types.insert(0, prevu["type"].split()[0])
            else:
                types.insert(0, "SL" if j["course_min"] >= 90 else "EF")
        j["type"] = " + ".join(types) or "repos"
        return {"source": "réalisé (Strava)", "texte": " ; ".join(noms), "prevu": prevu and prevu.get("seance"), **j}
    if d < aujourdhui:
        return {"source": "réalisé : aucune activité Strava", "texte": "pas de séance",
                "prevu": prevu and prevu.get("seance"), "type": "repos"}
    if prevu:
        return {"source": "prévu", "texte": prevu.get("seance", prevu["type"]), "prevu": prevu.get("seance"), **prevu}
    return {"source": "pas encore de séance prévue", "texte": "—", "prevu": None, "type": "repos"}


def construire(cfg, ag):
    lundi = date.fromisoformat(ag["lundi"])
    aujourdhui = date.fromisoformat(ag["aujourdhui"])
    postes = {e["date"]: e["titre"].split()[0] for e in ag.get("nico", []) if e["titre"].split()[0] in cfg["nico"]["postes"]}
    jours = []
    for i in range(7):
        d = lundi + timedelta(days=i)
        iso, wd = d.isoformat(), d.weekday()
        poste = postes.get(iso)
        travail_m = manon_travail(cfg, ag.get("manon", []), d)
        vac = en_vacances(cfg, d)
        evts = [e for e in ag.get("evenements", []) if e["date"] == iso]
        raisons = []
        club = wd in cfg["manon"]["club"]["jours"] and poste not in cfg["manon"]["club"]["sauf_si_nico"]
        # Qui cuisine et avec quelle contrainte
        if poste == "J2" or (poste and wd >= 5):
            cuisinier, contrainte = "Manon", "simple"
            raisons.append(f"Nico en {poste} : Manon cuisine, plat simple")
        elif poste:
            p = cfg["nico"]["postes"][poste]
            retour = hm(p["fin"]) + cfg["nico"]["trajet_min"]
            cuisinier, contrainte = "Nico", "avance_ou_simple"
            raisons.append(f"Nico en {poste}, rentre vers {fmt(retour)} : prêt d'avance ou simple")
        else:
            cuisinier, contrainte = "Nico", "libre"
            if wd < 5 and wd != 2 and not vac:
                raisons.append("Nico off : possible de cuisiner l'après-midi (8h45–16h15), pas obligatoire")
        if club:
            contrainte = "avance_ou_simple" if contrainte == "libre" else contrainte
            cl, act = cfg["manon"]["club"], cfg["activite_enfant_soir"]
            raisons.append(f"{cfg['manon']['nom']} au club {cl['debut']}–{cl['fin']}, {act['libelle']} {act['debut']}–{act['fin']} : plat préparé ou simple")
        elif wd in cfg["activite_enfant_soir"]["jours"] and not vac:
            act = cfg["activite_enfant_soir"]
            raisons.append(f"{act['libelle']} {act['debut']}–{act['fin']}")
        for e in evts:
            if e.get("debut") and hm(e["debut"]) < hm("20:00") and hm(e.get("fin", e["debut"])) > hm("17:30"):
                if contrainte == "libre":
                    contrainte = "avance_ou_simple"
                raisons.append(f"{e['titre']} {e['debut']}–{e.get('fin', '')} : soirée serrée")
        # Midi
        midi = None
        if wd == 2 and not poste and not vac:
            midi = {"qui": [cfg["nico"]["nom"]] + [e["nom"] for e in cfg["enfants"]] + ([] if travail_m else [cfg["manon"]["nom"]]),
                    "plat": cfg["midi_mercredi_off"], "note": f"mercredi : {cfg['nico']['nom']} garde les enfants"}
        elif wd == 5:
            midi = {"qui": ["famille"], "plat": None,
                    "note": "samedi midi : libre ; pâtes aux lardons si c'est serré"}
        elif vac and wd < 5:
            midi = {"qui": ["enfants"], "plat": None, "note": f"vacances ({vac}) : les enfants mangent à la maison"}
        elif wd < 5 and wd != 2:
            midi = {"qui": [], "plat": None, "note": "enfants à la cantine"}
        jours.append({"date": iso, "jour": f"{JOURS[wd]} {d.day}/{d.month}", "nico_poste": poste,
                      "manon_travail": travail_m, "vacances": vac, "cuisinier": cuisinier,
                      "contrainte": contrainte, "raisons": raisons, "midi": midi,
                      "evenements": [e["titre"] for e in evts],
                      "sport": sport_du_jour(ag, d, aujourdhui)})
    # Gamelles : le midi du jour J, préparées au dîner de J-1
    apres = ag.get("apres", {})
    for i, j in enumerate(jours):
        j["gamelles_midi"] = ([cfg["nico"]["nom"]] if j["nico_poste"] else []) + ([cfg["manon"]["nom"]] if j["manon_travail"] else [])
    for i, j in enumerate(jours):
        if i + 1 < 7:
            j["gamelles_demain"] = jours[i + 1]["gamelles_midi"]
        else:
            j["gamelles_demain"] = (["Nico"] if apres.get("nico_poste") else []) + (["Manon"] if apres.get("manon_travail") else [])
    # Besoins de Nico (réalisé si dispo, sinon prévu)
    kg, mb = cfg["nico"]["poids_kg"], cfg["nico"]["mb_kcal"]
    p = cfg["portions"]
    for i, j in enumerate(jours):
        s = dict(j["sport"])
        s["type"] = ("garde " + j["nico_poste"] + (" + " + s["type"] if s["type"] != "repos" else "")) if j["nico_poste"] else s["type"]
        # Règle de la famille (6/12/2026) : pas de surplus la veille ; le surplus se prend le jour même,
        # seulement si la séance a lieu. Donc veille_sl toujours faux, et pour une séance seulement
        # prévue on calcule aussi la version « sans séance ».
        b = besoins_jour(kg, mb, s, veille_sl=False)
        b["type"] = s["type"]
        j["besoins"] = b
        coef = lambda kcal: max(1.0, min(1.6, round(p["diner_part_kcal_nico"] * kcal / p["diner_adulte_kcal"], 1)))
        j["coef_nico"] = coef(b["kcal"])
        if j["sport"]["source"] == "prévu" and j["sport"]["type"] != "repos":
            base = {"type": "garde " + j["nico_poste"] if j["nico_poste"] else "repos"}
            bs = besoins_jour(kg, mb, base, veille_sl=False)
            j["sans_seance"] = {"kcal": bs["kcal"], "g": bs["g"], "p": bs["p"], "l": bs["l"], "coef_nico": coef(bs["kcal"])}
    for i, j in enumerate(jours):
        coef_demain = jours[i + 1]["coef_nico"] if i + 1 < 7 else 1.1
        enfants = sum(e["portion"] for e in cfg["enfants"])
        diner = j["coef_nico"] + 1 + enfants
        gam = sum(coef_demain if g == "Nico" else 1 for g in j["gamelles_demain"])
        j["parts"] = {"diner": round(diner, 2), "gamelles": round(gam, 2), "total": round(diner + gam, 2),
                      "detail": (f"Nico {j['coef_nico']:g} + Manon 1 + enfants {enfants:g}"
                                 + (f" + gamelles {', '.join(j['gamelles_demain'])} {gam:g}" if gam else "")).replace(".", ",")}
    return {"lundi": ag["lundi"], "maj": ag["aujourdhui"], "poids": {"kg": kg, "source": cfg["nico"]["poids_source"]},
            "jours": jours}


if __name__ == "__main__":
    cfg = json.load(open(sys.argv[1], encoding="utf-8"))
    ag = json.load(open(sys.argv[2], encoding="utf-8"))
    json.dump(construire(cfg, ag), sys.stdout, ensure_ascii=False, indent=1)
