# Fiche d'une offre, ⌘K, adresses `/offres/<id>` — rapport (21/10/2026)

Brief de Ben (relayé par Cowork, 21/10) : « Je veux que cette UX soit mieux, là c'est pas beau. Je veux pouvoir
Cmd+clic et que ça ouvre la fiche, mais dans une nouvelle fenêtre. » Branche `fiche-ux`, **aucune migration**.

## Ce qui change

- **Texte des annonces rendu** (`lib/annonce-text.ts`, pur, 12 tests) : Markdown des reprises Indeed (JobSpy :
  échappements `\-` défaits, gras, italique, intertitres, puces, liens), HTML des pages carrières (lu balise par balise,
  `script` / `style` / `iframe` jetés), texte brut. Rendu en éléments React, **jamais de HTML inséré** ; un lien ne sort
  que vers le web ou un e-mail, dans un nouvel onglet. Les deux défauts de JobSpy vus sur la capture sont réparés
  (« **About the program**Our… » = intertitre collé au texte ; « … Application*** Each… » = première puce collée).
  Le texte de l'employeur n'est jamais réécrit : **« H ave » est une coquille de l'annonce de Goldman Sachs elle-même**
  (vérifié en base), elle reste.
- **Chaque offre a sa page `/offres/<id>`** : la fiche en page complète, partageable, qui marche au rechargement ; lue
  sous la RLS (une offre privée ou réservée ne se lit pas par son adresse : prouvé à deux comptes, `tenancy-rest`) ;
  titre de l'onglet « intitulé — entreprise » ; offre introuvable : dit dans le shell.
- **Clic simple** = la fiche en fenêtre, comme avant, mais l'adresse devient `/offres/<id>` ; Échap, ×, retour arrière
  la ferment ; avancer la rouvre ; j / k dans l'Inbox remplacent l'adresse (pas d'historique empilé).
  **Cmd / Ctrl / Maj + clic, molette, « Ouvrir dans un nouvel onglet »** = la page complète dans un nouvel onglet :
  partout, une offre est un vrai `<a href>` (Inbox, Aujourd'hui — meilleures offres, où j'en suis, échéances,
  Repostuler, agenda, tâches de « À faire » posées sur une offre, marque « déjà postulé » —, Pipeline — cartes,
  archivées, file « À envoyer » —, Échéances, Courrier, fiche contact, entretien, historique par entreprise, ⌘K).
  Au clavier : Entrée = la fiche, Cmd / Ctrl + Entrée = nouvel onglet.
- **Fiche refaite** (commune à la fenêtre et à la page) : titre, puis entreprise et lieu, puis l'état de l'offre
  (« Retirée » devient un encadré court, plus une section) ; à droite la note, les propriétés (+ espace, publiée) et les
  actions, **collantes pendant qu'on lit l'annonce** ; au téléphone, le titre d'abord (avant : le score puis 900 px plus
  bas le titre), propriétés sur deux colonnes. En-tête de la fenêtre : espace / « Signal » ou « Candidature », copier le
  lien, page complète, Annonce, Fermer. Une candidature garde le texte de l'annonce replié en bas.
