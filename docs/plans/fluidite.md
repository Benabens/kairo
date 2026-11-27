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

## Tour 2 (24/11, décisions de Cowork)
1. Cache des écrans 30 s (`staleTimes`), purgé tout de suite par toute écriture du compte lui-même (jamais une donnée
   périmée après une action).
2. Préchargement complet au survol / à l'approche des liens de la barre et des onglets.
3. Hauteur animée des plis seulement en `grid-template-rows` (ou transform/opacity) ; sinon dans le rapport.
4. Rapport : le `preconnect` exact à poser dans kairo-landing (mesuré en l'injectant en prod).
5. Remesure (même protocole + variante « survol »), purge vérifiée par un essai d'écriture réel, PR #192 mise à jour.
Pas de React expérimental.
- [x] 1 cache + purge (`lib/screen-cache.ts` au layout racine ; 45 lectures par `/lecture`, garde de test ; sondes
  `cache` 9/9, retour sur l'onglet 5/5, 0 action au montage sur 13 surfaces)
- [x] 2 survol / approche (lien de `<nav>` visé 80 ms ou focalisé, tout lien interne pressé ; `data-in-place` exclu)
- [x] 3 plis (`Fold`, `grid-template-rows` ; pas au Pipeline ; ~1,5 ms de mise en page par clic)
- [x] 4 landing (preconnect exact + mesure en profil persistant : `docs/fluidite/mesures/preconnect-landing-*`)
- [x] 5 mesures (`docs/fluidite/mesures/tour2-*`, 27/11, build rebasé sur main 79c03139) ; purge vérifiée par un
  « J'aime » réel ; tsc / eslint / 1480 tests / build verts ; PR #192 mise à jour (rebase sur `origin/main`)
- [x] Revue des lectures ajoutées (29 : lecture seule, JSON, RLS) ; 3 appels sans repli d'erreur corrigés
  (`adapt-page`, `line-chat`, `apply-cloud`)
- `next start` du banc laissé sur http://localhost:3121
- Piège du 25/11 : une série lancée pendant un `tsc`/`eslint` a montré un faux recul de 300 ms sur la fiche ; la série
  est refaite sans rien d'autre qui tourne.
