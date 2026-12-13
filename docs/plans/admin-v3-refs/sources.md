# Admin v3, sidebar : sources

Tout a été lu le 13/12/2026, sans compte ni connexion : docs et changelogs officiels, billets signés,
démos publiques, et le code des projets ouverts (API GitHub, au commit noté dans le lien). Le code HTTP
est celui obtenu ce jour-là ; `check.py --live` le rejoue. Une page absente de ce fichier n'a pas été lue ;
pour les projets ouverts, les fichiers voisins lus au même commit sont nommés sous le tableau.
Le document principal renvoie aux lignes ci-dessous par leur identifiant (ex. `[LI1]`).

Trois façons de lire, notées dans la dernière colonne : **doc** (texte officiel), **code** (fichier lu au
commit du lien), **mesure** (page ouverte dans un Chromium sans fenêtre, dimensions relevées dans le DOM).
Une largeur ou une hauteur qui n'est ni dans le code ni mesurée est notée « non trouvé » dans la grille.

## Produits fermés (docs, changelogs, démos publiques)

| Id | Lien | Code | Ce qui a été lu |
| --- | --- | --- | --- |
| ST1 | https://docs.stripe.com/dashboard/basics | 200 | doc : navigation du Dashboard (bloc principal, « Shortcuts » épinglés et récents, « Products », « More »), touche `?`, sélecteur de compte et bac à sable |
| ST2 | https://docs.stripe.com/dashboard/search | 200 | doc : recherche globale et ses filtres |
| ST3 | https://docs.stripe.com/sandboxes/dashboard/manage | 200 | doc : bandeau et sélecteur de bac à sable |
| LI1 | https://linear.app/changelog/2024-12-18-personalized-sidebar | 200 | doc + image : fenêtre « Customize sidebar » (quatre modes par entrée, style de pastille) |
| LI2 | https://linear.app/changelog/unpublished-collapsible-sidebar | 200 | doc : sidebar repliable (touche `[`, clic sur la bordure, palette de commandes) |
| LI3 | https://linear.app/changelog/2019-11-11-new-sidebar | 200 | doc : sections repliables une à une, état mémorisé |
| LI4 | https://linear.app/changelog/2026-01-22-customize-your-navigation-in-linear-mobile | 200 | doc : barre du bas personnalisable au téléphone |
| LI5 | https://linear.app/now/how-we-redesigned-the-linear-ui | 200 | billet signé de l'équipe design + images « After » : alignements de la sidebar, hiérarchie atténuée |
| LI6 | https://linear.app/docs/inbox | 200 | doc : raccourci `G` puis `I`, ce que compte la pastille de l'Inbox |
| LI7 | https://linear.app/docs/favorites | 200 | doc : favoris dans la sidebar, `O` puis `F` |
| VE1 | https://vercel.com/changelog/new-dashboard-navigation-available | 200 | doc + image : onglets horizontaux remplacés par une sidebar redimensionnable et masquable |
| VE2 | https://vercel.com/changelog/dashboard-navigation-redesign-rollout | 200 | doc : sidebar par défaut pour tous, mêmes liens au niveau équipe et projet, barre flottante au téléphone |
| VE3 | https://vercel.com/changelog/quickly-navigate-the-dashboard-with-shortcuts | 200 | doc : palette `⌘K` |
| RE1 | https://resend.com/docs/dashboard/logs | 200 | image officielle de l'écran Logs : dix entrées à plat, sélecteur d'équipe en haut |
| RE2 | https://resend.com/changelog/keyboard-shortcut-visibility | 200 | doc : raccourcis affichés dans l'interface (`F`, `A`) |
| CL1 | https://clerk.com/changelog/2026-11-23-dashboard-sidebar | 200 | doc + vidéo : la sidebar remplace les onglets du haut ; repli par bouton ou `[`, ouverture temporaire au survol |
| CL2 | https://clerk.com/changelog/2026-12-08-redesigned-overview | 200 | doc : vue d'ensemble refaite (quatre chiffres qui pilotent le graphique) |
| AT1 | https://attio.com/help/reference/attio-101/introduction-to-navigating-attio | 200 | doc + images : les six zones de la sidebar, « expandable and collapsible », aide par `?` |
| AT2 | https://attio.com/help/reference/productivity-collaborating/navigating-your-workspace | 200 | doc : entrées, favoris en dossiers, six listes au plus par défaut, `/` recherche, `⌘K` actions rapides |
| ME1 | https://demo.mercury.com/dashboard | 200 | mesure : démo publique, sidebar, tiroir au téléphone |
| ME2 | https://demo.mercury.com/transactions | 200 | mesure : en-tête de page, filtres, table |

