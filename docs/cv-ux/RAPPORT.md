# Mon CV, refonte : rapport (28/10/2026, chantier cv-ux)

Audit des concurrents et principes : `AUDIT.md`. Choix de Ben dans le labo (`~/Projects/_labo/kairo-cv/lab/cv.html`) : **1A** le CV au centre et la fiche à côté · **2B** les actions sur le document · **3B** la fiche en trois onglets · **4A** dépose ton CV ici. Les règles « Mon CV » et « Mon CV adapté » de `CLAUDE.md` ne changent pas. Aucune migration.

## Ce qui a changé

| Avant | Après |
|---|---|
| ![avant](avant-1440.png) | ![après](apres-1440.png) |

- **La page A4 au centre.** C'est le composant `Paper` de « Mon CV adapté » (`components/cv/adapt/paper.tsx`) : page blanche dans les deux thèmes, police Times, rubriques en capitales comme dans le PDF.
  - `Paper` accepte maintenant que l'en-tête manque : il n'est jamais enregistré dans « Mon CV », la page commence donc à la première rubrique.
  - Il accepte aussi des repères fournis par la page appelante (`lineMark`) à la place des objections du jury. Le CV adapté ne change pas : son vérificateur repasse, 19 parcours verts.
  - La liste de lignes de gauche disparaît, et avec elle les « Rien encore ».
- **Des repères dans la marge, seulement quand une ligne a quelque chose à dire** :
  - ● une proposition à relire ;
  - ✓ une ligne prête ;
  - une horloge pour « en file » ;
  - un drapeau pour « à voir » : quota, pause, abonnement ou échec.

  La légende au-dessus de la page n'affiche que les repères présents. Un lecteur d'écran lit l'état après le texte de la ligne.
- **La fiche s'ouvre à droite, seulement quand on clique une ligne** (`?ligne=` dans l'adresse, comme avant). On la ferme avec ✕ ou Échap ; Échap ne la ferme pas depuis un champ, un menu ou une fenêtre, qui gardent leur propre Échap. Le focus revient alors à la ligne. Au clavier, la page ne compte qu'un arrêt de tabulation : ↑ ↓ pour passer d'une ligne à l'autre, Entrée pour l'ouvrir. Quand rien n'est ouvert, une carte d'une phrase liste ce qui est à relire.
- **Au téléphone (sous 1100 px), la fiche monte du bas** (72 % de la hauteur) et la ligne choisie remonte au-dessus d'elle.
  - Elle est collante (`sticky`), pas `fixed` : elle reste dans le panneau de la page, sans dépendre de l'animation d'entrée de page.
  - En bas de page, elle laisse les dernières lignes au-dessus d'elle.

  ![390](apres-390-fiche.png)
