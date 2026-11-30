# COPILOT.md — le copilote de candidature, pour tous les comptes (exploitation)

> **Depuis le 30/11 (migration 230)** : le worker ne sonde plus sa file, il est réveillé par `LISTEN kairo_jobs` (variable `KAIRO_LISTEN_DB_URL`), filet de 5 min, sommeil de 30 min sur 402 — `docs/WORKERS-REVEIL.md`.

> Décision de Ben du 12/10/2026 : le copilote devient LA fonction de Kairo, pour tous les
> utilisateurs. Spec : `docs/COPILOT-SPEC.md`. Historique du jalon S1 : `docs/copilot-s1/RAPPORT-S1.md`.
> Ce document dit comment ça tourne, ce qu'il faut poser en prod, combien ça coûte, et quoi faire
> quand ça ne marche pas.

## En une image

```
fiche de l'offre (app.kairocareer.app) ── « Candidater avec le copilote »
      │ POST /api/copilot/batches (RLS du compte)            message externe « ce lot existe »
      ▼                                                             │
 copilot_run ◀── relevé du formulaire ── extension Chrome (dans le navigateur de la personne)
      │                                       ▲   lit et remplit la page, jamais le bouton final
      ▼ copilot_task (backend posé par la base)│
   ┌──────────────────────────┐               │ réponses relues dans le panneau
   │ propriétaire → claude-cli │  Mac de Ben   │
   │ tout autre   → sdk        │  Railway `kairo-copilot` (copilot_worker.py --backend sdk)
   └──────────────────────────┘               │
      │ règles + mémoire du compte + modèle dans les limites du plan
      ▼
 application.dossier ───────────────────────────┘
      … la personne clique « Submit », la page confirme → copilot_mark_submitted → « Candidaté »
```

- **L'extension** ne décide d'aucune réponse et ne parle qu'à Kairo. Elle relève les questions,
  écrit les réponses du dossier, marque les incertaines, et constate l'envoi fait par la personne.
- **Le cerveau** (`scraper/copilot_worker.py`) prépare le dossier : règles écrites, mémoire du
  compte (même question → même réponse), puis modèle pour les listes que le profil ne tranche pas
  et les brouillons. Jamais de réponse sensible dans un prompt (`scraper/apply/fill.py`).
- **Le profil** d'un compte public est celui de Réglages › Profil candidat (`apply_profile`,
  réponses sensibles chiffrées, migration 050). Celui du propriétaire reste son fichier local.

## Ce qui tourne où

