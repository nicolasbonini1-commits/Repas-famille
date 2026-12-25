#!/usr/bin/env python3
"""Essais des corrections de l'audit du 24/12/2026 (famille FICTIVE, aucun réseau). Un bloc par correction.

  python3 essais/essai_audit.py [dossier_captures]
"""
import atexit
import functools
import http.server
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request

from playwright.sync_api import sync_playwright

ICI = os.path.dirname(os.path.abspath(__file__))
RACINE = os.path.dirname(ICI)
sys.path.insert(0, ICI)
sys.path.insert(0, os.path.join(RACINE, "scripts"))
import jeu_fictif  # noqa: E402
from besoins import besoins_jour, type_inconnu  # noqa: E402
from journee import construire as contexte, feries  # noqa: E402

CAPT = sys.argv[1] if len(sys.argv) > 1 else None
res = []


def verifie(nom, ok, vu=""):
    res.append(bool(ok))
    print(("OK   " if ok else "RATÉ ") + nom + (f" | vu : {str(vu)[:220]}" if not ok else ""), flush=True)


tmp = tempfile.mkdtemp()
dest = jeu_fictif.installer(os.path.join(tmp, "site"))
prive = os.path.join(dest, "prive")
lire = lambda n: json.load(open(os.path.join(prive, n), encoding="utf-8"))


def ecrire(n, o):
    json.dump(o, open(os.path.join(prive, n), "w", encoding="utf-8"), ensure_ascii=False)


def construire(code="essai", *args):
    p = subprocess.run([sys.executable, "scripts/construire.py", *args], cwd=dest, env=dict(os.environ, REPAS_CODE=code), capture_output=True, text=True)
    return p.returncode, p.stdout + p.stderr


def js(code):
    p = subprocess.run(["node", "--input-type=module", "-e", f"import * as P from '{RACINE}/js/planif.js'; import * as L from '{RACINE}/js/liste.js'; console.log(JSON.stringify({code}))"],
                       capture_output=True, text=True)
    return json.loads(p.stdout) if p.returncode == 0 else p.stderr


# ---------- 1. Midis : qui mange, donc combien on achète ----------
cfg = jeu_fictif.FAMILLE
cfg = {**cfg, "enfants": [{"nom": "Enfant1", "portion": 1}, {"nom": "Enfant2", "portion": 0.5}]}
ag = {"lundi": "2027-03-01", "aujourdhui": "2027-02-26", "nico": [{"date": "2027-03-06", "titre": "J1"}], "evenements": [],
      "manon": [{"titre": "Matin", "debut": "2027-03-04T07:00", "fin": "2027-03-04T14:00"}, {"titre": "Matin", "debut": "2027-03-07T07:00", "fin": "2027-03-07T14:00"}]}
qui = [j["midi"]["qui"] for j in contexte(cfg, ag)["jours"]]
verifie("midi : jour d'école = les parents à la maison ; mercredi = famille ; jeudi Manon travaille ; samedi garde ; dimanche",
        qui == [["Nico", "Manon"], ["Nico", "Manon"], ["famille"], ["Nico"], ["Nico", "Manon"], ["Manon", "Enfant1", "Enfant2"], ["Nico", "Enfant1", "Enfant2"]], qui)
vac = [j["midi"]["qui"] for j in contexte(cfg, {**ag, "lundi": "2027-03-08", "nico": [], "manon": []})["jours"]]
verifie("midi : vacances sans travail = toute la famille, 7 jours sur 7", vac == [["famille"]] * 7, vac)
fer = contexte(cfg, {**ag, "lundi": "2027-05-03", "nico": [], "manon": []})["jours"][3]
verifie("midi : jeudi de l'Ascension = toute la famille", fer["midi"]["qui"] == ["famille"] and fer["ferie"] == "Ascension", fer["midi"])
verifie("jours fériés 2027 : 11 dates, lundi de Pâques le 29 mars", len(feries(2027)) == 11 and "2027-03-29" in [d.isoformat() for d in feries(2027)])

# ---------- 2. Besoins ----------
sl = besoins_jour(70, 1600, {"type": "SL", "course_km": 24, "dplus": 200})
verifie("SL sans durée estimée à 3 h 15 : 8–10 g/kg de glucides", sl["g"] == 560, sl)
verifie("« Footing » compris comme EF, « Aquagym » signalé", besoins_jour(70, 1600, {"type": "Footing", "course_km": 14})["g"] == 385 and type_inconnu("Aquagym") and not type_inconnu("garde J1 + EF"))

# ---------- 3. Fraîcheur, arrondis ----------
ages = js("['2027-03-01','2027-03-04','2027-03-07','2027-03-08'].map((j) => ['2027-02-25 20:00','2027-02-26 13:10','2027-02-27 10:00'].map((m) => P.ageSiAnciennes(m, j) !== null))")
verifie("alerte « données anciennes » : publié jeudi oui ; vendredi ou samedi non jusqu'au dimanche ; oui le lundi d'après",
        ages == [[True, False, False], [True, False, False], [True, False, False], [True, True, True]], ages)
