# Sentinelle : des parcours synthétiques en prod, toutes les heures

Demande de Ben (02/11/2026) : « un agent qui, à chaque fois, se connecte, paie, etc., pour
simuler des utilisateurs ». Cas réel du 29/10 : un ami n'a pu se connecter ni par lien, ni par
Google, et personne ne l'a su. La sentinelle est un service cron Railway (`kairo-sentinelle`,
projet `kairo` existant) qui parcourt Kairo comme une personne, mesure, et prévient Ben par
e-mail au **deuxième échec de suite** d'une étape.

Code : `sentinelle/` (Node 22, Playwright 1.63, Chromium sans écran). Base : migration **210**
(`kairo_internal_account`, `sentinel_run`, `sentinel_record`, `launch_stats` sans les comptes
internes). Écran : Réglages › **Santé** (propriétaire). Rien n'est en prod tant que Cowork n'a pas
fait le § 4.

## 1. Ce qu'un passage vérifie

| Étape | Compte | Rythme | Vert si… |
|---|---|---|---|
| `landing` | aucun | chaque heure | kairocareer.app répond (seuil 4 s), les liens d'inscription et de connexion (libellés FR ou EN) mènent à `/login`, qui montre le champ e-mail, « Recevoir un lien et un code » et « Continuer avec Google ». |
| `google` | aucun | chaque heure | « Continuer avec Google » passe par `…supabase.co/auth/v1/authorize` (fournisseur google, retour `app.kairocareer.app/auth/callback`, PKCE) puis arrive sur `accounts.google.com` avec le bon client OAuth et la bonne `redirect_uri` ; le cookie du vérificateur PKCE est posé sur l'app ; l'écran de Google affiche « Kairo ». La sentinelle ne saisit et ne clique rien chez Google. |
| `callback` | aucun | chaque heure | `/auth/callback` (code invalide, consentement refusé, rien) renvoie vers `/login?error=…` avec la bonne raison ; `/auth/confirm` (jeton invalide) montre la page « Se connecter à Kairo » (200) ; un POST de `/auth/verify` avec un jeton invalide renvoie vers `/login?error=used`, et le même POST venu d'un autre site est refusé (403). Jamais un 5xx. |
| `email-link` | **libre** | toutes les 4 h (0 h, 4 h, 8 h… UTC) | `/login` → « Recevoir un lien et un code » → l'e-mail arrive dans la boîte du compte (seuil 120 s) → un **faux scanner** suit le lien (HEAD puis GET, sans cookies, comme Microsoft Safe Links) → la personne ouvre le lien, clique « Se connecter » sur la page `/auth/confirm` → elle est connectée et arrive sur `/abonnement`. Si un GET recommence à consommer le jeton (régression du correctif lien-scanner, `9db25496`, en prod le 02/11), l'étape rougit et l'alerte nomme le bug du 29/10. |
| `email-code` | **abonné** | toutes les 4 h (2 h, 6 h, 10 h… UTC) | Le code à 6 chiffres de l'e-mail, tapé dans le champ « Code reçu par e-mail » de `/login` puis « Se connecter avec le code », connecte (sinon vérifié par l'API, en avertissement). Si l'e-mail n'a pas de code (gabarits `supabase/templates/` pas encore posés dans Supabase par `scripts/auth/email-templates.mjs`) : avertissement, connexion par le lien. `SENTINELLE_REQUIRE_CODE=1` en fait un échec : à poser dès que le premier passage a trouvé le code. |
| `checkout` | **libre** | chaque heure | Le compte sans abonnement est gardé sur `/abonnement` ; la page montre 9 € et 79 € ; « S'abonner » ouvre Stripe Checkout en **LIVE** (`cs_live_…`) au bon montant (mensuel les heures paires, annuel les impaires), lu dans toutes les frames visibles du récapitulatif Stripe. Arrêt sur la page de Stripe : aucune carte, aucun paiement. |
| `pages` | **abonné** | toutes les 4 h (1 h, 5 h, 9 h… UTC) | Aujourd'hui, Inbox, une fiche d'offre, Pipeline, Entreprises, Entraînement, Courrier, Mon CV s'ouvrent à leur adresse, sans réponse 5xx (Vercel ou Supabase), sans erreur de console, sans l'écran « Quelque chose a lâché », sous 10 s chacun. |
| `wishlist` | **abonné** | toutes les 4 h (avec `pages`) | Sur la fiche d'une offre : « Ajouter à la Wishlist », candidature constatée via la Data API sous la RLS du compte, puis « Annuler », disparition constatée de la même façon, puis la fiche repropose « Ajouter à la Wishlist ». |
| `history` | — | chaque heure | Le passage est enregistré en base (`sentinel_record`). Avertissement si l'état n'est pas durable (bucket ou clé absents) : sans lui, ni série d'échecs (donc ni alerte), ni session gardée, et aucune reconnexion par e-mail hors des étapes `email-*` (le plafond sur 24 h ne compterait rien) ; le point du jour (semaine du lundi, rappel) ne se fait qu'à son heure. |

