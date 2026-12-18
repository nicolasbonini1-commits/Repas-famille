#!/usr/bin/env python3
"""Essais de l'appli dans Chrome (format téléphone) avec le jeu fictif. Affiche OK / RATÉ, code de sortie = nombre de ratés.

  python3 essais/essai_appli.py [dossier_captures]
"""
import functools
import http.server
import os
import re
import sys
import tempfile
import threading

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import jeu_fictif  # noqa: E402

CAPT = sys.argv[1] if len(sys.argv) > 1 else None
res = []


def verifie(nom, ok, vu=""):
    res.append(bool(ok))
    print(("OK   " if ok else "RATÉ ") + nom + (f" | vu : {str(vu)[:160]}" if not ok else ""))


class Muet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


dest = jeu_fictif.installer(os.path.join(tempfile.mkdtemp(), "site"))
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Muet, directory=dest))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{srv.server_port}/index.html"

with sync_playwright() as p:
    nav = p.chromium.launch()
    erreurs = []

    def ouvrir(jour, maj="2027-02-28 18:00", sombre=False):
        jeu_fictif.changer_maj(dest, maj)
        ctx = nav.new_context(viewport={"width": 360, "height": 780}, device_scale_factor=2, locale="fr-FR",
                              color_scheme="dark" if sombre else "light", service_workers="block", reduced_motion="reduce")
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: erreurs.append(str(e)))
        pg.goto(f"{URL}?jour={jour}#code=essai&nico")
        pg.wait_for_selector("nav")
        return pg

    def capture(pg, nom, **k):
        if CAPT:
            os.makedirs(CAPT, exist_ok=True)
            pg.screenshot(path=os.path.join(CAPT, nom + ".png"), **k)

    raisons = lambda pg: pg.locator(".raisons").inner_text()
    # 1. Activité d'un enfant (lundi et jeudi ; club lundi et mercredi ; vacances du 8 au 14)
    for jour, club, act in (("2027-03-01", True, True), ("2027-03-02", False, False), ("2027-03-03", True, False),
                            ("2027-03-04", False, True), ("2027-03-08", True, False), ("2027-03-10", True, False), ("2027-03-11", False, False)):
        t = raisons(ouvrir(jour))
        verifie(f"{jour} club={club} activité={act}", ("au club" in t) == club and ("musique" in t) == act, t)
    # 2. Décongélation au frigo (le 2 mars on mange un gratin, le 3 des pâtes au saumon surgelé)
    pg = ouvrir("2027-03-02")
    t = pg.locator(".carte.rappel").inner_text()
    verifie("rappel : du congélateur au frigo", "frigo" in t and "saumon" in t, t)
    # 3. Données anciennes
    for jour, maj, attendu in (("2027-03-01", "2027-02-28 18:00", False), ("2027-03-07", "2027-02-28 18:00", False),
                               ("2027-03-08", "2027-02-28 18:00", True), ("2027-03-04", "2027-02-25 23:13", True),
                               ("2027-03-01", "2027-02-25 23:13", True), ("2027-03-01", "2027-02-27 10:00", False),
                               ("2027-03-03", "2027-03-03 08:00", False)):
        pg = ouvrir(jour, maj)
        n = pg.locator(".anciennes").count()
        verifie(f"données du {maj[:10]} vues le {jour} : alerte={attendu}", (n == 1) == attendu, n)
    pg = ouvrir("2027-03-04", "2027-02-25 23:13")
    capture(pg, "1-alerte-donnees-anciennes")
    # 4. Recette depuis le repas du jour
    pg = ouvrir("2027-03-03")
    r = pg.locator(".hero details.recette")
    verifie("recette fermée au départ", r.count() == 1 and r.get_attribute("open") is None, r.count())
    capture(pg, "2-jour")
    b = pg.locator(".hero button.voir-recette")
    if b.count():
        b.click()
    t = pg.locator(".hero").inner_text()
    verifie("toucher le plat ouvre ingrédients, placard et étapes",
            b.count() == 1 and r.get_attribute("open") is not None and "Aneth" in t and "Poêler le saumon" in t and "kcal" in t, t)
    capture(pg, "3-jour-recette-ouverte", full_page=True)
    if b.count():
        b.click()
        verifie("un 2e toucher la referme", r.get_attribute("open") is None)
    pg.locator("nav button", has_text="Semaine").click()
    pg.locator(".semaine li").nth(4).click()
    d = pg.locator(".hero details.recette")
    verifie("depuis la semaine : bon jour, recette ouverte", d.count() == 1 and d.get_attribute("open") is not None
            and "vendredi 5 mars" in pg.locator(".navjour").inner_text().lower(), pg.locator(".navjour").inner_text())
    pg.locator(".navjour button").nth(1).click()
    d = pg.locator(".hero details.recette")
    verifie("jour suivant : recette refermée", d.count() == 1 and d.get_attribute("open") is None)
    capture(ouvrir("2027-03-03", sombre=True), "4-jour-sombre")
    # 5. Page « Jour » : énergie dépliable sur place, note du plat ; onglet « Plus » : midi suggéré + 2 plats de secours
    pg = ouvrir("2027-03-02")
    verifie("Jour : énergie repliée au départ", not pg.locator("details.energie .kcal").first.is_visible()
            and "2 920 kcal" in pg.locator(".resume-energie").inner_text().replace("\u202f", " "))
    pg.locator(".resume-energie").click()
    k = re.sub(r"\D", "", pg.locator(".kcal").first.inner_text())
    verifie("Jour : détail déplié sur place, kcal 2 920 (1600×1,4 + 70×11 − 1,4×1600/24 = 2 917, arrondi à 10)", k == "2920", k)
    verifie("Jour : À compléter dans le détail", pg.locator("details.energie .carte.completer").count() == 1)
    # note du plat
    pg.locator(".note .notes10 button", has_text="8").first.click()
    pg.locator(".note .qui .puce", has_text="Enfant1").click()
    pg.locator(".note .notes10 button").nth(9).click()
    t = pg.locator(".note").inner_text()
    verifie("note : Nico 8, Enfant1 10, moyenne 9", "Nico · 8" in t and "Enfant1 · 10" in t and "9/10 en moyenne (2 notes)" in t, t)
    pg.locator(".note .qui .puce", has_text="Nico").click()
    pg.locator(".note .notes10 button").nth(6).click()
    t = pg.locator(".note").inner_text()
    verifie("note : changer sa note la remplace (7 et 10 → 8,5)", "Nico · 7" in t and "8,5/10 en moyenne (2 notes)" in t, t)
    capture(pg, "5-jour", full_page=True)
    pg.locator(".navjour button").nth(1).click()
    verifie("note : pas de note pour un jour futur", "Se note le jour même" in pg.locator(".note").inner_text())
    pg.locator(".navjour button").nth(0).click()
    pg.locator("nav button", has_text="Plus").click()
    verifie("Plus : plus d'énergie ni d'À compléter", pg.locator(".kcal").count() == 0 and pg.locator(".completer").count() == 0)
    verifie("Plus : même jour que dans Jour", "mardi 2 mars" in pg.locator(".navjour").inner_text().lower())
    sec = pg.locator(".carte.secours details summary").all_inner_texts()
    verifie("Plus : 2 plats de secours, tous placard", len(sec) == 2 and all(any(n in x for n in ("Pâtes au thon", "Riz aux pois", "Dahl")) for x in sec), sec)
    mid = pg.locator(".carte.midi-sugg").inner_text()
    verifie("Plus : midi suggéré un jour sans garde, différent des plats de secours",
            "Idée rapide" in mid and not any(x.split("·")[0].strip()[2:] in mid for x in sec), mid)
    pg.locator(".carte.midi-sugg summary").click()
    mid = pg.locator(".carte.midi-sugg").inner_text()
    verifie("Plus : midi à la portion du jour, sans « 1 part d'adulte »", "à ta faim du jour (portion ×" in mid and "1 part d'adulte" not in mid, mid)
    capture(pg, "6-plus", full_page=True)
    p2 = ouvrir("2027-03-05")
    p2.locator("nav button", has_text="Plus").click()
    verifie("Plus : jour de garde → gamelle, pas de suggestion", "Garde" in p2.locator(".carte.midi-sugg").inner_text(), p2.locator(".carte.midi-sugg").inner_text())
    p2.close()
    pg.locator(".navjour button").nth(1).click()
    verifie("Plus : jour suivant", "mercredi 3 mars" in pg.locator(".navjour").inner_text().lower())
    for o in ("Semaine", "Courses", "Plus"):
        pg.locator("nav button", has_text=o).click()
        verifie(f"onglet {o} s'affiche", len(pg.locator("main").inner_text()) > 60)
    verifie("4 onglets : Jour, Semaine, Courses, Plus", [x.split()[-1] for x in pg.locator("nav button").all_inner_texts()] == ["Jour", "Semaine", "Courses", "Plus"],
            pg.locator("nav button").all_inner_texts())
    # 6. Ajouts à la liste et habituels, sur le téléphone seul
    pg = ouvrir("2027-03-02")
    pg.locator("nav button", has_text="Courses").click()
    champ = pg.locator(".ajouts .saisie input")
    champ.fill("lait, 6 œufs et papier toilette")
    champ.press("Enter")
    noms = pg.locator(".ajouts .liste .nom").all_inner_texts()
    verifie("phrase découpée en 3 articles", noms == ["Lait", "6 œufs", "Papier toilette"], noms)
    pg.locator(".ajouts .saisie input").fill("lait")
    pg.locator(".ajouts .saisie input").press("Enter")
    verifie("pas de doublon", pg.locator(".ajouts .liste li").count() == 3)
    pg.locator(".ajouts .liste li").first.locator("button[title]").click()
    pg.locator(".ajouts details summary").click()
    h_ = pg.locator(".ajouts details input")
    h_.fill("muesli chocolat, biscuits goûter")
    h_.press("Enter")
    verifie("habituels : lait (étoile) + 2 tapés", pg.locator(".habituels .puce").count() == 3, pg.locator(".habituels").inner_text())
    pg.locator(".ajouts .liste .case").first.click()
    verifie("cocher un ajout", pg.locator(".ajouts .liste li.coche").count() == 1)
    pg.locator(".ajouts .doux-btn", has_text="Retirer les cochés").click()
    pg.locator(".ajouts .bouton.principal").click()
    noms = pg.locator(".ajouts .liste .nom").all_inner_texts()
    verifie("bouton habituels : ajoute ceux qui manquent", sorted(noms) == sorted(["6 œufs", "Papier toilette", "Lait", "Muesli chocolat", "Biscuits goûter"]), noms)
    verifie("statut : téléphone seul", "téléphone seulement" in pg.locator(".ajouts").inner_text())
    pg.reload(); pg.wait_for_selector("nav")
    verifie("garde la liste après rechargement", pg.locator(".ajouts .liste li").count() == 5)
    capture(pg, "7-courses-ajouts", full_page=True)
    # 7. Liste partagée : deux téléphones et un faux script Google (même logique que scripts/liste-partagee.gs)
    import json as _json, subprocess as _sp
    commun = {"etat": {"ajouts": [], "habituels": []}, "appels": 0}
    racine = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

    def faux_script(route):
        commun["appels"] += 1
        if route.request.method == "POST":
            op = route.request.post_data
            code = f"import {{ appliquer }} from '{racine}/js/liste.js'; console.log(JSON.stringify(appliquer({_json.dumps(commun['etat'])}, {op})));"
            commun["etat"] = _json.loads(_sp.run(["node", "--input-type=module", "-e", code], capture_output=True, text=True, check=True).stdout)
        route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=_json.dumps(commun["etat"]))

    def telephone(role):
        ctx = nav.new_context(viewport={"width": 360, "height": 780}, device_scale_factor=2, locale="fr-FR", service_workers="block", reduced_motion="reduce")
        ctx.route("https://script.google.com/**", faux_script)
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: erreurs.append(str(e)))
        pg.goto(f"{URL}?jour=2027-03-02#code=essai&{role}&liste=https://script.google.com/macros/s/FAUX/exec")
        pg.wait_for_selector("nav")
        pg.locator("nav button", has_text="Courses").click()
        return pg

    nico, manon = telephone("nico"), telephone("manon")
    nico.locator(".ajouts .saisie input").fill("pain de mie")
    nico.locator(".ajouts .saisie input").press("Enter")
    nico.wait_for_timeout(300)
    manon.reload(); manon.wait_for_selector("nav"); manon.wait_for_timeout(300)
    if manon.locator("nav button.actif").inner_text().split()[-1] != "Courses":
        manon.locator("nav button", has_text="Courses").click()
    t = manon.locator(".ajouts").inner_text()
    verifie("partagé : Manon voit l'ajout de Nico", "Pain de mie" in t and "Partagée avec Nico" in t, t)
    capture(manon, "8-courses-partagees-manon")
    nico.locator("nav button", has_text="Jour").click()
    nico.locator(".note .notes10 button").nth(5).click()
    nico.wait_for_timeout(300)
    manon.reload(); manon.wait_for_selector("nav"); manon.wait_for_timeout(300)
    manon.locator("nav button", has_text="Jour").click()
    t = manon.locator(".note").inner_text()
    verifie("partagé : Manon voit la note de Nico", "Nico · 6" in t, t)
    verifie("partagé : la note arrive au script avec le nom du plat",
            any(n[2] == "Nico" and n[3] == 6 for n in commun["etat"].get("notes", [])), commun["etat"].get("notes"))
    verifie("aucun débordement en largeur", pg.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    verifie("aucune erreur JavaScript", not erreurs, erreurs)
    nav.close()
srv.shutdown()
print(f"{sum(res)}/{len(res)} OK")
sys.exit(len(res) - sum(res))
