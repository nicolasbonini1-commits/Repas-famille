# Repas-famille — reprise rapide

Appli téléphone (Chrome, GitHub Pages) des repas de la famille : menus du jour et de la semaine autour de l'entraînement de Nico, gamelles, liste de courses. Nico administre, Manon consulte. Démarrée le 9/12/2026.

## Comment ça marche
- **Rien de personnel en clair dans le dépôt** (public). Les données sont chiffrées (AES-GCM, clé dérivée du code de la famille) :
  - `data/donnees.enc.json` : ce que l'appli affiche ;
  - `data/prive.enc.json` : sauvegarde de `prive/` (règles, plats, agendas, menus) pour reprendre depuis n'importe où.
- Code : `~/.config/repas-famille/code` sur le PC de Nico (ou variable `REPAS_CODE`). Jamais dans le dépôt.
- Ouvrir l'appli la première fois : `https://nicolasbonini1-commits.github.io/Repas-famille/#code=<code>` (ajouter `&nico` sur le téléphone de Nico pour les boutons d'admin). Le code reste dans le téléphone, l'adresse est nettoyée.

## Mettre à jour (Claude)
1. `python3 scripts/construire.py restaurer` si `prive/` est vide (nouvelle machine, session cloud).
2. Lire les agendas (lecture seule, **jamais d'écriture**) et Strava → écrire `prive/agenda-AAAA-Sxx.json` (format en tête de `scripts/journee.py`).
3. Écrire ou ajuster `prive/menu-AAAA-Sxx.json` (plats de `prive/plats.json`), statut `proposition` puis `validé` après accord de Nico.
4. `python3 scripts/construire.py` puis commit + push.
5. Lire les tickets ouverts `[retour]` (portions) et `[changer]` (plat) : les traiter, puis les fermer.

## Règles de la famille
Dans `prive/famille.json` (chiffré dans `data/prive.enc.json`) et dans la mémoire de Claude (« projet-appli-nutrition ») : rien de personnel ici, le dépôt est public.

## Ticket → action automatique
- `[courses] <semaine> <date>` ouvert par Nico → `.github/workflows/etat.yml` écrit `etat.json` (visible par Manon), ferme le ticket.

## Modifier l'appli
Branche d'essai, test dans Chrome en format téléphone, changer `CACHE` dans `sw.js`, accord de Nico avant `main`.

## À faire
- Plan sport de la semaine : rituel du dimanche pour l'instant ; à réévaluer (vendredi ou samedi), car le menu et les courses ont besoin du plan avant.
- Tableau Poids du carnet (absent) : besoins calculés avec le dernier poids connu.
- Prix réels : brancher les tickets Lidl.
- Mise à jour quotidienne sans PC (tâche cloud) : à tester.
- V2 : votes des enfants avec images, essai de batch cooking.