| Quoi | Où | Pour qui |
|---|---|---|
| App + routes `/api/copilot/*` | Vercel `app` (app.kairocareer.app) | tous |
| Fonction `copilot-pair` (code → session de l'extension) | Supabase | tous |
| `copilot_worker.py --backend sdk` | Railway, service **`kairo-copilot`** (projet `kairo`, `048a0378-…`) | tous les comptes sauf le propriétaire |
| `copilot_worker.py --backend claude-cli` | Mac de Ben, LaunchAgent `com.ben.kairo-copilot-worker` | le propriétaire |

Le Mac de Ben n'est nécessaire qu'à SON compte : c'est la règle « le propriétaire ne passe jamais
par un backend facturé » (`docs/LLM-ROUTING.md`, garde `copilot_task_backend_guard` de la 081).
**Décision de Ben du 12/10, verrouillée** : son compte reste servi par son abonnement Claude Max,
par le CLI `claude` sur son Mac — jamais par l'API payante. Ce n'est pas provisoire.

## Le worker du Mac (compte du propriétaire)

Il doit tourner en continu : un LaunchAgent dédié, `scraper/com.ben.kairo-copilot-worker.plist`
(même modèle que `com.ben.kairo-llm-worker`). launchd le lance à l'ouverture de session et le
relance s'il s'arrête (au plus toutes les 15 s) ; journal dans `~/Library/Logs/kairo/copilot-worker.log`
(erreurs : `copilot-worker.err`). Il lit le `.env` et `apply/profile.yaml` du checkout principal
`~/Projects/kairo`, comme les deux autres agents. Aucun secret dans le fichier.

Installation (Cowork, une fois — le checkout principal doit être à jour de main) :

```bash
cd ~/Projects/kairo/scraper && uv run python copilot_worker.py --check   # « Profil admis », puis « Propriétaire reconnu »
mkdir -p ~/Library/Logs/kairo
# Le fichier du dépôt est un MODÈLE : son ALLOWED_EMAIL (l'adresse du compte du propriétaire —
# une identité, pas un secret, mais aucune n'est commitée) se remplit à l'installation.
OWNER=$(grep '^ALLOWED_EMAIL=' ~/Projects/kairo/app/.env.local | cut -d= -f2- | tr -d "\"'")
sed "s|__ALLOWED_EMAIL__|$OWNER|" ~/Projects/kairo/scraper/com.ben.kairo-copilot-worker.plist \
  > ~/Library/LaunchAgents/com.ben.kairo-copilot-worker.plist
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.ben.kairo-copilot-worker.plist
launchctl print gui/$(id -u)/com.ben.kairo-copilot-worker | grep -E "state|last exit"   # state = running
tail -3 ~/Library/Logs/kairo/copilot-worker.log                                        # « ▸ worker du copilote (claude-cli) »
```

**Qui est le propriétaire** (incident du 13/10). Le worker du Mac route vers l'abonnement du
propriétaire : il doit connaître son adresse (`ALLOWED_EMAIL`). Il la lit dans son environnement
(le LaunchAgent ci-dessus, ou `scraper/.env`), sinon dans `app/.env.local` du checkout d'où il
tourne. Lancé depuis un checkout qui n'a pas ce fichier (`kairo-run`), il plantait au premier
remplissage (`RoutingError`), après un `--check` qui disait « Profil admis ». Désormais le modèle
porte la variable, `--check` dit « Propriétaire reconnu » ou s'arrête, et un worker qui ne sait
pas pour qui il travaille s'arrête en une phrase au lieu de planter. Une installation déjà
faite à la main (variable ajoutée dans `~/Library/LaunchAgents`) n'a rien à refaire.

Arrêter : `launchctl bootout gui/$(id -u)/com.ben.kairo-copilot-worker`. Après une mise à jour de
main : `launchctl kickstart -k gui/$(id -u)/com.ben.kairo-copilot-worker` (il repart sur le code neuf).
Un worker lancé à la main dans un terminal fait doublon : le fermer (les deux se partagent la file
sans se marcher dessus, mais un seul suffit).

**Panne de réseau ou de base** (13/10). La boucle des deux workers (Mac et cloud) ne sort plus
sur une erreur : elle attend 2 s, 5 s, 15 s, 30 s, puis une minute au plus entre deux essais, et
reprend son rythme dès que la file répond (`serve`, `scraper/copilot_worker.py`). Le journal dit
la panne une fois (« passe interrompue », avec le type de l'erreur), la rappelle toutes les
vingt tentatives, dit son retour (« service rétabli ») — jamais une trace par essai, jamais le
message de l'erreur. Un
arrêt demandé est entendu dans la seconde, même pendant une attente. Avant, le processus sortait
et launchd le relançait toutes les 15 s : 1 743 relances et 9 Mo dans `copilot-worker.err`
pendant la coupure de la nuit du 13/10 (ce fichier peut être vidé : `: > ~/Library/Logs/kairo/copilot-worker.err`).
Un Mac allumé hors ligne ne fait plus sortir le worker non plus : le client de la file se crée
dans la boucle. `--once` reste une passe unique, qui dit sa panne.

**Quand le Mac ne répond pas** (endormi, éteint, hors ligne) — N = **20 secondes**, le même délai des
deux côtés (`BRAIN_WAIT_MS` dans l'app, `MAC_WAIT_SECONDS` dans le worker ; réglable sur Railway
par `KAIRO_COPILOT_MAC_WAIT_SECONDS`) :

1. Dès la mise en file, le panneau dit « Ton remplissage attend ton Mac… ».
2. À 20 s sans que le Mac ait pris la tâche : « Ton Mac ne répond pas : ton remplissage l'attend.
   Sans lui, Kairo remplit par les règles seules ce que ton profil candidat (Réglages) sait. »
3. Le service du cloud (`kairo-copilot`) prend alors la tâche et remplit par les **règles seules** :
   aucun modèle, aucun appel payant, rien de compté (ni dépense, ni quota). Le panneau le dit :
   « Ton Mac n'a pas répondu : Kairo a rempli par les règles seules, sans IA. Quand il est allumé,
   recharge cette page : l'IA complètera le reste. »

Ce que la bascule ne fait pas : elle ne sert pas une tâche si le Mac travaille (une de ses tâches
tourne depuis moins de 2 minutes), ni si le compte n'a pas de **profil candidat en base** (Réglages) —
le profil du fichier `apply/profile.yaml` ne vit que sur le Mac, le cloud ne le lit jamais ; la tâche
attend alors le Mac, rien n'est refusé. La prise est conditionnelle : si le Mac se réveille au même
instant, c'est lui qui sert (`mac_fallback`, `scraper/copilot_worker.py`).

## Mise en prod — gestes de Cowork, dans l'ordre

Rien ici n'est fait par une session. Les migrations d'abord : aucun code ne part en prod avant elles.

1. **Vérifier l'existant** : `supabase migration list --linked` (relevé le 12/10 : 083 et 087 sont
   appliquées, **088 et 089 manquent**) ;
   `railway status` dans le projet `kairo` (attendu : `kairo-llm-worker`, `kairo-apply`, pas encore
   `kairo-copilot`).
2. **Migrations** (additives, rejouables, éprouvées sur Postgres local) :
   - `supabase/migrations/088_attestation_acknowledgment.sql` — onzième type de case (accusés de lecture) ;
   - `supabase/migrations/089_copilot_public.sql` — lève le verrou « propriétaire seulement » de la
     072, crée le registre du quota `copilot_dossier`.
   Ne PAS rejouer la 072 après la 089 (sa section 3 reposerait le verrou).
3. **Fonction Supabase `copilot-pair`** : rien à faire. Relevé le 12/10 : active, version 1,
   déployée le 09/10 à 01:50:59 — après le dernier changement de son code (`879bedb`, 01:50:16).
   Pour la redéployer un jour :
   `supabase functions deploy copilot-pair --no-verify-jwt --project-ref ealoldcwufvzytyhonpi`
4. **Fusionner la PR #17**, puis **Railway** — un service de plus dans le projet existant (ne pas
   créer de projet) :
   - service `kairo-copilot`, dépôt `Benabens/kairo`, branche `main`, répertoire racine `scraper`,
     chemins surveillés `scraper/**`, région EU West ;
   - variables : `RAILWAY_DOCKERFILE_PATH=Dockerfile.copilot`, et les mêmes valeurs que les
     services voisins pour `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`,
     `KAIRO_SPEND_CAP_USD` (celles de `kairo-llm-worker`) et `KAIRO_APPLY_PROFILE_KEY` (celle de
     `kairo-apply` et de Vercel) ;
   - pas de domaine, pas de volume ; politique de redémarrage « toujours ». Journal attendu au
     démarrage : `▸ worker du copilote (sdk) — modèle : claude-haiku-5-5`.
   - un seul exemplaire suffit pour commencer. Il sert une tâche à la fois (5 à 20 s avec le
     modèle) : si l'attente monte, passer à 2-3 réplicas — la file le supporte
     (`copilot_task_claim` ne donne jamais la même tâche à deux workers).
