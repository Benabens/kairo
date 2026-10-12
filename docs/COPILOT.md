# COPILOT.md — le copilote de candidature, pour tous les comptes (exploitation)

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
| `copilot_worker.py --backend claude-cli` | Mac de Ben (LaunchAgent ou terminal) | le propriétaire |

Le Mac de Ben n'est nécessaire qu'à SON compte : c'est la règle « le propriétaire ne passe jamais
par un backend facturé » (`docs/LLM-ROUTING.md`, garde `copilot_task_backend_guard` de la 081).
La lever pour le seul copilote est une décision de Ben (voir « Ouvert »).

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
`/legal/extension`. L'app essaie d'abord les identifiants de `NEXT_PUBLIC_KAIRO_EXTENSION_ID`,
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
| « L'extension Kairo ne répond pas » dans la fiche | extension absente, ou identifiant inconnu de l'app | vérifier `NEXT_PUBLIC_KAIRO_EXTENSION_ID` après la publication |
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
   ouvrir, dans l'ordre où elle se traite le plus vite : plateforme remplie en entier d'abord
   (Greenhouse, Lever), dossier déjà prêt d'abord, puis échéance, puis note ; les formulaires
   inconnus ensuite (« l'essentiel seulement »), LinkedIn et Indeed en dernier (« passe par le site
   de l'employeur »). `app/src/lib/send-queue.ts`.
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

## Ouvert

- **Compte du propriétaire servi par le cloud** : aujourd'hui non (règle de routage). Coût s'il
  l'était : celui d'un compte public (≈ 0,001 à 0,003 $ par candidature). Décision de Ben.
- **Profil candidat public** : il ne porte pas encore la moyenne, le lycée, les mois de début et de
  fin d'études, les expériences ; ces questions sont « à toi » pour un compte public, puis
  retenues par la mémoire du compte. Rubriques proposées : `docs/copilot-s1/RAPPORT-S1.md`, lot 2 § D.
- **Quota commun** copilote + « Préparer » du cloud : les deux comptent aujourd'hui séparément
  (`copilot_dossier` d'un côté, `apply_job` de l'autre) ; à unifier au chantier 3.
- **Détecteur de plateforme commun** : `isGreenhouse` (app), `board_and_id` (scraper),
  `job-ref.ts` (extension) reconnaissent chacun l'ATS d'une offre ; la session `sources` en écrit
  d'autres pour Eightfold et Workday. À factoriser avec elle avant le chantier 2, pas à dupliquer.
