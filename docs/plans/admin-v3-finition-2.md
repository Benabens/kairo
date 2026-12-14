# Admin v3, finition 2 : transitions et mouvement

Branche `loop/admin-v3-finition-2`, partie de `origin/main` après la fusion de la PR #271 (`0ab4d3a0`).
Brief : `~/.cowork-bridge/loop/etat/kairo/briefs/admin-v3-finition-2.md`. En parallèle : `admin-v3-finition-1`
(chargements et états vides), qui tient `app/src/app/admin/**`, `lib/admin/**`, les squelettes et les états vides.

## Objectif

Auditer et finir le mouvement de `/admin` : rien de décoratif, rien d'inventé. Ce qui bouge doit dire où va
l'élément, répondre tout de suite, se laisser reprendre en cours de route, et se taire en mouvement réduit.

## Critère de fin

- Inventaire ci-dessous, chaque ligne avec son verdict ; ce que la revue relève est corrigé ou expliqué.
- `tsc`, `eslint`, `npm test`, `npm run build` verts ; bancs lot 5, pages, shell et mouvement verts.
- PR vers main « feat(admin): admin v3, transitions et mouvement », non fusionnée.

## Étapes

1. Banc de mouvement écrit, passé sur le code d'avant (les mesures « avant »). **Fait.**
2. Inventaire et revue (`review-animations`). **Fait.**
3. Tests d'abord : contrôle statique des feuilles, `goChord().taken`. **Fait.**
4. Corrections (barre, clavier, feuilles). **Fait.**
5. Banc « après », bancs existants, planches, `design-critique`. **Fait.**
6. Docs, revue du diff, `prelaunch`, PR. **Fait.**

## Règles tenues

Seuls `transform`, `opacity` (et un fondu de couleur au survol) s'animent. Aucune largeur, hauteur, marge, position,
ombre ni filtre ; aucun `transition: all`. Durées et courbes : les tokens de `tokens.css`. La sortie ne dure jamais
plus que l'entrée. Tout se reprend en cours de route. Rien ne s'anime au premier rendu. Une action au clavier répond
tout de suite. En mouvement réduit : aucun déplacement, des fondus de 120 ms.

**Un seul token ajouté : `--adm-pulse: 1200ms`** (`admin-shell.css`). Les squelettes respiraient en `1.2s` écrit en
dur à deux endroits. Aucun token de `tokens.css` ne dit une boucle lente (le plus long, `--t-switch`, vaut 320 ms, et
`--t-progress`, 8 s, est une course, pas une respiration). Le token garde la valeur d'avant : rien ne change à l'œil.

## Inventaire

