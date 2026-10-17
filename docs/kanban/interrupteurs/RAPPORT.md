# Interrupteurs animés — rapport (17/10/2026)

Demande de Ben (17/10, vidéo @kabarza du 09/10) : « L'interrupteur glisse au lieu de sauter, s'étire en s'élargissant (pas en
se déformant), rebondit un peu et réagit à l'appui. » Greffé sur le chantier kanban (PR #44). Démo de référence de Cowork :
`demo-cowork.html` (Web Animations API, bouton `role=switch`). Labo du composant final : `labo.html` (construit par `labo.mts`
à partir du VRAI composant et de la VRAIE feuille — rien n'est recopié), captures et faits mesurés : `captures.mts`.

## Ce qui a changé

| Quoi | Où |
|---|---|
| Composant partagé `Switch` : `<input type="checkbox" role="switch">` dans un `<label>` (clavier, formulaires, `:checked` / `:active` natifs), libellé visible, `hint` facultatif, Entrée bascule (Espace est natif) | `app/src/components/ui/switch.tsx` |
| Dessin et mouvement : bloc « Switch » (début `/* ============ Switch` → `/* ---- fin du bloc Switch */`) ; les anciennes règles `.r-check` sont retirées | `app/src/app/globals.css` |
| Tokens : `--ease-spring` (ressort échantillonné), `--t-switch` 320 ms, `--t-switch-lag` 35 ms, `--t-press` 80 ms ; copie landing synchronisée | `app/src/styles/tokens.css`, `mockups/landing/v3/assets/kairo-tokens.css` |
| Générateur de ressort (`linear()` CSS, modèle « durée perçue + rebond ») | `scripts/design/spring.mjs` |
| Test : le token EST le ressort du script ; pas de `left` / `margin` / `width` / `scaleX` en transition ; étirement et appui seulement sous `no-preference` ; plus aucune `r-check` | `app/src/lib/__tests__/switch.test.mts` |
| Règles | `DESIGN.md` § Motion, `docs/DESIGN-SYSTEM.md` (tokens), `CLAUDE.md` § UI |

### Les quatre interrupteurs (même composant, même geste partout)

| Écran | Interrupteur | Avant |
|---|---|---|
| Réglages | « Recevoir l'e-mail du jour » | case `r-check` contrôlée |
| Bienvenue | « Recevoir l'e-mail du jour » (champ de formulaire non contrôlé, `name="alertEmail"`) | case `r-check` |
| Capture | « C'était un échange avec la personne » + ligne d'effet | case `r-check cap-inter` |
| Fiche contact | « Année de naissance connue » | case `r-check` |

Restent des cases à cocher, et c'est voulu : choisir dans une liste (membres d'un groupe `r-pick`, faits et changements de la
Capture `cap-item`, options d'un champ à choix multiples de l'extension), attester (« Je coche moi-même » du dossier, consentement
du paiement) et les menus de filtres de l'Inbox (`menuitemcheckbox`). Le Pipeline n'a que des disclosures (`aria-expanded`).

### Comment ça marche

Les deux BORDS de la pastille sont deux longueurs animées (`@property --tl`, `--tr`, posées sur le rail et héritées) :
position = `translateX(--tl)`, largeur = `16px + --tr − --tl`. Vers « allumé », le bord droit part d'abord et le gauche suit
35 ms plus tard : la pastille s'étire du côté où elle va, ancrée côté départ, puis se rassemble à l'arrivée — bouts ronds
gardés (une largeur, jamais `scaleX`). Vers « éteint », c'est l'inverse. Les deux bords suivent `--ease-spring` : un ressort
de période 220 ms et de rebond 0,38 (dépassement 8,4 %, soit ≈ 1,2 px sur 14 px de course), échantillonné jusqu'à 0,5 % du
repos par `scripts/design/spring.mjs` (`node scripts/design/spring.mjs 220 0.38 32`), d'où `--t-switch` 320 ms dont tout ce
qui dépasse 245 ms est sous 0,3 px. À l'appui (`:active`, aussi quand on appuie sur le texte), le bord avant avance de 5 px
en 80 ms ; relâcher hors de l'étiquette ne bascule rien et la pastille revient. Transitions CSS, donc interruptibles : un
second clic au milieu du trajet repart de la position courante. Mouvement réduit : les règles d'étirement, de retard et
d'appui n'existent que sous `prefers-reduced-motion: no-preference` ; sinon bascule nette (et la règle globale coupe le
fondu du rail).