5. **Vercel** : `./deploy.sh` depuis un worktree propre de `main`. Aucune variable nouvelle pour
   démarrer (l'extension chargée à la main a un identifiant connu de l'app).
6. **Essai de bout en bout sur un compte non propriétaire** (ci-dessous) avant d'en parler à qui que ce soit.
7. **Après l'acceptation du Chrome Web Store** (`extension/store/PUBLIER.md`) : poser
   `NEXT_PUBLIC_KAIRO_EXTENSION_ID` et `NEXT_PUBLIC_KAIRO_EXTENSION_URL` sur Vercel, redéployer.

Retour arrière : `supabase/rollback/089_copilot_public_down.sql` (repose le verrou) ; arrêter le
service `kairo-copilot` coupe le cerveau des comptes publics sans toucher au reste (leurs
remplissages affichent « Kairo met plus de temps que prévu »).

## Essai de bout en bout (compte non propriétaire) — scénario à jouer

Compte de test : une adresse qui n'est pas celle de Ben. Chrome avec l'extension
`release/kairo-copilot-<version>-unpacked.zip` chargée (`cd extension && npm run package`).

| # | Geste | Attendu |
|---|---|---|
| 1 | S'inscrire sur app.kairocareer.app, finir la bienvenue | Inbox avec des offres |
| 2 | Réglages › Profil candidat : identité, études, CV (PDF), droit au travail | enregistré |
| 3 | Réglages › Copilote : les trois étapes, « Connecter l'extension » | un code de 8 caractères, 5 minutes |
| 4 | Icône Kairo dans Chrome › taper le code | « Extension connectée » dans Réglages, sans recharger |
| 5 | Ouvrir une offre Greenhouse (source `ats:greenhouse:*`) pas encore suivie › « Candidater avec le copilote » | un onglet s'ouvre sur le formulaire ; la carte est créée en Wishlist |
| 6 | Attendre | panneau : « Kairo prépare tes réponses… » puis les groupes à toi / à vérifier / sûrs, en moins de 30 s ; le prénom et l'e-mail du COMPTE DE TEST dans la page |
| 7 | Choisir le CV dans le panneau (une fois) | joint au formulaire |
| 8 | Lire un champ « à vérifier » | une raison, et des réponses d'un clic ; « Garder » le marque relu |
| 9 | Fermer l'onglet, recliquer « Candidater avec le copilote » | le formulaire se rouvre, repris là où il en était (pas d'erreur « déjà en cours ») |
| 10 | Ne PAS envoyer une vraie candidature : « Fermer ce remplissage » | la carte reste en Wishlist |
| 11 | Côté base (Cowork, lecture seule) | `copilot_task.backend = 'sdk'`, `status = 'done'`, `result.budget = 'ok'` ; une ligne `copilot_dossier` et une ligne `llm_usage` (kind `copilot`) pour ce compte ; rien pour le compte de Ben |
| 12 | Quatrième candidature du mois sur un compte gratuit | panneau : « Tu as utilisé les candidatures aidées par l'IA… », le formulaire est quand même rempli par les règles |

