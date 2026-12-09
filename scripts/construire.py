#!/usr/bin/env python3
"""Assemble les données de l'appli et les chiffre.

  python3 scripts/construire.py            # prive/* → data/donnees.enc.json + data/prive.enc.json
  python3 scripts/construire.py restaurer  # data/prive.enc.json → prive/ (nouvelle machine, session cloud)

Étapes : pour chaque prive/agenda-<S>.json, recalcule le contexte (journee.py), y ajoute le menu
prive/menu-<S>.json et les plats utilisés ; garde les 3 dernières semaines.
prive.enc.json = sauvegarde chiffrée de tout le dossier prive/ (règles, plats, agendas, menus),
pour pouvoir reprendre depuis n'importe où sans rien de personnel en clair dans le dépôt public.
"""
import glob
import json
import os
import sys
from datetime import datetime

ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.dirname(ICI)
sys.path.insert(0, ICI)
from chiffre import chiffre, dechiffre, lire_code  # noqa: E402
from journee import construire as contexte  # noqa: E402

PRIVE = os.path.join(RACINE, "prive")
DATA = os.path.join(RACINE, "data")


def lire(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def ecrire(p, obj):
    with open(p, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))


def construire():
    cfg = lire(os.path.join(PRIVE, "famille.json"))
    plats = {k: v for k, v in lire(os.path.join(PRIVE, "plats.json")).items() if not k.startswith("_")}
    semaines, utilises, erreurs, avertissements = [], set(), [], []
    for f in sorted(glob.glob(os.path.join(PRIVE, "agenda-*.json")))[-3:]:
        sid = os.path.basename(f)[len("agenda-"):-len(".json")]
        ctx = contexte(cfg, lire(f))
        fm = os.path.join(PRIVE, f"menu-{sid}.json")
        menu = lire(fm) if os.path.exists(fm) else {"statut": "à faire", "diners": {}, "midis": {}}
        for j in ctx["jours"]:
            j["diner"] = menu.get("diners", {}).get(j["date"])
            j["midi_plat"] = menu.get("midis", {}).get(j["date"]) or (j["midi"] or {}).get("plat")
            j["pourquoi"] = menu.get("pourquoi", {}).get(j["date"])
            for pid in (j["diner"], j["midi_plat"]):
                if pid:
                    if pid not in plats:
                        erreurs.append(f"{sid} {j['date']} : plat inconnu « {pid} »")
                    utilises.add(pid)
        for pid in cfg.get("plats_hebdo", []):
            if menu.get("diners") and pid not in menu["diners"].values():
                avertissements.append(f"{sid} : « {pid} » manque (plat de chaque semaine)")
        semaines.append({"id": sid, "lundi": ctx["lundi"], "statut": menu.get("statut"),
                         "courses": menu.get("courses", {}), "notes": menu.get("notes", []),
                         "poids": ctx["poids"], "jours": ctx["jours"]})
    if erreurs:
        sys.exit("\n".join(erreurs))
    donnees = {
        "version": 1,
        "maj": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "reglages": {"coef_global": cfg["portions"]["coef_global"], "coef_note": cfg["portions"]["_coef_note"],
                     "enfants": cfg["enfants"], "prix_source": "estimés (aucun ticket Lidl enregistré)"},
        "plats": {k: plats[k] for k in sorted(utilises)},
        "semaines": semaines,
    }
    code = lire_code()
    os.makedirs(DATA, exist_ok=True)
    ecrire(os.path.join(DATA, "donnees.enc.json"), chiffre(donnees, code))
    sauvegarde = {os.path.basename(p): lire(p) for p in sorted(glob.glob(os.path.join(PRIVE, "*.json"))) if not p.endswith("donnees.json")}
    ecrire(os.path.join(DATA, "prive.enc.json"), chiffre(sauvegarde, code))
    ecrire(os.path.join(PRIVE, "donnees.json"), donnees)  # copie en clair, locale seulement (prive/ est ignoré par git)
    for a in avertissements:
        print("À noter :", a)
    print(f"OK : {len(semaines)} semaines, {len(utilises)} plats → data/donnees.enc.json, data/prive.enc.json")


def restaurer():
    sauvegarde = dechiffre(lire(os.path.join(DATA, "prive.enc.json")), lire_code())
    os.makedirs(PRIVE, exist_ok=True)
    for nom, obj in sauvegarde.items():
        with open(os.path.join(PRIVE, nom), "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, indent=1)
    print(f"{len(sauvegarde)} fichiers restaurés dans prive/")


if __name__ == "__main__":
    restaurer() if sys.argv[1:] == ["restaurer"] else construire()
