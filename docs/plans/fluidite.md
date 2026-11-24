# Chantier « fluidité » (24/11/2026)

Brief : `PROMPT-FLUIDITE.md` (verdict de Ben : flash au dépliage, Entraînement saccadé entre catégories, latence
landing → app et entre écrans ; barre « Apple »).

## Objectif
Que chaque clic réponde en moins de 100 ms, que chaque changement d'écran / d'onglet / de catégorie se fasse sans saut,
sans écran blanc ni clignotement, avec une transition courte et cohérente, et que la latence réseau évitable disparaisse
(préchargement, cache client, requêtes parallèles). Sans changer le produit ni les données.

## Étapes
1. Audit en parallèle (sous-agents Sonnet, lecture du code) : (a) latence et données par écran, (b) motion et
   transitions, (c) flash au dépliage, (d) Entraînement › espaces et catégories. (e) landing → app et mesures
   navigateur : moi, en build de prod (`next start`), 1 à 2 navigateurs headless au plus.
2. Mesures « avant » : prod réelle sans compte (landing → `/login`) ; build de prod local sur le banc
   `scripts/opening` (base locale, compte de test) pour les clics (INP, CLS, durée de navigation, requêtes).
3. Rapport `docs/fluidite/RAPPORT.md` (problèmes classés, cause prouvée, correction, avant / après).
4. Corrections sûres : système de motion commun, suppression du flash, cache client du routeur, préchargement,
   filtres d'Entraînement sur place, stabilité de mise en page.
5. Re-mesure, même protocole ; tsc / eslint / tests / build verts ; `mp-code-review` sur le diff.
6. PR prête (pas brouillon), `next start` local laissé en marche pour Ben.

## Critère de fin (vérifiable)
- tsc, eslint, `npm test`, `next build` verts ; parcours du banc sans régression.
- Tableau avant / après dans le rapport et la PR, chiffres mesurés par le même script.
- PR ouverte (pas fusionnée, rien déployé), `next start` local joignable.

## État (24/11, soir)
- [x] Plan
- [x] Audit (4 sous-agents + mesures navigateur ; causes dans `docs/fluidite/RAPPORT.md`)
- [x] Mesures avant (`origin/main` sur le même banc, port 3122 : `docs/fluidite/mesures/avant2-*`)
- [x] Corrections (commit eb58f89f + retours de revue)
- [x] Revue `mp-code-review` (standards + spec) : retours appliqués (route hors `/api`, WCAG 2.5.2, fondu unique,
  lectures du shell, TTL de l'Inbox, `?espace=`…), test de la route `/lecture`
- [x] Mesures après (`docs/fluidite/mesures/apres-*`) ; 0/24 navigation bloquée
- [x] Rapport
- [x] PR #192 prête (pas fusionnée, rien déployé). Aucune vérification GitHub déclenchée (CI · App / REST désactivées,
  MCP et Sentinelle hors chemins) : CI · App rejouée en local, base SQL jetable comprise (1450/1450).
- `next start` du banc laissé sur http://localhost:3121 (`scripts/perf/fluidite-bench.sh serve` ; `down` pour l'arrêter).
- Reste (décisions de Ben, voir le rapport) : `staleTimes`, préchargement au survol, plan de la base, hauteur animée
  des plis, barre en surimpression, `preconnect` de la landing (autre dépôt).
