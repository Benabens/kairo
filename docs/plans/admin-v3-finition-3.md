# Admin v3, finition 3 : responsive (390 / 768 / 1024 / 1440) et accessibilité

Branche `loop/admin-v3-finition-3`, partie de `origin/main` = `aa039c38` (finition 1 fusionnée par #273, barre #271,
mouvement #272). Brief : `~/.cowork-bridge/loop/etat/kairo/briefs/admin-v3-finition-3.md`. **Dernier lot de l'admin v3**
(consigne de Ben du 14/12 : « responsive et a11y si nécessaire », puis on arrête la boucle).

## Objectif

Chaque section de `/admin` utilisable au téléphone, à la tablette et au clavier seul, WCAG 2.1 AA sans bloquant.
Audit d'abord, outillé ; on ne corrige que le sérieux (violation axe sérieuse ou critique, défilement horizontal,
piège à focus, parcours clavier coupé, cible au doigt sous 24 px). Le reste est écrit ici, pour Ben.

## Critère de fin

- Banc `bench/check_a11y.py` rouge sur le code d'avant, vert après (0 violation axe sérieuse ou critique, 0 défilement
  horizontal, parcours clavier complet).
- `tsc`, `eslint`, `npm test`, `npm run build` verts ; bancs lot 5, barre, pages, mouvement, états verts.
- `prelaunch` complet sur `/admin` (0 bloquant) ; `docs/ADMIN.md`, `docs/CHANTIERS.md`, `CLAUDE.md`, `docs/REGLES.md` à jour.
- PR vers main « feat(admin): admin v3, responsive et accessibilité », relecture et fusion par l'orchestrateur.

## Étapes

1. Banc d'audit écrit, passé sur le code d'avant (`a11y-report-avant.json`). **Fait.**
2. Tableau des constats ci-dessous, gravité, décision. **Fait.**
3. Tests d'abord : `badgeFigure` (« 99+ ») dans `admin-nav.test.mts`, rouge puis vert. **Fait.**
4. Corrections (le sérieux seulement). **Fait.**
5. Banc « après », bancs existants, captures, `design-critique`. **Fait** (15/12).
6. Docs (ADMIN, CHANTIERS, CLAUDE, REGLES, DESIGN), revue du diff (`mp-code-review`), `prelaunch`, PR. **Fait** (15/12).

## L'outil

- **axe-core 4.14** (règles `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`). **Pas une dépendance du dépôt** : il n'y est pas,
  et le brief interdit d'en ajouter une sans le dire. Le banc lit `KAIRO_AXE_JS`, par défaut une copie posée hors du dépôt
  (`mkdir /tmp/fin3-axe && cd /tmp/fin3-axe && npm i axe-core@4`), injectée dans la page. Sans ce fichier, les contrôles
  axe sont dits « ignorés » et les contrôles écrits à la main tournent quand même.
- **Contrôles écrits à la main** (le reste du banc) : défilement horizontal, blocs larges dans leur cadre, cibles au doigt
  (avec l'exception d'espacement de 2.5.8 : cercle de 24 px centré sur la cible, sans toucher une autre cible ; une ligne
  du registre entière répond au doigt), texte sous 12 px, barre du bas, titres, régions, tableaux, contrastes de **tout
  texte visible** (couleurs calculées ramenées en sRGB par un canevas, fond opaque des ancêtres, thèmes sombre et clair,
  pastilles et boutons éteints compris), contrastes d'interface (anneau de focus `--accent`, bord de champ `--field-line`),
  lien d'évitement, focus visible, focus après un changement de section, raccourcis dans un champ, pièges à focus (palette,
  feuille « Plus », menu Compte, confirmation de Santé), rail au doigt, zoom 200 %, espacement du texte, couleurs forcées.
- Base locale, données inventées, Chromium sans fenêtre ; 36 analyses axe (8 pages × 4 largeurs + palette ×2, feuille, menu).

## Audit : constats sur le code d'avant (`a11y-report-avant.json`, 241 OK, 35 échecs)

