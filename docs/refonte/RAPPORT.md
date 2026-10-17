# Refonte UX « Kravio » — rapport (17/10/2026, branche `ux-refonte-kravio`, TEST)

Demande de Ben : « refonte de l'UX de Kairo sur ce modèle, me propose / me montre avant de déployer quoi que ce soit ».
Référence : `design-refs/refonte/reference-kravio-crop.jpg`. **Rien n'est déployé, rien n'est fusionné, aucune migration.**

## Ce qu'il faut regarder

- **Le labo** : `mockups/labo-refonte/index.html` (servi en http : `cd mockups/labo-refonte && python3 -m http.server 8871`,
  puis http://127.0.0.1:8871/). Pour chaque écran : la référence, l'actuel, la refonte en clair, la refonte en sombre,
  ordinateur et 390 px, ⤢ en grand. Puis sept décisions (ci-dessous) et « Exporter mes choix ».
- **Les captures** : `docs/refonte/captures/{actuel,refonte-clair,refonte-sombre}/<écran>-{1440,390}.png`.
- **L'app en local** : `cd app && npx next dev -p 3141` sans `.env.local` (données de démonstration) ; le thème se change
  dans la carte du compte (bas de la sidebar) ou dans Réglages › Apparence.

## Ce qui a changé (code)

| Zone | Avant | Après |
|---|---|---|
| Thème | sombre seulement | sombre par défaut + **clair fidèle à la référence** (`tokens.css` › `:root[data-theme="light"]`, `lib/theme.ts`, script inline sans flash, clé localStorage `kairo-theme`) |
| Sidebar | logo, 5 liens, scan, profil | logo, **recherche ⌘K**, sections **Navigation · Analyse · Support** (petites capitales), **Pipeline déplié par étape** (effectifs, lien vers la colonne), carte du compte (avatar, nom, e-mail, badge Owner, menu : thème, Réglages, Aide, déconnexion) |
| Topbar | sélecteur d'espace, recherche, Scanner | **fil d'Ariane « Stages / Aujourd'hui »**, sélecteur d'espace (menu verre, gardé), Scanner, **cloche** (actions en retard + du jour, vers le tableau), Réglages |
| Aujourd'hui | Échéances / Ce qui t'attend / Réseau / À trier | **tableau de bord** : « Bonjour 👋 », 3 cartes de chiffres à courbe (à regarder · envoyées cette semaine · taux de réponse), graphique des jours (signaux 70+ ou candidatures, 7 / 14 jours, barre active, repère à la moyenne, infobulle), colonne **Activité** (Aujourd'hui · Hier · 7 jours, recherche), **tableau des candidatures en cours** (tri, filtre par étape, échéance en clair) + onglet **Échéances** ; le bloc Réseau reste |
| Inbox, Pipeline, fiche, Réglages | — | même langage par les tokens : rayon 12, cartes bordées, Réglages en cartes, colonnes du Pipeline sur l'inset en clair ; **barre de filtres de l'Inbox inchangée** |
| Pipeline | — | `/pipeline?col=<étape>` (depuis la sidebar) montre et signale la colonne |
| Réglages | — | section **Apparence** (interrupteur partagé `Switch`) |

Fichiers : `app/src/lib/{theme,theme-client,dashboard}.ts`, `components/shell/{sidebar,topbar}.tsx`, `components/today/today.tsx`,
`components/ui/icons.tsx`, `styles/tokens.css`, `app/globals.css` (bloc « REFONTE » + shell réécrit), `lib/data*.ts`
(série des signaux par jour : `fetchDashboardSeries`, lue au serveur, seules les dates voyagent), `(shell)/page.tsx`, `layout.tsx`.
Tests : `lib/__tests__/dashboard.test.mts` (séries, taux, prochaines actions, fil d'activité, chemins SVG).

## Rien d'inventé

Chaque chiffre vient d'une date réelle : `appliedAt` (envoyées), statut + `lastContactAt` (réponses), `scrapedAt` des signaux 70+
(courbe « À regarder » et graphique), journaux `activity` + scans + signaux arrivés depuis le dernier passage (Activité),
`nextActionFor` (prochaine action, échéance, cloche). Sans donnée : « — », « aucune candidature envoyée », « rien de nouveau ».
Le prénom de « Bonjour » vient de la session (Google) ; par magic link, c'est « Bonjour » tout court — jamais déduit de l'e-mail.

## Écarts volontaires à la référence (une ligne chacun)

1. **Contraste** : les gris de la référence (≈ #a6a6a8, 2,4:1) sont relevés à ≥ 4,5:1 (mesures : `docs/refonte/contrastes.txt`).
2. **Cases à cocher du tableau** retirées : aucune action de lot sur les candidatures, une case sans action serait un décor.
3. **« Priority »** devient le score (chiffre toujours donné) ; l'étape porte son point de couleur.
4. **« 2h left »** devient « 2 j restants / aujourd'hui / en retard de 3 j » : Kairo raisonne en jours.
5. **Un seul sélecteur de période**, sur le graphique (7 ou 14 jours réels) ; pas de « ⋯ » sans menu derrière.
6. **Sidebar** : item actif = carte claire bordée (la barre accent d'avant disparaît) ; la recherche quitte la topbar pour la sidebar ;
   le sélecteur d'espace (menu verre) reste dans la topbar — la référence n'a pas d'espaces.
7. **Cloche** = compteur des actions du jour, pas un centre de notifications.
8. **Sombre par défaut** (la référence est claire) — décision 1 du labo.
9. **Mobile** : la référence n'en a pas ; rail d'icônes, cartes empilées, tableau réduit à Entreprise · Score · Échéance.
10. **Capitales** dans les titres de section de la sidebar : contraire à DESIGN.md (« capitales réservées aux badges ») — gardées pour la
    fidélité, décision 3 du labo.

## Décisions à prendre (labo, export en Markdown)

1. Thème par défaut : sombre (proposé) / clair fidèle.
2. Accent du thème clair : encre foncée (fidèle) / périwinkle Kairo.
3. Titres de section de la sidebar : petites capitales / casse normale / sans titres.
4. Salutation : « Bonjour Benjamin 👋 » / sans l'emoji / « Aujourd'hui » + date.
5. Étapes du Pipeline dans la sidebar : repliées hors du Pipeline (proposé) / toujours dépliées / pas d'étapes.
6. Cloche : avec compteur (proposé) / sans cloche / ni cloche ni engrenage.
7. Densité du tableau de bord : aérée (référence) / dense (Kairo).

Hors labo, à dire : le badge « Owner » de la carte du compte (pour un compte public, le plan Free / Pro n'est pas dans le
store : à ajouter au bootstrap si on garde la carte) ; « Candidatures » et « Sources » de la section Analyse mènent aux sections
de Réglages (pas d'écran d'analyse propre aujourd'hui).

## Mesures

- `tsc` 0 erreur · `eslint` 0 avertissement · `npm test` 741 / 741 · `next build` OK (17/10, sans `.env.local`).
- Captures : 5 écrans × 2 thèmes × 2 largeurs, 0 débordement horizontal réel à 390 px (l'alerte de l'Inbox et de la fiche est
  un lien de titre rogné par `overflow: hidden`, déjà là avant la refonte).
- Console : un avertissement d'hydratation sur les `useId` du logo apparaît en dev à la première requête qui suit une
  modification de source (Turbopack recompile entre le rendu serveur et le client) ; il était là avant la refonte (capture
  « actuel », fiche) et disparaît sur un serveur chaud. Le script de thème vit dans `<body>` : dans `<head>`, il le déclenchait à chaque fois.
- Contrastes clair / sombre sur le rendu : `docs/refonte/contrastes.txt`.

## Ce que Ben doit tester

- Ouvrir le labo, parcourir les 5 écrans (ordinateur et mobile), faire les 7 choix, exporter.
- En local : basculer le thème (carte du compte, Réglages › Apparence), vérifier que le choix survit au rechargement.
- Aujourd'hui : cliquer une carte de chiffres (Inbox / Pipeline), survoler les barres, changer de série et de période,
  filtrer l'activité, trier et filtrer le tableau, ouvrir une rangée (fiche), l'onglet Échéances.
- Sidebar : déplier les étapes du Pipeline, cliquer une étape (la colonne se signale), le menu du compte (Échap le ferme).
- Topbar : la cloche (mène au tableau), le fil d'Ariane, 1 / 2 / 3 pour changer d'espace.

## Suite si Ben valide

Appliquer ses choix (CSS / DOM du labo → code), repasser `prelaunch`, puis PR vers main et déploiement — pas avant son feu vert.
