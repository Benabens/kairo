# QA du 27-28/10/2026 — parcours réels en prod, tout ce qui ne va pas

Demande de Ben (27/10) : « depuis la landing, quand je clique sur Connexion pour aller sur l'app, ça
prend genre 30 secondes, et il y a plein de problèmes comme ça : je ne veux pas les trouver moi un par
un. » Chantier `qa-2710` (Cowork), commencé le 27/10, repris le 28/10 après le redémarrage du Mac.

Méthode : Playwright (Chrome, GPU), 1440 et 390 px, réseau normal et « Fast 3G », à froid (5 min sans
requête de ma part) et à chaud ; HAR de chaque parcours ; journaux Supabase (`edge_logs`) pour savoir
quelle lecture tient le temps ; compte de Ben par une session générée (lien magique de la clé
service-role, rôle `authenticated`, fermée à la fin), écritures du navigateur coupées, base vérifiée
inchangée après chaque série (0 ligne récente sur `application`, `application_event`, `activity`, `todo`).
Prod mesurée : main `4d6fefb2` (#109) le 28/10 ; les premières mesures du 27/10 (main `4b1f411f`) sont
signalées comme telles. « Après » : build de production local (`next build` + `next start`) de la pile
des PR ci-dessous, contre main, devant la même base de prod, en alternance.

## 1. Le cas des 30 secondes : ce qui se passe vraiment

Il ne vient ni de la landing, ni de l'authentification, ni d'un démarrage à froid de Vercel :

| Étape (session ouverte, Connexion depuis kairocareer.app) | Mesure |
|---|---|
| Clic → départ de la navigation | 0,07-0,19 s (Chrome avec GPU) |
| Redirections, middleware, auth (`getClaims` local, accès gardé 1 min) | < 0,2 s, aucune requête lente |
| Fonction Vercel (dub1, Fluid compute déjà actif) | premier octet des en-têtes 0,06-0,24 s |
| **Lectures du shell en base** (`shell_bundle` + `inbox_view` + `reseau_bundle`, en parallèle) | **0,3 à 8,5 s pour la même lecture, à quelques secondes d'écart** |
| Document de `/` | 1,9 Mo décodés, envoyé d'un bloc à la fin des lectures |

Le document ne part qu'une fois toutes les lectures finies : la landing reste figée jusque-là, rien ne
dit que le clic a été pris. À chaud, 2,4 à 6,3 s ; à froid, 7,3 s. Et quand `shell_bundle` dépasse le
délai de la base (8 s), l'app relisait le shell « une table à la fois » : une vingtaine de requêtes d'un
coup sur une base déjà saturée, qui expirent à leur tour. Vu deux fois dans les journaux :

- 27/10 13:39:58 UTC (chargement réel de Ben) : `shell_bundle` 500 après 10,3 puis 13,2 s, puis
  `application` 15,2 s et `opportunity` / `inbox_counts` / `my_opportunity` en 500 après 15 s : ~30 s,
  page d'erreur au bout.
- 28/10 22:11:18 UTC (reproduit pendant la QA) : `shell_bundle` 500 après 8,4 s, puis `application`
  7,5 s, `opportunity` et `my_opportunity` 8,1 s, `kairo_has_access` 5,6 s ; mon chargement de `/` a
  dépassé 30 s.

La cause de fond est la base : instance **Nano du plan Free (0,45 Go de RAM, ~0,9 Go utilisés, le reste
en swap)**, déjà diagnostiquée le 26/10 (`docs/perf-2610/RAPPORT.md` § 8.3). « À froid » ne veut pas
dire « endormie » (les workers l'interrogent ~150 fois par minute) : c'est la mémoire de Postgres repartie
en swap, relue à la reprise.

## 2. Temps du parcours landing → app, avant / après

| Parcours (1440) | Avant (prod) | Après (pile QA, local, même base) |
|---|---|---|
| Anonyme : clic → formulaire de connexion | 1,1 s (28/10) | inchangé (hors du shell) |
| Session ouverte, à chaud : clic → 1er affichage | 2,4 s et 6,3 s (2 essais, 28/10) | **≈ 0,3-0,5 s, estimé** (pas déployé) : départ de la navigation 0,07-0,19 s + premier octet en prod 0,06-0,24 s + cadre, servi en 0,06-0,13 s en local |
| Session ouverte : `/`, 1er affichage (6 chargements alternés, médiane) | **3,86 s** | **0,10 s** (le cadre) |
| Session ouverte : `/`, contenu réel (même série, médiane) | 3,86 s | 2,36 s — borné par la base, l'écart est son bruit |
| Session ouverte, à froid (5 min) : clic → 1er affichage | 7,3 s | ≈ 0,3-0,5 s pour le cadre (estimé), contenu = la base |
| Fast 3G, `/` : 1er affichage | 4,6 s (local) · 11,0 s (prod, 27/10) | 2,1 s (local) |
| Base saturée (`shell_bundle` > 8 s) | ~25-30 s puis page d'erreur | second essai de la lecture groupée, puis écran « Kairo met du temps à répondre… » qui recharge seul (3 fois au plus) ; plus jamais l'ancien chemin |

Le contenu arrive au même moment qu'avant : il dépend de la base, que seule une instance plus grande
accélère (§ 5). Ce qui change, c'est que le cadre de l'app (sidebar et page en squelette) s'affiche tout
de suite et que les JS / CSS se chargent pendant l'attente au lieu d'après. React retient l'affichage du
contenu ~0,3 s quand il arrive juste après le cadre (pas de clignotement) : c'est le petit écart
« fin du document → contenu » de la version QA.

## 3. Tous les problèmes trouvés

Gravité : **critique** (bloque ou perd du temps à chaque visite), **majeur**, **moyen**, **mineur**,
**info** (vérifié, conforme ou bénin).

| # | Écran | Gravité | Problème | Preuve | Suite |
|---|---|---|---|---|---|
| 1 | Connexion → `/` (tout écran du shell) | critique | Base au-delà de 8 s : l'ancien chemin (~20 requêtes) achève la base, ~25-30 s puis page d'erreur | journaux 27/10 13:39:58 et 28/10 22:11:18 UTC (§ 1) | **#110** |
| 2 | Connexion → app | majeur | Rien ne s'affiche avant la fin des lectures : landing figée 2,4-7,3 s, 11 s en Fast 3G | HAR : document de `/` 1,9 Mo, fin à 2,1-6,7 s, FCP = fin | **#111** (empilée sur #110) |
| 3 | Tous les écrans du shell | majeur | Base lente et instable : `shell_bundle` 0,3-8,5 s, `inbox_view` jusqu'à 7,8 s, `reseau_bundle` jusqu'à 6,4 s | journaux Supabase 28/10 22:07-22:30 UTC ; swap (§ 1) | **décision de Ben** : instance Small (§ 5) |
| 4 | Réglages | moyen | 8 actions serveur au montage, exécutées l'une après l'autre par Next : sections remplies 1,5-2,7 s après le titre, dernière réponse à 3,0-10,2 s du rechargement | `serial.mjs` : 8 réponses en file, 175-720 ms chacune | **#115** : 3 actions, sections remplies 0,7-0,8 s après le titre |
| 5 | Pipeline | moyen (a11y, critique pour axe) | Le `role="tablist"` contient les boutons « limite d'en-cours » : liste d'onglets invalide pour un lecteur d'écran | axe `aria-required-children` | **#114** (axe 0) |
| 6 | Entreprises, Entretiens, Entraînement (questions, préparation, fiche d'entretien) | mineur | Aucun repère `<main>` : le lecteur d'écran ne trouve pas le contenu principal | axe `landmark-one-main`, `region` | **#114** (axe 0 sur les 5 écrans) |
| 7 | Rail à ≤ 920 px (iPhone) | mineur, visible | La bulle du libellé reste affichée sur la page après un tap (`:hover` collé sur écran tactile) | captures 390 ; opacité de la bulle après un tap : 1 | **#114** (opacité 0 ; au clavier inchangé) |
| 8 | Inscription par Google | moyen | L'écran de Google dit « Accéder à l'application **ealoldcwufvzytyhonpi.supabase.co** » : l'adresse technique de Supabase, pas Kairo, au moment où un inconnu décide de faire confiance | capture du 27/10, 1440 et 390 | **décision de Ben** : domaine personnalisé de Supabase Auth (§ 5) |
| 9 | Hébergement | moyen (conformité) | Projet Vercel en plan **Hobby**, que Vercel réserve à un « personal, non-commercial use » ; Kairo encaisse en Stripe live | `vercel api /v2/teams/…` : `plan: hobby` ; page Pricing de Vercel lue le 28/10 | **décision de Ben** : Pro 20 $/mois |
| 10 | Tous les écrans | moyen | Document du shell de 1,7 à 2,2 Mo (Inbox 2,16 Mo), dont ~0,8 Mo de dossiers de candidature ; en Fast 3G, c'est autant à télécharger avant de voir la page | tournée : taille décodée de chaque document | chantier à part, déjà au CLAUDE.md (« dossiers hors du shell ») — risque de perte : `application_save` remet `dossier` à NULL si la clé manque |
| 11 | Fiche `/offres/<id inconnu>` | mineur | Répond HTTP 200 avec le texte « introuvable » (pas 404) | `status.mjs` (27/10) | non corrigé : comportement de Next sous un `loading.tsx` (le statut part avant `notFound()`) ; page authentifiée, jamais indexée, aucun effet pour la personne |
| 12 | Barre d'espaces en verre, 390 | mineur | Le texte de la page se lit à travers la barre « Stages / Jobs / Programmes » quand il passe dessous (Pipeline : « Grouper par entreprise ») | captures 390 du 28/10 | décision de Ben (le verre de GlassMenu est son choix) |
| 13 | Landing, machine sans accélération graphique | info | Sans GPU (rendu WebGL sur le processeur), 2,7 s entre le clic sur Connexion et le départ de la navigation ; avec GPU 0,07-0,19 s | HAR du 27/10 (`--nogpu`) | à surveiller dans le dépôt de la landing |
| 14 | Arrivée dans l'app | info | 11-12 préchargements RSC des liens de la sidebar, souvent annulés (`ERR_ABORTED`) | HAR | bénin : 0,15-0,2 s chacun, accès gardé 1 min (#102) |
| 15 | Aujourd'hui, Inbox, Pipeline, Entreprises | info | Initiales des entreprises à 9,5-10,8 px, sous le plancher de 11 px | `small.mjs` : `span.tile` | conforme : tuile décorative (`aria-hidden`), le nom est écrit à côté |
| 16 | Tous | info | Mots anglais relevés (Settings, Search, Next) | textes des écrans | contenu (intitulés d'offres, CV, objets d'e-mails), pas l'interface |
| 17 | Mon CV, Retour arrière | info | Une fois 8,1 s (Mon CV) et 6,8 s (deux retours), 1,2-1,9 s les autres fois | tournée, actions | bruit de la base (n° 3), pas un défaut de l'écran |

Rien à signaler (vérifié) : aucun débordement horizontal à 390 sur les 16 écrans ; focus clavier visible
sur les 6 premiers éléments de chaque écran ; aucune erreur console ni réponse 4xx / 5xx de l'app hors
écritures coupées par le test ; fiche (ouverture 0,47 s pour ses 2 actions, Échap), Cmd + clic (annonce
d'origine dans un nouvel onglet, la fiche ne s'ouvre pas), tri et filtre de l'Inbox (80+ : 120 → 78 lignes
en 1,7-2,1 s, lecture serveur), ⌘K (0,64 s), déplacement d'une candidature au clavier (`]`, écriture
coupée : la ligne revient et le message « non enregistrée — Réessayer » s'affiche), Entreprises + filtre
(0,32 s), Courrier « À vérifier », retour arrière, rechargement. Pas de double chargement de `/login`
(un seul document ; la seconde « navigation » est l'initialisation du routeur).

## 4. Compte neuf, paywall, Stripe (27/10)

Inscription réelle par la landing (« Créer mon compte », `utm_source=landing`) avec
`abensur.benjamin+kairo-qa2710@gmail.com` : message « Lien envoyé » en 2,4 s, e-mail reçu ~8 s après la
demande ; le lien mène à `/abonnement` en 3,0 s (`/auth/confirm` 0,65 s → `/` 0,46 s → page 1,53 s) ;
« S'abonner · 9 € par mois » ouvre la Checkout Session en 1,1 s, page Stripe **en mode LIVE** affichée
4,4 s après le clic (non payé). Source d'inscription bien enregistrée (`landing` / `web`). Google : écran
de Google en 0,9-1,1 s (1440 et 390), voir n° 8.

Compte de test abonné : aucun moyen sans paiement réel côté app ; une ligne `subscription` de test a été
posée en base le 27/10 sur ce compte de test (jamais celui de Ben) pour vérifier le passage abonné →
`/bienvenue` (2,3-4,3 s). **Elle est restée en base** : son retrait a été refusé deux fois par le
contrôle des écritures le 28/10, à juste titre (pas d'effacement en prod depuis une session).
`user_id = 30ec1f0f-de19-430b-b9a3-4be84ec759ae` (la clé de la table est `user_id`), `plan = pro`,
`status = active`, `current_period_end = 2026-10-27 16:10 UTC`, sans client ni abonnement Stripe ;
`kairo_subscribed` accorde 3 jours de grâce : **accès ouvert jusqu'au 30/10 16:10 UTC**. À neutraliser par
Cowork.

## 5. Options chiffrées contre la lenteur (prix lus le 28/10, rien dépensé)

| Option | Coût | Effet attendu | Verdict |
|---|---|---|---|
| Cadre en streaming + fin de l'ancien chemin (#110, #111) | 0 | 1er affichage ≈ 0,3 s, plus de page d'erreur à 30 s ; contenu inchangé | à fusionner |
| Préchauffage (cron qui interroge l'app ou la base) | 0 (service cron Railway existant) | aucun : la base n'est jamais inactive (workers) ; le froid, c'est ~0,9 Go de travail dans 0,45 Go de RAM — un ping ne fait que déplacer le swap. Côté Vercel, Fluid compute préchauffe déjà les déploiements de prod | non |
| Fluid compute | 0 | **déjà actif** sur le projet `app` (`resourceConfig.fluid = true`, Node 24) | rien à faire |
| Cache du shell | 0 | données par compte qui changent à chaque action ; un cache servirait des états périmés (cartes, échéances) | non |
| Supabase **Micro** (1 Go) | Pro 25 $ − 10 $ de crédits + 10 $ = **25 $/mois** | tient tout juste, sans marge pour le cache de la base : paginerait encore sous charge | non |
| Supabase **Small** (2 Go, 1 000 IOPS de base) | Pro 25 $ − 10 $ + 15 $ = **30 $/mois** | tout tient en RAM avec ~1 Go de marge, débit disque ×4 : à froid ≈ à chaud ; plus de lecture coupée à 8 s. Le plan Pro supprime aussi la mise en pause d'un projet Free après une semaine d'inactivité | **recommandé** (décision de Ben) |
| Supabase Medium (4 Go) | 25 − 10 + 60 = 75 $/mois | inutile aujourd'hui | non |
| Domaine personnalisé de Supabase Auth (n° 8) | 10 $/mois par projet, **exige le plan Pro** | Google affiche le domaine de Kairo au lieu de `….supabase.co` | à décider avec Small (35 $/mois en tout) |
| Vercel Pro (n° 9) | 20 $/mois | conformité (usage commercial), journaux plus longs ; pas de gain de vitesse mesurable | à décider |

Sources : supabase.com/docs/guides/platform/compute-and-disk (Nano 0 $, Micro ~10 $, Small ~15 $,
Medium ~60 $, Large ~110 $ par mois), supabase.com/pricing (Pro « from $25/month », « $10/month in
compute credits », projets Free mis en pause après une semaine, domaine personnalisé « $10 per domain per
month per project »), vercel.com/pricing (Pro 20 $/mois, Hobby « personal, non-commercial use »),
vercel.com/docs/fluid-compute.

## 6. Les PR (aucune fusionnée, rien déployé, aucune migration)

| PR | Branche | Contenu | CI locale |
|---|---|---|---|
| #110 | `qa-shell-busy` | base saturée → second essai de `shell_bundle`, puis écran d'attente ; jamais l'ancien chemin (test `shell-busy.test.mts`, 7 cas, rouge sur main) | tests 1 248/1 248, tsc, lint, build ; ci-rest app 57/57, scraper 53/53 |
| #111 | `qa-shell-stream` (sur #110) | cadre de l'app en streaming (`<Suspense>`, `ShellFallback`) | idem |
| #114 | `qa-a11y` | tablist du Pipeline (`aria-owns`), `<main>` sur Entreprises / Entretiens / Entraînement, bulle du rail au survol seulement si le pointeur survole | tests 1 245/1 245, tsc, lint, build |
| #115 | `qa-reglages` | Réglages : 5 lectures lancées par la page en parallèle (promesses React 19), le profil candidat (réponses sensibles déchiffrées) reste lu par son action, hors du HTML | tests 1 245/1 245, tsc, lint, build |

GitHub Actions ne démarre pas (facturation, depuis le 19/10) : chaque PR a été rejouée en local (base
jetable avec stub auth + toutes les migrations, PostgREST 16.4 pour ci-rest). Ordre de fusion conseillé :
#110, #111, puis #114 et #115 (indépendantes).

## 7. Décisions de Ben

1. **Instance Supabase Small, 30 $/mois** (n° 3, § 5) : la seule chose qui accélère le contenu.
2. **Domaine personnalisé pour Supabase Auth**, 10 $/mois avec le plan Pro (n° 8).
3. **Vercel Pro**, 20 $/mois (n° 9).
4. Lancer le chantier « dossiers hors du shell » (n° 10) dans une session à part, test de non-perte d'abord.
5. Barre d'espaces en verre à 390 (n° 12) : la garder, ou un fond opaque sur téléphone.

## 8. Rejouer

Le banc est dans `docs/qa-2710/banc/` : `journey.mjs` (landing → app, HAR), `tour.mjs` (16 écrans, axe,
débordements, focus), `actions.mjs` (fiche, tri, ⌘K, Pipeline, Entreprises, Courrier), `serial.mjs`
(actions serveur en file), `ab.mjs` (A/B local main / QA, serveurs sur 3412 / 3411). Session : celle de
`scripts/perf/measure-shell.mts` (lien magique de la clé service-role, aucun e-mail, `revoke` à la fin),
lue dans `app/.env.local`. Écritures du navigateur vers Supabase coupées ; `actions.mjs` coupe en plus
toute requête POST pendant le déplacement d'une candidature. Lancer depuis un dossier hors du dépôt :
`npm i playwright @supabase/supabase-js @supabase/ssr@0.12.3 axe-core`, copier le banc, puis par exemple
`node journey.mjs ben-1440 --ben` ou `node tour.mjs tour-390 --w 390`. À rejouer après le passage à Small :
le contenu de `/` devrait passer sous la seconde, à froid comme à chaud.
