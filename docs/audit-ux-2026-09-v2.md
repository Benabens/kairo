# Audit UX v2 — Kairo, app ⇄ landing, septembre 2026

Passe UX n°2 du 28/09/2026 (brief `docs/archive/prompts/PROMPT-UX-PASS-2.md`, demande de Ben : audit + changements, cohérence app ⇄ landing,
menu « verre dépoli »). Périmètre : l'app en dev local sur données réelles (14 écrans × 2 viewports, dont fiche, contact,
⌘K, aide, login, légal, 404) et la landing maquette `mockups/landing/v3/index.html`.
Captures et mesures : `docs/audit-ux-v2/before/` (commit `258bf66`) et `docs/audit-ux-v2/after/` (commit `622bd42` + landing
retouchée), Chrome headless (puppeteer-core, `deviceScaleFactor` 1, 390 px avec émulation tactile), `measures.json` par état.
Le labo des décisions de goût : `mockups/labo-ux-v2/index.html` (§ 6). Socle commun : `docs/DESIGN-SYSTEM.md`.

Méthode : trois audits en parallèle (a11y / états / microcopie du code TSX ; tokens et mouvement app + landing ; direction
artistique de la landing, registre brand), recoupés avec ma revue visuelle des 28 captures et les mesures automatiques
(contraste composé sur le rendu, texte < 11 px, débordement, cibles < 24 px, anneau de focus sur 30 tabulations, console).
Détecteur déterministe d'impeccable : **0 finding** sur `app/src` et sur la landing.

---

## 1. Inventaire des deux systèmes (avant)

