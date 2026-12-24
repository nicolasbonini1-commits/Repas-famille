#!/usr/bin/env python3
"""Assemble les données de l'appli et les chiffre.

  python3 scripts/construire.py            # prive/* → data/donnees.enc.json + data/prive.enc.json
  python3 scripts/construire.py restaurer  # data/prive.enc.json → prive/ (nouvelle machine, session cloud)
  python3 scripts/construire.py --nouveau-code   # change le code exprès (ne vérifie plus l'ancien)
  python3 scripts/construire.py --fichier-retire # un fichier de prive/ a été enlevé exprès

Étapes : poids = moyenne des pesées de prive/poids.json (14 derniers jours, ≥ 3 pesées) ; pour chaque
prive/agenda-<S>.json, recalcule le contexte (journee.py), y ajoute le menu prive/menu-<S>.json et les
plats utilisés avec leurs kcal Ciqual (ciqual.py) ; garde les 3 dernières semaines. Contrôles d'équilibre :
poisson 2 fois par semaine, au moins 1 végétarien, pas le même dîner à moins de 14 jours.
prive/poids.json (copie du tableau Poids du carnet) : [{"date": "2026-12-14", "kg": 70.0}, …]
prive.enc.json = sauvegarde chiffrée de tout le dossier prive/ (règles, plats, agendas, menus),
pour pouvoir reprendre depuis n'importe où sans rien de personnel en clair dans le dépôt public.
"""
import glob
import json
import os
import re
import sys
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.dirname(ICI)
sys.path.insert(0, ICI)
from chiffre import chiffre, dechiffre, lire_code  # noqa: E402
from besoins import type_inconnu  # noqa: E402
from journee import construire as contexte  # noqa: E402
from ciqual import nutrition_aliment, nutrition_plat  # noqa: E402

PRIVE = os.path.join(RACINE, "prive")
DATA = os.path.join(RACINE, "data")
PARIS = ZoneInfo("Europe/Paris")  # une session cloud peut être à l'heure UTC