L'étape `crons` (services cron de Railway, en retard ou en échec) écrit aussi, depuis le lot 4 de l'admin (11/12),
l'âge du dernier passage de chaque cron en minutes dans ses métriques (`<service>_age_min`, ex. `kairo_backup_age_min`) :
c'est ce que lit Admin › Santé › Tâches du jour, l'app n'appelant jamais l'API Railway.

Après un premier échec, une étape « toutes les 4 h » rejoue **une fois** l'heure suivante, pour
que « deux échecs de suite » prenne une heure et pas huit. Au-delà, elle reprend son rythme.
Les écrans de l'abonné (`pages`, `wishlist`) sont espacés depuis le 30/11/2026 (chantier egress,
`docs/egress.md` § Logs) : chaque passage lisait huit écrans de données et ajoutait ~47 requêtes
aux journaux Supabase, 24 fois par jour. `SENTINELLE_APP_EVERY_H=1` rétablit le rythme horaire.

**Ce qui n'est pas vérifié, et pourquoi** : l'inscription d'un compte neuf (une seule fois, au
premier passage ; une inscription répétée créerait des comptes à effacer — phase 2, § 7) ; la
connexion Google de bout en bout (§ 6) ; le paiement complet (§ 6) ; les écrans qui lancent de
l'IA (copilote, fiches du CV, jury, Capture) — aucun de leurs boutons n'est touché.

## 2. Alertes, semaine, historique

Tous ces e-mails suivent le gabarit commun des e-mails techniques (`emails/`, `src/templates.ts`,
`docs/EMAIL.md`), en HTML et en texte, expéditeur `KAIRO_OPS_FROM` (« Kairo (ops) »).

- **Panne** : au 2e échec de suite d'une étape (`SENTINELLE_FAILS_BEFORE_ALERT`), UN e-mail à
  `KAIRO_ALERT_TO` (variable, jamais dans le code), objet « Panne : <étape> » : l'étape, sa phrase
  (ex. « après le passage du faux scanner… retour sur /login?error=invalid… exactement le bug du
  29/10 »), sa durée, la page, et un **lien signé vers la capture** (7 jours ; avant le 24/11/2026,
  une pièce jointe de près de 2 Mo). La capture est gardée dans le bucket de l'état, sous
  `captures/<AAAAMMJJ>-<HHMM>-<étape>.png`, et purgée après 8 jours par la sentinelle elle-même
  (Railway n'a pas de règle de cycle de vie) ; sans bucket, l'e-mail dit qu'elle n'est pas gardée.
  Une seule alerte par série ; « Rétabli : <étape> » au premier passage au vert. La série n'est marquée alertée qu'après acceptation par Resend ; sinon le
  passage suivant réessaie. Le journal `mail` donne le statut `accepted` et l'identifiant Resend
  (jamais l'adresse), tandis que `mail.failed` explique un refus ou une réponse incomplète.
- **Le lundi, la semaine** (décision de Ben, 24/11/2026) : au premier passage après 06:00 UTC
  (`SENTINELLE_DIGEST_HOUR_UTC`), les 7 derniers jours par étape (au vert / passages, échecs,
  avertissements, médiane, max, dernier signal), ce qui est encore en panne, les e-mails de
  connexion consommés. **Les autres jours, rien quand tout est vert** ; seulement un rappel
  « Toujours en panne : <étapes> » quand une étape alertée est encore rouge (plus de résumé
  quotidien : il partait tous les jours, même au vert).
- **Historique** : table `sentinel_run` (90 jours), lue dans Réglages › Santé : état et durée
  médiane de chaque étape, 24 derniers passages. Ni capture ni adresse complète en base : le détail d'un échec cite au plus l'origine et le
  chemin d'une page (jamais de paramètre, d'ancre ni de jeton : `safeUrl`).
- Sortie du processus : 0 même quand Kairo est en panne (c'est l'alerte qui le dit) ; 1 seulement
  si la sentinelle n'a pas pu tourner (Railway affiche alors le cron en échec).

## 3. Règles

- **Deux comptes dédiés, jamais celui de Ben** : `libre` (sans abonnement : paywall, Checkout) et
  `abonne` (accès accordé EN BASE par Cowork : écrans, Wishlist). Ils sont **internes**
  (`kairo_internal_account`, par identifiant) :
  - hors du compteur de lancement (`launch_stats`, réécrite par la 210) ;
  - **aucune IA payante** : leur `llm_quota` passe à 0 $ dès qu'ils sont marqués (déclencheur de
    la 210 ; tous les chemins payants du worker passent par ce plafond), le worker ne les enfile
    pas pour la notation du jour (`routing.internal_users`, `llm_worker.active_accounts`), et
    l'accueil de l'abonné est marqué fait en base (finir `/bienvenue` enfilerait une notation) ;
  - jamais l'e-mail du jour (`alerts.asked`) ; aucun autre e-mail marketing n'existe ;
  - facturation : l'accès de l'abonné est une ligne `subscription` sans client Stripe (aucun
    webhook, aucune facture) ; les sessions Checkout ouvertes par le compte libre expirent seules
    en 24 h sans créer de client Stripe ;
  - mesure d'audience : le script et les envois de Vercel Web Analytics sont neutralisés dans le
    navigateur de la sentinelle ; son agent utilisateur porte `KairoSentinelle/1.0`.
