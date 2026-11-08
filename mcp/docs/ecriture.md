# MCP v2 — module B : outils d'écriture, élicitation, Tasks

> Session headless du 26/10/2026 (branche `mcp-v2-B`, partie de main après le socle #85).
> Brief : `mcp/ARCHITECTURE.md` § 13 « Module B ». Rien n'est déployé, aucune migration appliquée.

> **Depuis le 04/11 (`mcp-confirme`)** : sans élicitation, la question devient un aperçu et
> `confirme: true`, chaque écriture rend un jeton pour `annuler`, et trois outils s'ajoutent
> (`changer_etape_lot`, `retirer_du_pipeline`, `ajouter_offre`). Voir [`confirmation.md`](confirmation.md) :
> un client sans élicitation ne reçoit plus `client_incompatible` / -32021 sur une écriture.

## 1. Ce qui est fait

Cinq outils d'écriture, découverts par le registre comme les cinq outils de lecture :

| Outil | Ce qu'il écrit (comme l'app) | Annotations (ro / destr. / idem.) | Confirmation |
|---|---|---|---|
| `ajouter_wishlist` | candidature `saved` par `application_save` (ligne neuve complète, comme `follow`) + `activity` `status_change` | non / non / oui | oui |
| `changer_etape` | UPDATE ÉTROIT `status`, `last_contact_at`, `applied_at` (1re fois), gardé par `updated_at` (comme `setStatus` + `withStatus`) + `activity` « Passé en … » | non / **oui** / oui | oui |
| `noter_candidature` | `activity` `note` (ajout ; la colonne `notes` n'est jamais réécrite) | non / non / **non** | oui |
| `mettre_de_cote` | candidature `ignored` par `application_save` (comme `ignore`), seulement pour une offre pas encore suivie | non / non / oui | oui |
| `preparer_candidature` | `apply_status = queued` puis `apply_job` `plan` (compte public) ou `llm_job_enqueue('apply_plan')` (propriétaire, son Mac) — comme `queueApply` | non / non / oui | oui |

Et l'extension **Tasks 2026** (`src/extensions/tasks.ts`, ère moderne) : `preparer_candidature`
peut rendre une tâche ; `tasks/get`, `tasks/update`, `tasks/cancel`.

Fichiers : `src/capabilities/tools/{ajouter-wishlist,changer-etape,noter-candidature,mettre-de-cote,preparer-candidature}.ts`
(+ `_ecriture.ts`, aide privée, et un test par outil), `src/kairo/ecritures.ts` (requêtes),
`src/tasks/{preparation,adapters,store}.ts`, `src/extensions/tasks.ts`, `src/testing/write-db.ts`
(banc d'écriture), `supabase/migrations/186_mcp_task.sql` + `mcp/sql/186_mcp_task.test.sql`.

## 2. Règles tenues (CLAUDE.md, à la lettre)

- **Rien avant le « oui ».** Chaque outil ne fait que des lectures jusqu'à `confirmer()` (la
  capacité est ré-exécutée à chaque tour d'élicitation). Refus (`decline`, `cancel`, case
  décochée) → résultat `refusee`, rien d'écrit. Testé pour chaque outil, en MRTR et en legacy.
- **Paywall.** `kairo_has_access()` est lu AVANT la question (`abonnement_requis` tout de suite,
  sans faire confirmer ce que la base refusera) ; les écritures passent toutes sous la RLS du
  compte, donc sous la politique RESTRICTIVE `paywall` (140/170). RPC appelées : `application_save`
  (SECURITY INVOKER → RLS + paywall), `llm_job_enqueue` (SECURITY DEFINER, gardée par le
  déclencheur `paywall_guard` de la 140 sur `llm_job`), `apply_job_cancel` (SECURITY DEFINER, sans
  garde : elle ne fait qu'annuler un travail du compte encore en file — « sans abonnement, rien
  d'effacé » reste vrai, rien n'est lancé). `apply_job` : insertion directe, RLS + paywall.
  Une 42501 « Abonnement… » de la base devient `abonnement_requis`.
- **Une valeur de la personne n'est jamais remplacée par du vide.** Jamais de ligne entière
  relue puis renvoyée : `application_save` seulement pour une candidature NEUVE (la RPC rend la
  canonique sans la toucher si une autre session a gagné), UPDATE étroit sinon. Le dossier, les
  notes et les captures ne sont ni lus ni écrits par MCP.
- **Jamais d'envoi.** Aucun outil ne demande `send` ; « préparer » = brouillon à relire.
- **Le copilote demande, il ne devine pas** : le planificateur appelé est celui de l'app, avec ses
  règles ; MCP ne remplit aucun champ.
- **Journal** : action et booléens seulement (`ajouter_wishlist`, `created: true`) — jamais une
  note, un intitulé, une réponse d'élicitation.
- **Idempotence côté base** (le `requestState` peut être rejoué, `core/request-state.ts`) : chaque
  ligne ajoutée porte un id STABLE (`stableUuid`, UUID v8 = SHA-256 de compte + outil + objet) ;
  un rejeu bute sur la clé primaire (23505 → « déjà fait »). Note : clé = (compte, candidature,
  texte, **jour**) — la même note deux fois le même jour n'est écrite qu'une fois. Préparation :
  un seul travail ouvert par candidature (index `apply_job_one_active`) → le même est rendu.
- **Concurrence** : `changer_etape` conditionne l'UPDATE à `updated_at` (même garde que
  `changeDossier`) → `conflit`, rien d'écrit.