f = js("[P.formate(1049,'g'), P.formate(1000,'g'), P.formate(995,'g'), P.formate(1240,'ml'), P.formate(84,'g'), P.formateAchat(5.2,'pièce'), P.formateAchat(1049,'g')]")
verifie("arrondis toujours au-dessus, pièces entières au magasin", f == ["1,1 kg", "1,0 kg", "1,0 kg", "1,3 L", "90 g", "6 pièces", "1,1 kg"], f)
n = js("L.notesPropres([['Tue Mar 02 2027 00:00:00 GMT+0100 (Central European Standard Time)','p','Nico',10],['2027-03-02','p','Nico',9],['2027-03-02','p','Manon',8]])")
verifie("notes : date de Google remise en clair, dernière note gardée", n == [["2027-03-02", "p", "Nico", 9], ["2027-03-02", "p", "Manon", 8]], n)

# ---------- 4. Garde-fous de construire.py ----------
avant = open(os.path.join(dest, "data", "prive.enc.json")).read()
c, t = construire("essai-faux")
verifie("mauvais code : arrêt, rien n'est écrit", c != 0 and "ARRÊT" in t and open(os.path.join(dest, "data", "prive.enc.json")).read() == avant, t)
m10 = lire("menu-2027-S10.json")
os.remove(os.path.join(prive, "menu-2027-S10.json"))
c, t = construire()
verifie("prive/ incomplet : arrêt et nom du fichier", c != 0 and "menu-2027-S10.json" in t and open(os.path.join(dest, "data", "prive.enc.json")).read() == avant, t)
c, t = construire("essai", "--fichier-retire")
verifie("prive/ incomplet voulu : --fichier-retire passe", c == 0, t)
c, t = construire("autre-code", "--fichier-retire")
verifie("chaque option ne lève que son garde-fou", c != 0 and "ARRÊT" in t, t)
c, t = construire("essai", "restaurer", "--fichier-retire")
verifie("option mélangée : refusée, rien n'est construit", c != 0 and "OK" not in t, t)
ecrire("menu-2027-S10.json", {**m10, "diners": lire("menu-2027-S09.json")["diners"]})
c, t = construire()
verifie("menu avec les dates d'une autre semaine : arrêt", c != 0 and "n'est pas dans la semaine 2027-S10" in t, t)
ecrire("menu-2027-S10.json", {**m10, "diners": {k: v for k, v in m10["diners"].items() if k != "2027-03-11"}})
c, t = construire()
verifie("un dîner oublié est signalé", c == 0 and "2027-03-11" in t, t)

# ---------- Jeu pour l'appli : S09 et S10, courses le samedi d'avant, midis (dont un dimanche et un repas d'invités) ----------
cfg_f = lire("famille.json")
cfg_f["enfants"] = cfg["enfants"]
ecrire("famille.json", cfg_f)
plats = lire("plats.json")
plats["croque"] = {"nom": "Croque du midi", "type": "porc", "temps": 12, "simple": True, "avance": False, "se_garde": False, "conservation_j": 9,
                   "ingredients": [{"nom": "Pain complet", "qte": 100, "u": "g", "rayon": "Boulangerie", "prix_kg": 3},
                                   {"nom": "Œufs", "qte": 1, "u": "pièce", "g_u": 50, "rayon": "Crèmerie", "prix_u": 0.25}], "etapes": ["Monter.", "Dorer."]}
frais = {"poulet": 3, "poisson_frais": 2, "gratin": 9, "soupe": 9, "chili": 9, "curry": 9, "galettes": 9}
for k, cons in frais.items():
    plats[k] = {"nom": f"Plat {k}", "type": "végé", "temps": 20, "simple": True, "avance": True, "se_garde": True, "conservation_j": cons,
                "ingredients": [{"nom": "Pâtes", "qte": 80, "u": "g", "rayon": "Épicerie", "prix_kg": 1}], "etapes": ["Cuire.", "Servir."]}
ecrire("plats.json", plats)
ag9, ag10 = lire("agenda-2027-S09.json"), lire("agenda-2027-S10.json")
ag10["nico"] = [{"date": "2027-03-08", "titre": "J1"}, {"date": "2027-03-12", "titre": "J1"}]  # garde du lundi, absente de « apres » en S09
ecrire("agenda-2027-S10.json", ag10)
j9, j10 = jeu_fictif.jours(1), jeu_fictif.jours(8)
ecrire("menu-2027-S09.json", {"statut": "validé", "courses": {"date": "2027-02-27"}, "midis": {j9[1]: "croque", j9[6]: "croque"}, "parts_midi": {j9[6]: 8},
                              "diners": dict(zip(j9, ["pates_saumon", "legumes_emmental", "pates_saumon", "legumes_emmental", "pates_saumon", "legumes_emmental", "pates_saumon"]))})