- **RLS et paywall tels quels** : la sentinelle lit et écrit comme ses comptes (clé publique +
  leur jeton), jamais en service-role ; elle ne voit rien du compte de Ben.
- **Secrets** : seulement des variables Railway. L'état (séries d'échecs, cookies des deux
  comptes, 180 derniers passages — une semaine et de la marge, compactés : ni phrase d'étape au
  vert ni adresse de page) est chiffré AES-256-GCM dans le bucket Railway
  `kairo-sentinelle-state`, hors de Supabase (un moniteur ne range pas sa mémoire chez ce qu'il
  surveille). Jamais un lien, un code ou un jeton dans un journal, un e-mail ou la base.
- **Aucun défi contourné** : si `/login` affiche un jour un Turnstile, l'étape passe en
  avertissement ; Google n'est jamais automatisé au-delà de son écran d'accueil.

## 4. Mise en service — ce que fait Cowork, dans l'ordre

La connexion des deux comptes internes ne dépend plus d'une boîte mail. Cowork applique les
migrations, puis lance un script local qui crée ou retrouve les comptes par l'API Auth Admin
(sans e-mail, déjà confirmés), fait tourner leurs mots de passe et le jeton RPC, applique leur
configuration interne et pose les cinq variables Railway par entrée standard. Aucun secret n'est
affiché ni écrit sur disque. Vérifier d'abord l'existant avec `railway service list` et
`supabase migration list --linked`.

1. **Migration 210** : l'appliquer (additive, rejouable ; testée sur Postgres local :
   `scraper/tests/test_sentinelle_db.py`, `test_paywall_db.py`, `test_signup_attribution_db.py`,
   `test_safeupdate_db.py`), puis `supabase migration repair --status applied 210 --linked` si
   elle passe par le MCP.
2. **Migration 214** : l'appliquer après la 210. Elle ajoute seulement la RPC
   `sentinel_setup_password_accounts`, `security definer`, exécutable par `service_role` seule ;
   la sentinelle en production ne reçoit jamais cette clé.
3. **Comptes et variables** : depuis le Mac, avec la `service_role` déjà dans `scraper/.env` :
   `bash scripts/sentinelle/setup-password-accounts.sh`. Rejouable : les comptes ne sont pas
   recréés, les mots de passe et le jeton RPC tournent. Contrôle sans mutation : ajouter
   `--dry-run`. Les adresses fixes `sentinelle-libre@kairocareer.app` et
   `sentinelle-abonne@kairocareer.app` ne reçoivent aucun message.