## 3. Tasks : forme suivie et choix

Source : `github.com/modelcontextprotocol/ext-tasks`, `specification/2026-07-28/tasks.md` et
`schema/2026-07-28/schema.ts`, commit `b3d28ac` (20/10/2026). Écarts avec le brief, corrigés :

- `CreateTaskResult` = `Result & Task` **à plat** (`{ resultType: "task", taskId, status,
  createdAt, lastUpdatedAt, ttlMs, pollIntervalMs }`), pas `{ task: {…} }` ;
- `createdAt`, `lastUpdatedAt` et `ttlMs` (nombre ou `null`) sont obligatoires ;
- `failed` est réservé aux erreurs JSON-RPC : un échec MÉTIER du travail (quota, formulaire non
  pris en charge…) = `completed` + résultat d'outil `isError: true` ;
- la v2 de l'extension ne déclare plus de `taskSupport` par outil (le serveur décide par requête) ;
  le socle publie quand même `execution.taskSupport` en moderne : inoffensif (objets ouverts).

**Pourquoi une table `mcp_task` (migration 186) et pas seulement le travail.** La confirmation
doit précéder le travail (quota mensuel de dossiers, écriture visible), et la spec interdit de
rendre une tâche avant qu'elle soit durable. Le moteur appelle `interceptToolCall` AVANT
l'élicitation MRTR et sans ses réponses (voir § 5) : la question vit donc DANS la tâche
(`input_required` → `tasks/update`, mécanisme prévu par la spec pour l'entrée pendant une tâche).
La ligne `mcp_task` porte la question ; au « oui », elle pointe vers le travail (`job_table`,
`job_id`), qui fait foi ensuite. Aucun état en mémoire : multi-instance et redémarrage tiennent.

Cycle : `tools/call` → `task` (`input_required`) → `tasks/get` montre `inputRequests.confirmer`
(formulaire) → `tasks/update` (`accept` + case cochée → travail lancé ; refus → `completed` avec
le résultat « refusee ») → `working` → `completed` (sortie validée de l'outil, même rendu qu'en
synchrone). Question sans réponse 24 h → `cancelled`. `tasks/cancel` : avant le oui → `cancelled` ;
travail en file → `apply_job_cancel` ; déjà démarré → accusé, il va à son terme (coopératif) ;
`llm_job` ne s'annule pas côté compte (aucune RPC) → accusé seulement.

Repli : client sans l'extension sur la requête, client sans élicitation, ou base sans la 186
(`PGRST205`) → exécution **synchrone** (MRTR / `elicitation/create`, puis travail en file, l'outil
rend « en file »). Le stdio de Ben (Claude Code, legacy) prend ce chemin aujourd'hui.

`tasks/*` d'un client qui n'a pas déclaré l'extension → **-32021** avec
`data.requiredCapabilities.extensions["io.modelcontextprotocol/tasks"]` ; id inconnu → -32602.
Chaque `tasks/*` coûte 1 unité de quota (la spec autorise à limiter un sondage trop rapide).

## 4. Mesures

- `npm run verify` vert : **154 tests** (93 avant le module), typecheck, biome, build.
  Le registre se charge depuis `dist/` (10 outils + l'extension).
- Migration 186 rejouée avec TOUTE la chaîne 001 → 186 (+ stubs `auth` / `storage` de
  `scraper/tests/pg/`) dans **PGlite** (vrai Postgres compilé en WASM, en processus), puis
  `mcp/sql/186_mcp_task.test.sql` : **OK** — compte posé par la base, état initial imposé, args
  immuables, transitions bornées, travail d'un autre refusé, RLS à deux comptes, anon refusé,
  paywall (lecture et création fermées), politique RESTRICTIVE présente.
  Pourquoi PGlite : le sandbox de la session refuse de lancer `embedded.sh` / `initdb`, et le
  Postgres du port 54329 appartient peut-être à une autre session (règle : ne jamais y toucher).
  À rejouer une fois sur la base de répétition habituelle (commande en tête du fichier de test).

## 5. Demandes au socle (phase 3)

1. **MRTR avant la tâche.** `interceptToolCall` est appelé avant `interactive()` et son `ctx` a des
   réponses vides : une extension ne peut pas « poser la question en MRTR, puis créer la tâche »
   (ce que la spec recommande : « SHOULD resolve all MRTR exchanges synchronously before
   responding with a CreateTaskResult »). Proposition : appeler l'intercepteur DANS `interactive()`,
   ou lui passer les réponses déjà obtenues. Contournement actuel : question dans la tâche.
2. **`client_incompatible` en erreur JSON-RPC pour `taskSupport: "required"`.** La spec impose
   -32021 (pas un résultat `isError`) quand un outil ne peut servir qu'en tâche. Sans objet ici
   (`preparer_candidature` est `optional`), mais le moteur range tout en `isError`.
3. **`execution.taskSupport`** publié en moderne : la v2 de l'extension ne le définit plus ; à
   garder (inoffensif) ou retirer.
4. **Instructions du serveur** (`bootstrap.ts` › `INSTRUCTIONS`) : dire au modèle que les outils
   ✍︎ demandent confirmation et que les ids passent entre outils (`suivi` → `changer_etape`).
5. **`fromDbError`** : 42501 « Abonnement… » → `abonnement_requis` (fait localement dans
   `kairo/ecritures.ts` › `writeError`).
6. Le test stdio réel attend une réponse sans délai : si le serveur enfant plante au démarrage
   (registre refusé), le test **pend** au lieu d'échouer. Un `timeout` sur `send()` aiderait.

## 6. Fichiers partagés touchés (pour l'intégrateur)

- `src/testing/fake-supabase.ts` (B seul, § 2.1) : `insert` / `upsert` / `update` / `delete` /
  `rpc`, `.in()`, `.single()`, injection d'erreurs PostgREST (`fault`), horloge. Champs de
  `FakeQuery` passés de `private` à `protected`, `single` renommé `singleRow` (interne).
  Lecture inchangée ; `createFakeClient(db)` garde sa signature (2e argument facultatif).
- `src/core/registry.test.mts`, `src/server.test.mts`, `src/transport/stdio.test.mts` : les
  assertions « exactement 5 outils, tous en lecture seule » deviennent « les 5 outils v1 présents
  (en lecture seule), ordre déterministe ». C et D en auront besoin aussi.
- `mcp/README.md` : tableau des outils (+ 5 lignes ✍︎).
- `supabase/migrations/186_mcp_task.sql` (nouveau).

## 7. Ce que Ben / Cowork doivent faire

1. **Cowork** : appliquer `186_mcp_task.sql` (additive) quand l'extension Tasks doit servir — sans
   elle tout marche en synchrone. Avant : la rejouer sur la base de répétition
   (`mcp/sql/186_mcp_task.test.sql`) et `scraper/tests/test_paywall_db.py` (la table porte le verrou).
2. **Ben** : rien à reconfigurer — le stdio (`node --env-file=mcp/.env mcp/dist/server.js`) voit
   5 outils de plus après `npm run build`. Test réel à faire dans Claude Code : « ajoute le stage
   Google à ma wishlist » → une case à cocher apparaît ; « non » → rien ; « oui » → la carte est
   dans « Repéré » dans l'app. Puis `changer_etape`, `noter_candidature`. Pour `preparer_candidature`
   sur son compte : le job part vers son Mac (LaunchAgent `kairo-llm-worker`).
3. **Décisions prises sans Ben, à confirmer** : confirmation sur TOUTES les écritures (y compris
   `ajouter_wishlist`, idempotent et réversible : le brief permettait de s'en passer — choix de
   prudence, une case à cocher) ; `mettre_de_cote` refuse une offre déjà au Pipeline (on oriente
   vers `changer_etape`) ; note dédoublonnée par jour ; question de tâche valable 24 h ; tâche
   lisible 7 jours (`ttlMs`) — aucune purge des vieilles lignes `mcp_task` n'est écrite (lignes
   minuscules ; une passe de ménage pourra venir avec la sauvegarde nocturne).