| Axe | App (`globals.css`) | Landing v3 | Écart |
|---|---|---|---|
| Polices | Inter + JetBrains Mono (`next/font`), `cv05`/`ss01` | Inter + JetBrains Mono auto-hébergées | identique |
| Échelle typo | 18 valeurs, 215 déclarations : 11 (×54) · 11.5 · 12 (×44) · 12.5 · 13 · 13.5 · 14 · 14.5 · 17 · 21 · 22 · 26 + 4 hors échelle (8, 9.5, 10.5, 15, 16, 20) | 17 valeurs : 12 (×9) · 13 · 14 · 15 · 16 · 17 + 8 `clamp` (lead 16→18 … h1 44→72) | contradictoire (la landing n'a pas le 11 de l'app, repose sur 15/16) — **assumé** : deux racines (10 px vs 16 px) |
| Poids | 500 courant · 600 titres · 650 h1 | 400 corps · 500 titres, jamais > 500 | assumé (brand, « jamais bold ») |
| Fonds | oklch 15 → 17 → 20.2 → 23 → 26.5 %, hue 264 | #07080c · #0b0d12 · #0c0e14 (3 niveaux, plus sombres) | compatible ; **scène** (poster étalonné) → labo 8 |
| Lignes | 28 / 24 / 35 % (3 tokens) | 3 tokens + **5 hex en dur** (#232733, #343947, #3a3e4a ×3, #14171f) = 9 gris | contradictoire → **unifié** |
| Textes | ink 95 % froid · 78.5 · 64.5 · 60 | ink **#edebe6 chaud** · 5 gris | contradictoire → **unifié** |
| Accent | périwinkle oklch(66 % .155 274) | sable #d6c19a sur 7 emplois | contradictoire → labo 3 |
| Rayons | 4 / 6 / 8 / 10 / 14 + 7 valeurs hors tokens (2, 3, 5, 20 ×2) | 999 ×4 (nav CTA, badge, champ, bouton) · 6 · 4 · 14, aucun token | contradictoire → **unifié** (une seule pilule reste : le champ waitlist) |
| Ombres | 3 tokens courts | aucune | compatible |
| Mouvement | `--ease` quint, 6 durées tokens + 5 en dur (160 ms ×2, 1 s, 1.3 s ×2) | `--ease` (.16,1,.3,1), 1 token, GSAP `expo.out` | compatible → `--ease` partagé, `--t-sort` ajouté |
| Z-index | 8 tokens, 0 valeur en dur | nav 10, skip 20 | compatible |
| Icônes | SVG monoligne, **7 épaisseurs de trait** (1.5 → 2.6) | glyphes **en texte** (→ › ✓ ▸) | contradictoire → landing en SVG ; épaisseurs app : non traité |
| Boutons | 32 px, `--r-2`, 12.5/550 | 44 px pill sable | contradictoire → rayons unifiés, hauteur assumée (brand) |
| Champs | 34 px, `--r-2`, bord `--line` | 54 px pill, bord #2a2e3a (**1.42:1**, WCAG 1.4.11 exige 3:1) | contradictoire → bord `--field-line` 3.3:1 ; pilule gardée (décision v3) |
| Focus | anneau accent 2 px, offset 1 | anneau sable 2 px, offset 3 | forme identique, couleur → labo 3 |
| Topbar / nav | opaque, rien ne défile dessous | `rgba(7,8,12,.92)` sans flou : formulaire fantôme visible au scroll | contradictoire → nav opaque |
| Voix | tutoiement, glossaire signal / offre / annonce / candidature | tutoiement ✓, mais **5 mots pour « source »** (job boards, boards, firmes, sites, sources), « nouveautés » vs « nouvelles » | contradictoire → **unifié** (*source*) |

## 2. Ce qui a été corrigé (objectif, appliqué)

### App — commit `622bd42` (27 fichiers, tests 63/63, tsc, eslint verts)

**Socle** : `app/src/styles/tokens.css` = le `:root` sorti de `globals.css` en source unique (+ `--r-pill`, `--t-sort`, `--glass-*`),
importé par `globals.css`, copié vers la landing par `scripts/design/sync-tokens.sh`. Valeurs en dur reprises : `.cmdk-back` →
`--scrim`, repli mort `#d9a441`, rayons 20 px → `--r-pill`, 5 / 3 / 2 px → `--r-0`, 160 ms → `--t-sort`, surlignage `.legal-todo`
sur tokens, tailles 15 / 16 / 20 px → 14.5 / 17 / 21.

**Menu verre dépoli** (`components/shell/glass-menu.tsx`, § 4 de DESIGN-SYSTEM.md) : le sélecteur d'espace de la topbar
(« 1 · Stages 2 · Jobs 3 · Programmes »), raccourcis 1/2/3 réels (hors saisie, fiche fermée, écrans à espace), aide « ? » à jour,
dock bas-centré ≤ 640 px. L'ancien segmented control `.seg` est supprimé.

**Bugs d'affichage vus sur les captures**
- « 1 actions à mener », « 1 échéances » : accords (`plural()` dans `today.tsx`).
- Méta des rangées agenda coupée net sans ellipse (`text-overflow` ne s'applique pas aux nœuds texte d'un flex) : `.ag-meta` en
  bloc → « Jane Street · Dossier va… » au lieu de « Dossier valic ».
- Carte kanban : « Lancer l'exécuteur (dry-run puis envoi) » en **rouge sur 4 lignes** ; la tonalité recalculait « dû aujourd'hui »
  = danger sur chaque dossier. Tonalité = `next.urgency` (une seule source), note en `flex-wrap`, « Reprendre » sous la note.
- Section « Candidature » collée au callout de la fiche (`.m-sec` sans marge) : 22 px comme les autres sections.
- « × » des chips de Réglages : 15 × 15 px → zone de clic 25 px (`::before`), liens du pied légal et boutons-liens ≥ 24 px.

**États manquants** : Abonnement (squelette pendant la lecture, message « illisible » + Réessayer au lieu d'une section qui
disparaît) ; ⌘K (« Catalogue injoignable : résultats locaux seulement », « Aucun résultat » avec une suite) ; description de la fiche
(Réessayer) ; historique de Capture (Réessayer) ; Réseau illisible (Recharger) ; notes de la fiche sur un signal non suivi (la saisie
était **perdue** : remplacée par « ajoute l'offre à la Wishlist pour en écrire une ») ; états vides d'Aujourd'hui avec une action ;
`approveDossier` en `try/finally` (le bouton restait grisé à vie sur échec).

**Accessibilité** : `role="status"` sur tous les « Chargement… », squelette du shell annoncé, raccourcis `.kbd` `aria-hidden`
(« Wishlist s » n'est plus lu), « (nouvel onglet) » sur les liens d'annonce, `aria-invalid` / `aria-describedby` sur le formulaire
d'ajout du Pipeline et le login, `aria-label` retiré du bouton Scanner (l'état « Scan en cours… » est enfin lu) et du chip
« Tous les espaces », annonces **dnd-kit en français et vraies** (elles promettaient une barre d'espace qui n'existe pas), SVG
décoratifs `aria-hidden`, score « — » lu « pas encore noté », « provisoire » lu.

**Microcopie** (glossaire de `DESIGN-SYSTEM.md` § 5) : plus de jargon CLI à l'écran (`apply_plan.py`, `apply_runner.py`, `dry-run`,
« exécuteur ») ; « à remplir par Ben » → « par toi » ; « Online assessment / Phone screen / Superday » → « Test en ligne / Appel de
présélection / Dernier tour » ; « Ghosté » → « Sans nouvelles » ; « Relation active » → « Contact actif » ; « scoring / scorées » →
« notation / notées » ; « LLM » → « l'IA » ; « société » → « entreprise » ; « events » → « étapes » ; « relances » (n'existe plus) →
« prochaines actions » ; « 06:00 » (faux : cron 06:00 UTC) → « demain matin » ; boutons qui nomment l'action (« Ajouter la
candidature », « Rejeter le dossier ») ; point manquant dans les CGV ; « champs, vide(s) » accordés ; info-bulle de la sidebar qui
affirmait qu'Aujourd'hui comptait les 3 espaces (faux depuis #41).

### Landing — maquette (jamais commitée)

Tokens partagés liés (`assets/kairo-tokens.css`) : lignes, textes, `--ease`, `--z-nav`, rayons, `--ok`, `--danger` viennent du socle ;
l'encre chaude et les 5 hex en dur ont disparu ; scène (#07080c) et sable gardés. Rayons : nav CTA et badge en `--r-2`, log
`--r-4`, nav-link `--r-1` ; **seule pilule = le champ waitlist** (décision v3). Bord du champ 1.42:1 → `--field-line` ≥ 3:1. Nav
opaque. « Connexion » visible au téléphone (était `display:none` < 900 px). Glyphes texte (→ › ) → SVG. **Flash au chargement
corrigé** : `gsap.from` tournait au `load` (après 806 Ko de three.js) et masquait un hero déjà peint ; désormais classe `.pre` posée
en tête, tweens au `DOMContentLoaded`, repli 2,5 s. Glossaire : un seul mot, *source* (35 sources), « nouvelles » ; log qui ne
fait plus de marketing (« 254 nouvelles · 5 878 inchangées », « scrape terminé en 801 s ») ; le lien « Comment le score marche → »
ne menait à aucune explication → « Voir six décisions réelles » ; chiffres étiquetés (« lues cette nuit », « en base, tout cumulé »,
« pour ce profil »). **Dock verre dépoli** = l'unique emplacement : sections « 1 · La nuit 2 · Décisions 3 · Sources », visible
après le hero, item actif suivi, touches 1/2/3 ; c'est aussi la seule navigation de sections au téléphone.
Vérifié : 0 erreur console, 0 débordement à 390, dock visible et actif, `.pre` retirée.

## 3. Mesures avant / après (rendu réel, 28 captures)

| Mesure | Avant | Après |
|---|---|---|
| Contraste de texte informatif < 4.5:1 | 0 (les « · » / « / » sont décoratifs ; « Lire la note » et « Ajouter / Poser » sont **désactivés**, exemptés) | 0 |
| Texte informatif < 11 px | 0 | 0 |
| Débordement horizontal (html, `.main`) | 0 | 0 |
| Focus manquant sur 30 tabulations × 12 écrans | 0 | 0 |
| Erreurs console (hors 404 attendu) | 0 | 0 |
| Cibles < 24 px hors liens de titre inline | 91 (72 « × » de Réglages, 3 « × » de tags, 3 liens du pied de login, Reprendre, select) | 81 mesurées, **~8 réelles** (le rect mesuré ignore la zone `::before` de 25 px des « × » ; restent le `select` de lien et le bouton Reprendre à 17 px) |
| Eyebrows hors badges | 0 | 0 (les 8 badges « Note seulement » etc. sont exemptés) |
| Détecteur impeccable | 0 | 0 |
| Landing : « boards / firmes / sites » pour dire source | 5 mots, 12 occurrences | 1 mot |
| Landing : hex hors tokens | 7 (5 distincts) + 9 rgba | 0 hex (rgba de la scène gardés) |
| Landing : contraste du bord de champ | 1.42:1 | ≥ 3:1 |

## 4. Scores

| | Avant (mesuré cette passe) | Après | Note |
|---|---|---|---|
| **App — Nielsen** (impeccable critique, product) | **33/40** (statut 3, monde réel 3, contrôle 3, cohérence 4, prévention 3, reconnaissance 4, flexibilité 3, minimalisme 4, récupération 3, aide 3) | **38/40** (statut 4, monde réel 4, prévention 4, flexibilité 4, récupération 4 ; contrôle et aide restent à 3) | l'audit du 25/09 donnait 35 : il n'avait pas vu le jargon CLI, les notes perdues, l'Abonnement muet |
| **App — audit technique** (impeccable audit /20) | 17 | **18** (a11y 3 → 4) | reste : rangées cliquables sans rôle (§ 5), épaisseurs de trait |
| **App — StyleSeed** /100 | 95 | **96** (états 11 → 12) | cohérence 18 : 7 épaisseurs d'icônes |
| **App — slop** /10 | 9.5 | 9.5 | 0 tell du détecteur ; la barre 3 px des cartes (S4) est assumée par Ben |
| **Landing — Nielsen** (brand) | 30/40 | **34/40** (monde réel 3 → 4, cohérence 2 → 3, flexibilité 3 → 4, aide 2 → 3) | |
| **Landing — StyleSeed** | 70 (C) | **79 (C+)** (cohérence 13 → 16, couleur 10 → 13, états 9 → 11, copy 8 → 11) | passe à ~88 si labo 4, 7, 9 |
| **Landing — slop** /10 | 6 | **7** | ce qui reste = décisions de goût du labo (eyebrows ×3, bande de chiffres, pilule, titres deux tons, costume « // ») |

## 5. Ce qui n'est pas fait, et pourquoi

- **Rangées cliquables sans `role`** (Aujourd'hui, Inbox, Pipeline archivés, Réseau) : poser `role="button"` rendrait le lien de titre
  qu'elles contiennent « présentationnel » pour les lecteurs d'écran (interactif imbriqué). Clavier OK (tabulation, Entrée), nom
  manquant. Vraie solution : un bouton « Ouvrir la fiche » masqué visuellement par rangée, ou sortir le lien de la rangée — à décider.
- **Apostrophes typographiques et espaces insécables** : ~0 « ’ » et ~101 « : » sécables dans le TSX. Mécanique, à déléguer
  (Codex) une fois l'arbre calme : la session « kairoux » retouche les mêmes fichiers.
- **7 épaisseurs de trait d'icônes** (1.5 → 2.6) : déjà signalé le 25/09, non traité (toucher 40 SVG dans un arbre partagé).
- **« Jobs »** comme nom d'espace (anglicisme) : décision actée de Ben, gardé. **« Rolling »** : décision S5, gardé.
- Landing : les chiffres de la maquette datent du 27/09 (base lue à 00:45) ; la CTA finale réutilise la taille du H1 ; `.h1`
  à −0.04 em réemployé à 41 px sur mobile (colle un peu) — cosmétique, dans le labo 8 si Ben casse le gabarit.
- Déploiement : **non fait**. La session « kairoux » (worktree `kairo-epure`, brief Cowork) fusionne `622bd42` et déploiera depuis
  main ; `prelaunch` reste obligatoire avant.

## 6. Le goût → labo (Ben choisit, on applique ensuite)

`mockups/labo-ux-v2/index.html`, servi par `python3 -m http.server` depuis `mockups/labo-ux-v2/` (les iframes doivent être même
origine ; port libre au lancement, 8812-8816 sont pris par d'autres labos). Copies des vraies pages dans `snap/` (app après
`622bd42`, copies prises avant l'épure de la session kairoux ; landing retouchée). 10 décisions, « Actuel » en premier, choix cumulatifs, ordinateur / mobile, export Markdown.

| # | Décision | Options | Pourquoi |
|---|---|---|---|
| 1 | App · placement du menu verre dépoli | topbar (actuel) · dock bas-centré · dock vertical droit (référence de Ben) | le verre ne dépolit que s'il y a quelque chose dessous ; le dock droit coûte 120 px |
| 2 | App · paliers de score au téléphone | chips empilées (actuel) · barre défilante · paliers repliés | 400 px de filtres avant la première ligne à 390 |
| 3 | Landing · couleur des CTA | sable (actuel) · périwinkle · blanc cassé | deux marques au moment du clic vers /login |
| 4 | Landing · titres deux tons | 4/5 (actuel) · H1 seul · inversé | le motif Linear 2024-25 |
| 5 | Landing · « 62 pour toi » | actuel · « 62 pour Ben » · « Tu en liras 62 » · « 62 valent ta nuit » | 62 = le profil de Ben |
| 6 | Landing · costume technique « // » | actuel · HUD seul · tout en clair | costume porté à moitié |
| 7 | Landing · sous le hero, trois fois le même gabarit | actuel · sans bande de chiffres · décisions pleine largeur · les deux | c'est la répétition qui fait template |
| 8 | Landing · fond : #07080c ou gris-bleuté de l'app | actuel · sous le hero seulement · partout (poster à re-rendre) | « mêmes couleurs de base » vs scène étalonnée |
| 9 | Landing · pilule « Dernier run » | actuel · sans · ligne mono | le badge « ✦ New » ; 254 déjà 3 fois dans l'écran |
| 10 | Landing · « Rejoindre la waitlist » ×3 | actuel · nav = Connexion seul · le bouton de la nav focalise le champ du hero | le CTA de nav fait défiler au-delà du champ |

Non soumis : la barre colorée 3 px des cartes kanban (S4, Ben, 25/09) ; la référence hexadécimale en tête de fiche, retirée par l'épure de la session kairoux (`_labo/kairo-app/lab/epure.html`, décision 5) — les deux labos ne se recoupent pas ailleurs.

## 7. Skills utilisées

impeccable (critique product sur l'app, brand sur la landing, audit ; détecteur), styleseed-design-review (barème, scores), web-design-guidelines
et accessibility-review (grille WCAG : contraste composé, cibles, focus, rôles, statuts), ux-copy (glossaire, boutons qui nomment l'action,
erreurs qui expliquent), no-slop-ui et uncodixfy (tells : pill overload, eyebrows, glass, hero-metric), design-system (audit des tokens, valeurs
en dur), responsive-design (390 / 1440, cibles 44 px, dock mobile), emil-design-eng et improve-animations (flash GSAP au `load`, `ease-out`,
transitions coupées en mouvement réduit, aucun `scale(0)`, `transition: all` = 0), ui-ux-pro-max (checklist a11y / touch / états / formulaires),
premium-web-design et design-taste-frontend (landing : registre, hero, CTA dupliqués, eyebrow count, glyphes), labo-ux (format des options).
Skills écartées : review-animations (réservée à l'invocation par Ben), frontend-design / hallmark (rien de nouveau à dessiner : la passe corrige et
unifie, le goût passe par le labo), prelaunch (pas de mise en ligne dans cette passe).