4. **Bucket Railway** `kairo-sentinelle-state` dans le projet `kairo`, région `ams` (comme
   `kairo-backups`). Pas `kairo-sentinelle` : c'est le nom du service, et les références
   `${{nom.VARIABLE}}` ne doivent pas se confondre.
5. **Service cron** `kairo-sentinelle` (projet `kairo`) : source `Benabens/kairo`, branche `main`,
   répertoire racine `/sentinelle`, fichier de config `/sentinelle/railway.json` (Dockerfile,
   cron `17 * * * *`, restart policy **NEVER**, watch patterns de `railway.json` : `src/**`, `package*.json`, `tsconfig.json`, `Dockerfile`
   sous `/sentinelle`), région
   `europe-west4`, pas de domaine, pas de volume. Variables : tableau ci-dessous.
   La reconnexion ordinaire utilise le grant Supabase `password` avec la clé anon et pose les
   cookies SSR de l'app. Les étapes `email-link` / `email-code` restent disponibles si une boîte
   et une clé de lecture sont ajoutées plus tard ; sans boîte, elles sont simplement sautées.
6. Relancer à la main une fois : `checkout`, `pages` et `wishlist` utilisent les comptes par mot
   de passe ; Checkout s'arrête toujours sur la page Stripe, sans carte ni paiement.
7. Réglages › Santé doit montrer le passage, puis laisser le cron.

### Variables du service `kairo-sentinelle`

| Variable | Valeur | Où la trouver |
|---|---|---|
| `SUPABASE_URL` | `https://ealoldcwufvzytyhonpi.supabase.co` | publique |
| `SUPABASE_ANON_KEY` | la clé anon (publique, celle du navigateur) | Supabase › Project Settings › API, ou `NEXT_PUBLIC_SUPABASE_ANON_KEY` de Vercel — **jamais la service-role** |
| `SENTINELLE_RPC_SECRET` | secret aléatoire | posé par `setup-password-accounts.sh` et la RPC 214 |
| `SENTINELLE_LIBRE_EMAIL` | `sentinelle-libre@kairocareer.app` | posé par le script, boîte inexistante |
| `SENTINELLE_ABONNE_EMAIL` | `sentinelle-abonne@kairocareer.app` | posé par le script, boîte inexistante |
| `SENTINELLE_LIBRE_PASSWORD` | secret aléatoire | posé par `setup-password-accounts.sh` |
| `SENTINELLE_ABONNE_PASSWORD` | secret aléatoire | posé par `setup-password-accounts.sh` |
| `RESEND_API_KEY` | clé d'envoi (secret) | déjà requise pour alertes/résumé ; ne permet pas nécessairement la lecture |
| `KAIRO_ALERT_TO` | l'adresse d'alerte de Ben | la même que sur `kairo-scan` (`${{kairo-scan.KAIRO_ALERT_TO}}`) |
| `KAIRO_OPS_FROM` | `Kairo (ops) <ops@kairocareer.app>` | comme `kairo-scan` (à défaut : `KAIRO_ALERT_FROM`) |
| `SENTINELLE_STATE_KEY` | `openssl rand -base64 32` (secret) | **généré par Ben** ; perdue = la sentinelle repart de zéro, rien d'autre |
| `BUCKET_ENDPOINT` | `${{kairo-sentinelle-state.ENDPOINT}}` | référence au bucket |
| `BUCKET_NAME` | `${{kairo-sentinelle-state.BUCKET}}` | référence |
| `BUCKET_ACCESS_KEY_ID` | `${{kairo-sentinelle-state.ACCESS_KEY_ID}}` | référence |
| `BUCKET_SECRET_ACCESS_KEY` | `${{kairo-sentinelle-state.SECRET_ACCESS_KEY}}` | référence |
| `BUCKET_REGION` | `${{kairo-sentinelle-state.REGION}}` | référence |
| `SENTINELLE_GOOGLE_CLIENT_ID` | `949968751837-he7g0dhuh5hdk4nvll8e376l20cmiftk.apps.googleusercontent.com` | public : lu le 02/11 dans la redirection de `/auth/v1/authorize` (client « Kairo ») |

