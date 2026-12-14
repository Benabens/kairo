# Admin v3, étape 3a : la navigation par sidebar

Brief : `admin-v3-shell` (boucle). Recherche : `docs/plans/admin-v3-recherche.md`. Direction retenue au labo :
A « La jumelle » (216 px, rail 56), barre du bas au téléphone, deux filets, Santé seule dépliée.

## Objectif

Remplacer la barre du haut et les cinq onglets de `/admin` par une sidebar repliable, sans migration, sans
RPC nouvelle, sans toucher au shell de l'app. Les sept sections s'atteignent en un geste, les pastilles
disent ce qui attend, et la sidebar ne coûte jamais plus d'un appel à une page.

## Étapes

1. `lib/admin/nav.ts` en test d'abord : entrées, adresses, filets, lettres, entrée active, pastilles.
2. Socle de données : `loadOverview` sous `cache()`, `blocked` lu, `revalidatePath('/admin', 'layout')`,
   rafraîchissement au retour sur l'onglet (une fois par minute au plus).
3. Mise en page : `admin/layout.tsx`, `components/admin/admin-sidebar.tsx`, `styles/admin-shell.css`.
4. Pages rebranchées : en-tête sur une ligne, onglets retirés, déplacements du § 4 de la recherche.
5. Suites de revue de la #269 (cinq points, test d'abord).
6. Banc (ports 54391-54394 / 3155) : captures, appels par page, pliage, clavier, 404 du non-propriétaire.
7. `design-critique`, `mp-code-review`, `prelaunch`, docs, PR (non fusionnée).

## Critère de fin

`tsc`, `eslint`, `npm test`, `build` verts ; bancs lot 5 et pages verts ; banc du shell vert ; PR ouverte,
CI verte, non fusionnée.

## Décisions

- État du repli : clé `kairo.admin.sidebar`, attribut `data-admin-side` sur `<html>`, posé avant le premier
  rendu (script en ligne) ; distinct de celui de l'app (`kairo.sidebar`).
- Repli : la barre ne change pas de largeur (un cache qui glisse, son contenu en sens inverse : `transform`
  seul ; libellés en `opacity`). La colonne de contenu change de marge **en une fois** (228 → 68 px) : pas de
  FLIP, un `transform` sur la colonne ré-ancrerait la fiche de Comptes (`position: fixed`). Durée et courbe :
  `--t-med`, `--ease`. Immédiat au clavier et en mouvement réduit.
- Pastilles : une seule par entrée. IA = nombre des travaux en échec ou bloqués ; le point orange à 80 % du
  plafond seulement s'il n'y a pas de nombre ; la dépense reste dite dans le nom lu.
- Santé : suppressions et comptes suspendus sont dans Support ; la phrase de tête garde les suppressions
  arrêtées avec « (voir Support) ». Les échecs se rejouent dans IA (un par un) ou par la palette (par cause).
- La mise en page attend la vue d'ensemble (un appel, partagé avec la page par `cache()`), puis rend la barre
  avec ses pastilles : pas de pastille qui arrive après coup.
- Seuils du registre de Comptes comptés sur la colonne de contenu (largeur de la fenêtre moins la barre).
- Bancs : `check_shell.py` se lance seul (son geste écrit au journal) ; `check_pages.py` dans un second passage.

## État

- [x] 1 nav.ts · [x] 2 socle · [x] 3 mise en page · [x] 4 pages · [x] 5 suites de #269
- [x] 6 banc (`check_shell.py`, `calls.py` ; colonne « avant » mesurée sur une copie de main)
- [x] 7 critique (âge collé à son état dans Support, `background-color`), revue en deux axes (voir ci-dessous),
  prelaunch (0 bloquant, `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-12-14.md`, non versionné), docs, PR

### Suites de la revue (14/12)

Corrigé : « onglet Comptes » dans deux phrases de « Ce matin » ; `aria-keyshortcuts` retiré des sections (l'attribut
ne sait pas dire « G puis V ») ; `aria-haspopup` faux sur le compte, remplacé par `aria-controls` ; la feuille « Plus »
restait ouverte en touchant la section déjà ouverte ; le sommaire sous une entrée se lit dans le modèle (plus de
Santé en dur, hauteur déduite du nombre d'ancres) ; `Morning.blocked` retiré (rien ne le lisait) ; commentaires
orphelins.

Gardé, et dit dans la PR : rejouer un seul travail ne relit pas la barre (la ligne garde « Remis en file. ») ; la
colonne change de marge en une fois (pas la technique de l'app, qui anime la grille) ; la fiche en lien direct reste
à 5 appels comme sur main ; `adminSessionUser` double `sessionUser` de `lib/data-server.ts` (non exporté, domaine du
shell de l'app) ; le rejeu par cause reste dans la palette.