- **⌘K** : une ligne par offre (note alignée, titre rogné, entreprise · lieu, espace s'il n'est pas celui de l'écran),
  annonces retirées dans leur groupe sous les ouvertes, marquées « Retirée » ; Cmd + Entrée = nouvel onglet ; pied
  « ↵ ouvrir la fiche · ⌘↵ nouvel onglet ».

## Captures avant / après

`docs/fiche/captures/` (1440 et 390, sombre et clair ; fixtures : la vraie annonce Goldman Sachs en Markdown
JobSpy, retirée, et une annonce Greenhouse en HTML).

| | Avant | Après |
|---|---|---|
| ⌘K « goldma » | `avant-1440-dark-cmdk.jpg` | `apres-1440-dark-cmdk.jpg`, `apres-1440-dark-cmdk-intern.jpg` |
| Fiche Goldman (fenêtre) | `avant-1440-dark-goldman.jpg`, `-desc` | `apres-1440-dark-goldman.jpg`, `-desc`, clair : `apres-1440-light-goldman.jpg` |
| Fiche Greenhouse (HTML) | `avant-1440-dark-stripe-desc.jpg` | `apres-1440-dark-stripe-desc.jpg` |
| Téléphone | `avant-390-dark-goldman.jpg`, `avant-390-dark-cmdk.jpg` | `apres-390-dark-goldman.jpg`, `apres-390-dark-cmdk-intern.jpg` |
| Page `/offres/<id>` | — | `apres-1440-dark-page-op-041.jpg`, `apres-390-dark-page-op-042.jpg` |

## Critique de l'écran d'avant (design-critique)

L'information était là ; la lecture non. Ce qui attirait l'œil en premier après le titre était l'encadré accent
« Pourquoi ce score », pas l'entreprise (en `ink-3` sous un titre de deux lignes). L'en-tête de la fenêtre était vide
(« Annonce » et ×), alors que DESIGN.md y prévoyait le contexte. « Retirée » prenait une section entière (titre + deux
paragraphes) avant la raison de la note. La description était illisible (Markdown brut). Au téléphone, la colonne méta
passait avant tout : le titre arrivait sous le pli. ⌘K : hauteur fixe de 38 px pour un texte qui passait à la ligne
(chevauchement), note et espace dans une même étiquette qui se cassait, aucune trace de l'état « retirée ».
Ce qui marchait et reste : la densité, la colonne méta façon Linear, les actions empilées, le callout de la note.

## L'adresse de la fiche : pourquoi l'historique natif

Premier essai : `history.pushState` « prévenu » (Next 15 l'intègre à son routeur). Mesuré : à chaque ouverture, une
requête RSC `GET /offres/<id>` partait et **la page de l'offre remplaçait l'Inbox sous la fenêtre**, puis `GET /inbox`
au retour. Cause (trace à la pile asynchrone, `app-router-instance.js`) : une restauration d'adresse arrivant pendant
qu'une action serveur est en vol (la fiche en lance trois à l'ouverture) marque la file « à rafraîchir », et Next
recharge tout l'arbre de l'adresse courante. L'entrée est donc écrite par l'historique natif (`History.prototype`) :
pour Next, l'écran reste celui du dessous (même arbre, même `usePathname`, aucun remontage), et les actions serveur
sans revalidation ne réécrivent pas l'adresse (vérifié). Au rechargement, Next sert la vraie route `/offres/[id]`.
Cas durcis après relecture : une fiche rouverte pendant qu'un retour arrière est en vol (Échap puis Entrée très vite)
attend la fin du retour avant d'écrire son adresse ; si l'écran change sous une fiche (lien « Toutes les échéances » du
Parcours), elle se ferme ; revenir sur l'entrée d'une fiche ne la rouvre que sur l'écran d'où elle venait, sinon la page
complète se charge. Limite connue : une action serveur qui revaliderait la page (aucune aujourd'hui dans la fiche)
ramènerait l'adresse à l'écran du dessous, la fenêtre restant ouverte — pas de mauvaise page, une adresse moins précise.

## Accessibilité (WCAG 2.1 AA, accessibility-review)

- Vrais liens : l'offre a un nom accessible (son intitulé ; ⌘K et file « À envoyer » : intitulé, entreprise, note,
  état). Une rangée garde UN arrêt de tabulation (la rangée ; le lien étiré est `tabindex=-1`, toujours listé par le
  lecteur d'écran) ; ses boutons restent au-dessus du lien (vérifié au point près).
- Clavier : Entrée / Espace = la fiche, Cmd / Ctrl + Entrée = nouvel onglet, Échap ferme et rend le focus ; ⌘K garde sa
  navigation (flèches, Entrée) ; j / k / s / e / o de l'Inbox, 1 / 2 / 3 de la topbar et « n » vérifiés.
- Structure : la fenêtre est nommée par le titre de l'offre (`aria-labelledby`, plus « Fiche de l'offre ») ; les
  propriétés sont une liste de définitions (`dl`) au lieu de `label` sans champ ; titres de l'annonce en `h4` (fenêtre)
  et `h3` (page, sous un `h1`) ; « Annonce » garde son nom quand elle devient une flèche sous 480 px.
- Contrastes : uniquement des tokens existants (`ink`, `ink-2`, `ink-3`, `ink-4` sur `bg-panel`, `bg-inset`) dans les
  combinaisons déjà mesurées par DESIGN.md ; puces en `ink-4` (décoratives).
- Cibles tactiles : boutons existants (≥ 44 px en `pointer: coarse`) ; les icônes de l'en-tête sont des `.iconbtn`.

## Bonus : le plafond de Goldman Sachs

`apply_limits.py` ne lit pas « Each applicant has the opportunity to apply to up to 4 separate business / location
combinations in any given recruiting year » — **et c'est la règle du module** : un plafond par période n'est pas lu.
La file « À envoyer » et le serveur du copilote comptent TOUTES les candidatures parties chez l'employeur, sans date, et
le serveur refuse au-delà ; lu comme un plafond tout court, il bloquerait à tort la saison suivante. Pas « simple »
au sens du brief : non ajouté, la phrase est épinglée dans `test_apply_limits.py` avec la raison. Pour le faire : compter
par saison de recrutement (date d'envoi) dans `employer-limit.ts` et le serveur, puis accepter « recruiting
year/season/cycle » et « business / location combinations ».

## Mesures et vérifications

- Rendu des annonces sur **650 annonces réelles** tirées au hasard en base (Indeed, Greenhouse, Lever, Talentsoft, pages
  maison) : 60 ms en tout (2 ms la plus lente), aucune vide ; restent seulement des caractères que l'employeur a lui-même
  échappés (« \* British Columbia… »), rendus tels quels.
- CI rejouée en local (CI GitHub en panne de facturation) : app 1 066 tests, tsc, eslint (1 avertissement préexistant
  sur main, `public/practice/python-worker.js`), `next build` ; bout en bout à deux comptes (app 44, scraper 50) ;
  scraper ruff + 2 533 tests.
- Playwright sur le build de production (fixtures) : 27 étapes vertes, aucune erreur de page — clic / Échap / retour /
  avancer, j / k, Cmd + clic, molette, menu contextuel (le point cliqué est bien le lien), Cmd + Entrée (Inbox, ⌘K,
  Aujourd'hui), ⌘K retirées dessous, page complète depuis la fenêtre, Échap puis Entrée aussitôt, changement d'écran
  sous une fiche, rechargement, introuvable, Pipeline (clic, Cmd + clic, **glisser-déposer toujours bon**), Échéances,
  raccourcis existants (j / s / o de l'Inbox, 1 / 2 / 3, « n »).
- Audit prelaunch : **prêt, 0 🔴, 0 🟠**, trois 🟡 (`docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-10-21-fiche.md`).

## Relectures (mp-code-review, deux axes)

- **Spec** : rien de cassé côté raccourcis ni glisser-déposer. Relevé et corrigé : **régression Mon CV** (le texte de
  l'annonce arrive désormais brut ; Mon CV en tirait mots-clés et famille de poste → `annonceText`, testé) ; marque
  « déjà postulé » et tâches de « À faire » restées des boutons (→ liens) ; deux courses de l'adresse (→ durcies, voir
  plus haut). Gardé et dit : la règle Goldman non ajoutée (raison ci-dessus), ⌘K sans saut d'écran, titre → fiche,
  texte de l'annonce replié sur une candidature.
- **Standards** : corrigés — DESIGN.md (« méta d'abord » contredisait « le titre d'abord »), cible tactile du fil de la
  page, poids 450 → 500, largeur en dur, `AgendaTarget` qui recopiait `OfferLink`, clavier dupliqué (`openOnKey`),
  `SPACE_LABEL` en trois copies (→ `SPACE_LABELS`), `TitleLink` mort, lecture de page hors de `pageRead`, intertitres
  de l'annonce au même niveau que « Description » sur la page (→ toujours `h4`). Laissés (jugements) : la lecture de
  l'élément choisi de cmdk dans le DOM (plus robuste qu'un `value` contrôlé), un composant « rangée d'offre » qui
  regrouperait lien étiré + gestes (sept rangées, à faire si une huitième arrive).

## Décisions prises (à confirmer par Ben)

1. **Inbox : le titre mène à la fiche**, plus à l'annonce d'origine (DESIGN.md disait « titre = vrai lien vers
   l'annonce »). Sinon Cmd + clic sur le titre ouvrirait l'annonce, pas la fiche. L'annonce : bouton ↗, touche « o »,
   bouton « Annonce » de la fiche. Idem dans Aujourd'hui, le Pipeline et la fiche contact.
2. **⌘K n'emmène plus vers l'Inbox ou le Pipeline** (ni ne change d'espace) : la fiche s'ouvre par-dessus l'écran où
   tu étais, le retour arrière y ramène.
3. Offre introuvable : la page le dit dans le shell, mais le statut HTTP reste 200 (le shell a un `loading.tsx` : le
   flux est parti avant le `notFound()`) ; `noindex` posé par Next.
4. Une tâche de « À faire » posée sur une offre est un lien vers sa fiche ; les autres (préparation d'entretien) restent
   des boutons.

## Ce que Ben doit tester (en prod, après déploiement)

1. ⌘K « goldma » : une ligne par offre, la Core Quant Strats retirée sous les ouvertes, marquée ; Entrée = fiche,
   Cmd + Entrée = onglet.
2. Ouvrir cette fiche : description lisible (intertitres, puces, plus de `**` ni de `\-`), encadré « Retirée ».
3. Inbox : Cmd + clic sur une ligne → onglet avec la page de l'offre ; clic simple → fenêtre, l'adresse change ;
   bouton retour du navigateur → elle se ferme. Clic droit sur une ligne → « Ouvrir le lien dans un nouvel onglet ».
4. Recharger une page `/offres/<id>`, copier son lien (icône chaîne) et l'ouvrir ailleurs.
5. Pipeline : glisser une carte d'une colonne à l'autre ; Cmd + clic sur une carte.
6. Téléphone : ouvrir une fiche (titre d'abord), ⌘K (via la recherche).

## Skills

Utilisées : impeccable (registre produit, règles), design-critique (écran d'avant), no-slop-ui, accessibility-review,
ux-copy (libellés : « Annonces retirées », « ↵ ouvrir la fiche · ⌘↵ nouvel onglet », « Offre introuvable », « Copier le
lien de la fiche »), mp-tdd (seams : `annonceBlocks`, adresses `/offres/<id>`, tri des retirées ; rouge → vert),
mp-resolving-merge-conflicts (rebase sur les cinq PR de la nuit), mp-code-review (deux axes, ci-dessus), prelaunch
(audit ciblé, 0 🔴).
