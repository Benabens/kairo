# Pipeline en entonnoir — rapport (28/10/2026, branche `suivi`)

Retour de Ben sur le Pipeline en prod : « le kanban, c'est pas du tout clair : mille cartes dans une colonne (Candidaté 55,
Wishlist 26), on scrolle à l'infini. Il faudrait le merger avec la page Entreprises. » Labo des options :
`~/Projects/_labo/kairo-suivi/lab/suivi.html` (note vault `projet/Kairo/Labo suivi — Pipeline × Entreprises (2026-10-28)`).

## Choix

| Décision du labo | Choix | Par qui, pourquoi |
|---|---|---|
| 1. La page de suivi | **C · L'entonnoir, puis la liste** | Ben |
| 2. Une colonne qui déborde | sans objet | il n'y a plus de colonnes avec C |
| 3. Le nom dans la barre | **« Pipeline » gardé, compteur = en cours** (Réponse + Entretien + Offre, « Pipeline · 5 ») ; Entreprises **reste** dans la barre | la session (Ben n'a pas tranché) : Entreprises reste une page (précision de Ben), et « Candidatures » est déjà le lien d'analyse ; le compteur dit ce qui bouge, plus le tas (111) |
| 4. Une ligne du tableau | **Une ligne par candidature** | la session : la liste de Candidaté passe de ~7 500 px (lignes d'Entreprises sur 2-3 lignes) à ~3 600 px |

Précision de Ben : la page **Entreprises reste telle quelle** (vue d'ensemble de toute une vie de candidatures : tableau,
⌘F, CSV, refus datés, repostuler). L'entonnoir remplace le kanban du Pipeline. Les deux pages se lient : une tuile → la
liste de son étape ; une entreprise → « Historique dans Entreprises » (`/entreprises?entreprise=…`, filtre exact).

## Ce qui a changé

- **`/pipeline`** (`components/pipeline/funnel.tsx`) : en-tête (En process, Stages / Jobs / Programmes), « À envoyer » +
  copilote inchangé, **six tuiles d'étape** (Wishlist, Candidaté, Réponse, Entretien, Offre, Refusés et sans nouvelles) : compte,
  limite d'en-cours « n/limite » en ambre quand elle est atteinte (réglable par « ⋯ », elle ne bloque rien), ce que l'étape
  demande (« 46 relances en retard » en rouge, « 1 action pour aujourd'hui » en ambre). Les tuiles sont des onglets
  (flèches, Début, Fin ; `?col=<étape>` dans l'adresse, l'étape par défaut est Candidaté) et des cibles de dépose.
- **La liste de l'étape** = le tableau d'Entreprises réduit à l'espace et à l'étape, groupé par entreprise (interrupteur),
  une ligne de texte par candidature. Colonne **Étape** : la pastille (menu des cinq étapes puis Refusé / Sans nouvelles)
  et la prochaine action à côté (même règle et mêmes couleurs que la carte du kanban ; un lien quand elle reprend un dossier
  ou un essai), « Retirée » et la marque « trouvée dans tes e-mails » quand il y a lieu. On change l'étape par la pastille,
  par `[` `]` sur une ligne, ou en glissant la ligne sur une tuile (souris ; au doigt, la pastille). Une candidature passée en
  Refusé / Sans nouvelles s'annule depuis le message (comme « Archiver » dans la fiche). Le filtre cherche dans **toutes les
  étapes** de l'espace ; Ajouter (étape en cours) et Exporter en CSV (ce qui est montré) restent. Rien n'est animé.
- **Un seul tableau pour deux pages** : `components/companies/book-table.tsx` (extrait de `companies-page.tsx`). Entreprises
  le rend comme avant ; le Pipeline lui passe sa colonne Étape, le lien d'historique et ses lignes glissables.
- **Règles pures** : `lib/pipeline-funnel.ts` (étapes, `?col=`, comptes, ligne d'une tuile, liste d'une étape, compteur de la
  barre), 11 tests. `lib/pipeline-board.ts` ne garde que les réglages (limites d'en-cours) ; la forme en base (migration 120 :
  colonnes repliées, couloirs) est encore lue et réécrite telle quelle. Aucune migration.
- **Retiré** : le kanban (`components/pipeline/board.tsx`, couloirs, colonnes repliées, emplacement de dépose) et son CSS
  (cartes, rails, couloirs, glisser-déposer), y compris ses règles dispersées (`globals.css`, `aiapply.css`). La règle « la
  barre colorée 3 px des cartes kanban RESTE » de CLAUDE.md n'a plus d'objet (plus de cartes) : retirée.
- Textes : DESIGN.md (Pipeline en entonnoir, responsive, motion, glossaire « candidature = une ligne du Pipeline »), CLAUDE.md
  (règle « Pipeline (entonnoir) » + chantier), Entreprises : « Quand une candidature du Pipeline passe en Candidaté ».

## Vérifications

- **Entreprises inchangée** : DOM de `/entreprises` comparé avant / après l'extraction du tableau, six états (groupé, avec la
  Wishlist, à plat, à plat trié par date, `?entreprise=Amazon`, `?q=refus`) : **identique** octet pour octet.
- **Rendu** (données de démo au volume de la capture de Ben, `_labo/kairo-suivi/mock-labo.mjs`, jamais commitées) : 1440, 1024,
  390, thème sombre et clair, aucun défilement horizontal, 0 erreur console au chargement. Captures : `docs/suivi/captures/`
  (`avant-*`, `apres-*`, `entreprises-1440-inchangee`).
- **Interactions** (Chrome sans tête, dans l'app) : pastille → la ligne change d'étape, les tuiles recomptent, message lu, le
  focus va à la ligne suivante ; `]` sur une ligne → étape suivante (limite 5/5 atteinte, dite) ; ligne glissée sur Entretien →
  la tuile s'allume puis compte 3/4 ; flèches sur les tuiles → l'étape et l'adresse suivent ; filtre « pinterest » → ses 10
  lignes de trois étapes, aucune tuile sélectionnée ; limite 2 sur Candidaté → « 52/2 » en ambre ; `?col=closed` → pas
  d'« Ajouter » ; `?col=offer` → étape vide expliquée ; Ajouter → le formulaire de l'étape.
- **CI locale** (comme GitHub) : `ci-app` — 1 237 tests réussis, 0 échec, 6 sautés (ceux qui demandent un vrai PostgREST,
  sautés aussi sur GitHub), base SQL jetable avec toutes les migrations ; `tsc` 0 erreur ; `eslint` 0 erreur (1 avertissement
  déjà sur main, `public/practice/python-worker.js`) ; `next build` vert (`/pipeline` 15,9 kB). `ci-rest` (déclenchée par
  `app/src/lib/**`) rejouée devant un vrai PostgREST : app 11 suites, 0 échec ; scraper 53 réussis.
- En dev seulement : des avertissements d'hydratation (`useId`) apparaissent quand on enchaîne plusieurs pages dans le même
  onglet ; vus aussi sur main avant ce chantier, jamais au premier chargement. Non traités ici.

## À tester par Ben (après déploiement)

1. Pipeline : choisir une étape, changer l'étape d'une ligne par sa pastille, glisser une ligne sur une tuile, `[` `]`.
2. Une entreprise → « Historique dans Entreprises ».
3. Au téléphone : les tuiles sur deux colonnes, une candidature = un bloc, la pastille au doigt.
4. Les décisions 2 à 4 se changent à la demande (compteur de la barre, densité de la liste).

## Suites possibles (non faites)

- La règle de relance met presque toutes les envoyées en rouge (« Relancer le … » dépassé) : 46 sur 55 dans la démo, donc
  plus rien ne ressort. À revoir à part (délai de relance, ou une seule ligne « N relances à faire »).