- **Les actions** :
  - En tête, une seule : « Proposer les fiches (n) ».
  - Au-dessus du document, deux menus discrets (le `MoreMenu` de la fiche d'une offre, rendu paramétrable : libellé, icônes, vrais liens) :
    - « Exporter » : Imprimer ou PDF (un vrai lien : Cmd + clic marche), Copier pour un agent IA ;
    - « Remplacer le CV » : Relire mon CV déposé s'il existe, Lire un PDF de cet appareil, Coller le texte.

  Les menus s'utilisent au clavier : ↑ ↓, Échap ou un choix rendent le focus au bouton.
- **La fiche en trois onglets** (`.seg` soulignés, comme le reste de l'app) : Raconter (ce que tu sais, histoire, chiffres, liens, diagramme), Questions, Pièges (pièges et « à ne pas affirmer »).
  - Questions et Pièges affichent leur nombre d'éléments en pastille ; un point signale un onglet qui contient des propositions à relire.
  - Les trois panneaux restent montés, masqués : une saisie en cours survit à un changement d'onglet.
  - Au téléphone, les onglets tiennent sur une ligne jusqu'à 360 px.
  - Les onglets suivent le motif ARIA, avec ← → au clavier (`components/ui/tab-keys.ts`, partagé avec le CV adapté).
  - L'onglet ouvert reste le même quand on passe d'une ligne à l'autre.

  ![fiche](apres-1440-fiche.png) ![clair](apres-1440-fiche-clair.png)
- **Premier passage** : une zone de dépôt au centre, avec glisser-déposer et « Choisir un PDF », plus « ou colle son texte ». Le PDF est lu dans le navigateur et n'est jamais envoyé, comme avant. Si un CV est déjà déposé dans Réglages, le bouton principal devient « Lire mon CV ». ![premier passage](premier-passage-1440.png)

## Ce que la relecture a corrigé

Relecture à deux agents (standards et spec) avant la PR :

1. **Collision de classe.** La grille de la page s'appelait `.cv-split`, déjà la racine du découpage (`SplitEditor`). Au-delà de 1100 px, le découpage passait en deux colonnes. Elle s'appelle maintenant `.cv-layout`, et un parcours du vérificateur ouvre le découpage.
2. **Brouillon perdu** au changement d'onglet. Les panneaux restent désormais montés, masqués.
3. **Focus.** Il est rendu à la ligne de la page, ou à la ligne « hors du CV actuel », après ✕ ou Échap. Il l'est aussi après un choix dans la carte « À relire », dans un menu ou lors d'une suppression. Le champ de collage reçoit le focus.
4. **Lien lu dans le CV.** Il compte comme « à relire » dans la marge comme dans l'onglet.
5. **Lecteur d'écran.** Il entend de nouveau le type de la ligne (« Puce », « Expérience »…).
6. **Cibles de 44 px au doigt.** Elles étaient écrasées par une règle placée après ; le bloc est maintenant en fin de fichier.
7. **Durée de l'animation** : token `--t-enter`.
8. **Onglets en `.seg`**, le motif de DESIGN.md.
9. **Menu dupliqué** : remplacé par `MoreMenu`.
10. **Page A4.** Les props propres au jury (`hot`, `flash`, `showChanges`) sont facultatives. `paperLineId` est partagé, et le repère se décrit (ton, icône, libellé) au lieu d'être construit par la page.
11. **DESIGN.md** décrit la nouvelle page.
12. **Vu sur le build de production** (`next start`) : choisir une ligne passait par `router.replace` (`?ligne=`). Next naviguait alors, rendait le focus au conteneur de la page (au clavier, la personne perdait sa ligne) et relançait le rendu serveur du shell. La ligne ouverte est maintenant un état de la page, et l'adresse suit par l'historique natif, comme le Pipeline (`funnel.tsx`). Le lien `/cv?ligne=…` de la préparation d'entretien marche toujours.

Laissé en l'état (jugements) :

- `--pp-font` est défini à la fois sur `.cv` et sur `.cvj` (même valeur) ;
- `Paper` choisit entre repères d'objections et repères de la page à deux endroits.

## Vérifications (28/10)

- **`docs/cv-ux/verifier.mjs`** : 8 parcours dans Chrome, aucune erreur console. Ils passent en `next dev` et sur le build de production (`next start`). Ils couvrent l'arrivée, le clic, les onglets au clavier, Échap et le focus, ↓ Entrée, les menus, le collage, le découpage sur une colonne, l'impression en vrai lien et le téléphone dans les deux thèmes. Commande en tête du fichier.
- **Menu « Plus » de la fiche d'une offre** (`/offres/op-001`, démo) : ses actions s'affichent, Échap le ferme et le focus revient au bouton.
- **`docs/cv-jury/verifier.mjs`** sur la même branche : 19 / 19, en dev et en production (la page du CV adapté partage `Paper` et les onglets). En `next start` local, sa dernière vérification (« aucune erreur console ») voit le 404 du script de Vercel Analytics, qui n'existe que sur Vercel.
- **axe-core (WCAG 2.1 A / AA et bonnes pratiques)** sur `/cv` : 0 violation dans 12 états (arrivée, fiche sur chaque onglet, menu ouvert, téléphone), dans les deux thèmes.
- **CI `ci-app` rejouée en local**, la seule déclenchée par ces chemins :
  - rejouée après le rebase sur main (#108, #109), base jetable avec les 103 migrations ;
  - `npm test` : 1 239 réussis, 0 échec, 6 sautés ;
  - `tsc` : propre ;
  - `npm run lint` : 0 erreur ; un seul avertissement, dans `public/practice/python-worker.js`, déjà présent ;
  - `npm run build` : vert.
- **Captures** : 1440 et 390, deux thèmes. Elles ont été prises avec le CV fictif du labo (21 lignes en anglais), mis dans `lib/cv/demo.ts` le temps des captures puis remis ; ce CV n'est pas commité.

## À confirmer par Ben

1. **Le PDF déposé sur `/cv` n'est que lu.** Comme avant, il n'est pas enregistré comme document du copilote (Réglages › Copilote). L'ancien bouton « Déposer mon CV » renvoyait vers Réglages ; la zone de dépôt lit le PDF ici, sans le garder. Si le copilote doit aussi le joindre aux candidatures, il faut le déposer dans Réglages.
2. **« Proposer les fiches » reste grisé en démonstration** et quand toutes les lignes ont déjà une proposition. Le libellé, lui, ne change pas.
3. **Deux repères de plus que le labo.** Le labo ne montrait que ● « à relire » et ✓ « prête ». La page ajoute une horloge pour « en file » et un drapeau pour « à voir » (quota, pause, abonnement, échec ; le détail est en tête de la fiche). L'ancienne liste affichait ces états ; sans repère, ils disparaîtraient de la page.
4. **L'onglet Raconter n'a pas de compteur**, comme dans le labo : il rassemble cinq rubriques différentes.

## À tester par Ben après le déploiement

Sur son vrai CV :

- ouvrir une ligne à relire (●) et garder / écarter une proposition dans chaque onglet ;
- Échap ;
- Exporter › Imprimer ou PDF ;
- Remplacer le CV › Relire mon CV déposé ;
- sur son iPhone, ouvrir une ligne et vérifier que la fiche monte du bas.