Gravité : **bloquant** (empêche une tâche), **gênant** (la rend pénible ou fausse pour un groupe), **mineur** (écart
sans effet sur la tâche). Décision : **corrigé** ici, ou **noté** (pour Ben, hors du périmètre « sérieux » du brief).

| # | Constat (mesure) | Critère | Gravité | Décision |
| --- | --- | --- | --- | --- |
| 1 | axe `label-content-name-mismatch` **sérieux**, 74 nœuds sur 25 analyses : le texte visible n'est pas dans le nom lu. Lignes Argent et IA (« Argent » et « 1 » collés : `Argent1` contre « Argent, 1 paiement refusé ») ; bouton « Chercher ou agir » (le rappel `⌘K` est du texte) ; bouton du compte (les initiales `PR` sont du texte ; en rail, à 768, elles sont tout le libellé visible) ; même défaut dans la feuille « Plus » | 2.5.3 Label in Name (A) | gênant (commande vocale : « clique Argent 1 » ne trouve rien) | **corrigé** : une espace entre libellé et pastille (sans rendu dans la ligne en flex) ; rappel de touche et initiales dessinés en CSS (`content: attr(…)`), plus du texte du bouton. Noms lus inchangés |
| 2 | axe `color-contrast` **sérieux** : libellés de colonne du registre empilé (≤ 787 px), `--ink-4` sur la ligne ouverte (`--bg-raised`) = **4,16:1** | 1.4.3 (AA) | gênant | **corrigé** localement (`--ink-3`, 4,99:1, `admin-comptes.css`). **Le défaut vient d'un token global** : `--ink-4` sur `--bg-raised` = 4,16:1 et sur `--bg-card` = 4,48:1 en sombre. `tokens.css` n'est pas touché (il sert toute l'app) : **pour Ben** |
| 3 | Pas de lien d’évitement : 12 arrêts de tabulation (marque, recherche, 7 sections, retour, compte, repli ; 15 sur Santé avec ses 3 ancres) avant la page, sur chaque page | 2.4.1 Bypass Blocks (A) | gênant (parcours clavier rallongé à chaque page) | **corrigé** : « Aller au contenu », premier arrêt, visible au focus, mène à la colonne (`#adm-contenu`, `tabindex="-1"`) |
| 4 | Changer de section par **G + lettre** (et par la palette) laisse le focus sur `<body>` : la tabulation suivante repart du haut du document | 2.4.3 Focus Order (A) | gênant (parcours clavier coupé) | **corrigé** : au changement de chemin, si le focus est perdu, il va au `h1` de la nouvelle page une fois arrivée (pas au titre du squelette). Un focus posé par la personne (lien de la barre suivi au clavier, champ) ne bouge jamais |
| 5 | Fiche d'un compte au téléphone : le panneau passe devant la barre du bas (z 50 > 10, bien), mais sa fin n'a pas de marge pour le trait de geste (`safe-area-inset-bottom`) | 1.4.10 / confort | mineur | **corrigé** (une ligne, fichier déjà touché pour le n° 2) |
| 6 | Cibles au doigt entre 24 et 44 px à 390 : adresses du registre (20 px, mais la ligne entière de 44 px répond), adresses d'Argent et d'IA (17-18 px, espacées de plus de 24 px), « Ouvrir Sentry » (16 px, espacé) ; aucune sous 24 px une fois l'exception d'espacement appliquée | 2.5.5 (AAA), 2.5.8 (2.2 AA) | mineur | **noté** : conforme à 2.5.8 par l'espacement ; 44 px partout demanderait de refaire la densité des listes (refonte visuelle, interdite) |
| 7 | Texte de 11 à 11,9 px : pastilles, `⌘K`, initiales, en-têtes de tableaux (`th`), marques de Santé, sous-textes des chiffres (`--fs-*` des tokens) | aucun critère WCAG (taille) | mineur | **noté** : tailles des tokens, communes à l'app ; contrastes de ces textes ≥ 4,5:1 mesurés |
| 8 | Tableaux sans légende ni nom : 4 dans Argent, 4 dans IA, 1 dans Santé, 1 dans la fiche (les `th` ont leur portée ; le titre de section les précède) | 1.3.1 (bonne pratique) | mineur | **noté** |
| 9 | Fiche d'un compte : `<aside>` sans nom (une région « complémentaire » anonyme à côté de « Administration ») | 1.3.1 (bonne pratique) | mineur | **noté** |
| 10 | Rail (641-920 px) au doigt : pas de bulle à l'appui long ; chaque entrée a son nom lu et une ligne de 44 px | 2.5 / 1.3.3 | mineur | **noté** : le brief admet « libellés accessibles » ; une bulle à l'appui long serait une animation et un geste nouveaux |
| 11 | Palette, feuille « Plus » : modales nommées (`aria-modal`), piège à focus juste (Tab, Maj+Tab), Échap rend le focus ; le fond n'est pas `inert` | 2.4.3 / 4.1.2 | mineur | **noté** : `aria-modal` + piège suffisent aux lecteurs d'écran ; `inert` demanderait de toucher la palette partagée |
| 12 | `?` avec un accord G armé : la palette s'ouvre, l'accord restait armé dans la barre (désarmé ensuite par Échap, donc sans effet mesurable) | 2.1.4 | mineur | **corrigé** (reprise n° 6 du brief, fichier déjà touché) |
| 13 | Raccourcis d'une lettre (`G` + lettre, `J`/`K` du registre, `?`) | 2.1.4 Character Key Shortcuts (A) | — | **conforme** : muets dans un champ (mesuré : « gsj?k » s'écrit dans la recherche de Comptes, ni navigation, ni curseur, ni palette), muets fenêtre ouverte et avec ⌘/Ctrl/Alt ; « ? » les liste. Ils ne se coupent pas (le critère accepte « actifs seulement hors saisie ») |
| 14 | Défilement horizontal : **0 px** sur les 8 pages × 4 largeurs, au zoom 200 % (1280 → 640 px CSS) et avec l'espacement du texte de 1.4.12 ; les tableaux larges défilent dans leur cadre | 1.4.10, 1.4.12 | — | **conforme** |
| 15 | Contrastes de tout le texte visible à 1440, sombre et clair : minimum 4,91:1 (sombre), 4,82:1 (clair) ; anneau de focus `--accent` ≥ 5,1:1 sur chaque fond ; boutons éteints exemptés (2,86:1 et 2,35:1) | 1.4.3, 1.4.11 | — | **conforme** (sauf n° 2) |
| 16 | Bord de champ `--field-line` : 3,38 à 4,18:1 (sombre), 3,56 à 3,98:1 (clair) | 1.4.11 | — | **conforme** |
| 17 | Un seul `h1` par page, aucun trou de titres, une `main`, `lang="fr"`, navigations nommées sans doublon exposé (la barre du bas et la barre latérale ne sont jamais exposées ensemble) | 1.3.1, 2.4.6, 3.1.1 | — | **conforme** |
| 18 | Couleurs forcées : points et pastilles visibles, focus visible dans la barre ; Santé dit l'état en mots (« À l'heure », « En retard »), pas par la couleur seule ; la courbe d'Argent a sa légende et son tableau | 1.4.1, 1.1.1 | — | **conforme** |
| 19 | Mouvement réduit (lot 2) : revérifié par le banc du mouvement | 2.3.3 | — | **conforme** |
| 20 | Résultat d'un geste : `role="status"` (fait) et `role="alert"` (raté), `aria-busy` pendant (fiche, suppression) | 4.1.3 | — | **conforme** |