## Projets ouverts (code lu au commit du lien)

| Id | Lien | Code | Ce qui a été lu |
| --- | --- | --- | --- |
| SH1 | https://github.com/shadcn-ui/ui/blob/c666d3cf934de461faf5ebfb24717cf06ab3bbd5/apps/v4/registry/new-york-v4/ui/sidebar.tsx | 200 | code : largeurs, modes de repli, raccourci, cookie, pastille, squelette, tiroir |
| SH2 | https://ui.shadcn.com/view/new-york-v4/sidebar-07 | 200 | mesure : bloc de démonstration, ouvert puis replié en rail |
| PO1 | https://github.com/polarsource/polar/blob/a7f6951c44793a2f1a5358db4269f01a31340f80/clients/apps/web/src/components/Layout/Dashboard/DashboardSidebar.tsx | 200 | code : sept entrées à plat, sélecteur d'organisation en bas, palette |
| PO2 | https://github.com/polarsource/polar/blob/a7f6951c44793a2f1a5358db4269f01a31340f80/clients/packages/ui/src/components/ui/sidebar.tsx | 200 | code : largeurs, raccourci |
| PO3 | https://github.com/polarsource/polar/blob/a7f6951c44793a2f1a5358db4269f01a31340f80/clients/apps/web/src/components/Dashboard/navigation.tsx | 200 | code : entrées, sous-entrées de l'entrée active, seule pastille (Finance) |
| PO4 | https://github.com/polarsource/polar/blob/a7f6951c44793a2f1a5358db4269f01a31340f80/clients/apps/web/src/components/Layout/Dashboard/DashboardNavigation.tsx | 200 | code : dans les réglages, la liste est remplacée par une sous-liste groupée, avec un lien de retour |
| SU1 | https://github.com/supabase/supabase/blob/6cf74b7e208c3682e80d6fc0046357675a48177d/apps/studio/components/interfaces/Sidebar.tsx | 200 | code : rail, groupes séparés par des filets, menu « Sidebar control » à trois modes |
| SU2 | https://supabase.com/changelog/34794-dashboard-updates-240225-070425 | 200 | doc : préférences d'ouverture partagées à parts presque égales entre les utilisateurs, d'où le réglage |
| SU3 | https://github.com/orgs/supabase/discussions/33670 | 200 | discussion officielle : annonce de la nouvelle navigation, images jointes par les participants |
| SU4 | https://github.com/supabase/supabase/blob/6cf74b7e208c3682e80d6fc0046357675a48177d/apps/studio/state/shortcuts/registry.ts | 200 | code : `Mod+K`, suites `G` puis lettre |
| PH1 | https://github.com/PostHog/posthog/blob/91bf421c3992a75773e7b2a5194978f76b57fa22/frontend/src/layout/panel-layout/panelLayoutLogic.tsx | 200 | code : largeurs, repli mémorisé, poignée de redimensionnement |
| PH2 | https://posthog.com/blog/accidentally-launched-new-ui | 200 | billet signé + image : rail de cinq entrées « par question posée », accueil « ce qui demande mon attention » |
| PH3 | https://posthog.com/blog/redesigned-nav-menu | 200 | billet signé du designer : pourquoi le menu a été refait (trop de produits pour une liste) |
| DU1 | https://github.com/dubinc/dub/blob/d491d094ff6d0285916338ce9df27a21690df4e8/apps/web/ui/layout/sidebar/sidebar-nav.tsx | 200 | code : rail 64 px + panneau 240 px, zones qui glissent, pastilles prévues |
| DU2 | https://dub.co/changelog/new-sidebar-nav | 200 | doc : passage de la barre du haut à la sidebar, et pourquoi |
| DU3 | https://dub.co/changelog/new-app-sidebar | 200 | doc + image : seconde version, rail et panneau |
| DU4 | https://github.com/dubinc/dub/blob/d491d094ff6d0285916338ce9df27a21690df4e8/apps/web/ui/layout/sidebar/sidebar-usage.tsx | 200 | code : bloc d'usage en bas, alerte à 90 %, paiement échoué |
| DU5 | https://github.com/dubinc/dub/blob/d491d094ff6d0285916338ce9df27a21690df4e8/apps/web/ui/layout/sidebar/app-sidebar-nav.tsx | 200 | code : les zones et leurs sections titrées, Échap qui revient des réglages |
| CA1 | https://github.com/calcom/cal.com/blob/ae027bb70e694e2d2c44569f398d6cbcee0389b1/apps/web/modules/shell/SideBar.tsx | 200 | code : largeur selon l'écran, bas de sidebar |
| CA2 | https://github.com/calcom/cal.com/blob/ae027bb70e694e2d2c44569f398d6cbcee0389b1/apps/web/modules/bookings/components/UnconfirmedBookingBadge.tsx | 200 | code : la seule pastille, absente à zéro, lien vers la liste filtrée |
| MI1 | https://github.com/midday-ai/midday/blob/51587319f26a0ffaa9dfccab1920373cb65689b7/apps/dashboard/src/components/sidebar.tsx | 200 | code : rail 70 px qui s'ouvre au survol par-dessus le contenu |
| MI2 | https://midday.ai/ | 200 | mesure : aperçu du produit sur la page d'accueil (rail d'icônes) |
| PL1 | https://github.com/makeplane/plane/blob/221acb411d57bb108a92b4c5c4dc672d6bc2d812/apps/web/components/sidebar/resizable-sidebar.tsx | 200 | code : largeur réglable, disparition complète, aperçu au survol |
| PL2 | https://github.com/makeplane/plane/tree/221acb411d57bb108a92b4c5c4dc672d6bc2d812/apps/admin | 200 | code : back-office d'instance (six entrées, rail, aide et repli en bas) |
| PA1 | https://github.com/mfts/papermark/blob/ed19717ec02a1ac79aecf5569159aa9d2d869312/components/sidebar/app-sidebar.tsx | 200 | code : entrées, jauges d'usage en bas, barre du bas au téléphone |
| PX1 | https://github.com/plausible/analytics/tree/9e2c4467f8ca404a6fb510db16949a4aa6e73c3b | 200 | code : pas de sidebar au tableau de bord, seulement dans les réglages |
| PX2 | https://plausible.io/plausible.io | 200 | mesure : démo publique, barre du haut seule |

