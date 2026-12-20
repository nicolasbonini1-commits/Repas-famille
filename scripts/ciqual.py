#!/usr/bin/env python3
"""Énergie et macros d'une part d'adulte de chaque plat, depuis la table Ciqual 2025 (ANSES).

  python3 scripts/ciqual.py prive/plats.json      # tableau des plats (part d'adulte, avant coefficient global)

Source : ciqual.anses.fr, Table_Ciqual_2025_FR_2025_11_03 (valeurs pour 100 g d'aliment cru, lues le
10/12/2026). Quantités de plats.json = crues, par part d'adulte. Les ingrédients « placard » avec une
quantité (huile, beurre) sont comptés ici mais restent hors de la liste de courses. Poids unitaires
(œuf, tranche, salade, citron) : champ "g_u" de l'ingrédient dans plats.json.
Rien de personnel ici : données publiques Ciqual + noms d'ingrédients.
"""
import json
import sys

# code Ciqual -> (kcal, protéines, glucides, lipides) pour 100 g
C = {
    9810: (364, 12, 72.7, 1.6),        # pâtes sèches crues
    9870: (353, 11.8, 67.6, 2.2),      # pâtes complètes crues
    28501: (269, 16.6, 1.01, 22.1),    # lardons
    19431: (162, 2.65, 4.55, 14.4),    # crème fraîche légère
    12118: (368, 27.6, 0.58, 28.2),    # emmental râpé
    26039: (143, 26.8, 0, 3.94),       # thon au naturel
    20137: (21.8, 0.79, 3.15, 0.25),   # tomates concassées
    13184: (165, 1.29, 0.65, 16.6),    # olives
    20070: (33.1, 1.79, 4.76, 0.21),   # haricots verts surgelés
    6250: (130, 21.9, 0.3, 4.59),      # bœuf haché 5 %
    20524: (108, 8.31, 13, 0.97),      # haricots rouges en boîte
    20087: (33.6, 1.06, 5.98, 0.5),    # poivron
    20034: (39, 1.1, 6.25, 0.62),      # oignon
    9119: (351, 7.08, 78.4, 0.63),     # riz basmati cru
    26036: (193, 20.5, 0, 12.4),       # saumon
    9690: (347, 11.7, 65.8, 1.42),     # boulgour
    20039: (30.4, 1.5, 4.55, 0.3),     # poireau
    36017: (110, 23.4, 0, 1.5),        # filet de poulet
    36019: (116, 19.7, 0, 4.12),       # haut de cuisse de poulet
    20532: (122, 6.74, 15, 2.68),      # pois chiches en boîte
    20083: (28, 3.32, 1, 0.54),        # épinards surgelés
    18041: (199, 1.94, 4.29, 19.2),    # lait de coco
    20535: (328, 27.7, 44.9, 0.8),     # lentilles corail sèches
    20009: (30.2, 0.78, 5.16, 0.5),    # carotte
    20138: (30.5, 1, 5.4, 0.1),        # courge butternut
    4008: (80, 2.02, 16.2, 0.09),      # pomme de terre
    22000: (140, 12.8, 0.06, 9.83),    # œuf entier cru
    12110: (413, 27.8, 0, 33.8),       # comté
    7110: (234, 8.66, 41.2, 1.7),      # pain complet
    9540: (348, 11.5, 68.4, 2.19),     # farine de sarrasin
    28900: (113, 21, 0.76, 2.83),      # jambon blanc
    25604: (13.5, 1.01, 1.5, 0.1),     # salade verte
    20585: (327, 25.1, 44.5, 1.8),     # lentilles vertes sèches
    30110: (321, 13.3, 0.64, 29.5),    # saucisse de Toulouse
    19033: (47.5, 3.46, 4.97, 1.55),   # lait demi-écrémé
    26264: (176, 4.66, 35, 1.42),      # gnocchis
    20056: (21, 2.11, 1.83, 0.36),     # champignons de Paris
    20084: (77.9, 5.86, 9.5, 0.4),     # petits pois surgelés
    26043: (77.4, 18.1, 0, 0.57),      # cabillaud
    20204: (26.4, 2.78, 1.5, 0.42),    # brocolis surgelés
    13009: (24.3, 0.25, 1.56, 0.5),    # citron
    20266: (21, 1.01, 3.23, 0.089),    # légumes pour ratatouille surgelés
    17270: (899, 0.25, 0, 99.9),       # huile d'olive vierge extra
    16400: (753, 0.63, 0.71, 83),      # beurre doux 80 % MG
}
POULET = tuple((a + b) / 2 for a, b in zip(C[36017], C[36019]))  # filets ou hauts de cuisse

