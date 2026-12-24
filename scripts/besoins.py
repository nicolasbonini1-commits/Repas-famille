"""Besoins énergétiques journaliers de Nico (même méthode que le skill agent-cuisine, section 7).

dépense = MB × facteur hors sport (off 1,4 ; garde 12 h 1,65) + coût NET des séances
  coût brut : course = 1 kcal/kg/km-effort (km + D+/100, Léger & Mercier 1984 ; ITRA) ;
              muscu, vélo, rando = MET × kg × h (Compendium 2024)
  coût net  = brut − 1,4 × MB/24 par heure de séance, car « MB × 1,4 » compte déjà ces heures
              (sans cette soustraction, ≈ +100 kcal par heure de séance comptés deux fois).
  Durée de course inconnue : 8 km-effort/h (estimation).
La veille d'une sortie longue ne change rien (règle de Nico, 10/12/2026 ; ACSM 2016 : charge
glucidique seulement avant une épreuve > 90 min).
Macros : glucides g/kg selon le type de jour, protéines 1,8 g/kg, lipides = le reste, bornés à
20–35 % des kcal et ≥ 0,8 g/kg (ACSM 2016) ; au-dessus de 35 %, le surplus passe aux glucides.
Confiance moyenne : facteurs et MET sont des hypothèses, à recaler sur le poids (moyenne 2 semaines).
"""
import unicodedata

FACTEUR_OFF = 1.4
FACTEUR_GARDE = 1.65
PROT_G_KG = 1.8
LIP_MIN_G_KG = 0.8
LIP_MIN_PCT = 0.20
LIP_MAX_PCT = 0.35
KM_EFFORT_H = 8.0

# Mots acceptés pour un type de jour (agenda, plan, carnet) → forme normale.
SYNONYMES = {"qualite": "qualité", "velo": "vélo", "fractionne": "qualité", "fractionné": "qualité",
             "seuil": "qualité", "vma": "qualité", "fartlek": "qualité", "musculation": "muscu",
             "randonnee": "rando", "randonnée": "rando", "endurance": "ef", "footing": "ef", "jog": "ef", "jogging": "ef",
             "repos": "repos", "off": "repos"}
CONNUS = {"sl", "qualité", "ef", "vélo", "rando", "muscu", "repos", "garde"}


def normalise_type(t):
    """« SL-longue », « Qualite », « Velo + Muscu » → « sl longue », « qualité », « vélo + muscu »."""
    t = unicodedata.normalize("NFC", str(t or "")).lower().replace("-", " ").replace("_", " ")
    mots = [SYNONYMES.get(m, m) for m in t.replace("+", " + ").split()]
    return " ".join(mots) or "repos"


def premier_mot(t):
    """Premier mot normalisé, « » si vide (évite l'IndexError sur un titre vide)."""
    mots = normalise_type(t).split()
    return mots[0] if mots else ""


def type_inconnu(t):
    """Vrai si aucun mot du type de séance n'est compris : il serait compté comme un jour de repos, sans le dire."""
    return not set(normalise_type(t).replace("+", " ").split()) & CONNUS


def glucides_g_kg(type_jour, duree_course_min):
    t = normalise_type(type_jour)
    mots = set(t.replace("+", " ").split())
    if "sl longue" in t or duree_course_min > 180:
        return 9.0, 8.0, "sortie > 3 h : 8–10 g/kg"
    if "sl" in mots or "qualité" in mots:
        return 7.0, 6.0, "SL ou qualité : 6–8 g/kg"
    if mots & {"ef", "vélo", "rando", "muscu"}:
        return 5.5, 5.0, "EF ≤ 1 h, vélo Z1-Z2, rando ou muscu : 5–6 g/kg"
    return 4.0, 3.0, "repos ou garde : 3–5 g/kg"


def besoins_jour(kg, mb, j):
    """j : dict avec type, course_km, dplus, course_min, muscu_min, muscu_met, velo_min, velo_met, rando_min."""
    t = normalise_type(j.get("type", "repos"))
    facteur = FACTEUR_GARDE if "garde" in t else FACTEUR_OFF
    deja_compte_h = FACTEUR_OFF * mb / 24  # kcal par heure déjà dans « MB × 1,4 »
    km = float(j.get("course_km") or 0)
    dplus = float(j.get("dplus") or 0)
    km_effort = km + dplus / 100
    course_h = float(j.get("course_min") or 0) / 60 or (km_effort / KM_EFFORT_H if km_effort else 0)
    course = max(0.0, kg * km_effort - deja_compte_h * course_h)

    def met(cle, defaut):
        h = float(j.get(f"{cle}_min") or 0) / 60
        return max(0.0, (float(j.get(f"{cle}_met") or defaut) * kg - deja_compte_h) * h)

    muscu, velo, rando = met("muscu", 4), met("velo", 6), met("rando", 5)
    sport = course + muscu + velo + rando
    kcal = mb * facteur + sport
    g_kg, g_bas, raison = glucides_g_kg(t, course_h * 60)  # durée estimée si elle manque
    prot = PROT_G_KG * kg
    cho = g_kg * kg
    lip = (kcal - 4 * cho - 4 * prot) / 9
    alerte = None
    if lip * 9 > LIP_MAX_PCT * kcal:  # trop de lipides : le surplus va aux glucides
        lip = LIP_MAX_PCT * kcal / 9
        cho = (kcal - 4 * prot - 9 * lip) / 4
        raison += f" ; lipides plafonnés à 35 % → glucides {cho / kg:.1f} g/kg"
    lip_min = max(LIP_MIN_G_KG * kg, LIP_MIN_PCT * kcal / 9)
    if lip < lip_min:
        cho = g_bas * kg
        lip = (kcal - 4 * cho - 4 * prot) / 9
        raison += f" (bas de fourchette : {g_bas:g} g/kg)"
    if lip < lip_min:
        lip = max(LIP_MIN_G_KG * kg, LIP_MIN_PCT * kcal / 9)
        cible = 4 * cho + 4 * prot + 9 * lip
        alerte = f"minimum glucides + protéines + lipides = {cible:.0f} kcal > dépense estimée {kcal:.0f} : cible relevée"
        kcal = cible
    detail = (f"MB {mb:.0f} × {facteur} + sport net {sport:.0f} kcal"
              + (f" (course {km:g} km + {dplus:g} m D+ = {km_effort:.1f} km-effort en {course_h * 60:.0f} min)" if km else "")
              + f" ; glucides {raison}")
    return {"kcal": int(round(kcal, -1)), "g": round(cho), "p": round(prot), "l": round(lip),
            "detail": detail, "alerte": alerte}