ecrire("menu-2027-S10.json", {"statut": "validé", "courses": {"date": "2027-03-06"}, "midis": {j10[0]: "croque"}, "pourquoi": {j10[2]: "Vous êtes invités."},
                              "diners": {d: p for d, p in zip(j10, ["poisson_frais", "poulet", None, "gratin", "soupe", "chili", "curry"]) if p}})
c, t = construire()
verifie("construction du jeu d'essai", c == 0, t)
d = lire("donnees.json")
verifie("dimanche soir : la gamelle du lundi vient de la semaine suivante", d["semaines"][0]["jours"][6]["gamelles_demain"] == ["Nico"], d["semaines"][0]["jours"][6]["gamelles_demain"])


# ---------- Serveur de l'appli, qui peut devenir muet, tomber en panne ou servir une autre version ----------
class Site(http.server.SimpleHTTPRequestHandler):
    etat = "ok"

    def log_message(self, *a):
        pass

    def do_GET(self):
        if Site.etat == "muet":
            time.sleep(25)
            return self.connection.close()
        if Site.etat == "503":
            return self.send_error(503)
        super().do_GET()


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Site, directory=dest))
srv.daemon_threads = True
threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = f"http://localhost:{srv.server_port}"
google = subprocess.Popen(["node", os.path.join(ICI, "faux_google.mjs")], stdout=subprocess.PIPE, text=True)
atexit.register(google.kill)
GOOGLE = f"http://127.0.0.1:{google.stdout.readline().strip()}"
mode = lambda m: urllib.request.urlopen(f"{GOOGLE}/_mode?m={m}").read()
etat = lambda: json.loads(urllib.request.urlopen(f"{GOOGLE}/_etat").read())