Fichiers voisins lus au même commit, sans ligne à eux (ils portent les cases « densité », « en-tête de page »
et « téléphone » de la grille) :

- Polar : `NavList.tsx`, `navigationSettings.tsx`, `Layout/DashboardLayout.tsx`, la mise en page du tableau de bord.
- Supabase : `NavigationBar.utils.tsx`, `MobileNavigationBar.tsx`, `LayoutHeader.tsx`, `ProjectLayout/index.tsx`,
  `FloatingMobileToolbar.tsx`, la primitive `ui/sidebar.tsx`.
- PostHog : `navbar/NavBar.tsx`, `NavBarFooter.tsx`, `NavBarResizeHandle.tsx`, `styles/base.scss`, `Shortcuts/shortcuts.ts`.
- Dub : `main-nav.tsx`, `page-content/page-content-header.tsx`, `workspace-dropdown.tsx`, `packages/ui/src/table/table.tsx`.
- Cal.com : `navigation/Navigation.tsx`, `NavigationItem.tsx`, `useBottomNavItems.ts`, `Kbar.tsx`.
- Midday : `main-menu.tsx`, `mobile-menu.tsx`, `header.tsx`, `team-dropdown.tsx`, `tables/transactions/empty-states.tsx`.
- Plane : `sidebar-wrapper.tsx`, `sidebar-toggle-button.tsx`, `packages/constants/src/sidebar.ts`, `store/theme.store.ts`,
  `power-k/config/`, `notification-app-sidebar-option.tsx`.
