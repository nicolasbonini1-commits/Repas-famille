"""Besoins énergétiques journaliers de Nico (même méthode que le skill agent-cuisine, section 7).

dépense = MB × facteur hors sport (off 1,4 ; garde 12 h 1,65) + coût net des séances
course  = 1 kcal/kg/km-effort (km + D+/100) ; muscu, vélo, rando = (MET − 1) × kg × h
glucides g/kg selon le type de jour, protéines 1,8 g/kg, lipides = le reste (≥ 0,8 g/kg).
Confiance moyenne : facteurs et MET sont des hypothèses, à recaler sur le poids.
"""

FACTEUR_OFF = 1.4
FACTEUR_GARDE = 1.65
PROT_G_KG = 1.8
LIP_MIN_G_KG = 0.8


def glucides_g_kg(type_jour, duree_course_min, veille_sl):
    t = type_jour.lower()
    mots = set(t.replace("+", " ").split())
    if "sl longue" in t or duree_course_min > 180:
        return 9.0, 8.0, "sortie > 3 h : 8–10 g/kg"
    if "sl" in mots or "qualité" in mots:
        return 7.0, 6.0, "SL ou qualité : 6–8 g/kg"
    if veille_sl:
        return 7.0, 6.0, "veille de SL : 6–8 g/kg"
    if mots & {"ef", "vélo", "rando"}:
        return 5.5, 5.0, "EF ≤ 1 h / vélo Z1-Z2 : 5–6 g/kg"
    return 4.0, 3.0, "repos ou garde : 3–5 g/kg"


def besoins_jour(kg, mb, j, veille_sl=False):
    """j : dict avec type, course_km, dplus, course_min, muscu_min, muscu_met, velo_min, velo_met, rando_min."""
    t = j.get("type", "repos")
    facteur = FACTEUR_GARDE if "garde" in t.lower() else FACTEUR_OFF
    km = float(j.get("course_km") or 0)
    dplus = float(j.get("dplus") or 0)
    km_effort = km + dplus / 100
    course = kg * km_effort
    muscu = (float(j.get("muscu_met", 4)) - 1) * kg * float(j.get("muscu_min") or 0) / 60
    velo = (float(j.get("velo_met", 6)) - 1) * kg * float(j.get("velo_min") or 0) / 60
    rando = (float(j.get("rando_met", 5)) - 1) * kg * float(j.get("rando_min") or 0) / 60
    sport = course + muscu + velo + rando
    kcal = mb * facteur + sport
    g_kg, g_bas, raison = glucides_g_kg(t, float(j.get("course_min") or 0), veille_sl)
    cho, prot = g_kg * kg, PROT_G_KG * kg
    lip = (kcal - 4 * cho - 4 * prot) / 9
    alerte = None
    if lip < LIP_MIN_G_KG * kg:
        g_kg = g_bas
        cho = g_kg * kg
        lip = (kcal - 4 * cho - 4 * prot) / 9
        raison += f" (bas de fourchette : {g_bas:g} g/kg)"
    if lip < LIP_MIN_G_KG * kg:
        lip = LIP_MIN_G_KG * kg
        cible = 4 * cho + 4 * prot + 9 * lip
        alerte = f"minimum glucides + protéines + lipides = {cible:.0f} kcal > dépense estimée {kcal:.0f} : cible relevée"
        kcal = cible
    detail = (f"MB {mb:.0f} × {facteur} + sport {sport:.0f} kcal"
              + (f" (course {km:g} km + {dplus:g} m D+ = {km_effort:.1f} km-effort)" if km else "")
              + f" ; glucides {raison}")
    return {"kcal": int(round(kcal, -1)), "g": round(cho), "p": round(prot), "l": round(lip),
            "detail": detail, "alerte": alerte}
