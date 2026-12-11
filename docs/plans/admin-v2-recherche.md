# Page admin v2 — recherche (étape 1 du chantier « page admin v2 »)

Brief Cowork du 11/12/2026 (`admin-recherche`). Recherche seule, aucun code applicatif. But du chantier
(jusqu'au 18/12) : la meilleure page d'administration possible pour un fondateur solo d'un SaaS payant
(Pro 9 €/mois ou 79 €/an, pas de plan gratuit, IA payée par Kairo à l'usage, plafond `KAIRO_SPEND_CAP_USD`
50 $/mois). Point de départ : la page `/admin` livrée le 06/12 (PR #231, `docs/ADMIN.md`), que Ben trouve
« éclatée au sol ».

Ce document : (a) ce que les références font de bien, sources citées ; (b) audit franc de la page actuelle ;
(c) données disponibles et manquantes ; (d) sections cibles et définition de chaque métrique ; (e) trois
directions de design. Sources détaillées (une ligne par affirmation, lien lu) : `admin-v2-refs/sources.md` ;
captures : `admin-v2-refs/captures.md`. Aucun chiffre réel de Kairo, aucune adresse dans ce document : les
exemples sont fictifs.

## (a) Ce que font bien les références

Lu le 11/12/2026 sur les pages d'origine (docs officielles, code sur GitHub, billets signés). Les trois
définitions dont dépend la suite (MRR et churn de Stripe, mouvements du MRR de ChartMogul, principes de
Pigment pour « voir comme ») ont été relues une seconde fois avant d'écrire ce document. Baremetrics : pages
d'aide inaccessibles ce jour-là (404), ses définitions ne sont reprises que là où elles concordent avec Stripe
ou ChartMogul. Détail point par point : `admin-v2-refs/sources.md`.

### Stripe Dashboard — accueil, clients, analyses d'abonnements

- **L'accueil mêle chiffres et alertes** : les notifications qui demandent une action (litiges, vérifications)
  sont sur la même page que les graphiques, pas dans un onglet à part
  ([docs.stripe.com/dashboard/basics](https://docs.stripe.com/dashboard/basics)). → Notre « À traiter » en
  tête.
- **Fiche client = un seul endroit** pour abonnements, paiements, moyens de paiement, factures (même source).
  → Fiche compte avec chronologie unique.
- **Définitions publiées et réglables** ([docs.stripe.com/billing/subscriptions/analytics](https://docs.stripe.com/billing/subscriptions/analytics)) :
  MRR = somme des valeurs mensualisées des abonnements `active` et `past_due` (annuel ÷ 12, taxes et essais
  `trial_end` exclus) ; un abonné dont le MRR tombe à 0 (remise de 100 %) compte comme perdu ; **churn des
  abonnés = perdus sur 30 j ÷ (actifs il y a 30 j + nouveaux sur 30 j)**. Le bouton « Configurer » montre
  comment chaque chiffre est calculé. → Chaque chiffre de l'admin porte sa définition au survol.
- **« Explorer »** : depuis la croissance du MRR, on descend jusqu'aux événements (quel client a fait quel
  mouvement). → Un clic sur un mouvement du MRR liste les comptes concernés.

### ChartMogul et Baremetrics — le vocabulaire de l'argent

- **MRR** = (montant facturé − remises − taxes) ÷ mois de l'intervalle ; frais ponctuels exclus ;
  remboursements partiels sans effet
  ([help.chartmogul.com/article/154](https://help.chartmogul.com/article/154-chart-monthly-recurring-revenue-mrr)).
- **Six mouvements exhaustifs** : nouveau, expansion (y compris une remise qui expire), contraction,
  churn (dernier abonnement annulé), réactivation, neutre
  ([article 163](https://help.chartmogul.com/article/163-understanding-mrr-movements)). → Le tableau
  « Mouvements du MRR » de la section Argent.
- **Fiche client** : MRR courant, total payé net des remboursements, « abonné payant depuis »
  ([article 104](https://help.chartmogul.com/article/104-customers-and-customer-profiles)).
- **Deux formules de churn coexistent** : Stripe met les nouveaux abonnés au dénominateur, ChartMogul et
  Baremetrics rapportent au stock du début de période. Kairo utilise déjà la seconde (`churnOfMonth`) : on la
  garde, et l'écran le dit.

### Linear — densité et file à vider

- **Triage** : une boîte d'arrivée avant le flux normal, quatre décisions à une touche (accepter `1`, rejeter
  `2`, doublon `3`, reporter `H`) ([linear.app/docs/triage](https://linear.app/docs/triage)). → Direction A :
  « À traiter » se vide ligne par ligne, chaque ligne a un geste.
- Liste à une ligne par objet, propriétés en colonnes courtes, ⌘K partout (principe public ; la page des
  raccourcis de la doc était en 404 ce jour-là, non cité).

### Vercel — observabilité

- **Une page, plusieurs sources**, une période choisie, un zoom à la souris sur un graphique, puis la liste
  triée par taux d'erreur ou durée, puis le détail et ses journaux
  ([vercel.com/docs/observability](https://vercel.com/docs/observability)). → Section Santé : du résumé à la
  ligne fautive en deux clics.

### PostHog — activation et rétention

- **Rétention** = un événement d'entrée et un événement de retour ; matrice par cohorte, semaine 0 à 100 %
  ([posthog.com/docs/product-analytics/retention](https://posthog.com/docs/product-analytics/retention)).
- **L'activation se choisit par la donnée** : le groupe d'actions dont les auteurs restent nettement plus que
  la moyenne ; un seuil que 1 % atteint est inutile
  ([posthog.com/product-engineers/activation-metrics](https://posthog.com/product-engineers/activation-metrics)).
  → Pour Kairo, « offre retenue » (`kairo_funnel`) est le candidat ; à valider contre la rétention avant d'en
  faire le chiffre de tête.

### Supabase Studio, Retool, Forest Admin — fiches et actions

- **Supabase Reports** : un rapport par service, chaque graphique avec son « ce qu'il faut en retenir »
  ([supabase.com/docs/guides/observability/reports](https://supabase.com/docs/guides/observability/reports)).
- **Retool** : panneau du client à côté de la liste, actions à côté ; toute action destructive a une
  confirmation et un bouton rouge
  ([retool.com/blog/…super-subscription-center…](https://retool.com/blog/how-to-build-a-super-subscription-center-in-retool-using-stripe-and-sync-inc)).
- **Forest Admin « Smart Actions »** : une mécanique unique pour toute action métier (sur un compte, sur un lot,
  globale), qui sait qui l'a lancée ([docs.forest.app](https://docs.forest.app/legacy/javascript-agents/reference-guide/actions/smart-action-examples/impersonate-a-user.md)).
  → Une seule forme d'action dans l'admin : aperçu, confirmation, journal.

### Admins open source réels (code lu)

| Produit | Où | Ce qu'il y a | Ce qu'on retient |
|---|---|---|---|
| Cal.com | `/settings/admin/*` ; `ImpersonationProvider` ([next-auth-options.ts](https://github.com/calcom/cal.com/blob/f7b2f276/packages/features/auth/lib/next-auth-options.ts), [PR #13066](https://github.com/calcom/cal.com/pull/13066)) | utilisateurs, impersonation avec retour à l'admin, organisations, drapeaux ; un admin sans 2FA est rétrogradé à la connexion | la sortie de la vue doit ramener où l'on était |
| Dub | `apps/web/app/(ee)/admin.dub.co/(dashboard)/` | page d'accueil = formulaire étroit d'actions (se connecter comme, bannir), pages revenus, commissions, fraude ; garde `withAdmin` avant tout handler ([PR #4022](https://github.com/dubinc/dub/pull/4022)) | une action qui touche plusieurs tables = un seul point d'entrée (`ban-user.ts`) |
| Plausible | `/cs/users/user/:id`, `/cs/teams/team/:id` ([router.ex](https://github.com/plausible/analytics/blob/master/lib/plausible_web/router.ex), [PR #5390](https://github.com/plausible/analytics/pull/5390)) | fiche par ressource, onglets ; l'usage remonté au-dessus du formulaire, lien direct vers le fournisseur de paiement ([PR #4229](https://github.com/plausible/analytics/pull/4229)) | l'info la plus demandée (usage) en haut de la fiche |
| Documenso | `admin+/` (Remix), `adminRouter` tRPC | première version = 4 écrans (stats, utilisateurs, fiche, abonnements) ([PR #396](https://github.com/documenso/documenso/pull/396)) ; stats avec filtres gardés dans l'adresse ([PR #2904](https://github.com/documenso/documenso/pull/2904)) | filtres et vues dans l'URL, partageables et retrouvables |
| Twenty | mutation `impersonate` ([useHandleImpersonate.ts](https://github.com/twentyhq/twenty/blob/7b5d313d/packages/twenty-front/src/modules/settings/admin-panel/hooks/useHandleImpersonate.ts), [PR #21321](https://github.com/twentyhq/twenty/pull/21321)) | droit d'impersonation accordé avec un code 2FA frais ; une session impersonnée ne peut pas s'élever | rien à ajouter chez nous : la base refuse déjà l'écriture et le jeton MCP |

Constat : aucun de ces admins n'est un tableau de bord de fondateur. Ce sont des outils de support (trouver un
compte, agir dessus). Les chiffres d'affaires vivent dans Stripe ou ChartMogul. Kairo doit faire les deux sur
une page : c'est pour ça que la vue du matin (§ d-1) est le vrai travail de ce chantier.

### « Voir comme » : l'état de l'art

Pigment ([engineering.pigment.com/2026/04/08/safe-user-impersonation](https://engineering.pigment.com/2026/04/08/safe-user-impersonation/)) :
lecture seule par défaut, 30 minutes puis expiration, journal complet (qui, qui, quand), portée = intersection
des droits ; à l'écran, un cadre sombre autour de toute la page et un widget avec « terminer ». Kairo coche
déjà les trois premiers en base (ADR 0006) ; il manque le **cadre autour de l'écran** (aujourd'hui un bandeau
en bas) et le retour à la fiche d'où l'on venait (Cal.com).

### Ce que regardent des fondateurs solo

- **Pieter Levels** : une page de contrôle de santé (vert / rouge, « est-ce que des gens se sont inscrits ? car
  l'inscription a peut-être cassé ») surveillée par un robot qui alerte en moins d'une minute, avant tout chiffre
  d'affaires ([transcription Lex Fridman #440](https://lexfridman.com/pieter-levels-transcript/)).
- **Marc Lou** : ouvrait chaque jour deux tableaux (trafic, revenu) pour une question qu'aucun ne tranchait :
  d'où vient l'argent ([marcfa.st/newsletters](https://marcfa.st/newsletters)). → La source d'acquisition des
  payants (`signup_attribution`) mérite une ligne dans Argent.
- **Tony Dinh** : MRR par produit, et le chaos du support et des paiements éparpillés comme pire problème
  opérationnel ([Indie Hackers](https://www.indiehackers.com/post/tony-dinh-on-how-he-runs-3-profitable-projects-simultaneously-879035fb2e)).
- **Josh Pigford (Baremetrics)** : un chiffre ne vaut que s'il raconte une histoire
  ([AMA Indie Hackers](https://www.indiehackers.com/post/i-m-josh-pigford-founder-of-baremetrics-ama-Ed7vxKpysHmNE8gT42En)).
  → La phrase du matin plutôt qu'un mur de chiffres.

### Captures (pages publiques, navigateur sans fenêtre, `admin-v2-refs/`)

| Capture | Ce qu'on en prend |
|---|---|
| `03-linear-docs-triage-inbox.webp` | Une ligne par sujet : titre, d'où il vient, depuis quand, rien d'autre. C'est la forme d'« À traiter ». |
| `04-vercel-observability-dashboard.webp` | Un graphique par question (volume, taux d'erreur), la liste triable des routes juste dessous : du résumé à la ligne. |
| `05-posthog-retention-matrix.webp` | La matrice de cohortes ; à garder pour plus tard (l'échelle de Kairo ne la justifie pas encore, l'entonnoir par semaine suffit). |
| `06-baremetrics-mrr-dashboard.webp` | « Breakdown » du jour : nouveaux, expansions, réactivations, churns, contractions, chacun avec son montant signé. C'est le tableau « Mouvements du MRR » (sans le graphique en barres empilées, décoratif à notre échelle). |
| `10-linear-insights-drilldown.webp` | Le tableau croisé où chaque cellule ouvre la liste qui la compose : le « Explorer » de Stripe, en sombre et dense. |
| `02`, `07`, `08`, `09` | Fiche Linear, gabarits Retool, éditeur de tables Supabase, Metabase : vocabulaire de mise en page (panneau latéral, barre d'outils filtre / tri), pas de modèle à copier. |

Détail, sources et captures écartées : `admin-v2-refs/captures.md`.

## (b) Audit de la page actuelle — pourquoi « éclatée »

Lu dans le code (`app/src/app/admin/page.tsx`, `comptes/[id]/page.tsx`, `components/admin/*`,
`styles/admin.css`, `lib/admin/*`, migration 241). Pas de capture : la page n'a pas de banc d'écran versionné
et la lancer demande la session du propriétaire sur une base peuplée ; l'audit porte sur la structure rendue,
qui se lit sans ambiguïté dans le JSX.

### Ce que l'œil voit, dans l'ordre

1. Une barre « Administration · Retour à Kairo », hors du shell de l'app : pas de barre latérale, pas de ⌘K,
   pas le même en-tête que le reste de Kravio. On a l'impression de quitter le produit.
2. « Vue d'ensemble » + une ligne grise « Stripe en mode réel · lu le … » (information technique en sous-titre).
3. Cinq chiffres de même poids côte à côte : Comptes, Payants, MRR, Churn du mois, Coût IA du mois. Aucun n'a
   de point de comparaison (veille, mois dernier) ; MRR a le même rang typographique que « Comptes ».
4. « À surveiller » : un tableau de travaux d'IA en échec, avec le texte brut de l'erreur (`last_error`) en
   colonne.
5. « Comptes » : un tableau de 10 colonnes (compte, abonnement, activité, offres notées, candidatures,
   Claude 30 j, coût IA en $, revenu en €, marge en €, travaux), un sélecteur « Trier par », une recherche.
6. « Journal » : les 12 dernières actions.

La fiche d'un compte empile ensuite six blocs (en-tête, quatre faits, coût et revenu avec trois tableaux,
actions en lignes de texte, travaux récents, journal).

### Les causes, par ordre d'impact

| # | Constat | Gravité | Pourquoi ça « éclate » | Piste |
|---|---|---|---|---|
| 1 | **Aucune question n'organise la page.** Quatre blocs indépendants posés l'un sous l'autre, chacun avec son titre et son paragraphe d'explication ; rien ne dit « voici ce qui demande ton attention aujourd'hui ». | 🔴 | Le regard n'a pas de point d'entrée : tout a le même poids, donc rien n'en a. Stripe Home et Linear Triage partent tous deux d'une question (« qu'est-ce qui a changé ? », « qu'est-ce qui attend ? »). | Une tête de page qui répond à « que s'est-il passé depuis hier, et qu'ai-je à faire ? » (§ d, vue du matin). |
| 2 | **Des chiffres sans repère.** Cinq nombres nus, tous « du mois en cours », sans variation ni tendance. Un MRR de 300 € ne dit ni « mieux » ni « pire ». | 🔴 | Le fondateur doit se souvenir du chiffre de la veille : le tableau ne fait pas son travail. | Variation vs J-1 et vs J-30 sur chaque chiffre ; une seule courbe MRR 90 j (§ d, argent). Demande un historique (§ c, instantané quotidien). |
| 3 | **Hors du shell de Kravio.** Layout propre, pas de sidebar, pas de ⌘K, « Retour à Kairo ». | 🟡 | Visuellement un second produit, plus pauvre que le premier. | `/admin` comme un espace du shell (entrée de sidebar réservée au propriétaire), ⌘K commun. |
| 4 | **Le tableau des comptes fait tout et rien.** 10 colonnes, deux devises côte à côte ($ coût, € revenu et marge), sous-lignes dans les cellules, deux pastilles d'état possibles, tri par un `<select>` au lieu des en-têtes, recherche par adresse seulement. Le tableau vit dans un cadre qui défile horizontalement dès que la fenêtre est plus étroite que ses dix colonnes. | 🔴 | C'est un export de la RPC, pas une vue : la question « qui dois-je regarder ? » reste à faire de tête. | Vues enregistrées (Paiement échoué, Offerts qui expirent, Sans accueil, Inactifs, Marge négative) ; 5-6 colonnes ; une seule devise (€) à l'écran, le $ en infobulle ; tri par en-tête. |
| 5 | **Jargon et identifiants techniques à l'écran.** Erreur brute du worker, « Travaux d'IA », « Claude 30 j » (avec « MCP » en infobulle), « Stripe en mode réel », « accueil fini », « 1,12 $ pour 1 € » dans la note de la fiche. | 🟡 | Contraire au brief (« ni jargon ni identifiant technique ») et à `DESIGN.md` § UX writing. L'erreur brute oblige à décoder. | Erreurs traduites en une phrase + catégorie (réseau, quota, contenu, plafond) ; le détail brut derrière un pli. |
| 6 | **La fiche compte n'a pas de fil.** Inscription, paiements, travaux, actions et journal sont dans des blocs séparés ; les actions sont des lignes de texte de même rang (« Ouvrir dans Stripe » à côté de « Supprimer le compte »). | 🟡 | Pour comprendre une personne il faut recoudre l'histoire soi-même. Stripe Customers montre une seule chronologie d'événements. | Une chronologie unique (inscription, accueil, abonnement, paiements, travaux, actions) ; actions dans une barre en tête, la suppression isolée en bas. |
| 7 | **Ce qui manque.** Pas d'entonnoir (`kairo_funnel` existe mais ne s'affiche pas), pas d'état des crons, de la sentinelle, du quota Supabase, des interrupteurs, de Sentry ; pas de messages de support ; pas d'abonnements annuels qui arrivent à échéance ; pas de paiements échoués en tête. | 🔴 | Pour savoir si « tout tourne », il faut aller dans Railway, Sentry, Supabase et Gmail. | Section santé et support (§ d). |
| 8 | **Coût de lecture non maîtrisé.** Chaque affichage liste TOUS les abonnements Stripe et jusqu'à 3 000 factures (`stripeOverview`, `force-dynamic`, aucun cache) et `admin_accounts` recompte `opportunity_user` pour chaque compte. Non mesuré ; peu d'egress Supabase (une ligne par compte), mais une latence qui grandira avec les clients. | 🟡 | Une page lente qu'on ouvre tous les matins finit par ne plus être ouverte. | MRR et revenu calculés depuis la base (miroir du webhook enrichi) + instantané quotidien ; Stripe seulement sur la fiche (§ c). |

Ce qui marche et qu'on garde : la sécurité (trois verrous, RPC gardées, journal infalsifiable, vue lecture
seule par la base, `docs/ADR 0006`) est au niveau des meilleurs (Cal.com et Dub font moins, voir (a)) ; « Offrir
N mois » sans coupon est juste ; « Rejouer » existe ; les filets plutôt que des cartes et la règle « la couleur
dit l'état » respectent Kravio ; les états vides sont écrits.

### Heuristiques de Nielsen (note de 0 à 4)

| # | Heuristique | Note | Constat principal |
|---|---|---|---|
| 1 | État du système visible | 1 | Rien sur les crons, la file, la sentinelle, le quota ; « lu le … » ne dit pas si tout va bien. |
| 2 | Langage du monde réel | 2 | Bon français, mais erreurs brutes, « MCP », « mode réel », double devise. |
| 3 | Contrôle et liberté | 3 | Actions réversibles (rendre l'accès, quitter la vue) ; rejouer sans annuler. |
| 4 | Cohérence et standards | 2 | Hors shell, tri par `<select>`, pas de ⌘K ; tableaux `.stats` des Réglages réutilisés. |
| 5 | Prévention des erreurs | 3 | Suppression à adresse retapée, mois offerts annoncés avant envoi. |
| 6 | Reconnaître plutôt que se souvenir | 1 | Aucune comparaison : il faut se rappeler la veille. |
| 7 | Souplesse et efficacité | 1 | Ni raccourcis, ni vues enregistrées, ni action depuis la liste. |
| 8 | Esthétique et minimalisme | 2 | Sobre, mais dix colonnes et un paragraphe sous chaque titre. |
| 9 | Récupération des erreurs | 2 | Messages d'échec des actions présents ; erreurs de travaux indéchiffrables. |
| 10 | Aide et documentation | 2 | Notes en clair sous les tableaux ; trop longues. |
| | **Total** | **19/40** | Sous la moyenne (20-32) : fonctionnel, pas encore un outil. |

## (c) Données : ce qui existe, ce qui manque

Règle de coût (décembre : le 402 d'egress, `docs/egress.md`) : une RPC agrégée par écran, quelques Ko,
aucun sondage, rien côté navigateur qui rafraîchit seul. Chiffres d'ordre de grandeur, non mesurés.

### Disponible aujourd'hui

| Donnée | Source dans Kairo | Lue par /admin v1 ? | Coût de lecture |
|---|---|---|---|
| Comptes, date d'inscription, dernière connexion | `auth.users`, `auth.sessions` | oui (`admin_accounts`) | une ligne par compte |
| Accueil fini | `profile.onboarded_at` | oui | idem |
| Source d'acquisition (utm, parrainage) | `signup_attribution` (191) | oui | idem |
| État d'abonnement, formule, fin de période, résiliation prévue, essai | `subscription` (017, miroir du webhook) | oui | idem |
| Événements Stripe reçus (identifiant, type) | `billing_event` (017) | non | petit |
| Coût IA par appel (compte, travail, modèle, tokens, $) | `llm_usage` (016) | oui, agrégé | somme indexée `(user_id, created_at)` |
| Travaux d'IA (état, essais, erreur, dates) | `llm_job` | oui | filtré `status <> 'done'` |
| Appels de Claude (MCP) par jour | `mcp_usage_daily` (241) | oui | petit |
| Journal des actions du propriétaire | `admin_audit_log` (241) | oui | 12 lignes |
| Comptes suspendus | `account_block` (241) | oui | petit |
| Entonnoir par semaine d'inscription (profil rempli → abonné → offre retenue → candidature → assistant → résilié) | `kairo_funnel()` (237) | **non** | une requête, jsonb de quelques Ko |
| Inscriptions par jour et par source, activés, actifs à J7 | `launch_stats()` (191) | **non** | idem |
| Dernier passage de la sentinelle et de chacune de ses étapes (dont `crons` = état Railway) | `sentinel_run` (210) | **non** | 1 ligne |
| Dernier scan (nouvelles offres, erreurs) | `scrape_run` (001) | **non** | 1 ligne |
| Estimation du quota Supabase (egress, journaux), mode sobre | `kairo_config.quota_guard`, `sober_mode` (232) | **non** | 1 ligne |
| Interrupteurs (scan, notation IA, Gmail, écriture MCP) | `kairo_switch`, `kairo_switches()` (236) | **non** | 4 lignes |
| Suppressions de compte | `account_deletion` (240) | **non** | petit |
| Abonnements, remises, factures payées, remboursements, litiges, sessions Checkout | API Stripe | abonnements + factures, à chaque affichage | 1 à N appels réseau, latence |
| Erreurs ouvertes | Sentry (3 projets) | non | API avec jeton d'organisation (absent) |
| Visites landing / app | Vercel Web Analytics | non | tableau de bord Vercel ; pas d'API en Hobby à notre connaissance (non vérifié) |

### Manquant (à ajouter, additif, lecture seule pour l'app)

1. **Instantané quotidien** — table `admin_daily` (une ligne par jour : comptes, inscrits du jour, payants,
   offerts, paiements échoués, MRR en centimes, coût IA du jour en $, travaux en échec, egress estimé). Écrite
   une fois par jour par `kairo-digest` (08:15 UTC, il lit déjà le quota), RLS sans politique, lue par la RPC
   admin. C'est ce qui donne les variations J-1 / J-30 et la courbe MRR 90 j **sans relire Stripe**. Coût :
   ~100 octets par jour.
2. **Montant de l'abonnement dans le miroir du webhook** — colonnes additives sur `subscription` :
   `amount_cents`, `interval` (`month` / `year`), `percent_off`, `discount_end`, `gift` (booléen), `started_at`, `ended_at` (le churn compte les abonnements en cours le 1er : il lui faut le début).
   Le webhook les a déjà dans l'objet reçu. Avec elles, MRR, part mensuelle, churn et « annuels à renouveler
   sous 30 j » se calculent en SQL dans la RPC de la vue d'ensemble ; Stripe n'est plus appelé qu'à
   l'ouverture d'une fiche (factures, moyen de paiement). Rattrapage : un script une fois.
3. **Journal des mouvements du MRR** — `subscription` est une ligne par compte, écrasée à chaque webhook : on
   n'y relit ni une réactivation ni une baisse passée, et l'instantané quotidien n'a que des totaux. Table
   `subscription_mrr_event` (compte, date, MRR avant, MRR après, mouvement : nouveau · hausse · baisse · départ ·
   réactivation), une ligne écrite par le webhook quand la part mensuelle d'un compte change (règles des six
   mouvements de ChartMogul, § a). C'est la source des mouvements, du churn de revenu et de l'« Explorer » (quels
   comptes derrière un chiffre). Quelques lignes par mois.
4. **Messages de support** — aujourd'hui un e-mail (`/api/support` → `sendMail`), rien en base. Option sobre :
   table `support_message` (compte, date, sujet en catégorie fermée, état `nouveau` / `répondu`, identifiant
   du message Gmail) **sans le corps**, qui reste dans la boîte. L'admin montre « 2 messages sans réponse » et
   ouvre le fil Gmail. Décision de Ben (donnée personnelle de plus en base, durée de conservation à écrire).
5. **Erreurs Sentry** — un compteur « erreurs nouvelles depuis 24 h » demande un jeton d'organisation Sentry
   en lecture (à créer par Ben, Doppler `prd`). Sans lui : un lien vers Sentry, rien de plus.
6. **Catégorie d'erreur des travaux** — `llm_job.error_kind` (réseau, quota, plafond, contenu illisible,
   inconnu), posée par le worker ; l'écran traduit la catégorie au lieu d'afficher le texte brut.

Aucune de ces additions ne touche une donnée existante ; 1, 2, 3 et 6 se testent sur Postgres local à deux
comptes comme la 241.

## (d) Sections cibles

Ordre = ordre de lecture du matin. Chaque section dit ce qu'elle montre, d'où ça vient et ce qu'on y fait.

### 1. Vue du matin (le haut de l'écran, 30 secondes)

- **Une phrase** : « Depuis hier : 3 inscrits, 1 nouvel abonné, aucune résiliation. Un paiement a échoué. Tout
  tourne. » Générée par règles (pas par l'IA), à partir de l'instantané J-1 et de la RPC. Si quelque chose est
  rouge, la phrase le dit en premier.
- **À traiter** (au plus 5 lignes, triées par gravité, chacune avec son geste) : paiement échoué (→ ouvrir la
  fiche), travail bloqué ou en échec (→ Rejouer), cron qui n'a pas tourné ou sentinelle rouge (→ voir l'étape),
  message de support sans réponse (→ ouvrir le fil), dépense IA ≥ 80 % du plafond (→ voir le détail), abonnement
  offert qui expire sous 7 jours (→ prolonger), quota Supabase ≥ 70 %. Vide = « Rien à traiter » et c'est le
  but.
- **Quatre chiffres** avec leur variation sur 30 jours : MRR, abonnés payants, inscrits sur 30 jours, coût IA
  du mois face au plafond.

Chaque métrique a un nom interne (celui du code et de ce document) et un **libellé à l'écran**, en français
courant : aucun sigle ni nom de table n'est affiché. La définition exacte s'ouvre au survol du libellé.

### 2. Comptes

- Liste dense façon Linear : adresse, état d'abonnement (une pastille), dernière activité, coût IA du mois
  (€), revenu du mois (€), un signal (paiement échoué, travail bloqué, l'IA coûte plus qu'il ne paie). Six colonnes.
- **Vues enregistrées** en onglets, gardées dans l'adresse (Documenso) : Tous · Payants · Offerts · Paiement
  échoué · Sans accueil · Inactifs 14 j · En perte. Tri par en-tête.
- **Fiche en panneau latéral** (la liste reste visible) : faits en tête, barre d'actions, **chronologie unique**
  (inscription, accueil, ouverture du paiement, paiements, travaux, actions du propriétaire), puis coût par travail.

| Nom interne | À l'écran | Définition | Source | Coût |
|---|---|---|---|---|
| dernière activité | « Vu il y a 3 j » | plus récente des sessions actives, à défaut la dernière connexion | `auth.sessions`, `auth.users` | déjà dans `admin_accounts` |
| accueil fini | « Profil rempli » | `profile.onboarded_at` posé | `profile` | idem |
| inactif 14 j | « Inactifs » | aucune activité depuis 14 jours, abonnement en cours | dérivé | aucun |
| marge du mois | « Marge » (rouge et « en perte » si négative) | revenu du mois − coût IA du mois converti en € (définition de `CONTEXT.md`, inchangée) | `llm_usage` + `subscription` | idem |

### 3. Argent

| Nom interne | À l'écran | Définition retenue | Source | Coût |
|---|---|---|---|---|
| MRR | « Revenu mensuel » | Somme des parts mensuelles des abonnements qui paient (`active`, `past_due`), remise en cours déduite, annuel ÷ 12 (79 € → 6,58 €) ; offerts et essais = 0. Même règle que Stripe et ChartMogul (§ a). | `subscription` enrichie (§ c-2) | SQL, 1 agrégat |
| mouvements du MRR, 30 j | « Ce qui a changé » : Nouveaux · Revenus · Départs · Hausses · Baisses | Les cinq mouvements de ChartMogul utiles ici : nouveau (premier abonnement payant), réactivation, départ (MRR perdu), hausse et baisse (remise qui expire ou commence, changement de formule). Un tableau de 5 lignes, chacune ouvre la liste des comptes. Pas de graphique en cascade. | `subscription_mrr_event` (§ c-3) | SQL, 30 j de lignes |
| abonnés payants | « Abonnés payants » | Comptes non propriétaires dont l'abonnement paie (même règle que le MRR). | idem | SQL |
| offerts | « Offerts » | Abonnements en essai ou à remise 100 %, avec date de fin. | idem | SQL |
| churn logo du mois | « Départs du mois » (« 1 sur 4 ») | Abonnements payants terminés depuis le 1er ÷ abonnements payants en cours le 1er (règle actuelle de `churnOfMonth` ; Stripe met aussi les nouveaux au dénominateur, on ne le fait pas). | `subscription` (`started_at`, `ended_at`) | SQL |
| churn de revenu | « Revenu perdu du mois » | MRR perdu (départs + baisses) sur le mois ÷ MRR du 1er. | `subscription_mrr_event` + `admin_daily` | SQL |
| ARPU | « Par abonné » | MRR ÷ abonnés payants. | dérivé | — |
| annuels à renouveler | « Renouvellements à venir » | Abonnements annuels dont la fin de période tombe sous 30 jours. | `subscription` | SQL |
| paiements échoués | « Paiements refusés » | `past_due`, `unpaid`, `incomplete`. | `subscription` | SQL |
| source des payants | « D'où viennent les abonnés » | Abonnés payants par source d'acquisition (lien de parrainage, campagne, direct) — la question de Marc Lou (§ a). | `signup_attribution` + `subscription` | SQL |
| encaissé, remboursé | « Encaissé », « Remboursé » | Factures payées et remboursements, par mois. | API Stripe, **à la demande** (pli « Détail des paiements ») | 1-2 appels |

Une seule courbe : MRR quotidien sur 90 jours (une ligne, un axe, pas de remplissage décoratif), au survol la
valeur du jour. Tout le reste en chiffres et tableaux. Aucune palette catégorielle n'est nécessaire (la courbe
prend l'accent, les états gardent `--ok` / `--warn` / `--danger`) : rien à valider au sens de la skill dataviz.

### 4. Activation et acquisition

| Nom interne | À l'écran | Définition | Source | Coût |
|---|---|---|---|---|
| inscrits | « Inscrits » (30 j, variation) | comptes créés, propriétaire et comptes internes exclus | `launch_stats()` (191) | 1 appel, jsonb |
| par source | « Venus par » | inscrits par `ref` / `utm_source`, sinon « direct » | `launch_stats()` | idem |
| entonnoir par semaine | « Parcours des inscrits » | par semaine d'inscription : profil rempli → abonné → offre retenue → candidature → assistant connecté → résilié (définitions de `docs/ANALYTICS.md`) | `kairo_funnel()` (237) | 1 appel, 12 semaines |
| activation | « Activés » | **candidat** : une offre retenue sous 7 jours. À confirmer avant d'en faire un chiffre de tête : les activés doivent rester nettement plus que les autres (méthode PostHog, § a). | `kairo_funnel()` | idem |

Affiché comme un tableau (une ligne par semaine, une colonne par marche, la part en %), jamais comme un
entonnoir dessiné. La matrice de rétention de PostHog attendra d'avoir des cohortes qui en valent la peine.

### 5. Coût de l'IA

| Nom interne | À l'écran | Définition | Source | Coût |
|---|---|---|---|---|
| dépense du mois | « IA ce mois-ci » (« 18 € sur 45 € ») | somme de `cost_usd` depuis le 1er, affichée en € (le $ au survol) face au plafond `KAIRO_SPEND_CAP_USD` | `llm_usage` | `sum` sur un mois indexé |
| projection | « Fin du mois, à ce rythme » | dépense + moyenne des 7 derniers jours × jours restants | dérivé | aucun |
| par travail, par modèle | « Par usage » (« Notation des offres », « Mon CV »…) | appels, coût, coût moyen ; libellés de `jobLabel`, jamais le `kind` | `llm_usage` | `group by` |
| comptes qui coûtent le plus | « Les plus coûteux » | 5 comptes, coût du mois et marge ; « en perte » si le coût dépasse le revenu | `llm_usage` + `subscription` | idem |
| plafond du compte atteint | « Au plafond » | coût du mois ≥ plafond du compte (4 $ par mois pour Pro, `SPEND_CAP_USD_PER_MONTH` de `scraper/scoring/plans.py` ; exceptions par compte dans `llm_quota`) | idem | idem |

### 6. Santé

| Nom interne | À l'écran | Définition | Source | Coût |
|---|---|---|---|---|
| tâches planifiées | « Tâches du jour » : Recherche d'offres · Passes de la journée · Résumé du matin · Sauvegarde · Veille des modèles · Contrôle horaire | dernier passage, à l'heure ou non, prochain passage | dernière `sentinel_run` (étape `crons`, qui interroge déjà Railway) + dernier `scrape_run` | 2 lignes ; aucune API Railway appelée par l'app |
| file de l'IA | « Travaux en attente » | en attente, le plus ancien, en échec sur 14 j, bloqués ; « Rejouer » par ligne et par catégorie d'erreur | `llm_job` (+ `error_kind`, § c-6) | déjà dans `admin_jobs_health` |
| quota de la base | « Marge de la base » (« 38 % du mois utilisé ») | egress et journaux estimés du cycle, mode sobre | `kairo_config.quota_guard`, `sober_mode` | 1 ligne |
| interrupteurs | « Interrupteurs » (Recherche d'offres · Notation par l'IA · Courrier · Écritures de Claude) | les quatre de `kairo_switch`, basculables d'ici (journalisés) | `kairo_switches()` | 4 lignes |
| erreurs | « Erreurs » | lien vers Sentry ; compteur si un jeton est posé (§ c-5) | Sentry | 0 ou 1 appel |

### 7. Support

- Messages sans réponse (si § c-4), suppressions de compte en cours ou échouées (`account_deletion`), comptes
  suspendus avec leur raison.

### 8. Actions rapides (⌘K)

« Offrir un mois à … », « Voir comme … », « Voir ses paiements (Stripe) … », « Suspendre … », « Rejouer les
échecs », « Couper la notation par l'IA ». Chaque action ouvre son aperçu (ce qui va se passer) puis se
confirme, et s'inscrit au journal, comme aujourd'hui (une seule forme d'action, comme les Smart Actions de
Forest Admin).

### Cas de test à écrire d'abord (mp-tdd)

Interfaces testées : les fonctions pures de `lib/admin/admin-core.ts` (déjà testées par
`admin-core.test.mts`) et les RPC à deux comptes (`scraper/tests/test_admin_backoffice_db.py`). Valeurs
attendues écrites à la main, jamais recalculées comme le code :

1. **MRR** — un mensuel 9 € + un annuel 79 € + un offert (essai) + un mensuel à 50 % jusqu'à demain →
   900 + 658 + 0 + 450 = **2 008 centimes** ; le même jeu après la fin de la remise → **2 458**.
2. **MRR en SQL = MRR en TypeScript** — le même jeu inséré dans `subscription` enrichie : la RPC rend 2 008.
3. **Churn logo** — 4 payants le 1er, 1 résilié le 10, 1 nouveau le 12 → **25 %** (le nouveau n'entre pas au
   dénominateur) ; un offert résilié ne compte pas.
4. **Variation J-1** — J-1 : deux mensuels à 9 € (MRR 1 800) ; J : les mêmes + un annuel à 79 € souscrit dans la journée (MRR 2 458) → « +1 abonné, +6,58 € de MRR ».
5. **Projection IA** — 7 derniers jours à 1,40 $/jour, le 11 décembre (mois de 31 jours, 20 jours restants), 18 $ dépensés → 18 + 1,40 × 20 =
   **46 $** (sous le plafond de 50 $, pas d'alerte) ; à 1,80 $/jour → 54 $ (alerte).
6. **Marge d'un compte** — 4,48 $ de coût, 9 € de revenu, 1,1206 $/€ → 4,00 € de coût, marge **+5,00 €**, pas « en perte » ; à 11,21 $ de coût → 10,00 €, marge **−1,00 €**, « en perte ».
7. **Garde** — chaque nouvelle RPC refuse un abonné (42501) et un jeton MCP du propriétaire.

## (e) Trois directions de design

Les trois respectent Kravio (`DESIGN.md`, `tokens.css`) : sombre, filets plutôt que cartes, Outfit, la couleur
ne dit que l'état, motion en transform/opacity 120-220 ms, aucun graphique décoratif, aucun identifiant
technique à l'écran. Elles diffèrent par **la question à laquelle répond le haut de l'écran**.

### Direction A — « Le relevé » (la page répond : qu'ai-je à faire ?)

- **Principe** : l'admin est une boîte à vider, comme Linear Triage. On arrive, on lit une phrase, on traite
  la liste, elle se vide.
- **En haut** : la phrase du matin, puis « À traiter » (une ligne par sujet, geste à droite). Les quatre
  chiffres viennent dessous, petits.
- **Densité** : moyenne, une colonne de ~760 px, beaucoup d'air autour de la liste à traiter.
- **Interaction clé** : chaque ligne se traite sur place (Rejouer, Prolonger, Ouvrir) et quitte la liste en
  glissant (190 ms) ; quand tout est traité, « Rien à traiter » et l'heure du dernier relevé.
- **Pour** : le meilleur usage des 30 secondes du matin. **Contre** : pauvre pour l'exploration (l'argent et
  les comptes sont des pages secondaires).

### Direction B — « Le cockpit » (la page répond : comment va l'affaire ?)

- **Principe** : Stripe Home + Vercel Overview. Tout l'état sur un écran de 1440 × 900, sans défiler.
- **En haut** : une bande de six chiffres avec variation sur 30 j (MRR, payants, inscrits, churn, coût IA,
  santé = « 6/6 tâches à l'heure »), dessous deux colonnes : à gauche la courbe MRR 90 j et les mouvements du
  mois, à droite « À traiter » et la santé.
- **Densité** : haute, chiffres en tabulaires, filets 1 px, aucune carte.
- **Interaction clé** : ⌘K pour toute action et tout compte ; chaque chiffre est un lien vers sa vue filtrée
  (clic sur « Payants » = la liste filtrée).
- **Pour** : le plus « tableau de bord de fondateur ». **Contre** : risque de redevenir un mur de chiffres si
  la règle « un chiffre = une comparaison » n'est pas tenue.

### Direction C — « Le registre » (la page répond : qui sont mes clients ?)

- **Principe** : Stripe Customers / Retool : la liste des comptes EST la page ; le reste en onglets.
- **En haut** : onglets Comptes · Argent · IA · Santé, une ligne de totaux au-dessus de la liste (« 42 comptes
  · 17 payants · 1 paiement échoué »), les vues enregistrées en puces.
- **Densité** : haute, liste façon Linear (32 px par ligne), panneau latéral de 440 px.
- **Interaction clé** : maître-détail ; j/k pour descendre, Entrée ouvre la fiche à droite avec sa chronologie
  et sa barre d'actions, Échap la ferme. Les alertes vivent dans la colonne « signal » de la liste.
- **Pour** : le meilleur pour le support et les gestes par compte. **Contre** : l'argent et la santé sont à
  un clic, la vue du matin n'existe pas en tant que telle.

### Recommandation

**A en tête, C en dessous** : la page d'arrivée est le relevé (phrase + à traiter + quatre chiffres), et la
liste des comptes en maître-détail vit dans le même espace, un onglet plus loin ; l'argent, l'IA et la santé
sont des onglets de C. B sert de référence de densité pour l'onglet Argent, pas de page d'arrivée : avec
quelques dizaines de comptes, un mur de six chiffres apprend moins qu'une phrase et une liste à vider. À
trancher par Ben au labo (étape suivante du chantier), avec les trois directions appliquées à de vraies
données fictives.