def lire(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def ecrire(p, obj):
    with open(p + ".tmp", "w", encoding="utf-8") as f:  # une coupure pendant l'écriture n'abîme pas l'ancien fichier
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(p + ".tmp", p)


def moyenne(pesees, debut, fin):
    v = [p["kg"] for p in pesees if debut < date.fromisoformat(p["date"]) <= fin]
    return (sum(v) / len(v), len(v)) if v else (None, 0)


def poids(cfg, aujourdhui, messages):
    """Remplace le poids de famille.json par la moyenne des pesées récentes ; prépare le recalage."""
    f = os.path.join(PRIVE, "poids.json")
    if not os.path.exists(f):
        messages.append("Poids : pas encore de pesées (prive/poids.json) : poids de famille.json utilisé.")
        return
    n = cfg["nico"]
    pz = n.get("pesee", {})
    fen, mini = pz.get("fenetre_j", 14), pz.get("min_pesees", 3)
    pesees = lire(f)
    kg, nb = moyenne(pesees, aujourdhui - timedelta(days=fen), aujourdhui)
    if nb < mini:
        messages.append(f"Poids : {nb} pesée(s) sur {fen} j (il en faut {mini}) : poids de famille.json gardé.")
        return
    ref = n.get("mb_poids_ref_kg", n["poids_kg"])
    n["mb_kcal"] = round(n["mb_kcal"] + 10 * (kg - ref))
    n["poids_kg"] = round(kg, 1)
    n["poids_source"] = f"moyenne de {nb} pesées à jeun sur {fen} j"
    avant, nb2 = moyenne(pesees, aujourdhui - timedelta(days=2 * fen), aujourdhui - timedelta(days=fen))
    if nb2 >= mini:
        d = kg - avant
        ecart = d * 7700 / fen  # ≈ 7700 kcal par kg (approximation)
        messages.append(f"Recalage : {avant:.1f} → {kg:.1f} kg en {fen} j ({d:+.1f} kg : apports ≈ {abs(ecart):.0f} kcal/j "
                        f"{'au-dessus' if d > 0 else 'en dessous'} de la dépense réelle)."
                        + (" À discuter avec Nico (facteurs, plafond ×1,3, fond moyen)." if abs(d) >= 0.5 else " Rien à changer."))


LEGUMES_SECS = ("lentilles", "pois chiches", "haricots rouges", "haricots blancs")


def controle_plats(plats, erreurs):
    for k, v in plats.items():
        manque = [c for c in ("nom", "type", "temps", "ingredients", "etapes") if v.get(c) is None]
        if not re.fullmatch(r"[\w-]{1,60}", k, re.ASCII):
            erreurs.append(f"plat « {k} » : identifiant à écrire en lettres sans accent, chiffres, _ ou -")
        if manque:
            erreurs.append(f"plat « {k} » : il manque {', '.join(manque)}")


def controle_semaine(sid, ag, menu, erreurs, messages):
    """Un menu écrit avec les dates d'une autre semaine serait publié vide, avec un message « OK »."""
    lundi = date.fromisoformat(ag["lundi"])
    a, s, wd = lundi.isocalendar()
    if wd != 1 or f"{a}-S{s:02d}" != sid:
        erreurs.append(f"agenda-{sid}.json : « lundi » vaut {ag['lundi']}, ce n'est pas le lundi de {sid}")
        return
    dates = {(lundi + timedelta(days=i)).isoformat() for i in range(7)}
    for champ in ("diners", "midis", "pourquoi", "parts_midi"):
        for d in sorted(set(menu.get(champ) or {}) - dates):
            erreurs.append(f"menu-{sid}.json : la date {d} ({champ}) n'est pas dans la semaine {sid}")
    if menu.get("diners"):
        sans = sorted(dates - set(menu["diners"]) - set(menu.get("pourquoi") or {}))
        if sans:
            messages.append(f"{sid} : pas de dîner ni d'explication (« pourquoi ») le {', '.join(sans)}")


def verifie_sauvegarde(code, noms, options):
    """Avant d'écraser : même code que la sauvegarde en place, et aucun fichier perdu en route."""
    f = os.path.join(DATA, "prive.enc.json")
    if not os.path.exists(f):
        return
    try:
        anciens = dechiffre(lire(f), code)
    except Exception:
        if "--nouveau-code" in options:
            return
        sys.exit("ARRÊT : ce code n'ouvre pas la sauvegarde actuelle (data/prive.enc.json). Rien n'a été écrit. "
                 "Vérifie le code ; si tu en changes exprès, relance avec --nouveau-code.")
    perdus = sorted(set(anciens) - set(noms))
    if perdus and "--fichier-retire" not in options:
        sys.exit(f"ARRÊT : prive/ est incomplet, il manque {', '.join(perdus)}. Rien n'a été écrit. "
                 "Lance d'abord « construire.py restaurer » ; si c'est voulu, relance avec --fichier-retire.")


def equilibre(plats, messages):
    """Poisson 2/sem., ≥ 1 végétarien, légumes secs 2/sem. (repère PNNS), pas le même dîner à moins de 14 jours (tous les menus écrits)."""
    diners = []
    for fm in sorted(glob.glob(os.path.join(PRIVE, "menu-*.json"))):
        sid = os.path.basename(fm)[len("menu-"):-len(".json")]
        d = lire(fm).get("diners", {})
        types = [plats.get(pid, {}).get("type", "") for pid in d.values()]
        if d:
            if sum("poisson" in t for t in types) < 2:
                messages.append(f"{sid} : moins de 2 dîners de poisson")
            if not any("végé" in t for t in types):
                messages.append(f"{sid} : aucun dîner végétarien")
            secs = sum(any(m in i["nom"].lower() for m in LEGUMES_SECS for i in plats.get(pid, {}).get("ingredients", []))
                       for pid in d.values())
            if secs < 2:
                messages.append(f"{sid} : {secs} dîner(s) avec des légumes secs (repère : 2 par semaine)")
        diners += [(date.fromisoformat(j), pid) for j, pid in d.items()]
    diners.sort()
    for i, (d1, p1) in enumerate(diners):
        for d2, p2 in diners[i + 1:]:
            if (d2 - d1).days >= 14:
                break
            if p1 == p2:
                messages.append(f"« {p1} » servi le {d1:%d/%m} et le {d2:%d/%m} (moins de 14 jours)")


def reglages(cfg):
    p, comp = cfg["portions"], cfg["complement_nico"]
    unite = lambda a: {**a, **nutrition_aliment(a["code"], a["g_u"])}
    cent = lambda a: {**a, **nutrition_aliment(a["code"], 100)}
    return {"coef_global": p["coef_global"], "coef_note": p["_coef_note"], "enfants": cfg["enfants"],
            "nico": {"part_diner": p["diner_part_kcal_nico"], "coef_min": p["coef_nico_min"], "coef_max": p["coef_nico_max"],
                     "note": p["_nico_note"], "kg": cfg["nico"]["poids_kg"],
                     "prot_diner_g": round(comp["prot_diner_g_kg"] * cfg["nico"]["poids_kg"]), "seuil_g": comp["seuil_g"],
                     "proteines": [unite(a) for a in comp["proteines"]] + ([comp["whey"]] if comp.get("whey") else []),
                     "energie_100g": [cent(a) for a in comp["energie"]],
                     "fond": cfg["fond_moyen"]},
            "prix_source": cfg.get("prix_source", "estimés"),
            "surgeles_note": cfg.get("surgeles_note")}


def secours(cfg, plats):
    """Plats de secours (onglet « Plus ») : ceux de famille.json → plats_secours, sinon ceux dont tout vient du placard."""
    ids = cfg.get("plats_secours") or [k for k, v in plats.items()
                                         if all(i.get("placard") or i.get("qte") is None for i in v["ingredients"])]
    return [k for k in ids if k in plats]


def construire(options=()):
    cfg = lire(os.path.join(PRIVE, "famille.json"))
    messages = []
    poids(cfg, datetime.now(PARIS).date(), messages)
    plats = {k: v for k, v in lire(os.path.join(PRIVE, "plats.json")).items() if not k.startswith("_")}
    erreurs = []
    controle_plats(plats, erreurs)
    if erreurs:
        sys.exit("\n".join(erreurs))
    for k, v in plats.items():
        v["nutrition"] = nutrition_plat(v)  # erreur si un ingrédient chiffré n'a pas de code Ciqual
    equilibre(plats, messages)
    semaines, utilises, avertissements = [], set(), []
    for f in sorted(glob.glob(os.path.join(PRIVE, "agenda-*.json")))[-3:]:
        sid = os.path.basename(f)[len("agenda-"):-len(".json")]
        ag = lire(f)
        fm = os.path.join(PRIVE, f"menu-{sid}.json")
        menu = lire(fm) if os.path.exists(fm) else {"statut": "à faire", "diners": {}, "midis": {}}
        controle_semaine(sid, ag, menu, erreurs, messages)
        ctx = contexte(cfg, ag)
        for j in ctx["jours"]:
            j["diner"] = menu.get("diners", {}).get(j["date"])
            j["midi_plat"] = menu.get("midis", {}).get(j["date"]) or (j["midi"] or {}).get("plat")
            j["pourquoi"] = menu.get("pourquoi", {}).get(j["date"])
            parts = (menu.get("parts_midi") or {}).get(j["date"])
            if parts:  # midi avec des invités : nombre de parts d'adulte écrit dans le menu
                j["midi"]["parts"] = parts
            if type_inconnu(j["sport"]["type"]):
                messages.append(f"{sid} {j['date']} : séance « {j['sport']['type']} » pas comprise, comptée comme du repos")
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
    # Le dimanche soir, les gamelles du lundi viennent de la semaine suivante dès qu'elle est connue (« apres » peut être périmé)
    for s, suite in zip(semaines, semaines[1:]):
        if (date.fromisoformat(suite["lundi"]) - date.fromisoformat(s["lundi"])).days == 7:
            s["jours"][6]["gamelles_demain"] = suite["jours"][0]["gamelles_midi"]
    rg = reglages(cfg)
    rg["secours"] = secours(cfg, plats)
    utilises.update(rg["secours"])
    donnees = {
        "version": 2,
        "maj": datetime.now(PARIS).strftime("%Y-%m-%d %H:%M"),
        "reglages": rg,
        "plats": {k: plats[k] for k in sorted(utilises)},
        "semaines": semaines,
    }
    code = lire_code()
    os.makedirs(DATA, exist_ok=True)
    sauvegarde = {os.path.basename(p): lire(p) for p in sorted(glob.glob(os.path.join(PRIVE, "*.json"))) if not p.endswith("donnees.json")}
    verifie_sauvegarde(code, sauvegarde, options)
    d_enc, s_enc = chiffre(donnees, code), chiffre(sauvegarde, code)
    ecrire(os.path.join(DATA, "donnees.enc.json"), d_enc)
    ecrire(os.path.join(DATA, "prive.enc.json"), s_enc)
    ecrire(os.path.join(PRIVE, "donnees.json"), donnees)  # copie en clair, locale seulement (prive/ est ignoré par git)
    for a in avertissements + messages:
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
    if sys.argv[1:] == ["restaurer"]:
        restaurer()
    elif set(sys.argv[1:]) <= {"--nouveau-code", "--fichier-retire"}:
        construire(sys.argv[1:])
    else:
        sys.exit(__doc__)
