# Admin v3, sidebar : recherche (étape 1)

Écrit le 13/12/2026. Suite de `docs/plans/admin-v2-recherche.md`, qu'il complète sans le refaire : la v2
(cinq onglets, palette ⌘K, PR #258 à #267) est en prod depuis le 12/12. Demande de Ben du 13/12 : une vraie
navigation en **sidebar**, sur le modèle des meilleures pages d'administration de SaaS de 2026.
Ce document est la base de l'étape 2 (labo de trois sidebars franches) et de l'étape 3 (refonte de `/admin`).
Aucun code applicatif, aucune migration.

**Comment lire.** Les crochets (`[LI1]`, `[SU2]`…) renvoient à `admin-v3-refs/sources.md` : une affirmation,
une source lue, avec son lien, son code HTTP et la date. Les images citées sont dans `admin-v3-refs/`,
légendées dans `captures.md`. « n.t. » = non trouvé dans ce qui a été lu : ni inventé, ni estimé à l'œil.
Aucun tableau de bord n'a été ouvert derrière une connexion : tout vient des docs, des images publiées par
les éditeurs, de deux démos publiques et du code des projets ouverts. Les exemples chiffrés des schémas
sont fictifs. Contrôle : `python3 docs/plans/admin-v3-refs/check.py`.

## 1. Références avec une sidebar, réellement vues

Dix-sept lignes : seize produits dont la sidebar a été lue, et un contre-exemple. Trois niveaux de preuve :
**code** (constantes lues au commit), **mesure** (démo publique ouverte sans compte, dimensions relevées
dans le DOM), **doc** (textes, images et vidéos officiels, billets signés ; pas de dimension).

| Référence | Preuve | Pourquoi elle compte ici | Capture |
| --- | --- | --- | --- |
| Stripe Dashboard [ST1-ST3] | doc | la référence du back-office d'argent : épinglés et récents dans la sidebar | aucune image trouvée |
| Linear [LI1-LI7] | doc, images | entrée visible « seulement si pastille », pastille nombre ou point, sidebar qui s'efface | `04-linear-personnaliser.webp`, `05-linear-refonte.webp` |
| Vercel [VE1-VE3] | doc, image | a remplacé ses onglets horizontaux par une sidebar début 2026 : notre cas exact | `06-vercel-navigation.webp` |
| Supabase Studio [SU1-SU4] | code, doc | trois modes de repli au choix, point de couleur sans nombre | `13-supabase-groupes.webp` |
| PostHog [PH1-PH3] | code, billets | fin 2026 : rail de cinq entrées et accueil « ce qui demande mon attention » | `12-posthog-accueil.webp` |
| Resend [RE1, RE2] | doc, image | la sidebar la plus nue : dix entrées à plat, aucun compteur | `07-resend-logs.webp` |
| Clerk [CL1, CL2] | doc, vidéo | a remplacé ses onglets par une sidebar le 23/11/2026 ; second niveau par « Back » | `08-clerk-sidebar.webp` |
| Attio [AT1, AT2] | doc, images | la plus riche : groupes repliables, favoris, recherche et actions séparées | `09-attio-sidebar.webp`, `10-attio-table.webp` |
| Mercury [ME1, ME2] | mesure | seule sidebar d'un produit fermé mesurée au pixel ; back-office d'argent d'un fondateur | `01-mercury-transactions.webp`, `02-mercury-telephone.webp` |
| Polar [PO1-PO4] | code | abonnements pour indépendants, sept entrées à plat : le plus proche de Kairo | aucune image dans la doc |
| Dub [DU1-DU5] | code, doc, image | deux colonnes (rail + panneau) ; passé de la barre du haut à la sidebar | `11-dub-rail-panneau.webp` |
| Cal.com [CA1, CA2] | code | une seule pastille, exemplaire | aucune |
| Midday [MI1, MI2] | code, mesure | rail qui s'ouvre au survol ; outil de gestion d'un fondateur seul | `14-midday-rail.webp` |
| Plane [PL1, PL2] | code | a un vrai back-office d'instance, six entrées | aucune |
| Papermark [PA1] | code | sidebar encastrée, barre du bas au téléphone | aucune |
| shadcn/ui [SH1, SH2] | code, mesure | le composant que Polar, Supabase et Papermark reprennent : les constantes de fait | `03-shadcn-ouverte-rail.webp` |
| Plausible [PX1, PX2] | code, mesure | contre-exemple : un seul écran, pas de sidebar | `15-plausible-sans-sidebar.webp` |

Non retenus, dits dans `sources.md` : Raycast (lanceur de bureau, pas de tableau de bord web), Refero (rien
de lisible sans compte), Mobbin (seule la page de glossaire est publique [MO1] ; les écrans demandent un
compte [MO2]). Deux textes de règles ont été lus en plus : NN/g sur la navigation verticale [NN1] et le
composant de navigation de GitHub [PR1].

## 2. Grille d'anatomie

Largeurs en px, ouverte / repliée. Les colonnes « tables, détail » et « vides, chargement » sont souvent
« n.t. » : hors des fichiers lus. Elles ne sont pas remplies de mémoire.

| Référence | Largeur | Sections et groupes | Compteurs et pastilles | Repli | Clavier | Haut et bas de sidebar | En-tête de page | Densité | Tables, détail | Vides, chargement | Téléphone |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Stripe | n.t. | bloc principal de 5 (Home, Balances, Transactions, Customers, Product catalog), puis « Shortcuts » (épinglés et récents), « Products », « More » ; titres de groupe | n.t. | n.t. | `?` liste les raccourcis ; recherche à filtres | haut : sélecteur de compte et bacs à sable (bandeau quand on y est) ; bas : n.t. | n.t. | n.t. | listes filtrables et exportables ; clic sur la ligne = page de détail | n.t. | application mobile à part |
| Linear | n.t. | 2 ou 3 entrées personnelles, puis groupes titrés repliables un à un (Workspace, Favorites, Your teams) ; chaque entrée : toujours, si pastille, dans « plus », jamais | non lus de l'Inbox ; nombre ou point au choix ; disparaît quand tout est lu | `[`, clic sur la bordure, palette ; état des groupes mémorisé | `G` puis `I`, `O` puis `F`, palette | haut : espace, recherche, créer ; bas : aide | nom de la vue, options d'affichage à droite, rangée de filtres | n.t. ; alignements revus un à un | liste, fiche, panneau de propriétés à droite | n.t. | barre du bas personnalisable |
| Vercel | n.t., redimensionnable | à plat (Overview, Deployments, Logs, Analytics, Speed Insights, Observability, Firewall…), chevron pour les sous-menus ; mêmes liens au niveau équipe et projet | n.t. | masquable | `⌘K` ; `F` dans le champ « Find… » | haut : équipe et offre, « Find… » ; bas : n.t. | sélecteur de projet, fil d'Ariane, onglets de page | n.t. | n.t. | n.t. | barre flottante en bas, pour une main |
| Supabase | 208 / 48 | 4 groupes sans titre séparés par des filets | point rouge ou orange de 8 px, étiquette « New » ; jamais de nombre | menu en bas : ouverte, repliée, ouverte au survol (défaut, par-dessus le contenu) ; mémorisé | `Mod+K` ; `G` puis lettre ; raccourci rappelé dans l'infobulle | rien en haut (marque, projet, recherche, compte sont dans une barre de 44 à 48 px) ; bas : réglage du repli | barre du haut, puis menu de produit de 256 à 512 px | entrée 32, icône 20 | n.t. | n.t. | barre de 48 px, feuille, barre d'outils flottante (sous 768) |
| PostHog | 215 / 45 (code d'avant refonte), redimensionnable | fin 2026 : rail de 5 entrées « par question » (Home, Chats, Analytics, People, Products), libellé sous le pictogramme | aucun dans la sidebar ; le compte est sur l'accueil (« For you today ») | `⌘B` ou `[`, double clic sur la poignée ; mémorisé | `⌘K` | bas : réglages et compte ; état du service seulement en cas d'incident | n.t. | icône 16 ; hauteur n.t. | n.t. | n.t. | panneau en superposition sous 992 |
| Resend | n.t. | 10 entrées à plat, aucun titre | aucun (image) | n.t. | raccourcis écrits dans l'interface (`F`, `A`) | haut : équipe ; bas : compte | titre seul, puis une ligne de filtres ; aide et doc à droite | n.t. | 4 colonnes, filets, couleur réservée au code de réponse, temps relatif | n.t. | n.t. |
| Clerk | n.t. | 7 entrées (Users, Agents, Organizations, Protect, Features, Billing, Developer) ; second niveau : « Back » puis les pages de la section sous un petit titre | n.t. dans la sidebar ; cloche dans l'en-tête | bouton en haut ou `[` ; repliée, elle s'ouvre au survol, le temps du survol | `⌘K` « Find » | haut : application, bouton de repli, « Find » ; bas : espace et offre | fil d'Ariane, titre, environnement à droite | n.t. | listes avec pages enfants | une image, une phrase, un bouton, un lien doc | n.t. |
| Attio | n.t., repliable | 8 entrées fixes, puis groupes titrés repliables (Favorites en dossiers, Records, Lists : 6 au plus par défaut, Chats) | non lus sur la boîte de notifications, à côté de la recherche | « expandable and collapsible » ; le geste : n.t. | `/` recherche, `⌘K` actions, `n` `t` `c`, `?` aide et raccourcis | haut : espace (réglages, inviter, déconnexion dedans), recherche ; bas : n.t. | titre, actions à droite, puis vue, tri, filtre | n.t. | table dense, compte en pied | n.t. | n.t. |
| Mercury | 220 / pas de repli vu | 3 entrées, filet, 7 entrées, filet, « Bookmarks » (pages épinglées) ; sous-entrée seulement sous l'entrée active | « 11 » sur Tasks, gris, sans fond ; étiquette « New » | non vu | n.t. | haut : organisation et offre, bascule de produit ; bas : rien ; recherche et compte dans la barre du haut | titre 28, ligne de filtres (vues, date, mot clé, montant), 3 chiffres | entrée 30 sur un pas de 36, texte 16 | en-tête 40, lignes 51 | n.t. | même sidebar en tiroir de 220 |
| Polar | 224 / 48 (repli coupé dans la mise en page lue) | 7 à plat (Overview, Catalog, Customers, Analytics, Sales, Finance, Settings) ; sous-entrées sous l'entrée active ; Settings remplace la liste, avec retour | une seule : message non lu, sur Finance | `⌘B` prévu | `⌘K`, `⌘B` | haut : marque, notifications, recherche ; bas : aide, doc, organisation (et bac à sable) | titre 24, pas de fil | entrée 32, icône 15 | panneau de détail à droite, 320 à 440 | n.t. | tiroir de 288 sous 768 |
| Dub | 304 = rail 64 + panneau 240 | panneau à sections titrées (Insights, Library) ; les réglages sont une zone à part avec retour | prévues dans le code, aucune branchée | pas de bouton ; le panneau disparaît s'il n'y a pas de zone | Échap revient des réglages | rail : marque et espace en haut, aide et compte en bas ; panneau : bloc d'usage en bas (alerte à 90 %, paiement échoué) | barre de 48 à 64, titre 18, contrôles à droite, filtres dessous | entrée 32, ligne de table 44 (calculé) | table à sélection, pagination en pied | vide centré, squelettes | tiroir sous 1024, fond flouté |
| Cal.com | 56 puis 224 selon l'écran | 4 entrées | une seule : réservations à confirmer ; orange ; absente à zéro ; mène à la liste filtrée | aucun repli manuel | `⌘K` avec suites de lettres | bas : page publique, copier le lien, Settings | n.t. | entrée 32 | n.t. | squelette de libellé | barre du bas fixe : 3 entrées et « More » |
| Midday | 70, puis 240 au survol | 10 à plat, sous-menus dont « Create new » | n.t. | survol seulement, par-dessus le contenu ; rien de mémorisé, pas de raccourci | `⌘K` « Find anything… » | bas : équipe | barre de 70 : recherche, notifications, compte | entrée 40, sous-entrée 32 | détail en panneau latéral | titre, phrase, un bouton | tiroir à gauche |
| Plane | 250, réglable de 236 à 350 ; back-office : 288 / 70 | navigation personnalisable ; back-office : 6 entrées, description en infobulle | puce des non lus, absente à zéro | disparition complète ; aperçu au survol du bord, refermé après 500 ms ; mémorisé | `⌘B` ; `g` puis lettre | back-office : aide et bouton de repli en bas | n.t. | n.t. | n.t. | n.t. | repli automatique, tiroir sous 768 |
| Papermark | 256 / 48 (composant shadcn) | 7 entrées ; couronne sur celles hors offre | aucun | `[` ; cookie de 7 jours | `[` | bas : jauges d'usage et bandeaux, masqués en rail | barre de 40 : bouton de repli, fil d'Ariane | entrée 32 | n.t. | n.t. | en-tête fixe et barre du bas (3 onglets et « More ») |
| shadcn/ui | 256 / 48 ; tiroir 288 | groupes à libellé (32 de haut, texte 12) | pastille de 20, chiffres à chasse fixe, masquée en rail | 3 modes (hors écran, rail, fixe), 3 variantes (collée, flottante, encastrée) ; cookie de 7 jours | `⌘B` | libres | hors composant | entrée 32, 28 ou 48 | hors composant | squelette de ligne fourni | tiroir sous 768 |
| Plausible | pas de sidebar | barre du haut ; une sidebar seulement dans les réglages (une douzaine d'entrées, « Back to stats ») | sans objet | sans objet | n.t. | sans objet | lien de retour, titre | entrée 36 | n.t. | n.t. | menu déroulant sous 1024 |

Repères qui en sortent : ouverte de 208 à 256 px (220 mesuré chez Mercury) ; rail de 45 à 70 px ; entrée par
défaut de 30 à 40 px, 32 le plus souvent ; tiroir de 220 à 288 px ; rupture entre 768 et 1024 px. La sidebar de l'app
Kairo (216 px, rail de 56, entrée de 38, texte 13,5) est dans ces fourchettes : rien à recalibrer.

## 3. Ce qui revient partout, ce qui distingue les meilleures

1. **Passer des onglets à la sidebar est le mouvement du moment, toujours pour la même raison : la liste
   grandit.** Dub (« support our growing product offering ») [DU2], Vercel début 2026 [VE1, VE2], Clerk le
   23/11/2026 (« the Configure tab grew into one long list ») [CL1]. NN/g : la navigation verticale laisse
   grandir sans redessiner et se parcourt plus vite qu'une barre [NN1].
   → chez nous : la sidebar se justifie par les sections qui arrivent (Support, Journal), pas par le goût.
2. **Peu d'entrées, à plat, dans l'ordre d'usage.** Cal.com 4, PostHog 5, Plane 6, Polar et Clerk 7,
   Resend 10 [CA1, PH2, PL2, PO1, CL1, RE1]. Les titres de groupe n'existent que là où les groupes sont
   mouvants (favoris, listes, équipes : Linear, Attio) [LI1, AT2] ; ailleurs un filet suffit (Supabase,
   Mercury) [SU1, ME2].
   → chez nous : sept entrées, deux filets, aucun titre de groupe, comme la sidebar de l'app.
3. **Une pastille dit qu'il y a quelque chose à faire, et disparaît à zéro.** Cal.com n'en a qu'une,
   absente à zéro, qui mène à la liste filtrée [CA2] ; Polar une seule [PO3] ; Linear laisse choisir nombre
   ou point et sait cacher une entrée tant qu'elle n'a pas de pastille [LI1] ; Supabase n'affiche qu'un
   point de couleur [SU1] ; Resend, Vercel et PostHog n'en ont aucune [RE1, VE1, PH2].
   → chez nous : un nombre = des choses à traiter ; un point = un état ; sinon rien. Cliquer une entrée à
   pastille ouvre la page sur ce qui est compté.
4. **Le repli est un rail de pictogrammes, avec un raccourci et un état mémorisé.** shadcn (rail de 48,
   `⌘B`, cookie) [SH1], Clerk (bouton ou `[`) [CL1], Linear (`[`) [LI2], Plane, PostHog [PL1, PH1]. Sur
   le survol, les avis se partagent : Supabase a constaté des préférences « presque à parts égales » entre
   ouverte, repliée et ouverte au survol, et en a fait un réglage [SU2].
   → chez nous : le mécanisme de l'app tel quel (`⌘\`, 216 vers 56, état posé avant le premier rendu,
   glissement de 190 ms au clic, instantané au clavier). L'ouverture au survol : au labo, éteinte par défaut.
5. **La recherche est la première ligne de la sidebar, et `⌘K` est partout.** « Find… » chez Vercel et
   Clerk, « Search » chez Attio, champ de tête chez Linear [VE1, CL1, AT1, LI5]. Pour aller à une section :
   `G` puis une lettre (Linear, Supabase, Plane) [LI6, SU4, PL1]. Les raccourcis s'apprennent parce qu'ils
   sont écrits : dans l'interface chez Resend [RE2], dans l'infobulle chez Supabase [SU1], sous `?` chez
   Attio et Stripe [AT1, ST1].
   → chez nous : le bouton « Actions rapides ⌘K » monte en tête de sidebar ; `G` puis lettre ; le raccourci
   écrit dans la bulle du rail.
6. **Le bas de la sidebar sert à l'identité et à la sortie, pas à naviguer.** Espace et offre chez Clerk,
   organisation chez Polar, équipe chez Midday, aide chez Linear, aide et repli dans le back-office de
   Plane [CL1, PO1, MI1, LI5, PL2].
   → chez nous : « Retour à Kairo », puis le compte. Rien d'autre.
7. **Un second niveau ne s'empile jamais : il se déplie sous l'entrée active, ou il remplace la liste.**
   Sous-entrées sous la seule entrée active chez Mercury et Polar [ME2, PO3] ; liste remplacée avec un
   « Back » chez Clerk, Polar (réglages) et Dub, où Échap revient [CL1, PO4, DU5]. GitHub tolère quatre
   niveaux mais demande de repenser la navigation avant [PR1].
   → chez nous : un seul niveau en v3. Si une page longue est découpée, ses parties ne se montrent que
   sous l'entrée active.
8. **L'en-tête de page est court et toujours le même : un titre, les actions à droite, une ligne de
   filtres, le contenu.** Mercury, Attio, Dub, Resend, Polar [ME2, AT1, DU1, RE1, PO1]. Le fil d'Ariane
   n'apparaît qu'avec de la profondeur (Clerk, Vercel, Papermark) [CL1, VE1, PA1].
   → chez nous : une seule rangée (titre et actions), la phrase-relevé dessous ; pas de fil d'Ariane ; la
   barre « Administration » d'aujourd'hui disparaît dans la sidebar.
9. **L'accueil répond à « qu'est-ce qui demande mon attention ? », pas « voici mes chiffres ».** PostHog a
   refait le sien ainsi fin 2026 : quatre chiffres, puis une liste priorisée avec son compte [PH2] ; Clerk,
   quatre chiffres qui pilotent le graphique [CL2] ; Midday ouvre sur une phrase (image 14).
   → chez nous : « Ce matin » a déjà cette forme. On la garde telle quelle et on la renomme.
10. **Au téléphone, deux écoles.** Le tiroir identique à la sidebar (Mercury, Polar, Dub, Midday, shadcn)
    [ME1, PO2, DU1, MI1, SH1], ou la barre du bas à trois ou quatre entrées et « Plus » (Cal.com, Papermark,
    Vercel, Linear) [CA1, PA1, VE2, LI4]. Mobbin et NN/g préviennent : une destination fréquente cachée dans
    un tiroir s'oublie [MO1, NN1].
    → chez nous : à trancher au labo (section 6). L'app, elle, ne fait ni l'un ni l'autre : elle garde un
    rail de 64 px jusqu'au téléphone. C'est la troisième réponse, et celle de la direction A.
11. **La sidebar s'efface devant le contenu.** Linear a atténué la sienne exprès [LI5] ; entrée active =
    un fond léger, jamais un aplat de couleur (images 01, 05, 07, 09).
    → chez nous : les tokens de l'app, sans rien ajouter. L'admin se reconnaît à son titre, pas à une couleur.
12. **Une sidebar n'est pas toujours la bonne réponse, et elle a un prix.** Plausible s'en passe [PX2] ;
    celle de Dub prend 304 px [DU1].
    → chez nous : 216 px au plus ; aucune entrée pour un bloc qui tient dans une page existante.

**Ce qui brille et qu'on ne copie pas.** La double colonne de Dub (faite pour plusieurs produits). Le rail
sans libellé de Midday et son ouverture au survol qui recouvre le contenu. Les jauges d'usage et les
incitations à payer en bas de sidebar (Dub, Papermark). Les étiquettes « New » (Mercury, Supabase). La
fenêtre de personnalisation (Linear, PostHog) : il n'y a qu'un utilisateur. Les sélecteurs d'espace,
d'équipe ou d'environnement : il n'y a rien à changer. La poignée de redimensionnement (Vercel, Plane,
PostHog). Le champ « que veux-tu faire ? » branché sur une IA en tête d'accueil (PostHog). L'illustration
dans un état vide (Clerk) : une phrase et un bouton suffisent.

## 4. Audit de la v2 au regard d'une sidebar

Lu sur les captures de `docs/plans/admin-lot-5/` (données de test), avec la grille de la skill
`design-critique`. Première impression : la v2 est lisible et sobre ; ce qui pèche est la navigation, pas
les écrans.

**Ce que les onglets horizontaux font mal.**

| Constat | Où | Gravité |
| --- | --- | --- |
| Trois rangées empilées avant le contenu (barre « Administration », titre, onglets) : environ 125 px à 1440, 165 px à 390 | partout | moyenne |
| Les onglets ne portent ni compte ni état : rien ne dit, depuis Comptes, que Santé est rouge ou qu'un paiement est refusé. Il faut revenir à « Ce matin » pour le savoir | partout | forte |
| Cinq libellés courts tiennent à 390. Un sixième et un septième (Support, Journal) partiraient dans un défilement horizontal dont la barre est masquée (`.adm-tabs`) : des sections invisibles | 390 | forte, bloque la suite |
| « Ce matin » tient dans une colonne de 900 px, à gauche d'un cadre de 1320 : 400 px vides à droite, pendant que la navigation se serre en haut | 1440 | faible |
| Santé empile sept blocs sur environ 2500 px à 1440 et 4700 px à 390, sans sommaire : les interrupteurs et les suppressions de compte sont sous la ligne de flottaison | Santé | forte |
| Le support est en trois morceaux : une ligne en bas de « À traiter », les suppressions et les suspensions au fond de Santé, « Écrire » et « Voir ses messages » dans la fiche | 3 pages | forte |
| Le journal des gestes d'admin est un pli de vingt lignes au pied de Comptes : introuvable si on ne sait pas qu'il est là | Comptes | moyenne |
| Les travaux en échec se rejouent à deux endroits (« Travaux à reprendre » dans IA, « Travaux en attente » dans Santé), avec le même pli au téléphone | IA, Santé | faible |
| « Retour à Kairo » et ⌘K sont dans une barre à part, loin des onglets : deux zones de navigation | partout | faible |

**À garder tel quel.** La phrase-relevé en tête de page. La file « À traiter », un geste par ligne. Le
registre des comptes en maître-détail (vues en puces gardées dans l'adresse, `j` / `k` / Entrée / Échap,
panneau de 440 px). La palette ⌘K et son chargement à la demande. Les gestes en trois temps : aperçu,
confirmation, journal. Le bandeau « Vue lecture seule ouverte ». Les règles pures de `lib/admin/*` : la
sidebar ne change aucune d'elles.

**Où va chaque bloc.**

| Bloc actuel | Onglet v2 | Section v3 |
| --- | --- | --- |
| Phrase-relevé, « À traiter », quatre chiffres | Ce matin | Vue d'ensemble, inchangé |
| Ligne « Support : ouvrir Gmail » | Ce matin | Support (la ligne devient un lien vers la section) |
| Registre, totaux, vues, recherche, fiche | Comptes | Comptes, inchangé |
| Journal des gestes (vingt lignes) | Comptes | Journal, en page entière |
| Cinq chiffres, courbe, « Ce qui a changé », « À surveiller », origine des abonnés, détail Stripe | Argent | Argent, inchangé |
| Parcours des inscrits | Argent | Argent (un bloc ne fait pas une section, voir 5) |
| Dépense face au plafond, par usage, les plus coûteux, au plafond, échecs par cause | IA | IA, inchangé |
| Travaux à reprendre (IA) ; Travaux en attente, échecs par cause, « Rejouer » (Santé) | IA et Santé | IA seulement ; Santé garde une ligne d'état de la file, avec un lien |
| Tâches du jour, marge de la base, lien Sentry | Santé | Santé |
| Interrupteurs | Santé | Santé, remontés juste sous les tâches |
| Suppressions de compte, comptes suspendus | Santé | Support |
| « Écrire », « Voir ses messages » | fiche d'un compte | restent dans la fiche ; Support y renvoie |
| Bouton ⌘K, « Retour à Kairo » | barre du haut | sidebar : tête et pied |

## 5. Arborescence recommandée

Sept entrées : les six imposées, plus **Journal**. Deux filets, aucun titre de groupe (constat 2).

| Entrée | Adresse | Ce qu'on y lit | Pastille | Aller à |
| --- | --- | --- | --- | --- |
| Vue d'ensemble | `/admin` | ce qui est à traiter, ce qui a bougé depuis hier, quatre chiffres | jamais : elle ferait doublon avec les autres | `G` `V` |
| *filet* | | | | |
| Comptes | `/admin/comptes` | le registre et la fiche | jamais : un registre n'est pas une file | `G` `C` |
| Argent | `/admin/argent` | revenu, mouvements, à surveiller, parcours des inscrits | nombre = paiements refusés | `G` `A` |
| IA | `/admin/ia` | dépense, usages, travaux à reprendre | nombre = travaux en échec ou bloqués ; point orange si la dépense passe 80 % du plafond (règle déjà écrite dans `lib/admin/morning.ts`) | `G` `I` |
| *filet* | | | | |
| Santé | `/admin/sante` | tâches du jour, interrupteurs, marge de la base | point rouge si le contrôle horaire a échoué ; orange si mode sobre ou recherche d'offres en retard ; jamais de nombre | `G` `S` |
| Support | `/admin/support` | voir ci-dessous | aucune sans migration ; ensuite nombre = suppressions arrêtées + courriers à reconnecter | `G` `P` |
| Journal | `/admin/journal` | les gestes d'admin, du plus récent au plus ancien | jamais | `G` `J` |

Règle des pastilles, sans exception : un nombre compte des choses à faire et disparaît à zéro ; un point
dit un état et disparaît quand tout va bien ; aucune pastille décorative. En rail, la pastille passe au
coin du pictogramme, comme dans l'app, et le raccourci se lit dans la bulle.

**Tête de sidebar.** « Kairo · Administration » (mène à la Vue d'ensemble), puis le bouton « Chercher ou
agir ⌘K » : la palette actuelle, inchangée. Pas de sélecteur : un seul propriétaire, un seul environnement.
**Pied de sidebar.** « Retour à Kairo », puis le compte (thème, déconnexion), puis le bouton de repli.
L'état de la prod n'y est pas répété : le point de l'entrée Santé le dit déjà, et il reste visible en rail.
**Clavier.** `⌘K` palette ; `⌘\` replier (le raccourci de l'app, jamais pendant une saisie) ; `G` puis
lettre ; `j` / `k` / Entrée / Échap dans le registre, inchangés ; `?` ouvre la liste dans la palette.

**Ce que la recherche justifie d'ajouter, et ce qu'elle ne justifie pas.**

- **Journal : oui.** La donnée existe (`admin_audit_recent`, tous les gestes : mois offerts, suspension,
  vue lecture seule, travail rejoué, interrupteur, suppression). C'est la troisième patte de « aperçu,
  confirmation, journal », aujourd'hui cachée au pied de Comptes. Un fondateur seul n'a pas de collègue
  pour lui dire ce qu'il a fait la veille. Coût : une page, un appel.
- **Réglages / Interrupteurs : non.** Quatre interrupteurs ne font pas une section. Clerk a fait le chemin
  inverse : chaque réglage rangé à côté de ce qu'il règle [CL1]. Ils restent dans Santé, à côté de l'état
  qu'ils coupent, et dans ⌘K.
- **Parcours des inscrits : non.** Un seul bloc, lu une fois par semaine, déjà dans Argent à côté de
  « D'où viennent les abonnés ». Une entrée pour un bloc, c'est l'erreur que Plausible évite [PX2].

**La section Support, précisément.** Rappel des décisions : le corps des messages n'est pas gardé en base,
et l'app ne lit jamais Gmail. La section ne peut donc pas être une boîte de réception : c'est l'endroit où
sont les **états de compte qui appellent une réponse** et les **gestes faits pour quelqu'un**.

| Bloc | Donnée existante | Ce qu'il montre | Geste |
| --- | --- | --- | --- |
| Messages du formulaire | aucune en base ; `SUPPORT_INBOX_HREF` (`lib/admin/support.ts`) | un lien « Ouvrir les messages dans Gmail », filtré sur le sujet du formulaire. Aucun compte : Kairo ne sait pas combien il y en a | lien |
| Suppressions de compte | `account_deletion` (240), lue par `admin_health` ; état par `deletionRows` (15 min) | « En cours » ou « Arrêtée », qui l'a demandée (la personne ou le propriétaire), depuis quand | ouvrir la fiche |
| Comptes suspendus | `account_block` (241), lue par `admin_health` | l'adresse, la raison, la date | « Rendre l'accès » (existe) |
| Gestes de support récents | `admin_audit_recent`, filtré | mois offerts, suspensions, vues lecture seule, suppressions : ce que j'ai fait, pour qui, quand | ouvrir la fiche |
| Trouver un compte | `admin_account_search` | adresse ou nom, puis « Écrire », « Voir ses messages », « Voir comme », « Offrir un mois » | gestes existants |
| Limite d'envoi du formulaire | `rate_limit_rule('support')` : 5 par heure | la règle, en une phrase | aucun |

Sans migration, la section coûte un appel (`admin_health`) plus un (`admin_audit_recent`). Ce qui
demanderait une migration **additive** (à lister ici, pas à écrire) :

1. une clé `support` dans `admin_overview()` (nombre de suppressions arrêtées, de courriers à reconnecter) :
   c'est elle qui donne sa pastille à Support sans second appel ;
2. une lecture gardée de `mail_gmail` (`reconnect`, `incident_started_at`, l'erreur en clair) : la table
   existe (177, 206), aucune fonction d'admin ne la lit. Bloc « Courrier à reconnecter » ;
3. une lecture gardée de `rate_limit_counter` pour la portée `support` : qui a atteint la limite dans
   l'heure. La table ne garde que la fenêtre courante : aucun historique possible sans table de plus ;
4. une table `support_message` **sans corps** (compte, date, traité ou non, identifiant du fil Gmail),
   écrite à l'envoi du formulaire : la seule façon de compter les messages à traiter. Compatible avec le
   choix de ne pas garder les corps, mais c'est une décision nouvelle de Ben, déjà écartée une fois en v2 ;
5. les e-mails que Kairo envoie et qui reviennent en erreur : aucune table d'événements aujourd'hui ; il
   faudrait un webhook et une table. Hors de cette refonte.

## 6. Trois directions pour le labo

Trois partis vraiment différents : ce qu'on garde ouvert en permanence (une liste, un rail, un arbre), et
ce que devient la navigation au téléphone (le rail de l'app, une barre du bas, un tiroir). Dans les schémas, les
nombres et les lignes sont des exemples fictifs.

### A. « La jumelle » : la sidebar de l'app, transposée

Principe : l'admin a la même sidebar que Kairo, au pixel près, avec ses sept entrées. S'inspire de la
sidebar de l'app (`components/shell/sidebar.tsx`), de Resend et Polar (liste à plat) [RE1, PO1], de Mercury
(filets, entrée active discrète) [ME2].

```
1440                                                            390
┌──────────────┬───────────────────────────────────────────┐   ┌────┬─────────────────┐
│ Kairo · Admin│ Vue d'ensemble                   [Actions]│   │ K  │ Vue d'ensemble  │
│ ⌕ Chercher ⌘K│ 2 points à traiter, rien d'autre n'a bougé│   │ ⌕  │ 2 points à      │
│ ▣ Vue d'ens. │                                           │   │ ▣  │ traiter…        │
│ ──────────── │ À traiter                                 │   │ ── │                 │
│ ◍ Comptes    │ · Paiement refusé · compte A      [Fiche] │   │ ◍  │ À traiter       │
│ € Argent   1 │ · 3 travaux d'IA en échec       [Rejouer] │   │ €¹ │ · Paiement      │
│ ✦ IA       3 │                                           │   │ ✦³ │   refusé        │
│ ──────────── │ Revenu    Abonnés    Inscrits    IA       │   │ ── │ · 3 travaux     │
│ ♥ Santé    ● │                                           │   │ ♥● │   en échec      │
│ ✉ Support    │                                           │   │ ✉  │                 │
│ ≡ Journal    │                                           │   │ ≡  │ Revenu  Abonnés │
│ ← Kairo    ◐ │                                           │   │ ←  │                 │
└──────────────┴───────────────────────────────────────────┘   └────┴─────────────────┘
                                                                le rail de 64 px de l'app,
                                                                pastilles au coin des pictogrammes.
```

- **Largeur** : 216 px, rail de 56 px ; à 920 px et moins, rail imposé de 64 px, téléphone compris
  (exactement ce que fait l'app) : ni tiroir, ni barre du bas.
- **Groupes** : aucun titre, deux filets. **Pastilles** : nombre à droite du libellé, point pour Santé.
- **Repli** : bouton au pied et `⌘\` ; état mémorisé à part de celui de l'app ; pas d'ouverture au survol.
- **En-tête de page** : une rangée (titre, actions), puis la phrase-relevé.
- **On gagne** : zéro apprentissage, des composants et des tokens déjà écrits, les pastilles lisibles d'un
  coup d'œil à toutes les largeurs, la place pour une huitième entrée.
- **On perd** : 216 px de largeur sur le registre (six colonnes : à vérifier au labo avec la fiche
  ouverte à 1280) ; rien n'est fait pour la longueur de Santé ; au téléphone, 64 px pris en permanence,
  un sixième de l'écran, sur des pages pensées pour 390.

### B. « Le rail » : toujours étroit, le contenu d'abord

Principe : un rail fixe de 72 px, pictogramme et libellé dessous, qui ne se déplie jamais ; la largeur
gagnée sert à un sommaire de page sur les écrans longs. S'inspire de PostHog fin 2026 (rail de cinq entrées
à libellé) [PH2], de Supabase et Midday pour l'étroitesse [SU1, MI1], de Cal.com et Papermark pour la barre
du bas [CA1, PA1].

```
1440                                                            390
┌──────┬───────────────────────────────────────────────────┐   ┌──────────────────────┐
│  K   │ Santé                       ⌕ Chercher ou agir ⌘K │   │ Santé              ⌕ │
│  ▣   │ Tout tourne, sauf la sauvegarde, en retard.       │   │ Tout tourne, sauf…   │
│ Vue  │ ┌ Sur cette page ┐                                │   │ [Tâches][Interrupt.]>│
│  ◍   │ │ Tâches du jour │  Tâches du jour                │   │ Tâches du jour       │
│Compt.│ │ Interrupteurs  │  Sauvegarde · en retard        │   │ Sauvegarde · retard  │
│  €¹  │ │ Base           │  Recherche d'offres · à l'heure│   │ Recherche · à l'heure│
│Argent│ └────────────────┘                                │   │                      │
│  ✦³  │                                                   │   ├──────────────────────┤
│  IA  │                                                   │   │  ▣    ◍    ♥●   ✉   ⋯│
│  ♥●  │                                                   │   │ Vue Compt. Santé Sup.│
│Santé │                                                   │   └──────────────────────┘
│  ✉   │                                                   │   barre du bas fixe : quatre
│  ≡   │                                                   │   entrées, puis « Plus » (Argent,
│  ←   │                                                   │   IA, Journal, Retour à Kairo).
└──────┴───────────────────────────────────────────────────┘
```

- **Largeur** : 72 px, partout au-dessus de 640 px ; aucun état à mémoriser, aucun raccourci de repli.
- **Groupes** : un espace entre les trois paquets. **Pastilles** : nombre ou point au coin du pictogramme.
- **En-tête de page** : titre à gauche, ⌘K à droite ; un sommaire collant sur les pages longues.
- **On gagne** : 144 px de contenu de plus qu'en A ; le même écran à toutes les largeurs ; le sommaire
  règle la longueur de Santé ; au téléphone, les quatre destinations fréquentes à portée de pouce.
- **On perd** : des libellés de 11 px, au plancher de la charte ; des pastilles serrées ; sept entrées est
  un maximum (PostHog en a cinq) ; une barre du bas qui prend 56 px sur des pages déjà longues ; un langage
  différent de celui de l'app (deux sidebars à apprendre).

### C. « L'arbre » : l'entrée active déplie ses pages

Principe : la sidebar porte deux niveaux et remplace les puces de vues et les pages qui défilent : l'entrée
active montre ses vues ou ses parties, chacune avec son adresse et, s'il le faut, son compte. S'inspire de Mercury et Polar (sous-entrées sous l'entrée active)
[ME2, PO3], de Clerk (une section, ses pages) [CL1], de Stripe (les vues qu'on garde sous la main) [ST1].

```
1440                                                            390, fermé puis ouvert (☰)
┌────────────────┬─────────────────────────────────────────┐   ┌───────────────────┐ ┌───────────────────┐
│ Kairo · Admin  │ Comptes · Paiement refusé     [Exporter]│   │ ☰ Paiement refusé │ │ ✕ Kairo · Admin   │
│ ⌕ Chercher  ⌘K │ 1 compte, à relancer avant vendredi.    │   │ 1 compte, à       │ │ ▣ Vue d'ensemble  │
│ ▣ Vue d'ens.   │ ┌─────────────────────────────────────┐ │   │ relancer avant    │ │ ◍ Comptes         │
│ ◍ Comptes      │ │ compte A · Pro mensuel · refusé     │ │   │ vendredi.         │ │    Tous        42 │
│    Tous     42 │ └─────────────────────────────────────┘ │   │                   │ │    Payants     12 │
│    Payants  12 │                                         │   │ compte A          │ │    Offerts      3 │
│    Offerts   3 │                                         │   │ Pro mensuel       │ │    Refusé       1 │
│    Refusé    1 │                                         │   │ refusé            │ │    Inactifs     2 │
│    Inactifs  2 │                                         │   │                   │ │ € Argent        1 │
│ € Argent     1 │                                         │   │                   │ │ ✦ IA            3 │
│ ♥ Santé      ● │                                         │   │                   │ │ ♥ Santé         ● │
│ ✉ Support      │                                         │   │                   │ │ ✉ Support         │
│ ≡ Journal      │                                         │   │                   │ │ ≡ Journal         │
│ ← Kairo      ◐ │                                         │   │                   │ │ ← Kairo           │
└────────────────┴─────────────────────────────────────────┘   └───────────────────┘ └───────────────────┘
                                                                tiroir en plein écran : deux touchers pour une vue.
```

- **Largeur** : 240 px, rail de 56 px (les sous-entrées passent dans une bulle au survol du pictogramme).
- **Groupes** : pas de titre ; le niveau deux tient lieu de structure. **Pastilles** : sur les deux niveaux.
- **Repli** : comme A. **En-tête de page** : « section · vue », les puces de vues du registre disparaissent.
- **On gagne** : chaque vue du registre et chaque partie de Santé a une adresse et une place fixe ; les
  comptes par vue se lisent sans ouvrir la page ; les pages longues sont découpées.
- **On perd** : la sobriété (jusqu'à quinze lignes visibles) ; des comptes par vue à calculer à chaque
  page, donc des requêtes de plus (section 7) ; une quinzaine de routes ou d'ancres en plus ; les puces du
  registre, qui marchent bien ; 24 px de contenu ; au téléphone, un tiroir profond.

### Ma recommandation

**A, avec une seule idée prise à C et une à B.** A parce que c'est la seule direction qui ne demande rien
à apprendre : même largeur, même repli, même raccourci, mêmes tokens que l'app que Ben ouvre tous les
jours, et parce que les références les plus proches de Kairo (Polar, Resend, Mercury, le back-office de
Plane) font exactement cela : une liste courte, à plat, avec très peu de pastilles. B répond bien à deux
vrais problèmes (la longueur de Santé, le pouce au téléphone) mais au prix d'un second langage de
navigation et de libellés au plancher de lisibilité. C résout l'adressage des vues, qui n'est pas un
problème aujourd'hui (les puces du registre sont déjà dans l'adresse), et coûte des requêtes.

Au labo, les trois directions sont montrées pures ; ce qui suit n'est qu'une variante de A, à montrer à
côté. De C, je prends le dépliage **pour Santé seulement** : sous l'entrée active, ses trois parties (Tâches,
Interrupteurs, Base) comme ancres de la même page, sans nouvelle route ni compte. De B, je prends le
**sommaire en puces collantes** en tête de Santé au téléphone, où la sidebar n'est qu'un rail. Le reste de A
tel quel.

### Ce que le labo doit faire trancher par Ben

À vérifier dans les trois avant de les montrer : des cibles d'au moins 44 px au téléphone (le rail de l'app
est à 42 × 38).

1. **Au téléphone : rail, barre du bas ou tiroir ?** A (le rail de 64 px de l'app : tout visible, un
   sixième de la largeur perdu), B (quatre entrées sous le pouce, 56 px de hauteur pris), C (tout l'écran
   au contenu, un toucher de plus). À juger à 390 sur Vue d'ensemble, Comptes et Santé.
2. **Filets ou titres de groupe ?** Sept entrées avec deux filets, ou trois petits titres (« Suivre »,
   « Exploiter »). Ma préférence : les filets.
3. **Le dépliage sous l'entrée active : nulle part, Santé seule, ou Comptes aussi (les vues) ?**
4. **Les pastilles : nombres et points comme proposé, ou des points partout ?** Et faut-il un total sur
   Vue d'ensemble quand la sidebar est en rail ?
5. **Comment sait-on qu'on est dans l'admin ?** Le seul titre « Kairo · Administration » en tête, ou un
   signe de plus (un liseré, un ton de fond) : le labo doit montrer les deux, côte à côte avec l'app.

## 7. Requêtes légères

**Ce qui existe.** Chaque page d'admin est rendue à la demande et fait de un à trois appels en parallèle :
Vue d'ensemble 3, Comptes 3, Argent 2, IA 3, Santé 2, la fiche 2 (`lib/admin/server.ts`). Le client garde
une page 30 secondes (`staleTimes`). `admin_overview()` est l'appel le moins cher : un aller-retour, de
l'ordre de 60 ms et 3 Ko compressés sur le banc de `docs/ADMIN.md` (base de test, pas la prod). Il donne déjà
presque tout ce qu'une sidebar veut savoir (`lib/admin/morning.ts`, `readOverview`) : paiements refusés,
travaux en échec et bloqués, état du contrôle horaire, dernière recherche d'offres, mode sobre, dépense
d'IA. Il donne aussi le nombre de comptes suspendus (clé `blocked` de la 245, que `readOverview` ne lit pas
encore). Il ne donne pas : les tâches en retard une à une, ni les suppressions arrêtées (elles ne sont que
dans `admin_health`).

**Recommandation : la sidebar lit `admin_overview()`, une fois, dans la mise en page.**

| Moment | Appels pour la sidebar | Total de la page |
| --- | --- | --- |
| Arrivée sur Vue d'ensemble, Argent ou IA | 0 de plus : la page lit déjà la vue d'ensemble, l'appel est partagé | 3, 2, 3 (comme aujourd'hui) |
| Arrivée directe sur Comptes, Santé, Support ou Journal | 1 | 4, 3, 3, 2 |
| Passage d'une section à l'autre | 0 : la mise en page n'est pas rendue à nouveau | celui de la page, de 1 à 3 |
| Après un geste (rejouer, suspendre, interrupteur) | 1, dans la réponse du geste | 1 + la page courante |
| Retour sur l'onglet après plus d'une minute | 1 | 1 + la page courante |
| Le reste du temps | 0 : ni minuterie, ni temps réel | 0 |

Ce que cela demande à l'étape 3, sans migration :

- envelopper `loadOverview` dans `cache()` de React, comme `ownerClient` l'est déjà : la mise en page et la
  page partagent alors un seul appel par rendu ;
- faire invalider la mise en page par les gestes (`revalidatePath('/admin', 'layout')` au lieu des trois
  chemins d'aujourd'hui), pour que les pastilles suivent ce qu'on vient de faire ;
- un rafraîchissement au retour sur l'onglet, pas plus d'une fois par minute ; aucune interrogation
  périodique : une pastille en retard d'une minute ne coûte rien à un fondateur seul ;
- garder le préchargement à l'intention de l'app (survol de 80 ms, focus, appui) sur les liens de la
  sidebar, jamais à l'apparition : c'est lui qui rend le clic instantané. Son coût est celui de la page
  visée (de 1 à 3 appels), borné par les 30 secondes de garde : au pire 13 appels si l'on survole
  les six autres entrées dans la même demi-minute.

**À ne pas faire.** Un appel par pastille (Cal.com en fait un pour la sienne [CA2] : acceptable pour une,
pas pour quatre). Appeler `admin_health` depuis la mise en page pour donner une pastille à Support : il est
plus lourd et ne sert qu'à une entrée ; la clé `support` de la section 5 règle cela dans le même appel. Des
comptes par vue dans la sidebar (direction C) : `admin_accounts` à chaque page, soit un appel de plus
partout. Le squelette de sidebar : les pastilles arrivent avec la page, la liste est statique ; rien ne
clignote.

**Budget.** Une lecture à l'entrée (zéro de plus sur trois pages sur sept), zéro par navigation, une après
un geste, zéro au repos ; environ 3 Ko. La sidebar ne doit jamais faire monter une page au-delà de quatre
appels.

## Suite

Étape 2 : labo des trois directions (A, B, C) sur le vrai code de l'app, à 1440 et à 390, avec Vue
d'ensemble, Comptes (fiche ouverte) et Santé ; les cinq décisions ci-dessus à faire trancher. Étape 3 :
refonte de `/admin` selon le choix, plus les pages Support et Journal ; migrations additives de la section
5 seulement si Ben veut la pastille de Support.
