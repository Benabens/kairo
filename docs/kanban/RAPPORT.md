# Pipeline : les 5 décisions kanban (13/10/2026, branche `kanban`)

Brief de Ben (vault, « Kanban Pipeline : les 5 décisions », réf. @designmotionhq), pour tous
les comptes. Code : `app/src/components/pipeline/board.tsx`, `app/src/lib/pipeline-board.ts`
(règles pures), `app/src/lib/pipeline-prefs.ts` (base), section « PAGE — Pipeline » de
`app/src/app/globals.css`. Captures avant / après : `docs/kanban/captures/`.

## 1. Ce qui a changé

| Décision | Ce que fait le tableau |
|---|---|
| ① La carte saisie se soulève | La carte ne bouge plus : elle reste à sa place, vidée (trait pointillé). On tient une copie au-dessus de la page, ombrée, inclinée de 3° autour du point de saisie, sur un ressort court (290 ms, rebond 0,3). À la dépose elle rejoint sa place à plat en 220 ms ; hors de toute colonne ou sur Échap, elle revient. |
| ② Emplacement à la taille exacte | L'emplacement est la carte telle qu'elle arrivera (même contenu, donc même hauteur — la ligne d'état change avec le statut), vidée. Il s'ouvre une fois, au rang où le tableau la rangera, et ne suit pas le pointeur. À la dépose, les cartes que le départ a déplacées glissent au lieu de sauter. |
| ③ Limite d'en-cours | Compteur « n/limite » dans l'en-tête, ambre dès que la limite est atteinte — dit aussi en texte (lecteur d'écran, message de dépose). Un signal, jamais un blocage. Réglable par colonne (« ⋯ »), retirable. D'office : Réponse 5, Entretien 4 ; aucune ailleurs. |
| ④ Colonnes repliables | « ⋯ → Replier la colonne » : étiquette verticale de 44 px + compteur, toujours cible de dépose ; un clic la déplie. Toujours une colonne ouverte. Plus aucun défilement horizontal : colonnes côte à côte dès 952 px de page, bandes empilées en dessous (une bande repliée = une ligne). |
| ⑤ Couloirs | Menu « Couloirs » : aucun (comme avant), par espace (Stages, Jobs, Programmes sur un seul tableau) ou par priorité (paliers de note de l'espace courant). Un couloir de deux cartes ou moins s'ouvre replié, sauf celui de l'espace courant ; replié, il dit où sont ses cartes. La carte ne change pas de couloir : l'emplacement s'ouvre dans le sien. |

Réglages gardés par compte : table `pipeline_pref` (migration 120), une ligne, un objet JSON
(`limits`, `collapsed`, `lanes`, `laneOpen`).

Corrigé en passant (déjà en ligne) : la carte saisie disparaissait hors de sa colonne (rognée
par le défilement de la colonne) ; déposer une carte « Relancé » dans sa propre colonne la
repassait en « Candidaté » ; `[` `]` ne marchaient qu'une fois (la carte perdait le focus) ; le
lecteur d'écran entendait l'identifiant de la carte et « col-interview ».

## 2. Mesures (Chrome, build de production, données de démonstration)

`docs/kanban/verifier.mjs` — 51 faits, tous verts le 13/10 :

- saisie : inclinaison 3°, échelle 1,03, ombre ; aucune carte ne bouge ;
- survol : un seul emplacement ouvert ; bouger dans la colonne ne déplace rien ;
- dépose : emplacement et carte arrivée au même rectangle (974,4 · 423,9 · 186,8 × 151), avec
  ou sans couloirs ; Échap, dépose hors du tableau et dépose dans sa colonne ne changent rien ;
- clavier : `[` deux fois de suite, `]`, le focus suit la carte ; Entrée et Échap dans les réglages ;
- colonne repliée : 44 px, reçoit la carte, son compteur le dit ;
- mouvement réduit : pas d'inclinaison, tout instantané ;
- 390 px : cinq bandes, cibles de 44 px, le doigt qui glisse ne saisit rien, l'appui long saisit ;
- aucun défilement horizontal à 1440, 1280, 1100, 768, 390 et 320 px.

Contrastes mesurés sur le rendu : compteur 5,98:1, aide des réglages 4,66:1, résumé d'un
couloir replié 5,98:1, traits du glisser-déposer 3,41:1 (carte d'origine), 3,83:1
(emplacement), 4,42:1 (colonne survolée).

Tests : `pipeline-board.test.mts` (10), SQL à deux comptes `scraper/tests/test_pipeline_pref_db.py`
(5), à travers PostgREST `tenancy-rest.test.mts` (un cas de plus, 12 verts en local). App :
`tsc`, `eslint src`, 697 tests, `next build` verts.

## 3. Migration et gestes de Cowork

1. **Appliquer la 120** (`supabase/migrations/120_pipeline_pref.sql`, additive, rejouable ;
   retour arrière `supabase/rollback/120_pipeline_pref_down.sql`).
2. Déployer l'app (`./deploy.sh` depuis un worktree propre).

L'ordre inverse ne casse rien : sans la 120, le tableau garde ses réglages par défaut et un
changement ne tient que le temps de la page (aucune erreur à l'écran).

## 4. Ce que Ben doit tester (app.kairocareer.app/pipeline)

1. Saisir une carte, la promener au-dessus de plusieurs colonnes, la déposer ; la relâcher hors
   du tableau ; Échap en cours de route.
2. « ⋯ » d'Entretien : poser une limite égale au nombre de cartes → le compteur passe en ambre ;
   « Retirer ». Recharger : le réglage est gardé (après la 120).
3. Replier Offre, y déposer une carte, la déplier.
4. « Couloirs → Par espace », puis « Par priorité » ; replier un couloir ; glisser une carte
   avec le pointeur sur un autre couloir que le sien.
5. Téléphone : bandes empilées, replier une bande, appui long sur une carte.
6. Clavier : Tab jusqu'à une carte, `]` deux fois, `[`.

## 5. À confirmer par Ben

- **Limites posées d'office** : Réponse 5 et Entretien 4 (là où c'est la personne qui fait
  avancer la carte), aucune sur Wishlist, Candidaté et Offre. Lecture de « valeurs par défaut
  raisonnables, aucune si non posée » ; une ligne à changer (`DEFAULT_WIP_LIMITS`).
- **Couloirs par priorité** : les paliers de note de l'Inbox (Excellent 90+, Très bon…). Kairo
  n'a pas d'autre « priorité » sur une candidature.
- **Bibliothèque d'animation** : aucune ajoutée — le ressort est une courbe CSS échantillonnée
  du ressort, dnd-kit porte la dépose.

## 6. Limites

- Une carte déposée sur une colonne repliée disparaît sans trajet (son compteur le marque).
- Les couloirs par espace montrent tous les espaces ; « Ajouter » y crée la candidature dans
  l'espace courant (le formulaire le dit).
- Antérieur, non traité ici : la carte est un bouton qui contient le lien du titre ; au pointeur,
  changer de colonne sans glisser passe par le clavier.
- Safari n'a pas été essayé (Chrome seulement) : `subgrid`, `@starting-style` et `linear()` y
  existent depuis les versions 16 à 17.5.
