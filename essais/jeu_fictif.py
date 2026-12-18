#!/usr/bin/env python3
"""Famille, menus et agenda FICTIFS pour essayer l'appli sans aucune donnée réelle (le dépôt est public).

  python3 essais/jeu_fictif.py <dossier>   # copie le dépôt dans <dossier>, y met prive/ fictif et data/ chiffré (code « essai »)
"""
import json
import os
import shutil
import subprocess
import sys

RACINE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

FAMILLE = {
    "nico": {"nom": "Nico", "postes": {"J1": {"fin": "18:00"}, "J2": {"fin": "21:00"}, "J3": {"fin": "20:00"}},
             "trajet_min": 20, "poids_kg": 70.0, "mb_kcal": 1600, "poids_source": "fictif"},
    "manon": {"nom": "Manon", "travail_mots_cles": ["Matin"], "travail_si_duree_min_h": 5,
              "club": {"jours": [0, 2], "sauf_si_nico": ["J2"], "debut": "19h00", "fin": "20h00"}},
    # L'activité tombe un soir de club (lundi) et un soir sans club (jeudi), mais jamais le mercredi.
    "activite_enfant_soir": {"libelle": "musique", "jours": [0, 3], "debut": "18h00", "fin": "19h00"},
    "enfants": [{"nom": "Enfant1", "portion": 0.7}, {"nom": "Enfant2", "portion": 0.5}],
    "midi_mercredi_off": "pates_saumon",
    "vacances_scolaires": [{"nom": "Vacances", "du": "2027-03-08", "au": "2027-03-14"}],
    "portions": {"coef_global": 0.85, "_coef_note": "réglage fictif", "diner_part_kcal_nico": 0.3,
                 "coef_nico_min": 1.0, "coef_nico_max": 1.3, "_nico_note": "note fictive"},
    "complement_nico": {"prot_diner_g_kg": 0.4, "seuil_g": 3,
                        "proteines": [{"nom": "portion d'emmental", "pluriel": "portions d'emmental", "code": 12118, "g_u": 30}],
                        "energie": [{"nom": "pâtes crues", "mots": ["pâtes"], "code": 9810}]},
    "fond_moyen": {"kcal": 900, "detail": [{"nom": "petit-déj (fictif)", "kcal": 900}], "_note": "fictif"},
}


def ing(nom, qte, u, rayon, placard=False):
    d = {"nom": nom, "qte": qte, "u": u, "rayon": rayon, "prix_kg": 5}
    if placard:
        d["placard"] = True
    return d


PLATS = {
    "pates_saumon": {"nom": "Pâtes au saumon", "type": "poisson", "temps": 25, "simple": True, "avance": False, "se_garde": True,
                     "conservation_j": 30, "ingredients": [ing("Pâtes complètes", 80, "g", "Épicerie"),
                                                           ing("Pavés de saumon (surgelés)", 100, "g", "Surgelés"),
                                                           {"nom": "Aneth", "qte": None, "u": "", "rayon": "Épicerie", "placard": True}],
                     "etapes": ["Cuire les pâtes.", "Poêler le saumon.", "Mélanger."]},
    "legumes_emmental": {"nom": "Gratin de haricots verts", "type": "végé", "temps": 40, "simple": False, "avance": True, "se_garde": True,
                         "conservation_j": 30, "ingredients": [ing("Haricots verts (surgelés)", 250, "g", "Surgelés"),
                                                               ing("Tomates concassées", 100, "g", "Épicerie")],
                         "etapes": ["Monter le gratin.", "Four 30 min."]},
    # Plat 100 % placard (jamais au menu) : sert de plat de secours.
    "pates_thon": {"nom": "Pâtes au thon", "type": "poisson", "temps": 15, "simple": True, "avance": False, "se_garde": True,
                   "conservation_j": 3, "ingredients": [ing("Pâtes", 80, "g", "Épicerie", True), ing("Thon au naturel", 50, "g", "Épicerie", True)],
                   "etapes": ["Cuire les pâtes.", "Ajouter le thon émietté."]},
    "riz_poischiches": {"nom": "Riz aux pois chiches et tomate", "type": "vegetarien", "temps": 20, "simple": True, "avance": False, "se_garde": True,
                        "conservation_j": 3, "ingredients": [ing("Riz basmati", 70, "g", "Épicerie", True), ing("Pois chiches (boîte)", 80, "g", "Épicerie", True),
                                                             ing("Tomates concassées", 100, "g", "Épicerie", True)],
                        "etapes": ["Cuire le riz.", "Chauffer pois chiches et tomate, mélanger."]},
    "lentilles_corail": {"nom": "Dahl express de lentilles corail", "type": "vegetarien", "temps": 20, "simple": True, "avance": False, "se_garde": True,
                         "conservation_j": 3, "ingredients": [ing("Lentilles corail", 70, "g", "Épicerie", True), ing("Lait de coco", 50, "ml", "Épicerie", True)],
                         "etapes": ["Cuire les lentilles 15 min.", "Ajouter le lait de coco."]},
}

SPORT = {"2027-03-02": {"type": "EF", "seance": "EF 1 h", "course_km": 10, "dplus": 100, "course_min": 60},
         "2027-03-07": {"type": "SL", "seance": "SL 2 h", "course_km": 18, "dplus": 300, "course_min": 120}}


def jours(lundi_j):
    return [f"2027-03-{lundi_j + i:02d}" for i in range(7)]


def installer(dest, maj="2027-02-28 18:00"):
    if os.path.exists(dest):
        shutil.rmtree(dest)
    shutil.copytree(RACINE, dest, ignore=shutil.ignore_patterns(".git", "prive", "data", "__pycache__"))
    prive = os.path.join(dest, "prive")
    os.makedirs(prive)

    def ecrire(nom, obj):
        with open(os.path.join(prive, nom), "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False)

    ecrire("famille.json", FAMILLE)
    ecrire("plats.json", PLATS)
    for sid, lundi in (("2027-S09", 1), ("2027-S10", 8)):
        js = jours(lundi)
        ecrire(f"agenda-{sid}.json", {"lundi": js[0], "aujourdhui": "2027-02-28", "sport_prevu": SPORT,
                                      "nico": [{"date": js[4], "titre": "J1"}], "manon": [], "evenements": []})
        ecrire(f"menu-{sid}.json", {"statut": "validé", "courses": {"date": js[0]},
                                    "diners": {d: ("pates_saumon", "legumes_emmental")[i % 2] for i, d in enumerate(js)}})
    env = dict(os.environ, REPAS_CODE="essai")
    subprocess.run([sys.executable, "scripts/construire.py"], cwd=dest, env=env, check=True, stdout=subprocess.DEVNULL)
    changer_maj(dest, maj)
    return dest


def changer_maj(dest, maj):
    """Date de mise à jour choisie (pour essayer l'alerte « données anciennes »)."""
    sys.path.insert(0, os.path.join(dest, "scripts"))
    from chiffre import chiffre
    d = json.load(open(os.path.join(dest, "prive", "donnees.json"), encoding="utf-8"))
    d["maj"] = maj
    json.dump(chiffre(d, "essai"), open(os.path.join(dest, "data", "donnees.enc.json"), "w", encoding="utf-8"))


if __name__ == "__main__":
    print(installer(sys.argv[1]))