Différences avec la démo de Cowork, assumées : CSS pur plutôt que Web Animations API (interruptible et sans script) ; un vrai
`<input>` plutôt qu'un `<button>` (formulaire de Bienvenue, Espace natif) ; rail 34 × 20 px, pastille 16 (densité Linear
de l'app ; la démo fait 42 × 24) ; dépassement 1,2 px (démo : 1,5 px) ; l'annulation suit `:active` de Chrome (le pointeur
sorti, la pastille reste élargie tant que le bouton est enfoncé, elle revient au relâché).

## Mesures (Chrome, `captures.mts`, 21 faits, tous vérifiés)

| Fait | Mesure |
|---|---|
| Repos éteint | pastille 16 px, à 2 px du bord |
| Appui sur le texte de l'étiquette | 21 px, bord gauche immobile, rien de basculé |
| Pointeur sorti puis relâché | rien ne bascule, pastille revenue à 16 px |
| Trajet éteint → allumé (déclenché sans appui) | largeur max 22,5 px à 60 ms (24,4 px quand l'appui précède), bord avant à 1,2 px au-delà de l'arrivée au plus, repos à 245 ms, fin 16 px à 16 px du bord |
| Retour allumé → éteint | symétrique : 22,5 px à 60 ms, 1,2 px avant l'arrivée au plus |
| Clavier | Tab atteint l'interrupteur, anneau sur le rail, Espace et Entrée basculent |
| Mouvement réduit (`reducedMotion: reduce`) | l'appui n'étire pas, bascule nette (déjà à 16 px du bord après le clic) |
| 390 px, tactile | libellé long sur trois lignes, rail 34 px, chaque interrupteur ≥ 44 px de haut |

Captures : `captures/reglages.png`, `capture.png`, `etats.png` (repos, allumé, désactivés, libellé long), `390.png`, `appui.png`,
`focus.png`, `trajet.png` et `retour.png` (une image toutes les 20 ms, 0 → 380 ms), `trajet-ralenti.gif` (≈ ×3). Rejouer :

```sh
cd app && npx tsx ../docs/kanban/interrupteurs/labo.mts
PLAYWRIGHT=<…/extension/node_modules/playwright-core> npx tsx ../docs/kanban/interrupteurs/captures.mts
```

## Revue du mouvement (skill `review-animations`)

| Avant | Après | Pourquoi |
|---|---|---|
| `accent-color: var(--accent)` sur quatre cases natives : aucun mouvement, l'état saute | pastille en `translateX` + largeur dérivée, ressort échantillonné, retour à l'appui | l'état se lit au trajet, l'appui est entendu (feedback), et c'est la demande de Ben |
| rail éteint bordé `line-strong` (1,6:1), rail allumé `accent-solid` seul (2,97:1) | liseré `ink-4` (4,6:1) ; liseré `accent` sur le rail allumé (5,6:1) | WCAG 1.4.11 : le bord d'un composant à 3:1 |
| — | largeur animée (dérivée de deux longueurs) : hors transform/opacity | exception assumée : la consigne veut l'étirement par la largeur (bouts ronds), un seul élément de 16 px ; pas de `will-change` |
| — | `--t-switch` 320 ms (> 300) | durée perçue 220 ms, repos visible mesuré à 245 ms ; le reste est la queue sous le pixel d'un ressort échantillonné honnêtement (0,5 %) plutôt que coupé |
| — | variables CSS sur le rail (parent) qui pilotent la pastille (enfant) | un seul enfant : pas de tempête de recalcul ; c'est ce qui permet deux bords à deux temps sans script |

Verdict : **approuvé**. Courbe forte (ressort, pas une built-in), 80 ms à l'appui et réponse immédiate, transitions
retargetables, hover sous `(hover: hover) and (pointer: fine)`, mouvement réduit respecté, aucun mouvement au clavier qui ne
soit l'indication d'état elle-même. À revoir à tête reposée en ralenti ×4 dans le labo (bouton « Ralenti ×4 »).

## Audit d'accessibilité (skill `accessibility-review`, WCAG 2.1 AA)

| # | Constat | Critère | Gravité | Suite |
|---|---|---|---|---|
| 1 | Bord du rail éteint à 1,6:1 (`line-strong` sur `bg-panel`) | 1.4.11 contraste non textuel | 🟡 majeur | corrigé : liseré `ink-4`, 4,6:1 |
| 2 | Rail allumé `accent-solid` à 2,97:1 sur `bg-panel` | 1.4.11 | 🟡 majeur | corrigé : liseré `accent`, 5,6:1 |
| 3 | Bienvenue : deux étiquettes pour un même champ (titre du champ `htmlFor` + étiquette du composant) → nom « E-mail du jour · facultatif Recevoir l'e-mail du jour » | 4.1.2 | 🟢 mineur | déjà le cas avant ; verbeux mais juste |
| 4 | Entrée bascule (convention native : Entrée ne fait rien sur une case) | 2.1.1 | 🟢 mineur | demandé par Ben ; empêche la soumission implicite du formulaire de Bienvenue depuis ce champ — à confirmer |

Contrastes calculés depuis les tokens OKLCH (`sRGB` relatif) :

| Élément | Devant | Derrière | Ratio | Requis | OK |
|---|---|---|---|---|---|
| Pastille | `ink` | rail éteint `bg-raised` | 13,2:1 | 3:1 | ✅ |
| Pastille | `ink` | rail allumé `accent-solid` | 5,3:1 | 3:1 | ✅ |
| Bord du rail éteint | `ink-4` | `bg-panel` / `bg-app` | 4,6 / 5,0:1 | 3:1 | ✅ |
| Bord du rail allumé | `accent` | `bg-panel` | 5,6:1 | 3:1 | ✅ |
| Anneau de focus | `accent` 75 % | `bg-panel` | ≥ 4:1 | 3:1 | ✅ |
| Libellé | `ink-2` | `bg-panel` | > 7:1 | 4,5:1 | ✅ |
| Ligne d'effet (`hint`) | `ink-3` | `bg-panel` | 5,5:1 | 4,5:1 | ✅ |
| Libellé désactivé | `ink-4` | `bg-panel` | 4,6:1 | (exempt) | ✅ |

Clavier : Tab (ordre du document) · Espace et Entrée basculent · Échap sans effet · flèches sans effet. Cible : étiquette
entière cliquable, ≥ 24 px de haut, 44 px au tactile. Lecteur d'écran : « Recevoir l'e-mail du jour, interrupteur, activé /
désactivé » (nom = libellé visible, rôle `switch`, état natif). Mouvement réduit : bascule nette.

## Plan `improve-animations` (reconnaissance, ≤ 25 lignes)

Existant : quatre cases natives sans mouvement (`accent-color`), une seule courbe `--ease`, une exception ressort (`--spring`,
la carte du Pipeline), règle globale `prefers-reduced-motion` qui met toute transition à 0,01 ms, hover de l'app déjà sous
`(hover: hover)`. Décisions prises : un composant, pas quatre ; `<input>` (le formulaire de Bienvenue n'est pas contrôlé) ;
transitions CSS (interruptibles) et non keyframes ; deuxième ressort assumé et documenté dans `DESIGN.md` ; durées à côté
des tokens existants (`--t-press` 80 ≈ `--t-fast`, `--t-med` pour les couleurs) ; les règles de mouvement sous
`no-preference` pour que « réduit » ne dépende pas que de la règle globale (retard de 35 ms compris).

## Ce que Ben doit tester

1. Réglages → « Recevoir l'e-mail du jour » : clic, appui long sans relâcher (la pastille s'élargit), sortir le pointeur puis
   relâcher (rien ne change), Tab puis Espace / Entrée.
2. Bienvenue (nouveau compte ou `/bienvenue`) : l'interrupteur part bien dans le formulaire (`alertEmail`).
3. Capture → « C'était un échange avec la personne » : la ligne d'effet change avec l'état.
4. Fiche contact → « Année de naissance connue ».
5. Le labo (`docs/kanban/interrupteurs/labo.html`) : « Ralenti ×4 » pour voir l'étirement et le rebond, « Mouvement réduit ».

## Décisions à confirmer / reste

- Entrée bascule (plutôt que soumettre le formulaire de Bienvenue depuis ce champ) : garder ?
- Taille 34 × 20 (densité de l'app) plutôt que 42 × 24 (démo) ; dépassement 1,2 px plutôt que 1,5.
- Migration 120 : appliquée en prod (table `pipeline_pref`, RLS, politique, droits `authenticated` vérifiés le 17/10) mais
  absente de `supabase_migrations.schema_migrations` : `supabase migration repair --status applied 120 --linked` (le
  classificateur de la session a refusé cette écriture ; une ligne, rien d'autre).
- Cortex : même composant adapté à ses tokens, PR séparée (voir la réponse de la session).