Requêtes de contrôle (lecture seule, `supabase db query --linked`) :

```sql
select backend, status, result->>'budget' as budget, result->'llm' as llm, result->>'ms' as ms, message
  from copilot_task order by created_at desc limit 5;
select user_id, month, count(*) from copilot_dossier group by 1, 2;
select kind, count(*), sum(cost_usd) from llm_usage where kind = 'copilot' group by 1;
```

## Quotas et coûts

Budget décidé AVANT tout appel payant (`copilot_worker._budget`), dans cet ordre :

| Garde | Seuil | Effet quand il est atteint |
|---|---|---|
| Plafond global (`KAIRO_SPEND_CAP_USD`) | 50 $ / mois, tous comptes | règles seules pour tous (`global_cap`) |
| Plafond du compte | 0,50 $ gratuit, 4 $ Pro / mois | règles seules pour ce compte (`spend_cap`) |
| Quota du plan (`apply_dossiers_per_month`) | 3 candidatures aidées par l'IA / mois en gratuit, 30 en Pro (Q13) | règles seules pour les candidatures suivantes (`quota`) ; une candidature déjà comptée garde son modèle |
| Anti-abus de la file (081) | 300 tâches / 24 h / compte | refus de la tâche |
| Cadence d'ouverture (089, `rate_limit_rule`) | 60 ouvertures / heure / compte | 429 « Trop d'ouvertures en peu de temps » |

