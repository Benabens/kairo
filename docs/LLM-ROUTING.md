# Routage LLM par utilisateur

Décision de Ben (26/09/2026) : **son** usage passe toujours par son abonnement Claude
(backend `claude-cli`, non facturé) ; les utilisateurs externes payants passent par les
crédits API (backend `sdk`, `ANTHROPIC_API_KEY`). Deux règles dures, codées et testées :

1. **Jamais de bascule silencieuse de Ben vers `sdk`.** CLI indisponible (Mac éteint, limite
   d'usage) → `BackendUnavailable` : le job passe en `waiting` et est repris 30 min plus tard.
   Zéro euro dépensé pour Ben.
2. **Jamais un job d'utilisateur externe sur `claude-cli`.** L'abonnement est personnel.

## Exception documentée : la Capture du Réseau (28/09/2026)

**Seule** exception à « Vercel n'appelle jamais d'IA » : `POST /api/reseau/extract`
(« Noter une rencontre »). Ben attend la fiche proposée dans la seconde (souvent au
téléphone) ; une file traitée par le Mac toutes les 30 min ne convient pas.

- Fournisseur : **Gemini** via son endpoint compatible OpenAI — `LLM_BASE_URL`, `LLM_MODEL`
  (défaut `gemini-flash-latest`), `LLM_API_KEY` (serveur seul, jamais `NEXT_PUBLIC_`, jamais
  committée ; poussée par `deploy.sh` en variable **sensible**).
- Surcharge (503 « high demand », 429) : le modèle de repli `LLM_MODEL_FALLBACK` (défaut
  `gemini-flash-lite-latest`) est essayé dans le même budget de 50 s ; sinon extraction minimale.
- Coût borné : route réservée au propriétaire (email du JWT = `ALLOWED_EMAIL`, en plus du
  middleware), note ≤ 6 000 caractères, sortie ≤ 2 000 tokens, `maxDuration = 60`, budget
  total 50 s. Un clic peut produire plusieurs tentatives uniquement sur surcharge/erreur serveur.
  La route refait elle-même le contrôle de session **avant** fixtures et LLM : une preview sans
  configuration Supabase ne peut donc pas consommer la clé Gemini. Exception : bypass de
  développement explicitement activé, hors production et sur un hôte local seulement.
- Une notification LinkedIn courte (« X a commencé un nouveau poste chez Y ») est lue SANS
  LLM (`lib/reseau/job-change.ts`). LLM absent ou en panne : extraction minimale, dite à Ben.
- Rien n'est écrit par la route : elle renvoie un brouillon ; l'écriture attend la validation.
- Code : `app/src/lib/reseau/llm.ts` (appel), `lib/reseau/capture.ts` (prompt, lecture
  tolérante, citations vérifiées), `app/api/reseau/extract/route.ts`.

Tout le reste de l'IA Kairo (notation, échéances, exigences, candidatures) reste dans la
file `llm_job` exécutée par le Mac, comme décrit ci-dessous.

## Schéma

```
                 ┌──────────────── app (Vercel) ────────────────┐
 clic            │ enqueueLlmJob(kind, payload)                 │   aucun appel LLM
 « Préparer… » ─►│ backend = backendFor(email session, owner)   │─► insert llm_job
                 └──────────────────────────────────────────────┘
                                          │
              ┌───────────────────────────┴───────────────────────────┐
              ▼                                                       ▼
   llm_job.backend = claude-cli                              llm_job.backend = sdk
   worker Mac de Ben (LaunchAgent                            worker serveur (GitHub Actions
   com.ben.kairo-llm-worker, /30 min)                        « llm-worker-sdk », inactif sans clé)
   llm_worker.py --backend claude-cli --once                 llm_worker.py --backend sdk --once
              │                                                       │ check_quota AVANT
              ▼                                                       ▼
   script du kind (score / rescore / deadlines / requirements / apply_plan) en sous-processus,
   KAIRO_USER_EMAIL + KAIRO_LLM_JOB_ID posés → resolve_for_user() → client du bon backend
              │                                                       │
              └── CLI : rien d'écrit (0 $)                   llm_usage (tokens, coût, modèle) ◄─┘
```

- `scraper/scoring/routing.py` : `backend_for(email)`, `resolve_for_user()` (garde-fous :
  un client facturé pour le propriétaire = `RoutingError` ; la CLI pour un tiers =
  `RoutingError` ; backend absent = `BackendUnavailable`), `check_quota()`, `record_usage()`.
  `--backend mock` est le seul override accepté (tests).
- `app/src/lib/llm-routing.ts` : `backendFor()` (même règle) ; `enqueueLlmJob()` dans
  `data-actions.ts` (l'app enfile, n'appelle jamais).
- Tables (migration 016, additive, RLS propriétaire) : `llm_job`, `llm_usage`, `llm_quota`,
  vue `kairo_users` (email → id, service_role seulement).
- Workers : `scraper/llm_worker.py` (un backend par worker, liste blanche des kinds et des
  options du payload, `attempts`, reprise 30 min, abandon après 6 tentatives).

## Usage et plafonds

`llm_usage` ne reçoit que les jobs **facturés** (`sdk`). Avant chaque job `sdk`, `check_quota`
vérifie dans cet ordre, et refuse sans aucun appel (`QuotaExceeded`, job `waiting`) :

1. **plafond global** — dépense du mois de TOUS les comptes + estimation du job contre
   `KAIRO_SPEND_CAP_USD` (50 $ si absent, 0 = tout bloquer). Refus = `GlobalCapReached`, revérifié
   toutes les 6 h (Ben peut relever le plafond), sans user les tentatives du job ;
2. **plafond du compte** — 0,50 $ (gratuit) ou 4 $ (Pro) par mois, ou `llm_quota.monthly_usd` s'il
   existe ; reprise le 1er du mois suivant ;
3. **quota du plan** pour le `kind` (offres / jour, dossiers / mois) ; reprise le lendemain ou le 1er.

Les sommes sont faites en base (RPC `llm_spend_usd`, migration 040, `service_role` seulement) ; sans
la 040, repli paginé. Chiffres et coûts : `docs/PRICING-DECISIONS.md`.

## Activer `sdk` le jour du lancement

1. `gh secret set ANTHROPIC_API_KEY` (le worker sdk reste inactif tant qu'elle manque).
2. Créer les lignes `llm_quota` des utilisateurs payants (prix et quotas : à décider par Ben).
3. Ouvrir le multi-utilisateur : `docs/MULTI-USER-PLAN.md` (user_id + RLS par utilisateur à la
   place de la 014). Tant que ce n'est pas fait, seul le propriétaire existe et rien n'est facturé.
4. Rien à changer côté Ben : ses jobs restent sur le Mac (`com.ben.kairo-llm-worker`).

## Chantier backend LLM (27/09) — ce qui s'ajoute au routage

Sept points, tous mesurés ou testés en mock (aucun appel payant) ; le code de scoring est
découpé en `scoring/backends.py` (transport), `scoring/limiter.py` (budget global),
`scoring/batches.py` (Message Batches), `scoring/jobs.py` (file), `scoring/routing.py` (règle
par utilisateur), `scoring/llm.py` restant l'interface des scripts.

### 1. CLI isolée — un appel `claude -p` ne charge plus tout Claude Code

Mesure du 26/09 (même prompt minuscule, Haiku 4.5) :

| | avant | après |
|---|---|---|
| tokens d'entrée | 41 939 (3 + 28 409 en création de cache + 13 527 lus) | 1 220 (1 894 avec `--json-schema`) |
| durée | 5,4 s | 3,0 s |
| coût nominal | 0,058 $ | 0,0028 $ |
| processus annexes lancés | 7 (obs-send.sh ×3, send_event.py ×3, kairo-run-finished) | 0 |

Avant, le modèle lisait aussi le `CLAUDE.md` du projet et répondait à côté du prompt. Flags
(`scoring/backends.py`, noms vérifiés dans `claude --help` 2.1.263) : `--system-prompt` et `-p`
séparés, `--setting-sources project` dans un cwd vide dédié (`~/.kairo/llm-cwd`, aucun réglage ni
hook ni CLAUDE.md), `--strict-mcp-config --mcp-config '{"mcpServers":{}}'`, `--tools ""`,
`--no-session-persistence`, `--disable-slash-commands`, `--no-chrome`, `--json-schema` quand un
schéma est fourni (la CLI renvoie `structured_output` déjà parsé). `--bare` est exclu : il ignore
l'OAuth, donc l'abonnement. L'environnement est nettoyé de tout `ANTHROPIC_*`.

### 2. Budget de concurrence global (inter-processus)

`KAIRO_LLM_MAX_CONCURRENCY` slots (défaut 2), **1 sur batterie** (`pmset -g batt`, sondé au plus
une fois par minute et par process ; sans `pmset` aucune restriction), un verrou `flock` par slot
dans `~/.kairo/locks/llm-slot-{i}` : tout appel LLM réel, de n'importe quel script, prend un slot.
Les `--workers` restent mais sont plafonnés par ce budget (message « 3 demandés, budget global :
2 ») ; `rescore_all.sh` et `deadlines_all.sh` partent avec `WORKERS=${KAIRO_LLM_MAX_CONCURRENCY:-2}` ;
`ClaudeCLIClient` abaisse la priorité du process (`nice 10`, hérité par chaque `claude -p`).

### 3. `requirements.py` par lots de 5

`--batch-size` (défaut 5) annonces par appel, réponse `{"items": [...]}` indexée par id et validée
STRICTEMENT (id manquant → relancé seul, id inattendu → ignoré, JSON cassé → chaque annonce
relancée seule), schéma `REQUIREMENTS_SCHEMA` ; `validate()` (citations vérifiées) et le format en
base sont inchangés.

### 5–6. Backend sdk : sorties structurées, cache, Message Batches

- `output_config.format` (schéma JSON) pour la notation, les échéances et les exigences ; parsing
  tolérant conservé pour la CLI sans schéma.
- `cache_control` sur le system **seulement** s'il dépasse le minimum cacheable du modèle
  (`CACHE_MIN_TOKENS`, doc Anthropic du 24/06/2026 : Haiku 4.5 = 4 096 tokens, Sonnet 5 = 1 024,
  Opus 5 / Fable 5 = 512) — avec Haiku, le system de notation (~700 tokens) n'est pas marqué.
- Jobs de masse (rescore, requirements, deadlines) : un lot Message Batches par vague (50 % moins
  cher), id du lot persisté dans `llm_job.batch` AVANT le polling → reprise si le process meurt
  (`scoring/batches.py`, registre `JobLedger`). Le `custom_id` de chaque requête est une empreinte
  du CONTENU (`llm.content_key` = ids des lignes du lot), jamais la position : après une
  interruption, le lot n'est repris que si la sélection est identique — sinon un nouveau lot, et
  jamais un score écrit sur une autre offre. `score.py` (scan du jour) reste en appels directs.
  Activé par le worker via `KAIRO_LLM_BATCH_MODE=1` (jobs sdk uniquement) ; une passe interrompue
  (6 h) remet le job en `waiting` en gardant le registre.

### 7. File : progression, usage, idempotence (migration 018, additive)

- `llm_job.progress` `{planned, scored, remaining, passes}` et `llm_job.usage` (cumul tokens /
  coût, tous backends — la CLI compte ses tokens sans rien facturer ; `llm_usage` reste réservée
  aux jobs facturés) : chaque passe écrit un JSON (`--usage-json`) que `llm_worker.py` cumule ; un
  job `rescore` enchaîne des passes bornées (`MAX_PASSES`) jusqu'à « Rien à noter ».
- Index unique partiel `(user_id, kind)` sur les jobs ouverts : un seul job en attente / en cours
  par type, quoi qu'il arrive (app et CI en même temps). Réclamation ATOMIQUE par le worker
  (`UPDATE … WHERE status IN (queued, waiting)`) : LaunchAgent et `nightly_update.sh` peuvent se
  croiser sans exécuter deux fois le même job.
- RPC `llm_job_enqueue(kind, payload)` (security invoker, RLS 014 ; 019 : le backend vient de
  `kairo_is_owner()`, la seule adresse en dur reste celle de la 014) : l'app enfile un `rescore`
  quand l'intitulé ou les mots-clés changent (`saveProfile` → `profileMakesScoresStale`), avec
  `payload.estimated` = offres notées à renoter ; `llm_backend_for(email)` reste disponible.
- Réglages → « Notation par l'IA » : « N offres à renoter · en attente / en cours (S notées) /
  terminé / en échec · backend · tokens ».
- `llm_enqueue.py` (CI après ingestion : `rescore --if-unscored`, ou à la main) ;
  `nightly_update.sh` consomme la file (étape 0/3) avant son rescore habituel.

### Activer `sdk` le jour du lancement (complément)

`ANTHROPIC_API_KEY` en secret Actions suffit au worker sdk ; les jobs de masse passent alors
automatiquement par Message Batches. Le propriétaire reste sur `claude-cli` (LaunchAgent
`com.ben.kairo-llm-worker`, toutes les 30 min, + `nightly_update.sh` à 08:30).

## Reste à décider (Ben)

Prix et plan payant, quotas par plan, fournisseur de paiement (Stripe ?), modèle par défaut
des externes (Haiku 4.5 aujourd'hui), et le jour où le worker sdk tourne ailleurs que dans
GitHub Actions.