- Papermark : `nav-main.tsx`, `nav-user.tsx`, `components/ui/sidebar.tsx`, `layouts/app.tsx`, `mobile-bottom-nav.tsx`.
- Plausible : `layout_view.ex`, `components/layout.ex`, `templates/layout/site_settings.html.heex`, `nav-menu/top-bar.tsx`.

## Règles de design et bibliothèques d'écrans

| Id | Lien | Code | Ce qui a été lu |
| --- | --- | --- | --- |
| NN1 | https://www.nngroup.com/articles/vertical-nav/ | 200 | article signé : quand la navigation verticale vaut mieux, ses règles (à gauche, visible, pas derrière des icônes) |
| PR1 | https://primer.style/product/components/nav-list/ | 200 | système de design de GitHub : groupes, filets, quatre niveaux au plus, compteur en fin de ligne |
| MO1 | https://mobbin.com/glossary/sidebar | 200 | page publique de Mobbin : variantes relevées (tiroir, rail), quand ne pas mettre une destination fréquente dans un tiroir |
| MO2 | https://mobbin.com/explore/web | 200 | page publique : seules les catégories sont visibles ; les écrans détaillés demandent un compte |

## Inaccessibles ou non retenus

| Id | Lien | Code | Pourquoi |
| --- | --- | --- | --- |
| X1 | https://linear.app/docs/keyboard-shortcuts | 404 | page absente ; les raccourcis cités viennent des pages LI2, LI6, LI7 |
| X2 | https://vercel.com/docs/dashboard-features | 404 | page absente ; rien n'est dit ici des largeurs ni des hauteurs de Vercel |
| X3 | https://docs.stripe.com/dashboard/keyboard-shortcuts | 404 | page absente ; aucune image de la sidebar de Stripe trouvée dans la doc |
| X4 | https://resend.com/docs/dashboard/introduction | 404 | aucune page de Resend ne liste les entrées : la liste vient de l'image RE1, peut-être datée |
| X5 | https://refero.design/search?q=sidebar | 200 | coquille vide sans script ni compte : rien de lisible, rien retenu |
| X6 | https://mobbin.com/explore/web/ui-elements/sidebar | 404 | adresse devinée, absente ; les écrans de Mobbin sont derrière un compte |
| X7 | https://atlassian.design/components/navigation-system/ | 200 | page vide sans script : non lue |
| X8 | https://developer.apple.com/design/human-interface-guidelines/sidebars | 200 | page vide sans script : non lue |
| X9 | https://manual.raycast.com/ | 200 | Raycast est un lanceur de bureau : pas de tableau de bord web à sidebar, non retenu comme référence |
| X10 | https://polar.sh/docs/introduction | 200 | aucune image de la sidebar dans la doc de Polar ; la référence est lue dans le code (PO1 à PO3) |
| X11 | https://dub.co/help/article/quickstart | 404 | page absente |
| X12 | https://posthog.com/docs/new-to-posthog/navigation | 404 | page absente |

Non ouverts du tout, connexion exigée : les tableaux de bord eux-mêmes de Stripe, Linear, Vercel, Resend,
Clerk, Attio, Polar, Supabase, PostHog, Dub, Cal.com, Midday, Plane et Papermark. Pour eux, tout vient des
docs, des images officielles ou du code. LinkedIn n'a pas été lu.

## Ce que le code ne dit pas

- Polar : le composant sait se replier (`⌘B`, rail de 3 rem), mais la mise en page du tableau de bord
  marchand le monte ouvert en dur ; lu dans le code, pas essayé.
- PostHog : le code lu (PH1) est celui du menu d'avant la refonte de novembre 2026 ; le rail de cinq entrées
  (PH2) est décrit par le billet et son image, pas par le code.
- Supabase : l'image SU3 est une pièce jointe d'un participant à la discussion officielle ; elle recoupe le
  code SU1 (groupes sans titre séparés par des filets), son auteur n'a pas été vérifié.
- Hauteurs « mesurées » : relevées dans un Chromium sans fenêtre à 1440 et 390 px de large, zoom 100 %.