with sync_playwright() as p:
    nav = p.chromium.launch()
    erreurs = []

    def telephone(role="nico", partage=False, sw="block", **k):
        ctx = nav.new_context(viewport={"width": 360, "height": 780}, locale="fr-FR", timezone_id="Europe/Paris", service_workers=sw, **k)
        ctx.add_init_script("window.demandes = []; Object.defineProperty(navigator, 'wakeLock', {value: {request: async (t) => { window.demandes.push(t); return {released: false, release: async () => { window.demandes.push('fin'); }}; }}});")
        if partage:
            def relais(route):
                r = route.request
                try:
                    q = urllib.request.Request(GOOGLE + "/", data=r.post_data.encode() if r.method == "POST" else None, method=r.method)
                    route.fulfill(status=200, content_type="application/json", headers={"Access-Control-Allow-Origin": "*"}, body=urllib.request.urlopen(q).read())
                except Exception:
                    route.abort()
            ctx.route("https://script.google.com/**", relais)
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: erreurs.append(str(e)))
        pg.role = role
        pg.partage = partage
        return pg

    def ouvrir(pg, jour, onglet=None):
        liste = "&liste=https://script.google.com/macros/s/FAUX/exec" if pg.partage else ""
        pg.goto("about:blank")
        pg.goto(f"{BASE}/index.html?jour={jour}#code=essai&{pg.role}{liste}")
        pg.wait_for_selector("nav")
        if onglet:
            pg.locator("nav button", has_text=onglet).click()
        pg.wait_for_timeout(150)
        return pg

    def photo(pg, nom, **k):
        if CAPT:
            os.makedirs(CAPT, exist_ok=True)
            pg.screenshot(path=os.path.join(CAPT, nom + ".png"), **k)

    # ---------- 5. Le bouton des quantités (dernière remarque de Nico) ----------
    for role in ("nico", "manon"):
        pg = ouvrir(telephone(role), "2027-03-02")
        verifie(f"portions ({role}) : aucun lien vers GitHub", pg.locator("a[href*=github]").count() == 0 and pg.locator(".actions .bouton").count() == 4, pg.locator(".actions").inner_text())
        pg.locator(".actions .bouton", has_text="Trop").click()
        t = pg.locator(".actions").inner_text()
        verifie(f"portions ({role}) : un toucher, « Noté », on reste dans l'appli", "✓ Noté" in t and pg.locator(".actions .choisi").inner_text().endswith("Trop") and len(pg.context.pages) == 1, t)
    pg.locator(".actions .bouton", has_text="Pas assez").click()
    verifie("portions : changer d'avis remplace", pg.locator(".actions .choisi").all_inner_texts() == ["🍽️ Pas assez"], pg.locator(".actions").inner_text())
    pg.locator(".actions .bouton", has_text="Changer").click()
    pg.locator(".actions input").fill("envie de crêpes")
    pg.locator(".actions .principal").click()
    verifie("changer ce plat : demande écrite dans l'appli", "envie de crêpes" in pg.locator(".actions").inner_text(), pg.locator(".actions").inner_text())
    photo(pg, "avis-manon", full_page=True)

    # ---------- 6. Liste, notes et avis partagés avec le vrai script Google ----------
    nico, manon = telephone("nico", True), telephone("manon", True)
    ouvrir(nico, "2027-03-02")
    nico.locator(".actions .bouton", has_text="Trop").click()
    nico.locator(".notes10 button").nth(5).click()
    nico.wait_for_timeout(400)
    nico.locator(".notes10 button").nth(7).click()
    nico.wait_for_timeout(400)
    e = etat()
    verifie("note changée : une seule ligne dans la feuille, malgré la date transformée par Google", len(e["onglets"]["Notes"]) == 2 and e["onglets"]["Notes"][1][4] == 8, e["onglets"]["Notes"])
    verifie("avis : rangé dans l'onglet « Retours »", len(e["onglets"]["Retours"]) == 2 and e["onglets"]["Retours"][1][4] == "trop", e["onglets"].get("Retours"))
    verifie("note : toujours affichée après la réponse de Google", "Nico · 8" in nico.locator(".note").inner_text(), nico.locator(".note").inner_text())
    ouvrir(manon, "2027-03-02")
    manon.wait_for_timeout(300)
    verifie("note de Nico vue par Manon", "Nico · 8" in manon.locator(".note").inner_text(), manon.locator(".note").inner_text())

    def ajouter(pg, texte):
        pg.locator(".ajouts .saisie input").fill(texte)
        pg.locator(".ajouts .saisie input").press("Enter")

    noms = lambda pg: pg.locator(".ajouts .liste .nom").all_inner_texts()
    coches = lambda: {a["nom"]: a["fait"] for a in etat()["etat"]["ajouts"]}
    nico.locator("nav button", has_text="Courses").click()
    ajouter(nico, "lait, pain et sel")
    nico.wait_for_timeout(500)
    verifie("trois ajouts d'un coup : tous à l'écran et chez Google", noms(nico) == ["Lait", "Pain", "Sel"] == list(coches()), (noms(nico), coches()))
    verifie("le curseur reste dans le champ après un ajout", nico.evaluate("document.activeElement.getAttribute('aria-label')") == "Article à ajouter" and nico.locator(".ajouts .saisie input").input_value() == "")
    manon.reload(); manon.wait_for_selector("nav"); manon.locator("nav button", has_text="Courses").click(); manon.wait_for_timeout(300)
    nico.locator(".ajouts .case").first.click(); nico.wait_for_timeout(200)
    manon.locator(".ajouts .case").first.click(); manon.wait_for_timeout(300)
    verifie("deux téléphones cochent « Lait » : il reste coché", coches()["Lait"] is True, coches())
    mode("perdue")
    nico.locator(".ajouts .case").nth(1).click(); nico.wait_for_timeout(300)
    mode("ok")
    nico.evaluate("dispatchEvent(new Event('online'))"); nico.wait_for_timeout(500)
    verifie("réponse perdue puis renvoi : « Pain » reste coché", coches()["Pain"] is True and "attente" not in nico.locator(".ajouts").inner_text() and "à envoyer" not in nico.locator(".ajouts").inner_text(), coches())
    mode("coupe")
    ajouter(nico, "beurre"); nico.wait_for_timeout(300)
    verifie("sans réseau : l'ajout est à l'écran et annoncé en attente", "Beurre" in noms(nico) and "à envoyer" in nico.locator(".ajouts").inner_text(), nico.locator(".ajouts").inner_text())
    mode("ok")
    nico.evaluate("dispatchEvent(new Event('online'))"); nico.wait_for_timeout(500)
    verifie("retour du réseau : envoyé sans rouvrir l'appli", "Beurre" in coches() and "à envoyer" not in nico.locator(".ajouts").inner_text(), coches())
    mode("perdue")
    ajouter(nico, "miel"); nico.wait_for_timeout(300)
    mode("ok")
    manon.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); manon.wait_for_timeout(400)
    manon.locator(".ajouts li", has_text="Miel").locator("button[aria-label^=Retirer]").click(); manon.wait_for_timeout(300)
    nico.evaluate("dispatchEvent(new Event('online'))"); nico.wait_for_timeout(500)
    verifie("article acheté et retiré par Manon : il ne revient pas quand Nico renvoie son ajout", "Miel" not in coches() and "Miel" not in noms(nico), coches())
    mode("panne")
    ajouter(nico, "riz"); nico.wait_for_timeout(200)
    nico.locator(".ajouts li", has_text="Riz").locator(".case").click(); nico.wait_for_timeout(300)
    mode("ok")
    nico.evaluate("dispatchEvent(new Event('online'))"); nico.wait_for_timeout(600)
    verifie("page d'erreur de Google : les actions repartent dans l'ordre (ajouté puis coché)", coches().get("Riz") is True, coches())
    nico.evaluate("""() => { const f = JSON.parse(localStorage.liste_file || '[]'); f.push({type: 'note', date: 'faux', plat: '?', qui: 'Nico', note: 5, oid: 'z1'});
      localStorage.liste_file = JSON.stringify(f); }""")
    ajouter(nico, "thé"); nico.wait_for_timeout(600)
    verifie("action refusée pour de bon : elle ne bloque pas les suivantes", "Thé" in coches() and nico.evaluate("JSON.parse(localStorage.liste_file).length") == 0, coches())
    manon.locator(".ajouts .saisie input").fill("papier toil")
    manon.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); manon.wait_for_timeout(500)
    verifie("retour sur l'appli : la liste se met à jour sans effacer la saisie", "Beurre" in noms(manon) and manon.locator(".ajouts .saisie input").input_value() == "papier toil", noms(manon))
    r = subprocess.run(["node", "-e", f"""(async () => {{ let s; for (let i = 0; i < 130; i++) s = await (await fetch('{GOOGLE}/', {{method: 'POST', body: JSON.stringify({{type: 'ajout', id: 'x' + i, oid: 'o' + i, nom: 'Produit numéro ' + i}})}})).text();
        console.log(s.slice(0, 20), JSON.parse(s).ajouts.length); for (const o of [{{type: 'note', date: '2027-03-02', plat: 'x', qui: 'Nico', note: 999}}, {{type: 'effacer'}}]) console.log((await (await fetch('{GOOGLE}/', {{method: 'POST', body: JSON.stringify(o)}})).text()).slice(0, 25));
        await fetch('{GOOGLE}/', {{method: 'POST', body: JSON.stringify({{type: 'note', date: '2027-03-02', plat: 'x', nom: '=1+1', qui: 'Nico', note: 5}})}}) }})()"""], capture_output=True, text=True).stdout.split("\n")
    verifie("130 articles : la liste ne se bloque pas", r[0].endswith(" 80"), r)
    verifie("script : note 999 et action inconnue refusées, formule neutralisée", r[1] == r[2] == '{"refus":true}' and etat()["onglets"]["Notes"][-1][2] == "1+1", (r, etat()["onglets"]["Notes"][-1]))

    # ---------- 7. Jour des courses ----------
    pg = ouvrir(telephone("nico"), "2027-03-06", "Courses")
    verifie("samedi des courses : l'onglet s'ouvre sur la semaine suivante", "S10" in pg.locator(".chips .actif").inner_text(), pg.locator(".chips").inner_text())
    o = pg.locator(".courses-jour select option").all_inner_texts()
    verifie("menu déroulant : samedi d'avant proposé et sélectionné", "sam. 6/3" in o[0].replace("sam. 06/03", "sam. 6/3") and pg.locator(".courses-jour select").input_value() == "2027-03-06", o)
    t = pg.locator("main").inner_text()
    verifie("courses avant la semaine : pas de message « premiers repas absents »", "n'est pas encore prêt" not in t)
    rayons = [x for x in pg.locator(".carte h3").all_inner_texts()]
    verifie("rayons dans l'ordre du magasin", [re.sub(r"^\W+", "", x) for x in rayons][1:] == ["Boulangerie", "Épicerie", "Crèmerie"], rayons)
    pg = ouvrir(telephone("nico"), "2027-02-27", "Courses")
    t = pg.locator("main").inner_text()
    pain = re.search(r"Pain complet\s*([\d,]+ \w+)", t)
    # mardi : Nico ×1,3 + Manon 1 = 2,3 ; dimanche : 8 parts écrites dans le menu → 10,3 × 100 g × 0,85 = 875,5 → 880 g
    verifie("midis prévus (mardi à deux, dimanche à 8) : ingrédients dans la liste", pain and pain.group(1) == "880 g", pain and pain.group(1))
    verifie("œufs entiers (8,755 → 9)", re.search(r"Œufs\s*9 pièces", t), t[-600:])
    classe = pg.locator("main").get_attribute("class")
    pg.locator(".carte .liste li").last.click()
    verifie("cocher ne relance pas l'animation de la page", classe is not None and pg.locator("main").get_attribute("class") == "" and pg.locator("li.coche").count() == 1)
    # Changement du jour des courses : le menu servi reste le même soir après soir
    pg = ouvrir(telephone("nico"), "2027-03-08", "Courses")
    pg.locator(".chips button", has_text="S10").click()
    pg.locator(".courses-jour select").select_option("2027-03-10")
    servis = []
    for jour in j10:
        ouvrir(pg, jour, "Jour")
        t = pg.locator(".hero .plat, .hero .vide").first.inner_text()
        servis.append(t)
    attendu = sorted(f"Plat {k}" for k in ("poisson_frais", "poulet", "gratin", "soupe", "chili", "curry")) + ["Pas de dîner à préparer"]
    verifie("jour des courses changé : chaque plat servi une seule fois dans la semaine", sorted(servis) == sorted(attendu), servis)
    verifie("jour des courses changé : au moins un plat a bougé (l'essai est utile)", servis[0] != "Plat poisson_frais" or servis[1] != "Plat poulet", servis)
    ouvrir(nico, "2027-03-02", "Courses")
    nico.locator(".courses-jour select").select_option(nico.locator(".courses-jour select option").nth(4).get_attribute("value")); nico.wait_for_timeout(400)
    choisi = nico.locator(".courses-jour select").input_value()
    ouvrir(manon, "2027-03-02", "Semaine"); manon.wait_for_timeout(400)
    sem = nico.locator(".chips .actif").inner_text().split(" ")[0]
    manon.locator(".chips button", has_text=sem).click()
    t = manon.locator(".courses-jour").inner_text()
    verifie("Manon voit le jour des courses choisi par Nico, sans GitHub", str(int(choisi[-2:])) in t and "github" not in manon.content(), (choisi, t))

    # Choix fait avec l'ancienne appli (jamais envoyé) : partagé à l'ouverture
    ancien = telephone("nico", True)
    ouvrir(ancien, "2027-03-02")
    ancien.evaluate("localStorage.courses_local = JSON.stringify({'2027-S10': '2027-03-11'}); localStorage.removeItem('courses_le')")
    ouvrir(ancien, "2027-03-02"); ancien.wait_for_timeout(500)
    verifie("jour choisi avec l'ancienne appli : envoyé une fois à l'ouverture", etat()["etat"]["courses"].get("2027-S10", {}).get("date") == "2027-03-11", etat()["etat"].get("courses"))

    # ---------- 8. Midi : recette pour les bonnes personnes ----------
    pg = ouvrir(telephone("manon"), "2027-03-07")
    t = pg.locator(".carte.midi").inner_text()
    pg.locator(".carte.midi summary").click()
    t2 = pg.locator(".carte.midi").inner_text()
    verifie("midi du dimanche avec invités : carte, recette, 6,8 parts", "Croque du midi" in t and "6,8 parts (avec les invités)" in t2 and "Pain complet : 680 g" in t2, t2)
    photo(pg, "midi-dimanche", full_page=True)
    pg = ouvrir(telephone("manon"), "2027-03-08", "Plus")
    t = pg.locator(".midi-sugg").inner_text()
    pg.locator(".midi-sugg summary").click()
    verifie("jour de garde : la recette du midi des autres reste accessible", "Croque du midi" in t and "Manon, Enfant1, Enfant2" in pg.locator(".midi-sugg").inner_text(), pg.locator(".midi-sugg").inner_text())
    pg = ouvrir(telephone("manon"), "2027-03-10")
    t = pg.locator(".hero").inner_text()
    verifie("soir d'invitation : « Pas de dîner à préparer », sans cuisinier", "Pas de dîner à préparer" in t and "👩‍🍳" not in t, t)

    # ---------- 9. Recette : écran allumé, étapes ----------
    pg = ouvrir(telephone("manon"), "2027-03-03")
    pg.locator(".voir-recette").click(); pg.wait_for_timeout(200)
    ouvert = pg.evaluate("window.demandes.slice()")
    haut = pg.locator(".hero details.recette").bounding_box()["y"]
    pg.locator(".etapes li").first.click()
    verifie("recette ouverte : écran gardé allumé, page descendue, étape barrée", ouvert == ["screen"] and haut < 200 and pg.locator(".etapes li.faite").count() == 1, (ouvert, haut))
    photo(pg, "recette")
    pg.locator(".voir-recette").click(); pg.wait_for_timeout(200)
    verifie("recette fermée : l'écran peut s'éteindre", pg.evaluate("window.demandes.at(-1)") == "fin", pg.evaluate("window.demandes"))
    ouvrir(pg, "2027-03-03", "Semaine")
    pg.locator(".semaine li").nth(2).click(); pg.wait_for_timeout(300)
    pg.locator(".voir-recette").click(); pg.wait_for_timeout(300)
    n = pg.evaluate("[window.demandes.filter((x) => x === 'screen').length, window.demandes.filter((x) => x === 'fin').length]")
    verifie("recette ouverte depuis Semaine : autant de demandes que de fins, l'écran peut s'éteindre", n[0] == n[1] >= 1, n)

    # ---------- 10. Appli laissée ouverte la nuit ----------
    pg = telephone("manon")
    pg.clock.install(time="2027-03-02T20:00:00")
    pg.goto(f"{BASE}/index.html#code=essai&manon"); pg.wait_for_selector("nav")
    t1 = pg.locator(".navjour .jour").inner_text().lower()
    pg.clock.set_fixed_time("2027-03-03T17:00:00")
    pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); pg.wait_for_timeout(100); pg.clock.run_for(3000); pg.wait_for_timeout(600)
    t2 = pg.locator(".navjour .jour").inner_text().lower()
    verifie("reprise le lendemain : l'appli passe au bon jour", "mardi 2" in t1 and "mercredi 3" in t2, (t1, t2))
    pg.locator(".navjour button").nth(1).click()
    verifie("« Ce soir » seulement aujourd'hui", pg.locator(".hero .etiquette").inner_text().lower() == "dîner", pg.locator(".hero .etiquette").inner_text())

    # ---------- 11. Liens piégés, erreur d'affichage ----------
    pg = telephone("manon")
    dialogues = []
    pg.on("dialog", lambda x: (dialogues.append(x.message), x.dismiss()))
    ouvrir(pg, "2027-03-02")
    pg.goto("about:blank"); pg.goto(f"{BASE}/index.html?jour=2027-03-02#liste=https://exemple.invalid/exec&code=autre"); pg.wait_for_selector("nav")
    verifie("lien piégé : liste étrangère ignorée, code gardé", pg.evaluate("[localStorage.liste_url, JSON.parse(localStorage.code)]") == [None, "essai"] and len(dialogues) == 2, dialogues)
    vieux = lire("donnees.json")  # comme les données construites avant le 24/12 : midi du dimanche vide, personne les jours d'école
    vieux["semaines"][0]["jours"][6]["midi"] = None
    vieux["semaines"][0]["jours"][1]["midi"] = {"qui": [], "plat": None, "note": "enfants à la cantine"}
    casse = lire("donnees.json")
    del casse["semaines"][0]["jours"][1]["sport"]
    sys.path.insert(0, os.path.join(dest, "scripts"))
    from chiffre import chiffre
    bon = open(os.path.join(dest, "data", "donnees.enc.json")).read()
    with open(os.path.join(dest, "data", "donnees.enc.json"), "w") as f:
        json.dump(chiffre(vieux, "essai"), f)
    pg = telephone("nico")
    vus = []
    for jour in (j9[6], j9[1]):
        ouvrir(pg, jour, "Plus")
        pg.locator(".midi-sugg summary").click()
        vus.append(pg.locator(".midi-sugg").inner_text())
    verifie("anciennes données : le midi prévu s'affiche avec de vraies quantités", all("Pain complet" in v and "0,0 parts" not in v for v in vus), vus)
    with open(os.path.join(dest, "data", "donnees.enc.json"), "w") as f:
        json.dump(chiffre(casse, "essai"), f)
    pg = telephone("manon")
    pg.goto(f"{BASE}/index.html?jour=2027-03-02#code=essai"); pg.wait_for_selector("button")
    verifie("donnée abîmée : message et bouton « Recharger », pas un écran d'attente", "Recharger" in pg.locator("#app").inner_text(), pg.locator("#app").inner_text())
    open(os.path.join(dest, "data", "donnees.enc.json"), "w").write(bon)
    verifie("aucune erreur JavaScript", not erreurs, erreurs)

    # ---------- 12. Hors réseau (service worker actif) ----------
    def visite(pg, attente=12000):
        t0 = time.time()
        try:
            pg.goto(f"{BASE}/?jour=2027-03-02", wait_until="commit", timeout=attente)
            pg.wait_for_selector("nav", timeout=attente)
            return round(time.time() - t0, 1)
        except Exception as x:
            return f"{type(x).__name__} : {pg.locator('body').inner_text()[:80] if pg.url.startswith('http') else pg.url}"

    pg = telephone("manon", sw="allow")
    pg.goto(f"{BASE}/?jour=2027-03-02#code=essai&manon"); pg.wait_for_selector("nav")
    pg.evaluate("navigator.serviceWorker.ready.then(() => caches.open('carte-peche-v1'))"); pg.wait_for_timeout(1200)
    cles = pg.evaluate("caches.keys().then((ks) => Promise.all(ks.map((k) => caches.open(k).then((c) => c.keys()).then((r) => r.map((x) => x.url))))).then((t) => t.flat())")
    verifie("le code n'est rangé dans aucune mémoire", cles and not any("essai" in u for u in cles), cles)
    pg.context.set_offline(True)
    Site.etat = "503"
    v = visite(pg)
    verifie("une seule ouverture, puis plus de réseau : l'appli s'ouvre", isinstance(v, float), v)
    pg.context.set_offline(False)
    v = visite(pg)
    verifie("serveur en panne (503) : la mémoire sert", isinstance(v, float), v)
    Site.etat = "muet"
    v = visite(pg)
    verifie("réseau muet : l'appli s'ouvre en moins de 8 secondes", isinstance(v, float) and v < 8, v)
    Site.etat = "ok"
    # Relecture du 25/12/2026 : une autre appli de la même adresse vide toutes les mémoires (c'était le cas de Carte-peche et de Bourse-lab)
    pg = telephone("manon", sw="allow")
    pg.goto(f"{BASE}/?jour=2027-03-02#code=essai&manon"); pg.wait_for_selector("nav")
    pg.evaluate("navigator.serviceWorker.ready"); pg.wait_for_timeout(1200)
    pg.evaluate("caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k))))")
    visite(pg); pg.wait_for_timeout(800)
    remis = pg.evaluate("caches.open('repas-v7').then((c) => c.keys()).then((r) => r.map((x) => new URL(x.url).pathname))")
    pg.context.set_offline(True); Site.etat = "503"
    v = visite(pg)
    manque = [f for f in ("/", "/js/app.js", "/js/planif.js", "/js/crypto.js", "/js/liste.js", "/css/app.css", "/data/donnees.enc.json") if f not in remis]
    verifie("mémoires vidées par une autre appli : une ouverture avec réseau suffit à tout remettre", isinstance(v, float) and not manque, (v, manque))
    pg.context.set_offline(False); Site.etat = "ok"
    # Mémoire du téléphone pleine : le menu frais s'affiche, pas l'ancien
    sw_vrai = open(os.path.join(dest, "sw.js"), encoding="utf-8").read()
    open(os.path.join(dest, "sw.js"), "w", encoding="utf-8").write('Cache.prototype.put = () => Promise.reject(new DOMException("plein", "QuotaExceededError"));\n' + sw_vrai)
    pg = telephone("manon", sw="allow")
    pg.goto(f"{BASE}/?jour=2027-03-02#code=essai&manon"); pg.wait_for_selector("nav")
    pg.evaluate("navigator.serviceWorker.ready"); pg.wait_for_timeout(1200)
    frais = json.loads(json.dumps(lire("donnees.json"))); frais["maj"] = "2027-03-01 23:59"
    with open(os.path.join(dest, "data", "donnees.enc.json"), "w") as f:
        json.dump(chiffre(frais, "essai"), f)
    visite(pg)
    verifie("mémoire pleine : le dernier menu publié s'affiche", "2027-03-01 23:59" in pg.locator("footer").inner_text(), pg.locator("footer").inner_text())
    open(os.path.join(dest, "data", "donnees.enc.json"), "w").write(bon)
    open(os.path.join(dest, "sw.js"), "w", encoding="utf-8").write(sw_vrai)
    # Stockage plein : l'appli s'ouvre, et une action pas enregistrée est dite
    pg = telephone("nico")
    ouvrir(pg, j9[1], "Jour")
    dits = []
    pg.on("dialog", lambda d: (dits.append(d.message), d.accept()))
    pg.context.add_init_script("Storage.prototype.setItem = () => { throw new DOMException('plein', 'QuotaExceededError'); }")
    visite(pg)
    verifie("stockage plein : le menu s'affiche", pg.locator("nav").count() == 1 and "n'arrive pas" not in pg.locator("#app").inner_text(), pg.locator("#app").inner_text()[:200])
    pg.locator(".actions .bouton").first.click(); pg.wait_for_timeout(300)
    verifie("stockage plein : l'appli dit que ce n'est pas enregistré", any("Pas enregistré" in d for d in dits), dits)
    pg = telephone("manon", sw="allow")  # téléphone neuf : l'essai « muet » laisse une recherche de mise à jour en suspens
    pg.goto(f"{BASE}/?jour=2027-03-02#code=essai&manon"); pg.wait_for_selector("nav")
    pg.evaluate("navigator.serviceWorker.ready.then(() => caches.open('carte-peche-v1'))"); pg.wait_for_timeout(1200)
    s = open(os.path.join(dest, "sw.js"), encoding="utf-8").read()
    open(os.path.join(dest, "sw.js"), "w", encoding="utf-8").write(s.replace('"repas-v7"', '"repas-v8"'))
    visite(pg)
    for _ in range(60):  # l'installation de la nouvelle version prend un temps variable
        if pg.evaluate("caches.open('repas-v8').then((c) => c.keys()).then((k) => k.length)") >= 11:
            break
        pg.wait_for_timeout(250)
    pg.wait_for_timeout(500)
    ks = pg.evaluate("caches.keys()")
    pg.context.set_offline(True)
    Site.etat = "503"
    v = visite(pg)
    verifie("mise à jour de l'appli puis plus de réseau : le menu est toujours là", "repas-v8" in ks and isinstance(v, float), (ks, v))
    verifie("mise à jour : la mémoire des autres applis n'est pas effacée", "carte-peche-v1" in ks, ks)
    nav.close()