## Corrections (le sérieux, plus deux lignes dans des fichiers déjà ouverts)

- `components/admin/admin-sidebar.tsx` : espace entre libellé et pastille ; `kbd` et initiales en `data-*` ; « ? » désarme
  l'accord ; le glissement de la colonne extrait d'`applySide` (`glideContent`, reprise n° 4) ; les hooks sortis dans
  `admin-sidebar-hooks.ts` (reprise n° 4) : `useCurrentAnchor` (l'observateur se débranche après 10 s si les titres
  n'arrivent pas, reprise n° 2) et `useFocusAfterNav` (n° 4 ci-dessus). 666 → 635 lignes.
- `lib/admin/nav.ts` : `badgeFigure` (« 99+ »), testé (reprise n° 3).
- `app/admin/layout.tsx` : lien « Aller au contenu », colonne `#adm-contenu` (`tabindex="-1"`).
- `styles/admin-shell.css` : le lien d'évitement (aucune animation), `::before` du rappel de touche et des initiales,
  pas d'anneau sur la colonne ni sur un `h1` qui reçoit le focus par programme.
- `styles/admin-comptes.css` : `.acc-m-label` en `--ink-3` ; marge `safe-area` au pied de la fiche au téléphone.
- `styles/admin-shell.css` (Web Interface Guidelines, après coup) : au téléphone, `scroll-padding-bottom` = barre du bas +
  `safe-area` : un élément atteint au clavier défile au-dessus de la barre, jamais dessous.
- Reprise n° 5 : `--adm-pulse` écrit dans `DESIGN.md` § Motion (boucle propre à l'admin, gardée hors de `tokens.css`).
- Reprise n° 7 (trois façons de dire « sans trajet ») : laissée. Ce sont trois portées distinctes (`<html>` avant la première
  image, un élément, la feuille ouverte au clavier) ; les fondre touche au banc du mouvement sans gain pour la personne.
- Relecture (`mp-code-review`) : `useFocusAfterNav` compare au chemin déjà vu (le double effet du Strict Mode passait pour
  une navigation en développement) ; garde-fou du banc en `grep -F`, sur `.next/server` ET `.next/static`.

## Banc lui-même : un vrai défaut trouvé en route

`docs/plans/admin-lot-5/bench/run.sh` passait l'environnement de l'app par `$APP_ENV` (tableau bash : seul `env` restait).
Sans `app/.env.local` dans le worktree, c'était invisible ; celui de ce worktree (copié à sa création) pointe la prod. Le
15/12 entre 10:03 et 10:07, l'app du banc a donc demandé quatre liens de connexion à Supabase de **prod** pour l'adresse du
propriétaire (tous refusés, statut 500 ; aucune page atteinte, aucune écriture). Corrigé : `"${APP_ENV[@]}"`,
`DEV_SKIP_AUTH=false` posé, garde-fou qui arrête le banc si l'app compilée ne vise pas le faux Supabase, serveur orphelin
arrêté au nettoyage. Les journaux d'auth de prod n'ont pas pu être relus (lecture refusée par le mode auto).

## design-critique (captures du banc « après »)

Focus visible partout (anneau d'accent), aucun débordement au zoom 200 %, la barre du bas ne cache rien, la fiche au
téléphone garde sa marge basse. Deux mineurs, laissés : au zoom 200 % la rangée de filtres de Comptes défile dans sa bande
sans l'indiquer (« En per… » coupé au bord) ; à 390 « Voir comme… » de la fiche finit en ellipse (le nom lu reste entier).
Écarts au brief assumés : tableaux sans légende propre (le titre de section les précède), fond des modales non `inert`
(`aria-modal` + piège vérifiés), « 99+ » visible n'est pas mot pour mot dans le nom lu (au-delà de 99 seulement).

Aucune migration, aucune RPC, aucun appel de plus, aucune animation, rien dans `components/shell/**` ni `tokens.css`.

## Pour Ben (rien d'autre ne bloque)

- **Token global** : `--ink-4` (sombre) sur `--bg-raised` = 4,16:1 et sur `--bg-card` = 4,48:1. L'admin le contourne ;
  l'app l'utilise ailleurs (à mesurer page par page avant de le relever d'un ou deux points de clarté).
- Mineurs notés ci-dessus (n° 6 à 11) : aucun ne bloque une tâche ; à reprendre seulement si un retour le demande.
