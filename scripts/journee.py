#!/usr/bin/env python3
"""Contexte de chaque jour de la semaine : qui cuisine, combien de temps, gamelles, midi, sport, besoins de Nico.

  python3 scripts/journee.py prive/famille.json prive/agenda-AAAA-Sxx.json > prive/contexte-AAAA-Sxx.json

Entrée agenda (écrite par Claude à partir des agendas Google et de Strava, en lecture seule).
Exemple FICTIF (ne jamais mettre de vraies séances ni de vrais horaires ici : le dépôt est public) :
{
  "lundi": "2027-03-01", "aujourdhui": "2027-02-24",
  "nico": [{"date": "2027-03-02", "titre": "J2"}],                 # gardes (Planning famille)
  "manon": [{"titre": "Matin", "debut": "2027-03-01T07:00", "fin": "2027-03-01T14:00"}],
  "evenements": [{"date": "2027-03-05", "titre": "Réunion", "debut": "18:00", "fin": "19:00"}],
  "sport_prevu": {"2027-03-07": {"type": "SL", "seance": "SL 1h30 Z2", "course_km": 14, "dplus": 300, "course_min": 90}},
  "strava": [{"date": "2027-03-01", "sport": "Run", "km": 10.0, "dplus": 100, "min": 60, "nom": "Footing"}],
  "apres": {"nico_poste": "J1", "manon_travail": false}            # le lundi suivant (gamelles du dimanche soir)
}
Strava : "date" = start_date_local (date locale de la séance, pas start_date qui est en UTC).
Types de séance acceptés : SL, SL longue, EF, qualité, vélo, muscu, rando (accents, majuscules et
tirets indifférents : « qualite », « Velo », « SL-longue » sont reconnus).
Règle clé : le réalisé (Strava) remplace le prévu. Un jour passé sans activité Strava = pas de séance,
même si l'agenda en prévoyait une (l'Agenda Sportif n'est pas mis à jour quand Nico change de plan).
"""
import json
import sys
from datetime import date, datetime, timedelta

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from besoins import besoins_jour, premier_mot  # noqa: E402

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
        mots = (e.get("titre") or "").split()
        mot = bool(mots) and any(k.lower() == mots[0].lower() for k in m["travail_mots_cles"])
        if duree_h >= m["travail_si_duree_min_h"] or mot:
            return f"{e['titre']} {deb:%H:%M}–{fin:%H:%M}"
    return None


