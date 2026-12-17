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
    # 5. Ce qui ne doit pas changer
    pg = ouvrir("2027-03-02")
    k = re.sub(r"\D", "", pg.locator(".kcal").first.inner_text())
    verifie("kcal du jour : 2 920 (1600×1,4 + 70×11 − 1,4×1600/24 = 2 917, arrondi à 10)", k == "2920", k)
    for o in ("Semaine", "Courses", "Recettes"):
        pg.locator("nav button", has_text=o).click()
        verifie(f"onglet {o} s'affiche", len(pg.locator("main").inner_text()) > 60)
        if o != "Semaine":
            print("     empreinte", o, hash(pg.locator("main").inner_text()) if os.environ.get("PYTHONHASHSEED") else "")
    verifie("aucun débordement en largeur", pg.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    verifie("aucune erreur JavaScript", not erreurs, erreurs)
    nav.close()
srv.shutdown()
print(f"{sum(res)}/{len(res)} OK")
sys.exit(len(res) - sum(res))