# nom d'ingrédient (plats.json) -> code Ciqual
CODES = {
    "Pâtes": 9810, "Pâtes complètes": 9870, "Feuilles de lasagne": 9810, "Lardons": 28501,
    "Crème fraîche légère": 19431, "Emmental râpé": 12118, "Thon au naturel": 26039,
    "Tomates concassées": 20137, "Olives": 13184, "Haricots verts (surgelés)": 20070,
    "Bœuf haché 5 %": 6250, "Haricots rouges (boîte)": 20524, "Poivrons": 20087,
    "Oignon": 20034, "Riz basmati": 9119, "Pavés de saumon (surgelés)": 26036,
    "Boulgour": 9690, "Poireaux": 20039, "Poulet (hauts de cuisse ou filets)": "poulet",
    "Filets de poulet (surgelés)": 36017, "Pois chiches (boîte)": 20532, "Épinards hachés (surgelés)": 20083,
    "Lait de coco": 18041, "Lentilles corail": 20535, "Carottes": 20009, "Courge butternut": 20138, "Potimarron": 20138,  # potimarron : valeurs de la butternut (approximation, pas de ligne Ciqual vérifiée)
   
    "Pommes de terre": 4008, "Œufs": 22000, "Fromage (comté ou emmental)": 12110, "Pain complet": 7110,
    "Farine de sarrasin": 9540, "Jambon blanc": 28900, "Salade verte": 25604, "Lentilles vertes": 20585,
    "Saucisses de Toulouse": 30110, "Lait demi-écrémé": 19033, "Gnocchis": 26264,
    "Champignons de Paris": 20056, "Petits pois (surgelés)": 20084, "Cabillaud ou colin (surgelé)": 26043,
    "Brocolis (surgelés)": 20204, "Citron": 13009, "Légumes pour ratatouille (surgelés)": 20266,
    "Huile d'olive": 17270, "Beurre": 16400,
}
DENSITE = {"Huile d'olive": 0.92}  # g par ml ; les autres liquides ≈ 1


def valeurs(code):
    return POULET if code == "poulet" else C[code]


def grammes(ing):
    q = float(ing["qte"])
    if ing["u"] == "ml":
        return q * DENSITE.get(ing["nom"], 1.0)
    if ing["u"] == "g":
        return q
    if "g_u" not in ing:
        raise ValueError(f"« {ing['nom']} » en {ing['u']} sans poids unitaire g_u")
    return q * float(ing["g_u"])


def nutrition_aliment(code, g):
    v = valeurs(code)
    return {"kcal": round(v[0] * g / 100), "p": round(v[1] * g / 100, 1),
            "g": round(v[2] * g / 100, 1), "l": round(v[3] * g / 100, 1)}


def nutrition_plat(plat):
    """kcal et macros d'une part d'adulte (crue, avant coefficient global). Erreur si un ingrédient chiffré est inconnu."""
    t = [0.0, 0.0, 0.0, 0.0]
    for ing in plat["ingredients"]:
        if ing.get("qte") is None:  # épices, sauce soja… : non comptés
            continue
        if ing["nom"] not in CODES:
            raise KeyError(f"« {ing['nom']} » : pas de code Ciqual dans scripts/ciqual.py")
        v, g = valeurs(CODES[ing["nom"]]), grammes(ing)
        for n in range(4):
            t[n] += v[n] * g / 100
    return {"kcal": round(t[0]), "p": round(t[1]), "g": round(t[2]), "l": round(t[3]),
            "source": "Ciqual 2025, part d'adulte crue avant coefficient"}


if __name__ == "__main__":
    plats = json.load(open(sys.argv[1], encoding="utf-8"))
    print(f"{'plat':28} kcal   P    G    L   %L")
    for k, p in sorted(((k, p) for k, p in plats.items() if not k.startswith("_")), key=lambda x: nutrition_plat(x[1])["kcal"]):
        n = nutrition_plat(p)
        print(f"{k:28} {n['kcal']:4} {n['p']:4} {n['g']:4} {n['l']:4} {round(900 * n['l'] / n['kcal']):4}")