def feries(annee):
    """Jours fériés de France métropolitaine (Pâques : méthode de Meeus) : les enfants sont à la maison."""
    a, b, c = annee % 19, annee // 100, annee % 100
    h = (19 * a + b - b // 4 - (b - (b + 8) // 25 + 1) // 3 + 15) % 30
    k = (32 + 2 * (b % 4) + 2 * (c // 4) - h - c % 4) % 7
    m = (a + 11 * h + 22 * k) // 451
    paques = date(annee, (h + k - 7 * m + 114) // 31, (h + k - 7 * m + 114) % 31 + 1)
    j = {date(annee, 1, 1): "jour de l'An", date(annee, 5, 1): "1er mai", date(annee, 5, 8): "8 mai",
         date(annee, 7, 14): "14 juillet", date(annee, 8, 15): "15 août", date(annee, 11, 1): "Toussaint",
         date(annee, 11, 11): "11 novembre", date(annee, 12, 25): "Noël"}
    j.update({paques + timedelta(days=n): nom for n, nom in ((1, "lundi de Pâques"), (39, "Ascension"), (50, "lundi de Pentecôte"))})
    return j


def convives_midi(cfg, poste, travail_m, enfants_maison):
    """Qui mange à la maison à midi : Nico s'il n'est pas de garde, Manon si elle ne travaille pas (sinon : gamelle),
    les enfants quand il n'y a pas d'école. Tout le monde à la maison = « famille »."""
    if enfants_maison and not poste and not travail_m:
        return ["famille"]
    return (([] if poste else [cfg["nico"]["nom"]]) + ([] if travail_m else [cfg["manon"]["nom"]])
            + ([e["nom"] for e in cfg["enfants"]] if enfants_maison else []))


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
            else:  # sport non chiffré (natation…) : construire.py le signale au lieu de le compter 0 en silence
                types.append(str(a["sport"]).lower())
            noms.append(f"{a.get('nom', a['sport'])} ({round(a.get('km', 0), 1):g} km, {round(a.get('dplus', 0)):g} m D+, {a.get('min', 0)} min)".replace(".", ",")
                        if a["sport"] in COURSE else f"{a.get('nom', a['sport'])} ({a.get('min', 0)} min)")
        if j["course_min"]:
            p1 = premier_mot(prevu.get("type")) if prevu else ""
            if p1 in ("sl", "qualité") and j["course_min"] >= 45:
                types.insert(0, "SL" if p1 == "sl" else "qualité")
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
    postes = {}
    for e in ag.get("nico", []):
        mots = (e.get("titre") or "").split()
        if mots and mots[0].upper() in cfg["nico"]["postes"]:
            postes[e["date"]] = mots[0].upper()
    jours = []
    for i in range(7):
        d = lundi + timedelta(days=i)
        iso, wd = d.isoformat(), d.weekday()
        poste = postes.get(iso)
        travail_m = manon_travail(cfg, ag.get("manon", []), d)
        vac = en_vacances(cfg, d)
        ferie = feries(d.year).get(d)
        evts = [e for e in ag.get("evenements", []) if e["date"] == iso]
        raisons = []
        club = wd in cfg["manon"]["club"]["jours"] and poste not in cfg["manon"]["club"]["sauf_si_nico"]
        # Activité d'un enfant : seulement ses jours à elle (pas tous les soirs de club), jamais en vacances scolaires
        act = cfg["activite_enfant_soir"]
        activite = f"{act['libelle']} {act['debut']}–{act['fin']}" if wd in act["jours"] and not vac else None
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
            if wd < 5 and wd != 2 and not vac and not ferie:
                raisons.append("Nico off : possible de cuisiner dans la journée, pas obligatoire")
        if club:
            contrainte = "avance_ou_simple" if contrainte == "libre" else contrainte
            cl = cfg["manon"]["club"]
            raisons.append(f"{cfg['manon']['nom']} au club {cl['debut']}–{cl['fin']}" + (f", {activite}" if activite else "") + " : plat préparé ou simple")
        elif activite:
            contrainte = "avance_ou_simple" if contrainte == "libre" else contrainte
            raisons.append(f"{activite} : soirée serrée, plat préparé ou simple")
        for e in evts:
            if e.get("debut") and hm(e["debut"]) < hm("20:00") and hm(e.get("fin", e["debut"])) > hm("17:30"):
                if contrainte == "libre":
                    contrainte = "avance_ou_simple"
                raisons.append(f"{e['titre']} {e['debut']}–{e.get('fin', '')} : soirée serrée")
        # Midi : qui mange à la maison (sert aux quantités d'un midi prévu dans le menu, donc aux courses)
        qui = convives_midi(cfg, poste, travail_m, wd in (2, 5, 6) or bool(vac) or bool(ferie))
        midi = {"qui": qui, "plat": None, "note": None}
        if vac and wd < 5:
            midi["note"] = f"vacances ({vac}) : les enfants mangent à la maison"
        elif ferie:
            midi["note"] = f"{ferie} : les enfants mangent à la maison"
        elif wd == 2 and not poste:
            midi.update(plat=cfg["midi_mercredi_off"], note=f"mercredi : {cfg['nico']['nom']} garde les enfants")
        elif wd == 5 and not poste:
            midi["note"] = "samedi midi : libre ; pâtes aux lardons si c'est serré"
        elif wd < 5 and wd != 2:
            midi["note"] = "enfants à la cantine"
        jours.append({"date": iso, "jour": f"{JOURS[wd]} {d.day}/{d.month}", "nico_poste": poste,
                      "manon_travail": travail_m, "vacances": vac, "ferie": ferie, "cuisinier": cuisinier,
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
    # Besoins de Nico (réalisé si dispo, sinon prévu). La portion (×1,0–1,3) est calculée dans le
    # téléphone (js/planif.js) avec les kcal réelles du plat, car les dîners peuvent y être déplacés.
    kg, mb = cfg["nico"]["poids_kg"], cfg["nico"]["mb_kcal"]
    for j in jours:
        s = dict(j["sport"])
        s["type"] = ("garde " + j["nico_poste"] + (" + " + s["type"] if s["type"] != "repos" else "")) if j["nico_poste"] else s["type"]
        b = besoins_jour(kg, mb, s)
        b["type"] = s["type"]
        j["besoins"] = b
        if j["sport"]["source"] == "prévu" and j["sport"]["type"] != "repos":
            base = {"type": "garde " + j["nico_poste"] if j["nico_poste"] else "repos"}
            bs = besoins_jour(kg, mb, base)
            j["sans_seance"] = {"kcal": bs["kcal"], "g": bs["g"], "p": bs["p"], "l": bs["l"]}
    return {"lundi": ag["lundi"], "maj": ag["aujourdhui"],
            "poids": {"kg": kg, "mb": mb, "source": cfg["nico"]["poids_source"]},
            "jours": jours}


if __name__ == "__main__":
    cfg = json.load(open(sys.argv[1], encoding="utf-8"))
    ag = json.load(open(sys.argv[2], encoding="utf-8"))
    json.dump(construire(cfg, ag), sys.stdout, ensure_ascii=False, indent=1)