Optionnelles (défauts du code) : `SENTINELLE_EMAIL_EVERY_H` (4), `SENTINELLE_APP_EVERY_H` (4), `SENTINELLE_EMAIL_DAILY_MAX`
(16 e-mails de connexion sur 24 h ; au-delà, plus aucun envoi), `SENTINELLE_FAILS_BEFORE_ALERT`
(2), `SENTINELLE_DIGEST_HOUR_UTC` (6), `SENTINELLE_PAGE_MAX_MS` (10000),
`SENTINELLE_LANDING_MAX_MS` (4000), `SENTINELLE_DELIVERY_MAX_MS` (120000),
`SENTINELLE_DEADLINE_MIN` (12), `SENTINELLE_REQUIRE_CODE` (0), `SENTINELLE_OFFER_ID` (une offre
fixe pour la fiche et la Wishlist ; sinon la plus récente que le compte voit),
`SENTINELLE_CONSOLE_IGNORE` (expression régulière d'erreurs de console connues),
`SENTINELLE_ONLY` (liste d'étapes), `SENTINELLE_DRY=1` (rien n'est envoyé, enregistré ni écrit dans l'état durable),
`SENTINELLE_RESEND_READ_KEY` (clé de lecture séparée ; absente, les étapes e-mail sont sautées),
`KAIRO_LANDING_URL` / `KAIRO_APP_URL` (défauts : les adresses de prod ; pour un essai local),
`SENTINELLE_GOOGLE_REDIRECT_URI` (défaut : `SUPABASE_URL/auth/v1/callback`),
`BUCKET_REGION` (défaut `auto`), `KAIRO_OPS_FROM` (défaut ci-dessus).

Aucune variable absente n'empêche le démarrage : l'étape qui en dépend passe en « skip » ou en
avertissement (sans `SENTINELLE_GOOGLE_CLIENT_ID`, `google` reste en avertissement ; sans
`SUPABASE_*` / `SENTINELLE_RPC_SECRET`, rien n'est enregistré en base ; sans `RESEND_API_KEY`,
ni connexion par e-mail ni alerte ; sans bucket ou clé d'état, mode non durable ci-dessus). Une
valeur invalide arrête le passage (sortie 1).

### Essai en local

```bash
cd sentinelle && npm ci && npx playwright install chromium
npm run verify                      # typecheck, biome, tests (dont le faux scanner dans Chromium), build
SENTINELLE_DRY=1 SENTINELLE_ONLY=landing,google,callback npm run run:local   # sans compte, sans envoi
```

Mesure du 02/11 contre la prod (essai à blanc, sans compte, après le correctif lien-scanner) :
`landing` vert (landing en 0,8 s), `google` vert (bon client OAuth, écran « Kairo »), `callback`
vert (5 retours invalides proprement renvoyés, POST d'un autre site refusé en 403). Les étapes
avec compte n'ont pas pu tourner : les comptes, la boîte et les clés sont à créer (§ 4).

## 5. Décision de Ben : la boîte mail

Chez Resend, **chaque e-mail reçu compte dans le quota comme un e-mail envoyé** (offre gratuite :
100 par jour, 3 000 par mois, partagés avec les liens de connexion des vrais comptes). Une
connexion par e-mail de la sentinelle coûte donc 2. Au rythme par défaut (un e-mail toutes les
2 h, lien et code alternés) : 12 e-mails, soit **24 unités par jour** sur 100 ; au plus 32 au
plafond de 16 e-mails (`SENTINELLE_EMAIL_DAILY_MAX`, reconnexions comprises), plus les alertes
envoyées (et la semaine, le lundi).

| Option | Coût | DNS | Remarque |
|---|---|---|---|
| **A. Adresse gérée `<id>.resend.app` du compte Resend de Kairo** (recommandée) | 0 € | aucun | 2 unités de quota par connexion ; rien à poser chez Spaceship. |
| B. Sous-domaine `sentinelle.kairocareer.app` (Resend › Domains, réception activée) | 0 € | un MX chez Spaceship, hôte `sentinelle`, valeur donnée par Resend | Même quota que A ; adresses « Kairo » ; Resend gratuit : 3 domaines vérifiés au plus. |
| C. Un second compte Resend gratuit, réservé à la réception | 0 € | aucun (`.resend.app` de ce compte) | La réception ne mange plus le quota de Kairo (1 unité par connexion) ; deux comptes à tenir. |
| D. Resend Pro (20 $/mois, 50 000 e-mails) | 20 $/mois | — | Permettrait un e-mail à chaque passage ; inutile tant que Kairo reste sous ~60 connexions par jour. |

L'adresse de suivi existante (`suivi.kairocareer.app`) n'est **pas ouverte** (aucun MX le 02/11)
et sert aux comptes publics : la sentinelle ne s'y mêle pas.

## 6. Décisions de Ben : paiement complet, Google de bout en bout

**Paiement jusqu'au bout** (proposé, rien n'est fait) :

1. *Code promo 100 % réservé au client Stripe de la sentinelle.* Aujourd'hui Checkout est créé
   avec `payment_method_collection: "always"` (`app/src/lib/billing.ts`) : même à 0 €, Stripe
   demande une carte. Il faudrait passer à `"if_required"` — ce qui change la page de paiement de
   TOUS les clients le jour où un code à 100 % circulerait. Puis : coupon 100 % + code de
   promotion restreint au seul client de la sentinelle (`customer`), abonnement actif par le
   webhook, accès vérifié, résiliation immédiate. Fiable, mais touche la route de paiement réelle
   et crée chaque jour un abonnement à 0 € dans le compte Stripe live (à exclure des chiffres).
2. *Environnement de test séparé* : un déploiement de préversion Vercel branché sur Stripe en
   mode test, carte de test 4242, webhook de test. Ne touche rien de la prod, mais ne prouve pas
   que la prod encaisse (clés et webhook live non testés).

Recommandation : garder le contrôle actuel (Checkout LIVE au bon prix, chaque heure) et ajouter
l'option 2 si Ben veut voir le webhook et l'ouverture de l'accès tourner ; l'option 1 seulement
s'il accepte de changer `payment_method_collection` pour tous.

**Google de bout en bout** : automatiser une connexion Google enfreint leurs règles et déclenche
leurs défis ; la sentinelle s'arrête à l'écran de Google. Possible plus tard, si Ben le confirme :
un compte Google DÉDIÉ créé par lui, connecté une fois à la main dans un profil de navigateur
dont l'état chiffré devient un secret Railway ; à chaque passage, choix du compte sur l'écran de
Google et retour sur `/auth/callback`. Toute vérification demandée par Google = échec « session
Google à renouveler » et un e-mail à Ben, jamais résolu par la sentinelle.

## 7. Phase 2 (demandes reçues le 02/11 pendant le travail, à confirmer)

Reçues comme messages non vérifiés en cours de session, donc non faites : vraie connexion Google
(§ 6), paiement complet par code promo (§ 6), et des **personas étudiants** (3-4 profils fictifs :
robotique EPFL/ETH, finance/quant France, data science Allemagne, design) qui s'inscrivent,
finissent l'accueil, laissent Kairo construire LEUR Inbox (donc de l'IA, plafonnée par compte,
contraire à la règle « aucune IA » de cette phase), et un rapport quotidien « comment Kairo aurait
marché pour cet étudiant ». Ce qui est prêt pour les brancher : étapes indépendantes
(`sentinelle/src/steps/`), rythme par étape (`schedule.ts`), comptes nommés (`AccountKey`),
budget d'IA par compte interne (`llm_quota` posé par la 210, à relever pour un persona).

## 8. Fichiers

- `sentinelle/` : le service (`src/main.ts` passage, `src/steps/*` étapes, `login.ts` lien,
  faux scanner, code, `mail.ts` boîte Resend, `alerts.ts` + `schedule.ts` + `state.ts` décisions
  pures, `store.ts` bucket chiffré, `notify.ts` e-mails et base) ; `Dockerfile`, `railway.json`.
- `supabase/migrations/210_sentinelle.sql`, `supabase/rollback/210_sentinelle_down.sql`,
  `scripts/sentinelle/setup.sql`.
- `scraper/scoring/routing.py` (`internal_users`), `scraper/llm_worker.py`
  (`active_accounts`), `scraper/alerts.py` (`asked`) ; tests `test_internal_accounts.py`,
  `test_sentinelle_db.py`.
- App : `lib/sentinel-health.ts`, `components/settings/health-section.tsx`,
  `lib/data-actions.ts` (`fetchSentinelRuns`).
- CI : `.github/workflows/ci-sentinelle.yml` (`npm run verify` de `sentinelle/`, Chromium compris).