**Hors quota : règles seules, jamais de refus** (décision de Ben du 12/10, verrouillée). La file
« À envoyer » le dit AVANT de partir : combien de candidatures auront l'IA ce mois-ci, lesquelles
(chaque ligne hors quota porte « règles seules, sans IA »), et que rien n'est refusé
(`app/src/lib/send-queue.ts`, `aiPlan` — même règle que `_budget` : une candidature déjà aidée ce
mois-ci garde l'IA sans rien consommer ; un formulaire inconnu n'appelle jamais l'IA).

Hors budget, le formulaire est **quand même rempli** par les règles et la mémoire du compte, et le
panneau dit pourquoi : jamais d'impasse. Réglages › Abonnement montre le compteur du mois
(« N / 3 dossiers »).

Coût par candidature d'un compte public (Haiku 5.5 : 0,10 $ / 0,50 $ par million de tokens) —
**estimé** d'après la taille réelle des prompts sur un formulaire de 36 questions (HRT), pas
encore relevé sur une facture :

| Appel | Tokens (entrée / sortie) | Coût |
|---|---|---|
| Choix groupé des listes (8 questions posées au modèle) | ≈ 2 500 / 700 | ≈ 0,0006 $ |
| Brouillon d'une réponse ouverte (ordre de grandeur de la spec § 17.1) | ≈ 4 800 / 400 | ≈ 0,0009 $ |
| Second relevé (questions apparues) | ≈ 2 500 / 700 | ≈ 0,0006 $ |
| **Candidature type** | | **0,001 à 0,003 $** |

Pro au maximum de son quota (30 / mois) : ≈ 0,03 à 0,09 $ ; gratuit (3 / mois) : < 0,01 $. Le
service Railway lui-même : un processus Python au repos, de l'ordre de 1 à 2 $ / mois (estimation).
La mesure réelle se lit dans `llm_usage` (kind `copilot`) et `copilot_task.result` (`llm.cost_usd`,
`ms`) dès les premiers remplissages.

## Distribution de l'extension

`cd extension && npm run package` → `release/` : le zip du Chrome Web Store (sans clé) et le zip à
charger à la main (identifiant fixe `koempadekkdkmdmfikghfdomhmmfhjao`). Fiche, justification des
autorisations, captures et marche à suivre : `extension/store/`. Confidentialité :
`/legal/extension`. Tant que la fiche du store n'est pas publiée, l'app renvoie au guide
`/aide/extension` (installer à la main, connecter, recharger, mettre à jour) ; son lien de
téléchargement apparaît si `NEXT_PUBLIC_KAIRO_EXTENSION_ZIP` désigne le paquet « unpacked ».
**Après toute reconstruction du dossier chargé à la main : Recharger dans `chrome://extensions`.** L'app essaie d'abord les identifiants de `NEXT_PUBLIC_KAIRO_EXTENSION_ID`,
puis celui de la version chargée à la main.

Mode dev : `npm run build:dev` (l'app locale sur `http://localhost:3005`) ; le nom de l'extension
porte alors « (dev) ».

## Quand ça ne marche pas

| Symptôme (panneau) | Cause | Geste |
|---|---|---|
| « Kairo met plus de temps que prévu… » | le service `kairo-copilot` ne prend pas les tâches | Railway : journal du service, redéployer ; `select status, count(*) from copilot_task group by 1` |
| « Ton Mac ne répond pas… » | compte de Ben, worker local éteint | `cd scraper && uv run python copilot_worker.py` |
| « Ton profil candidat est vide… » | pas de ligne `apply_profile` | la personne remplit Réglages › Profil candidat |
| « L'aide de l'IA est indisponible… » | plafond global atteint, ou `ANTHROPIC_API_KEY` absente du service | relever `KAIRO_SPEND_CAP_USD` (décision de Ben) ou poser la clé |
| Questions sur le droit au travail toujours « à toi » | `KAIRO_APPLY_PROFILE_KEY` absente ou différente de celle de Vercel | même valeur sur Vercel, `kairo-apply` et `kairo-copilot` (journal : « réponses sensibles… restent à la personne ») |
| « L'extension Kairo n'est pas installée dans ce navigateur » | aucune extension qui écoute Kairo dans ce Chrome | guide `/aide/extension` (lien du toast) ; après la publication : `NEXT_PUBLIC_KAIRO_EXTENSION_URL` |
| « L'extension Kairo est installée mais ne répond pas » | son service worker est périmé (dossier reconstruit sans rechargement : relancer Chrome ne suffit PAS, essai du 13/10), en panne, ou son identifiant est inconnu de l'app | **Recharger** dans `chrome://extensions` ; sinon vérifier `NEXT_PUBLIC_KAIRO_EXTENSION_ID` |
| « Ce site demande une connexion avant le formulaire » (panneau) | site à compte candidat (Eightfold, Workday, Oracle) | la personne se connecte ; le copilote reprend seul, sinon elle reclique l'icône (`docs/COPILOT-PLATFORMS.md`) |
| Refus « … accepte N candidatures au plus » (409 `employer_limit`) | plafond lu dans l'annonce (`opportunity.apply_limit`, migration 111) et atteint | voulu ; la phrase de l'annonce est dans le message. Plafond faux : `update opportunity set apply_limit = null, apply_limit_quote = null where id = …` |
| Un formulaire n'est plus rempli correctement | l'ATS a changé son gabarit | coupe-circuit : `disabledProviders` dans `COPILOT_CONFIG` (`app/src/lib/copilot.ts`), puis corriger le pilote et rejouer le banc |

Aucune alerte ne prévient encore quand le service tombe (audit du 12/10, point 2). En attendant,
ce contrôle dit si des tâches attendent : `select count(*) from copilot_task where status = 'queued'
and created_at < now() - interval '2 minutes'` — autre que 0, le service ne tourne pas.

## « Candidater » qui marche toujours (chantier 3, 12/10)

Trois pièces, toutes sur la PR #23 (rien en prod) :

1. **Le cloud ne laisse plus sans issue.** Quand `kairo-apply` s'arrête (protection anti-robot,
   plateforme non gérée, connexion demandée, formulaire pas mené au bout, envoi fermé), son travail
   porte un code stable (`apply_job.result.reason`, `scraper/apply_worker.py` `REASONS`) et la
   fiche propose « Finir avec le copilote » : l'annonce se rouvre, le dossier préparé est repris
   (`app/src/lib/apply-cloud.ts`, `handover`).
2. **La file « À envoyer »** (Pipeline, au-dessus du kanban). La Wishlist que le copilote sait
   ouvrir. Ordre depuis le 13/10 (décision de Ben, test réel Millennium) : la **note du compte**
   (déjà corrigée par la faisabilité), puis l'**échéance** ; à égalité, plateforme remplie en
   entier puis dossier prêt. Derrière : LinkedIn et Indeed (« passe par le site de
   l'employeur »), puis ce qui exige un niveau d'études au-dessus du profil (`rank_flags`), puis
   ce que le **plafond de candidatures d'un employeur** retient hors du lot (« maximum of 2
   applications » : `scraper/apply_limits.py`, migration 111 — citation de l'annonce à l'appui).
   Chaque ligne dit sa plateforme (lue dans la source de l'offre) et « connexion requise » quand
   le site demande un compte. `app/src/lib/send-queue.ts`.
   « Enchaîner avec le copilote » crée UN lot (15 candidatures au plus, `MAX_BATCH`) et dit à
   l'extension `kairo:queue` : elle ouvre **une** candidature ; la suivante ne vient que sur le
   geste de la personne, dans le panneau — « Ouvrir la suivante » après l'envoi, « Passer
   celle-ci » avant (elle reste dans la Wishlist, et ne revient pas dans cette file). Un second
   clic ramène l'onglet déjà ouvert, jamais un doublon. Rien ne s'ouvre seul, rien ne s'envoie
   seul. Côté extension : `extension/src/background/queue.ts` (pur), l'état de la file vit dans
   le stockage de session (il disparaît avec le navigateur ; les remplissages, eux, restent côté
   Kairo et se reprennent). Une extension d'avant la file ne sait pas enchaîner : l'app le dit
   (« Mets à jour l'extension »), elle ne lui demande jamais d'ouvrir tout le lot.
   De retour sur Kairo, les cartes de la file sont relues en base (les envoyées passent en
   « Candidaté »).
3. **Taux de réussite par plateforme** : Réglages, tout en bas, section visible du propriétaire
   seulement — « Candidater : réussite par plateforme ». Deux tableaux (copilote, cloud), sur 7,
   30 ou 90 jours, tous comptes confondus : lancées, préparées, envoyées, bloquées, et pourquoi.
   Des comptes seulement : aucun compte, aucune candidature, aucune entreprise n'y est nommé.
   Fonction SQL `apply_platform_stats` (**migration 093**), gardée par `kairo_is_owner()` en base
   ET par `isOwner()` dans l'action serveur. Sans la 093, la section dit « pas encore disponible »
   et rien d'autre ne casse.

**Pas mesuré** : l'objectif « moins de 2 minutes par candidature sur une plateforme couverte »
n'a pas été chronométré sur de vraies candidatures (il faut des envois réels, donc Ben). Ce qui
est mesuré : l'enchaînement lui-même, de bout en bout avec la vraie extension
(`extension/tests/e2e/queue.spec.ts`), et le remplissage par plateforme (bancs Greenhouse et Lever).

### Gestes prod de la PR #23 (Cowork, dans l'ordre)

1. Appliquer la **migration 093** (`supabase/migrations/093_apply_platform_stats.sql` ; additive :
   une fonction, aucune table ; retour arrière `supabase/rollback/093_apply_platform_stats_down.sql`).
2. Fusionner la PR #23 : Vercel redéploie l'app ; Railway redéploie `kairo-copilot` et `kairo-apply`
   (ils suivent main, `scraper/**`). Aucune variable nouvelle.
3. Reconstruire et recharger l'extension (`cd extension && npm run build`, puis « Recharger » dans
   `chrome://extensions`) : hôtes Lever ajoutés au manifeste, file « À envoyer », mode générique.
   Paquet du Chrome Web Store : `npm run package`.

## Ouvrir une candidature : l'extension d'abord (13/10)

Le site demande « es-tu là ? » (`kairo:ping`, 800 ms, puis un second essai) AVANT de créer quoi
que ce soit : sans extension, aucun lot. Le ping rend la version et dit si une session est
gardée. L'extension répond à TOUTE demande (`unsupported`, `invalid`, `offline`, `server`) : un
silence passait pour « extension absente ». Un remplissage `queued` que personne n'a ouvert
depuis 30 minutes est abandonné au prochain appel du compte (`expireOrphans`,
`app/src/lib/copilot-server.ts`) ; une file entamée n'est pas touchée, ni un remplissage dont
l'extension a ouvert l'onglet (elle le signale par un PATCH vide, état inchangé). Détail et causes :
`docs/copilot-mlp/RAPPORT.md`.

## Il demande, il retient (13/10)

Décision de Ben après le premier vrai envoi (HRT) : le copilote ne devine plus un fait sur la
personne. Détail, mesures et tests à faire : `docs/copilot-q/RAPPORT.md`.

- **Ce qui n'est plus jamais deviné** : une date, un mois, une école, un employeur, comment elle
  a connu l'entreprise, un proche chez l'employeur, un bureau préféré. Sans le fait dans le
  profil, la question est « à toi », avec sa raison et les options de la page.
- **Ce que fait encore le modèle** : dire, dans les mots d'une liste, UN fait du profil que le
  code a rattaché à la question (« France » → « Europe »). Il ne reçoit que ce fait — ni l'offre,
  ni le reste du profil. Conséquence sur les coûts : moins de questions par appel, et aucun appel
  quand aucun fait n'est à lire (une candidature sans appel n'entre pas dans le quota).
- **Réponses retenues** : table `copilot_answer` (migration 116), écrite par la personne sous
  son jeton (`POST /api/copilot/runs/:id/fields/:key/retain`), lue par les deux workers
  (`copilot_worker._retained`). Elle se relit et se vide dans Réglages › Copilote › Réponses
  retenues. Sans la 116 : « Retenir » répond 503 en clair, la liste dit qu'elle n'existe pas
  encore, les workers remplissent comme avant. Retour arrière :
  `supabase/rollback/116_copilot_answer_down.sql` (les réponses retenues sont perdues ; rien
  d'autre ne dépend de la table).
- **Questions de diversité** : Réglages › Profil candidat › Questions de diversité. Chiffrées
  comme avant (`apply_profile_secret`), avec la marque `eeo_explicit`. Un chiffré d'avant le
  13/10 n'a pas la marque : ses « ne pas répondre » (écrits d'office) ne sont plus lus comme des
  réponses, ses autres réponses restent. Le compte du propriétaire lit toujours son
  `apply/profile.yaml` (bloc `eeo`), tel quel.

## Ouvert

- ~~Compte du propriétaire servi par le cloud~~ : tranché le 12/10 — non, jamais par l'API payante
  (voir « Le worker du Mac »). ~~Hors quota = règles seules ou refus~~ : tranché le 12/10 — règles
  seules, jamais de refus, et la file « À envoyer » le dit avant de partir.
- **Profil candidat public** : il ne porte pas encore la moyenne, le lycée, les mois de début et de
  fin d'études, les expériences ; ces questions sont « à toi » pour un compte public, puis
  retenues par la mémoire du compte. Rubriques proposées : `docs/copilot-s1/RAPPORT-S1.md`, lot 2 § D.
- **Quota commun** copilote + « Préparer » du cloud : les deux comptent aujourd'hui séparément
  (`copilot_dossier` d'un côté, `apply_job` de l'autre) ; à unifier au chantier 3.
- **Détecteur de plateforme commun** : `isGreenhouse` (app), `board_and_id` (scraper),
  `job-ref.ts` (extension) reconnaissent chacun l'ATS d'une offre ; la session `sources` en écrit
  d'autres pour Eightfold et Workday. À factoriser avec elle avant le chantier 2, pas à dupliquer.