Légende du verdict : **garder** (conforme, on n'y touche pas), **corrigé** (défaut relevé, réparé ici),
**rien, exprès** (pas de mouvement, et c'est le bon choix), **hors périmètre** (dit dans la PR, pas touché).

| Élément | Déclencheur | Propriétés animées | Durée / courbe | Interruptible ? | Mouvement réduit | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| Repli de la barre | clic sur le bouton | `transform` (cache, fond, lignes, pied), `opacity` (libellés, pastilles, sous-liste) | 190 ms `--t-med` / `--ease` ; opacités 120 ms linéaire | oui : transitions CSS, le second geste repart de la position courante | cache, fond et lignes posés d'un coup ; libellés, pastilles et sous-liste gardent leur fondu d'opacité de 120 ms | **garder** ; fondus d'opacité rendus au mouvement réduit |
| Colonne de contenu au repli | clic sur le bouton | avant : rien (marge 228 → 68 px d'un coup) ; après : `transform` | après : durée et courbe lues sur la barre (190 ms `--ease`) | après : oui, avec la barre | posée d'un coup | **corrigé** (reprise 3) |
| Repli au clavier | ⌘\ | aucune | immédiat | sans objet | immédiat | **corrigé** : la répétition de touche et la palette ouverte (reprise 2) |
| Repli au chargement | script en ligne avant la première image | aucune | sans objet | sans objet | sans objet | **garder** |
| Ligne de la barre | survol, appui | `color`, `background-color` ; à l'appui, `transform` du pictogramme | 120 ms `--t-fast` ; appui 80 ms `--t-press` / `--ease` | oui | couleur seule, 120 ms | **corrigé** : la feuille « Plus » et le sommaire n'étaient pas couverts (reprise 1) |
| Pastilles | repli (elles suivent leur ligne) | `opacity` | 120 ms linéaire | oui | fondu gardé | **rien, exprès** au changement de valeur : un compteur qui clignote attire l'œil sans rien dire |
| Sous-liste de Santé | arrivée sur la page Santé | aucune (rendue avec la page) ; `opacity` au repli | 120 ms linéaire | oui | fondu gardé | **rien, exprès** : l'ouvrir en hauteur animerait une mise en page |
| Bulle du rail | survol (300 ms), focus (aussitôt) | `opacity` | 120 ms `--ease` ; la suivante sans délai ni fondu ; sortie 120 ms | oui | fondu gardé | **garder** |
| Menu Compte | clic | aucune | immédiat | sans objet | immédiat | **rien, exprès** |
| Palette ⌘K | ⌘K, « Chercher ou agir » | aucune (ouverture, fermeture, liste) | immédiat | sans objet | immédiat | **rien, exprès** : geste du clavier, cent fois par jour |
| Changement de section | clic sur une ligne | la ligne s'allume à l'appui ; squelette, puis page, sans fondu | immédiat | sans objet | immédiat | **garder** : pas de fondu d'entrée (voir plus bas) |
| Barre de progression | navigation de plus de 150 ms | `transform`, `opacity` (`nav-run`, `nav-show`, `nav-done`) | 8 s linéaire, 120 ms après 150 ms, 190 ms | remplacée à chaque navigation | 0,01 ms (règle globale) | **garder** (reprise 4 ; `globals.css` et `layout.tsx` ne sont pas à moi) |
| Fiche d'un compte | clic sur une ligne du registre | `transform` (24 px → 0), `opacity` | avant 200 ms en dur ; après 190 ms `--t-med` / `--ease` ; fermée d'un coup ; ouverte au clavier (Entrée), aucune entrée | oui à l'entrée | fondu de 120 ms, sans glissement | **corrigé** (durée en dur ; entrée jouée au clavier). Premier rendu d'une adresse de fiche : **hors périmètre** |
| Feuille « Plus » et son voile | appui sur « Plus » | `transform` (feuille), `opacity` (voile) | avant : entrée 180, sortie 190 ; après : entrée 190 `--t-med`, sortie 180 `--t-modal` ; au clavier (Entrée sur « Plus », Échap), immédiat | oui : transitions CSS | fondu de 120 ms à sa place | **corrigé** (la sortie durait plus que l'entrée ; Échap jouait la sortie) |
| Barre du bas | appui | `color`, `background-color` ; `transform` du pictogramme | 120 ms ; appui 80 ms | oui | couleur seule | **garder** |
| Boutons de geste (en cours, fait, raté) | clic | aucune : le libellé change | immédiat | sans objet | immédiat | **rien, exprès** : l'état se lit dans le mot |
| Confirmation d'un interrupteur (Santé) | clic | `opacity` (`hs-open`) | 120 ms `--ease` | joué une fois | avant : écrasé à 0,01 ms ; après : fondu de 120 ms gardé | **corrigé** |
| Ligne du registre | survol, curseur J et K | avant : `background` 120 ms ; après : aucune | immédiat | sans objet | immédiat | **corrigé** : le curseur du clavier traînait de 120 ms |
| Ligne « à traiter » qui part (Vue d'ensemble) | geste fait | `opacity`, `transform` | 190 ms `--t-med` / `--ease` | la ligne est retirée à la fin | opacité seule, 120 ms | **garder** |
| Onglets de vue et tri du registre | survol, clic | `color`, `border-color`, `background-color` | 120 ms `--ease` | oui | fondu gardé | **corrigé** (`background` en raccourci) |
| Puces du sommaire de Santé | survol, appui | `color`, `border-color`, `background-color` | 120 ms | oui | fondu gardé | **corrigé** (reprise 1) |
| Squelettes | chargement | `opacity` (0,55 ↔ 1) | avant `1.2s` en dur ; après `--adm-pulse` | boucle | aucune pulsation | **corrigé** (durée en dur) |
| Courbe et chiffres d'Argent | survol | aucune : le repère et l'info-bulle suivent le pointeur | immédiat | sans objet | immédiat | **rien, exprès** (voir plus bas) |

## Revue (`review-animations`)

| Avant | Après | Pourquoi |
| --- | --- | --- |
| La colonne change de marge d'un coup (228 → 68 px) pendant que la barre met 190 ms à se replier : le contenu passe sous la barre | La colonne glisse en `transform`, durée et courbe lues sur la transition de la barre | Deux éléments qui partagent un bord bougent ensemble ; un contenu recouvert pendant 95 ms se lit comme un défaut |
| ⌘\ tenue : la barre bat à chaque répétition | `if (e.repeat) return` après `preventDefault` | Une frappe, un changement |
| ⌘\ agit palette ouverte | muet tant qu'un `aria-modal` est à l'écran | Un raccourci ne change pas ce qui est sous une modale |
| G puis J sur Comptes : le registre prend le J | écoute en capture, `goChord().taken`, la touche est consommée | Accord armé, la touche suivante appartient à la barre |
| Feuille « Plus » : entrée 180 ms, sortie 190 ms | entrée 190 ms, sortie 180 ms | La sortie ne dure jamais plus que l'entrée |
| `.acc-panel` : `200ms` | `var(--t-med)` | Même famille que la feuille ; pas de durée en dur |
| `.acc-row` : `transition: background 120ms` | aucune transition | Le curseur J et K est un geste du clavier : il répond tout de suite |
| `.acc-view` : `transition: … background …` | `background-color` | Le raccourci anime aussi image, position et taille du fond |
| `acc-pulse`, `adm-wait-pulse` : `1.2s` | `var(--adm-pulse)` | Une durée, un nom, un seul endroit |
| Mouvement réduit : tout tombe à 0,01 ms, fondus compris | fondus de 120 ms dits élément par élément | Mouvement réduit veut dire plus doux, pas rien |
| Mouvement réduit : la feuille « Plus » et la fiche se posent d'un coup | fondu de 120 ms, sans déplacement | Idem |
| Mouvement réduit : `.adm-sheet .adm-row > svg` et `.adm-chip` hors de la règle | couverts | Reprise 1 de la relecture de la PR #271 |
| Fiche ouverte par Entrée : l'entrée de 190 ms se joue | `.acc-main:has(.acc-link:focus-visible) ~ .acc-panel { transition: none }` | Un geste du clavier répond tout de suite |
| Feuille « Plus » : Échap joue la sortie de 180 ms, Entrée sur « Plus » l'entrée de 190 ms | `data-instant` posé par la barre, `transition: none` | Idem ; au doigt, le trajet reste |
| Mouvement réduit : libellés, pastilles et sous-liste de la barre sans fondu | `opacity var(--t-fast)` gardé | Un fondu d'opacité n'est pas un déplacement |
| Fiche ouverte pendant le glissement de la colonne : la fiche (fixe) est ré-ancrée le temps du trajet | le glissement s'arrête dès que la fiche paraît | Un panneau fixe ne suit pas un transform de son ancêtre |
| G tenue : chaque répétition ré-arme l'accord | une répétition n'arme ni ne finit un accord | Une frappe, un accord |

Verdict, par ordre d'effet :

1. **Défauts qui se voyaient** : le contenu sous la barre au repli ; le curseur du registre en retard de 120 ms ;
   ⌘\ qui bat en touche tenue. Corrigés.
2. **Simplifications** : une transition retirée (ligne du registre). Aucune ajoutée ailleurs.
3. **Performance** : aucune propriété de mise en page animée, avant comme après ; le contrôle statique le tient.
4. **Interruption et durées** : feuille « Plus » remise dans le bon sens ; fiche à 190 ms ; au clavier, feuille et
   fiche sans trajet.
5. **Accessibilité** : fondus rendus au mouvement réduit.

Décision de la revue : **approuvé** après corrections.

## Décisions, avec leurs mesures

Tout vient de `bench/check_motion.py` (Chromium sans fenêtre, données inventées), passé sur le code d'avant puis
sur celui d'après. Ici le navigateur sans fenêtre tourne à 12 images par seconde environ : on ne mesure donc pas
une cadence, mais ce qui s'anime, sur quelle durée et quelle courbe (API Web Animations), la reprise après un second
geste, le travail du fil principal par image (médiane de 5 passages, à tenir sous 16,7 ms) et les `layout-shift`.

Le travail par image est une borne : le plus grand de deux relevés, la tranche du geste (les 120 ms qui suivent
l'appui : son écouteur et la première image) et tout le reste de la fenêtre. Les premières passes comparaient au
seuil le travail de toute la fenêtre (600 ms, une dizaine d'images) : plus strict que demandé, et à la merci de la
machine, comme le contrôle équivalent du banc de la PR #271 (16,1 ms le jour de la PR, 15,8 puis 16,9 ici).

### Le repli : la colonne suit la barre (reprise 3)

Avant, la marge de la colonne passait de 228 à 68 px d'un coup, pendant que le cache de la barre mettait 190 ms à
se retirer. Bord droit de la barre et bord gauche du contenu, à 0, 30, 60, 95, 130, 160 et 190 ms :

| | 0 | 30 | 60 | 95 | 130 | 160 | 190 ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Bord de la barre | 222 | 130 | 86,1 | 68,2 | 63,1 | 62,1 | 62 |
| Contenu, avant | 68 | 68 | 68 | 68 | 68 | 68 | 68 |
| Contenu sous la barre, avant | 154 px | 62 | 18,1 | 0,2 | 0 | 0 | 0 |
| Contenu, après | 228 | 136 | 92,1 | 74,2 | 69,1 | 68,1 | 68 |
| Écart barre-contenu, après | 6 px | 6 | 6 | 6 | 6 | 6 | 6 |

Le mouvement choisi : la marge change une seule fois (une mise en page, comme avant), puis la colonne rejoint sa
place en `transform` par l'API Web Animations (`applySide`, `admin-sidebar.tsx`). Durée et courbe sont lues sur la
transition CSS de la barre : les tokens restent la seule source, et quand un second geste retourne la barre en
route (le navigateur raccourcit alors sa transition, 170 ms mesurés), la colonne prend la même durée.

- **Pas de remise en page à chaque image** : une marge, puis un `transform`. Deux mises en page de plus par clic
  (5 contre 3) : les deux lectures de position du départ et de l'arrivée. Image la plus chargée du repli :
  12,9 ms (borne, médiane de 5 : 4,3, 5,4, 12,9, 14,3, 14,6).
- **Ce que le glissement ajoute, mesuré sur le même build** : 8 paires de replis alternés, glissement actif puis
  coupé (sans lui, `applySide` suit le chemin d'avant). Travail de toute la fenêtre : écart par paire de +1,5 ms
  en médiane (une sonde de 12 paires avait donné +1,2 ms, médianes 15,6 et 15,0 ms). Le reste est le recalcul
  des styles que déclenche l'attribut posé sur `<html>` (PR #271), et il varie avec la machine, glissement ou
  non : de 4,5 à 24,8 ms d'un repli à l'autre dans la même passe, de 6,5 à 22,0 ms en médiane d'une passe à
  l'autre (6,6 ms pour la passe « avant »).
- **Second geste à 70 ms** : avant, la barre repartait de sa place (−143,4 px) mais le contenu sautait de 68 à
  228 px ; après, barre et contenu repartent de leur place (−143,4 et 84,6 px), écart tenu à 6 px.
- **Écran large (1728 px)** : la page y est centrée et ne se déplace que de 80 px. Le départ est mesuré sur la page
  visible, pas sur la colonne : 318, 272, 250, 241,1, 238,6, 238,1, 238 px, sans saut.
- **Fiche de Comptes ouverte** : la colonne ne glisse pas (un `transform` sur un ancêtre ré-ancrerait la fiche,
  `position: fixed`). La fiche reste à (1000, 0) pendant tout le repli ; le contenu, masqué par la fiche sur sa
  droite, se replace d'un coup comme avant.
- **Clavier, mouvement réduit, rail imposé** : pas de glissement, tout est en place dans la même image.
- `layout-shift` hors geste : 0 avant, 0 après. `overflow-x: clip` sur `.adm-shell` : débordement horizontal 0.

### Le changement de section : pas de fondu d'entrée

| | Page prête | Page lente (700 ms) |
| --- | --- | --- |
| La ligne s'allume | à l'appui, avant le départ | à l'appui |
| États du contenu | Argent → squelette du Journal (42 ms) → Journal (347 ms) | Argent → squelette (552 ms) → Journal (855 ms) |
| Images sans contenu | 0 | 0 |
| Saut du titre | 0 px | 0 px |
| `layout-shift` hors geste | 0 | 0 |
| Animations dans le contenu | trait d'attente, pulsation du squelette | idem |

Avant et après sont identiques : rien n'a été changé ici. Le contenu ne clignote pas et ne saute pas ; un fondu
d'entrée, même de 120 ms, s'ajouterait à chaque navigation (des dizaines par jour) pour masquer un défaut qui
n'existe pas, et jouerait au premier rendu. **Décision : rien.**

**La barre de progression (`NavPending`, reprise 4)** : gardée telle quelle. Elle n'anime que `transform` et
`opacity`, ne paraît qu'après 150 ms (une page prête ne la montre jamais), ne décale rien (`layout-shift` 0), et
c'est le seul signe de vie quand la page tarde avant son squelette.

### Clavier (reprises 2 et 5)

| | Avant | Après |
| --- | --- | --- |
| ⌘\ tenue (une frappe, trois répétitions) | 4 changements d'état | 1 |
| ⌘\ palette ouverte, focus hors d'un champ | la barre bouge | rien |
| G puis K sur Comptes | K remonte aussi le registre | la touche est à la barre, curseur immobile |
| G puis J, première frappe après un chargement direct de Comptes | voir la note | Journal, 0 déplacement du curseur |
| J et K seuls | parcourent le registre | parcourent le registre |
| Fiche ouverte par Entrée | entrée de 200 ms | là tout de suite |
| Feuille « Plus » : Échap, Entrée sur « Plus » | sortie de 190 ms, entrée de 180 ms | tout de suite ; au doigt, le trajet reste |
| G tenue | chaque répétition ré-arme l'accord | la première frappe seule compte |

Note sur G puis J : la passe « avant » du banc frappait d'abord J, J, K, ce qui ré-attache l'écouteur du registre
après celui de la barre et masque le défaut. Le contrôle a été corrigé (G puis J en première frappe).
Ce banc n'a donc pas vu le bug sur l'ancien code : il est celui que la relecture de la PR #271 a relevé à la main.
Ce qui est prouvé ici, c'est qu'il ne se produit plus dans l'ordre qui le déclenchait.

La règle est dans `goChord` (`taken`, testé) : accord armé, la touche suivante appartient à la barre, quelle que
soit la lettre. L'écouteur de la barre passe en phase de capture : l'ordre d'attache des écouteurs ne compte plus.
La touche prise est retirée aux autres écouteurs (`stopPropagation`, pas seulement `preventDefault` : toutes les
pages ne regardent pas `defaultPrevented`). Ses répétitions aussi, reconnues par leur `code`.

### Feuille « Plus », fiche, palette

| | Avant | Après |
| --- | --- | --- |
| Feuille, entrée / sortie | 180 / 190 ms | 190 / 180 ms |
| Voile, entrée / sortie | 190 / 190 ms | 190 / 180 ms |
| Feuille, second geste à 70 ms | repart de 36,1 px, sans saut | repart de 41,8 px, sans saut |
| Feuille, fil principal à l'ouverture (fenêtre entière) | 2,7 ms | 1,7 à 6,2 ms selon la passe ; image la plus chargée 3,3 ms |
| Fiche, entrée | 200 ms en dur | 190 ms (`--t-med`) |
| Fiche, fermeture | d'un coup, focus rendu à la ligne | idem |
| Fiche, défilement du fond | inchangé (0 à 1440, 120 à 390) | idem |
| Palette | aucune animation ; focus rendu | idem |
| Palette, fil principal à l'ouverture (fenêtre entière) | 2,0 ms | 2,0 à 4,0 ms selon la passe ; image la plus chargée 2,2 ms |
| Changement de section, fil principal à l'appui (fenêtre entière) | 3,7 ms | 3,1 à 8,4 ms selon la passe ; image la plus chargée 4,4 ms |
| Fiche à 1440, décalages du fond | (non relevé) | deux : le registre fait place à la fiche à l'ouverture, la reprend à la fermeture |
| Fiche à 390, décalages du fond | (non relevé) | 0 |

Palette et changement de section n'ont pas changé de code : l'écart est celui de la machine (d'autres bancs
tournaient en même temps). La première ouverture de la palette charge son code (77 ms à froid dans la passe « avant », 7 ms
quand il est déjà en cache) : c'est un chargement, pas une animation, et ce chantier n'y touche pas.

**Décalages pendant le mouvement de la fiche.** À 1440, le registre se remet en page une fois quand la fiche
s'ouvre (le tableau passe de 1132 à 716 px, la recherche descend sous les onglets) et une fois quand elle se ferme :
c'est la mise en page de Comptes (PR #271), dans l'image du geste, pas un mouvement image par image, et rien à la
ligne suivante (J). À 390 la fiche couvre l'écran, le fond ne bouge pas. Les autres décalages sont dans la fiche :
son contenu remplace son ossature (domaine de finition-1).

La fiche garde sa fermeture immédiate : Échap est un geste du clavier, et la règle « la sortie ne dure pas plus que
l'entrée » est tenue. La palette reste sans mouvement. Elles forment une famille par la durée (`--t-med` à
l'entrée pour la feuille et la fiche) et par la courbe (`--ease`).

### Argent : la courbe et les chiffres (`dataviz`)

Aucun mouvement, et on n'en ajoute pas. Le repère et l'info-bulle suivent le pointeur sans transition. Tracer la
courbe à l'arrivée ou faire défiler les chiffres jouerait au premier rendu, à chaque visite, et afficherait
pendant quelques images des montants faux.

### Mouvement réduit, élément par élément

`globals.css` ramène toute transition et toute animation à 0,01 ms. Avant, les feuilles de l'admin s'en
remettaient à cette règle : plus de déplacement, mais plus aucun fondu non plus (18 éléments relevés). Après :

| Élément | Avant | Après |
| --- | --- | --- |
| Barre : cache, fond, lignes qui remontent, pied | 0,01 ms | aucune transition |
| Barre : libellés, pastilles, raccourci, sous-liste de Santé | 0,01 ms | opacité, 120 ms |
| Lignes, pictogrammes, bouton de repli, recherche, ancres, puces | 0,01 ms | couleur, 120 ms |
| Bulle du rail | 0,01 ms | opacité, 120 ms |
| Feuille « Plus » et voile | posés d'un coup | opacité, 120 ms, sans montée |
| Fiche d'un compte | posée d'un coup | opacité, 120 ms, sans glissement |
| Ligne « à traiter » qui part | 0,01 ms | opacité, 120 ms, sans glissement |
| Confirmation d'un interrupteur | 0,01 ms | opacité, 120 ms, une fois |
| Onglets de vue, tri | 0,01 ms | couleur, 120 ms |
| Squelettes | immobiles | immobiles |

Le banc vérifie chaque ligne : aucune transition de `transform` de plus de 1 ms, aucun fondu de plus de 120 ms.

### Bilan des contrôles

| Banc | Avant | Après |
| --- | --- | --- |
| Mouvement (`check_motion.py`) | 38 sur 55 | 67 sur 67 |
| Lot 5 (`check.py`) | 80 sur 80 | 80 sur 80 |
| Barre (`check_shell.py`) | 209 sur 209 (PR #271) | 209 sur 209 |
| Pages (`check_pages.py`) | 102 sur 102 (PR précédente) | 102 sur 102 |

Deux des dix-sept échecs « avant » venaient du banc, pas du code : le seuil de la palette (il comptait le
chargement de son code) et la lecture du repli en mouvement réduit (faite une image trop tôt). Les deux contrôles
ont été corrigés avant la passe « après », qui en compte douze de plus (clavier de la feuille et de la fiche,
décalages pendant le mouvement, fiche ouverte pendant le glissement, coût du glissement seul).

Passes rejouées, et pourquoi. Trois chronos sont tombés pendant que la machine était chargée par d'autres sessions
(charge moyenne de 30) : le coût du repli au banc de la barre (16,9 ms pour un seuil de 16,7, repassé à 15,8), un
délai d'attente de 10 s au banc des pages (repassé, 102 sur 102), et le coût du repli au banc du mouvement (22,0 puis
17,3 ms sur toute la fenêtre). Ce dernier n'a pas été rejoué jusqu'au vert : la sonde alternée ci-dessus a montré
que le glissement n'y est pour rien, et le contrôle mesure maintenant ce que le brief demande, le travail par image.

Vérification de l'app, le 14/12 : `tsc --noEmit` 0 erreur ; `eslint src` 0 erreur, 3 avertissements déjà sur main ;
`npm run build` réussi (40 pages) ; `npm test`, vault absent comme en CI : 1638 tests, 1634 passés, 0 échec,
4 sautés. Sur cette machine, `courses-vault.test.mts` lit une note du vrai vault iCloud ; ce jour-là macOS en
refusait la lecture (`Resource deadlock avoided`) et le fichier tombait en entier au chargement (1628 tests, 1625
passés, 1 échec, 2 sautés). Sans rapport avec ce chantier ; plus tôt dans la journée la même suite passait en
entier (1638 tests, 1636 passés, 2 sautés).

## Hors périmètre, dit dans la PR

Défauts ou limites vus pendant le chantier, laissés où ils sont parce qu'ils vivent hors de mes fichiers ou
demandent plus qu'une déclaration de mouvement :

- **Adresse d'une fiche chargée en entier** (`/admin/comptes?compte=…`) : la fiche joue son entrée de 190 ms au
  premier rendu (`@starting-style` ne distingue pas un premier rendu). Relevé du banc : `aside.acc-panel ·
  transition opacity 190ms`, `transform 190ms`. Correctif : trois lignes dans `accounts-registry.tsx` (un attribut
  posé quand la fiche vient de l'adresse, `transition: none` dessus). Le composant du registre n'est pas à moi.
- **Fermeture de la fiche** : d'un coup (le composant la démonte). La règle « la sortie ne dure pas plus que
  l'entrée » est tenue, et Échap est un geste du clavier ; mais fermée à la souris, elle n'a pas la sortie de
  180 ms de la feuille. La lui donner demande de la garder montée le temps du trajet : même composant.
- **Survols sans `@media (hover: hover)`** dans les feuilles de pages (`.acc-view:hover`, `.acc-sort:hover`,
  `.adm-back a:hover`…) : un changement de couleur, pas un déplacement ; dans ces feuilles je n'ai que les
  déclarations de mouvement.
- **`--adm-pulse` sur les squelettes** : deux déclarations `animation` (`admin-pages.css`, `admin-comptes.css`)
  passent de `1.2s` à `var(--adm-pulse)`. Si finition-1 touche les mêmes lignes, le conflit se règle en gardant
  la variable.
- **Écran plus large que 1600 px, repli pendant une navigation en attente** : la bande du trait d'attente
  (`.adm-progress`, pleine largeur) glisse du déplacement de la page (80 px) alors que le sien est de 160 px.
  Invisible hors de cette coïncidence ; le corriger demande de sortir la bande de la colonne (`layout.tsx`).
- **Première ouverture de la palette** : 77 ms à froid, le temps de charger son code. Un chargement, pas un
  mouvement.
- **Redites** : chaque bloc « mouvement réduit » répète la transition de base de son élément ; la liste des
  propriétés permises existe en trois endroits (le test, `check_motion.py`, `check_shell.py`). Les fondre
  demande de toucher aux règles de base des feuilles de pages et au banc de la PR #271.

Deux écarts au brief, assumés : une phrase de `docs/ADMIN.md` § Navigation corrigée (elle disait que le contenu
se replaçait d'un coup, ce qui est devenu faux), et trois lignes ajoutées à `DESIGN.md` § Motion, qui fait foi
pour l'interface et disait « CSS uniquement » et « mouvement réduit : tout passe en instantané ».

## Relecture (`mp-code-review`, deux relecteurs séparés)

### Standards

| Relevé | Suite |
| --- | --- |
| `DESIGN.md` § Motion dit « mouvement réduit : tout passe en instantané » ; l'admin garde des fondus de 120 ms | Le brief le demande ; exception écrite dans `DESIGN.md` |
| `DESIGN.md` dit « CSS uniquement » ; la colonne glisse par l'API Web Animations | Gardé (une animation CSS ne peut ni lire la durée raccourcie de la barre ni repartir de la place à l'écran sans mise en page de plus) ; exception écrite dans `DESIGN.md` |
| Commits atomiques : mouvement et clavier mêlés | Commits séparés |
| Commentaire de `--adm-pulse` faux (« trajets de 80 à 320 ms ») | Corrigé |
| `lead`, `follow` : noms qui ne disent rien | `barMove`, `column` |
| `glide` jamais rendu, `CSSTransition` supposé présent | Rendu à la fin et à l'annulation ; présence vérifiée |
| Fiche ouverte pendant le glissement : ré-ancrée le temps du trajet | Le glissement s'arrête dès que la fiche paraît ; contrôle au banc |
| G tenue ré-arme l'accord ; relâcher Maj laisse fuir une répétition | Une répétition n'arme rien ; touche reconnue par son `code` |
| `stopPropagation` de trop | Gardé, avec sa raison en commentaire (voir « Clavier ») |
| Colonne en contexte d'empilement pendant 190 ms ; `.adm-progress` décalé sur écran large | Limites dites dans « Hors périmètre » |
| Redites (blocs « mouvement réduit », trois listes de propriétés), type de retour de `goChord` en ligne | Non traité, voir « Hors périmètre » |

### Spec

| Relevé | Suite |
| --- | --- |
| « 0 `layout-shift` pendant le mouvement » : le banc ne regardait que les décalages hors geste | Contrôles ajoutés : feuille, 0 pendant le mouvement ; repli, une seule entrée par geste (la marge, dans l'image du clic) ; fiche, le fond ne se décale qu'à l'ouverture et à la fermeture à 1440 (le registre lui fait place), 0 à 390 ; jamais image par image |
| Fiche : sortie d'un coup, pas dans la famille de la feuille | Dit dans « Hors périmètre » (composant du registre) |
| Mouvement réduit : les fondus d'opacité de la barre étaient coupés | Rendus (libellés, pastilles, raccourci, sous-liste), contrôle élargi |
| Échap sur la feuille « Plus » jouait la sortie | Immédiat au clavier, à l'ouverture comme à la fermeture |
| Le coût « par image » est en fait mesuré sur toute la fenêtre du geste | Le banc mesure maintenant une borne par image (tranche du geste, puis le reste) et garde le total de la fenêtre comme relevé |
| § Navigation d'`ADMIN.md` retouché, « Mouvement » trop long | Sous-section resserrée ; la phrase corrigée est dite ici |
| `.hs-confirm` : fondu de 120 ms même activé au clavier | Gardé : c'est la réponse d'un interrupteur (un état qui paraît), pas un raccourci |

## Critique des planches (`design-critique`)

| Relevé | Gravité | Suite |
| --- | --- | --- |
| Planche « changement de section » : la troisième image disait « squelette » et montrait l'ancienne page avec le trait d'attente | moyenne | Libellé corrigé, image du squelette ajoutée |
| Planche « feuille Plus », fermeture : l'image « 0 ms » montrait la feuille presque fermée | moyenne | Capture prise deux images après le déplacement du curseur de temps ; trajet de fermeture mesuré par le banc |
| Fiche à 390 px : vers 40 ms, la fiche à 70 % d'opacité laisse voir le registre dessous | faible | Gardé : 40 ms, et la masquer demanderait un flou ou un autre dessin |
| Bulle du rail : les images à 40, 80 et 120 ms se ressemblent à cette taille | faible | Gardé : c'est un fondu de 120 ms |
| Repli avant / après : le contenu sous la barre se lit d'un coup d'œil | | Planche « avant » gardée dans la PR |


## État

Au 14/12/2026 : chantier fini côté branche. Commits faits (clavier, barre, pages, bancs, docs), PR #272 ouverte vers
main, non fusionnée. Bancs : lot 5 80 sur 80, mouvement 67 sur 67, barre 209 sur 209, pages 102 sur 102.

Reste, hors de mes fichiers (dit dans la PR) : l'entrée de la fiche au premier rendu d'une adresse de fiche et sa
sortie à la souris (`accounts-registry.tsx`), la bande du trait d'attente sur écran de plus de 1600 px
(`layout.tsx`). `docs/CHANTIERS.md` n'est pas touché : la ligne d'état est dans la PR.