# ---------- 13. Contrastes ----------
css = open(os.path.join(RACINE, "css", "app.css"), encoding="utf-8").read()
clair, sombre = [dict(re.findall(r"--([\w-]+): (#[0-9a-f]{6})", b)) for b in (css.split("@media")[0], css.split("@media")[1].split("* {")[0])]


def lum(h):
    v = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    r, g, b = [x / 12.92 if x <= .03928 else ((x + .055) / 1.055) ** 2.4 for x in v]
    return .2126 * r + .7152 * g + .0722 * b


def contraste(a, b):
    a, b = sorted((lum(a), lum(b)), reverse=True)
    return (a + .05) / (b + .05)


PAIRES = [("doux", "carte"), ("doux", "fond"), ("doux", "fond2"), ("bleu-t", "carte"), ("bleu-t", "bleu-clair"), ("orange-t", "orange-clair"), ("violet-t", "violet-clair"),
          ("vert-t", "vert-clair"), ("corail-t", "corail-clair"), ("sur", "plein"), ("sur", "plein2"), ("sur", "violet-t"), ("sur", "orange-t")]
for nom, c in (("clair", clair), ("sombre", {**clair, **sombre})):
    faibles = [(a, b, round(contraste(c[a], c[b]), 2)) for a, b in PAIRES if contraste(c[a], c[b]) < 4.5]
    verifie(f"contrastes en mode {nom} : tous ≥ 4,5", not faibles, faibles)

srv.shutdown()
shutil.rmtree(tmp, ignore_errors=True)
print(f"{sum(res)}/{len(res)} OK")
sys.exit(len(res) - sum(res))
