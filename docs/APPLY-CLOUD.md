# APPLY-CLOUD.md — Candidater pour tous, dans le cloud (Railway), clic par clic

> **Depuis le 30/11 (migration 230)** : le worker ne sonde plus sa file, il est réveillé par `LISTEN kairo_jobs` (variable `KAIRO_LISTEN_DB_URL`), filet de 5 min, sommeil de 30 min sur 402 — `docs/WORKERS-REVEIL.md`.

> Durée : ~20 min. Coût : Railway Hobby (~5 $/mois, déjà payé pour Cortex) + l'usage du
> conteneur (au repos : presque rien ; un essai = ~30 s de Chromium, ~600 Mo de mémoire).
> **Rien n'est envoyé tant que `KAIRO_APPLY_SEND_ENABLED` ne vaut pas `1`** : le service
> démarre en « essai à blanc seulement ».

## État au 09/10/2026

- **En service** : service `kairo-apply` du projet Railway `kairo`
  (`048a0378-e586-4674-bb07-f25b156f9c88`, EU West), en succès depuis le 07/10 sur main `4f327cd`.
  Journal relevé : `exécuteur … — envoi réel fermé`. Le worker d'IA `kairo-llm-worker` vit dans le
  même projet (`docs/LLM-WORKER.md`).
- **Un seul projet Railway pour Kairo.** Un second projet « kairo » a été créé par erreur le 09/10
  (son `kairo-apply` échouait au déploiement) ; Ben l'a supprimé. Ne pas en recréer : les étapes 2
  et 3 ci-dessous sont faites.
- Migrations 050 et 051 appliquées ; la branche `apply-cloud` est dans main (PR #13, 07/10).
- L'envoi réel reste fermé (§ 6). Inscriptions fermées : aucun compte non propriétaire ne s'en
  sert encore. L'étape 4.2 (essai avec un deuxième compte) reste à faire à l'ouverture.

## Ce qu'on déploie

UN conteneur (`scraper/Dockerfile.apply`) = le service
`apply_worker.py`. Il prend les travaux de la table `apply_job`, un par un, et lance pour
chacun un processus enfant avec **un Chromium neuf** (jeté ensuite, délai maximal 8 min).
Pas de volume, pas de base Railway, pas de domaine public : il parle à Supabase, c'est tout.

```
fiche (Vercel) ──insert──▶ apply_job ◀──claim── exécuteur (Railway) ──▶ formulaire Greenhouse
     ▲                        │                       │
     └── suivi (RLS) ─────────┘      captures ──▶ Storage privé apply-captures/<user_id>/…
```

Trois travaux : `plan` (préparer le dossier depuis le profil candidat en base), `dry_run`
(essai à blanc : remplit, capture, relève la page, n'envoie rien), `send` (envoi réel d'un
dossier validé dont l'essai est passé). Ben, en mode propriétaire, garde son exécuteur local
(`apply_runner.py`, profil `apply/profile.yaml`) : ce service ne change rien pour lui.

## Ce qui protège quoi

| Risque | Garde-fou | Où |
|---|---|---|
| Un compte agit sur la candidature d'un autre | RLS + déclencheur : un travail ne se crée que sur une candidature que l'on voit ; `user_id` posé par la base | migration 051 |
| Fabriquer un « essai réussi » pour débloquer l'envoi | aucun droit UPDATE / DELETE côté utilisateur ; statut et résultat écrits par l'exécuteur seul | migration 051 |
| Glisser un faux rapport ou une capture dans son dossier pendant l'essai | le résultat du travail vient du rapport tenu en mémoire par l'exécuteur, jamais relu dans le dossier | `apply_worker._run_form` |
| Stockage utilisé comme espace libre | deux fichiers par compte, à nom fixe (`cv.pdf`, `cover-letter.pdf`), PDF, 5 Mo | migration 050 |
| Travail qui ne finit pas | délai 8 min ; l'enfant et son Chromium sont tués en groupe ; dossier de travail effacé par le service | `apply_worker.supervise` |
| Envoi sans relecture | `send` exige `approved` + essai à blanc réussi sur la **même empreinte** ; interrupteur global ; 5 envois / jour / compte | 051 + `apply_worker.py` |
| Envoi en double après une panne | un envoi interrompu passe « à toi de finir », jamais rejoué | `apply_job_claim` |
| Le dossier (modifiable par l'utilisateur) pilote le navigateur | adresse du formulaire **recalculée** (board + identifiant), jamais lue dans le dossier | `apply/cloud.py` |
| Le navigateur sert de rebond vers le réseau interne (SSRF) | relais de sortie : HTTPS vers une adresse **publique** seulement, résolution faite par le relais (redirections et noms à deux visages compris) | `apply/egress.py` |
| Un champ « fichier » aspire un fichier du serveur | le chemin du dossier n'est jamais lu : seul le PDF du compartiment de l'utilisateur est déposé | `apply_worker.run_form` |
| Une page hostile lit les secrets | le processus du navigateur ne reçoit ni la clé service, ni la clé de profil ; service non-root | `BROWSER_ENV`, Dockerfile |
| Réponses sensibles du **profil** (droit au travail, EEO) dans une sauvegarde | chiffrées AES-256-GCM hors base (`KAIRO_APPLY_PROFILE_KEY`), liées au `user_id` | 050 + `apply/sealed.py` |
| Données personnelles dans les journaux Railway | aucune valeur saisie, aucun intitulé, aucune réponse : identifiants courts et statuts | `RunEnv.show_values` |
| Abus de la file | 40 demandes / 24 h / compte (base, sous verrou) ; un travail actif par candidature ; quota du plan (dossiers / mois) ; les travaux survivent à la suppression de leur candidature (les compteurs ne se remettent pas à zéro) ; dossier borné à 150 champs | 051 + `plans.py` |
| L'adresse de l'API Greenhouse construite depuis le dossier | board et identifiant validés, aucune redirection suivie | `apply/greenhouse.py` |
| WebRTC qui contourne le relais (UDP direct) | interdit par les options de lancement de Chromium | `apply_runner.py` |
| Anti-robot (reCAPTCHA) | jamais contourné : « à toi de finir », avec le lien et la capture | `apply_runner.py` |

**Ce qui n'est PAS chiffré** : une fois un dossier préparé, la réponse à une question sensible
FERMÉE (Oui / Non, liste) est écrite en clair dans le dossier de la candidature
(`application.dossier`, et sa copie `dossier_previous`), protégée par la RLS seulement —
c'est la décision du 01/10 (l'utilisateur la voit et la corrige dans la fiche) — et elle est
visible sur les captures. Le chiffrement couvre le profil (les réponses par défaut), pas les
dossiers. Une sauvegarde de la base contient donc ces réponses, candidature par candidature :
les sauvegardes doivent être chiffrées (chantier 5). Les chiffrer aussi dans le dossier est
possible, au prix de ne plus pouvoir les corriger dans la fiche : décision de Ben.

**Limite à connaître** : presque tous les formulaires Greenhouse portent un reCAPTCHA. Dans
le cloud il n'y a pas de fenêtre à rendre à l'utilisateur : un envoi bloqué finit en « à toi
de finir » — **« à finir sur la page »** : la fiche dit, par une phrase par raison, que le dossier est prêt et que la personne finit sur la page de l'employeur, elle-même ou avec Claude par le MCP (`apply_job.result.reason`, `handover` dans `app/src/lib/apply-cloud.ts` ; du 12/10 au 02/12, c'était « à finir avec le copilote », retiré). L'essai à blanc, lui,
marche partout. C'est la raison de l'interrupteur d'envoi fermé par défaut.

**Risque résiduel** : Chromium tourne sans bac à sable noyau (Railway refuse les espaces de
noms utilisateur — même constat que pour Cortex). Une faille du navigateur exploitée par une
page de formulaire donnerait la main sur le conteneur, donc sur la clé `service_role`.
Atténué par : navigation qui part toujours de Greenhouse, relais de sortie, service non-root,
un processus par travail. À durcir si l'usage grandit : rôle Postgres dédié à la place de
`service_role`, ou navigateur dans un service séparé.

---

## 0. Avant de commencer

- Les migrations **050** et **051** sont appliquées (par Cowork, après celles du chantier 1). ✔ fait
- Le code de la branche `apply-cloud` est dans `main`. ✔ fait (PR #13)
- Le service existe déjà (voir « État » plus haut) : les étapes 2 et 3 sont gardées pour mémoire,
  ou pour le reconstruire **dans le projet `kairo` existant**.

## 1. La clé du profil (une fois)

Dans un terminal :

```bash
openssl rand -base64 32
```

Garde la valeur dans `Comptes & accès (sensible)` sous le nom `KAIRO_APPLY_PROFILE_KEY`.
Elle va à **deux** endroits, à l'identique : Vercel (étape 5) et Railway (étape 3).
⚠ La perdre = les réponses sensibles déjà saisies deviennent illisibles (les utilisateurs
devront les ressaisir ; rien d'autre n'est perdu). Ne la change pas sans raison.

## 2. Railway — le service (fait le 07/10)

1. railway.com → projet **`kairo`** (il existe : ne pas cliquer **New Project**) → **New** →
   **GitHub Repo** → `Benabens/kairo` → branche `main`.
2. Les réglages se font dans le service (Railway n'accepte plus de fichier `railway.json`
   pour un nouveau service — « Config as Code » est déprécié, fin le 01/12/2026). Onglet
   **Settings** :
   - **Build → Builder** : `Dockerfile` ; **Dockerfile Path** : `scraper/Dockerfile.apply`
     (ou, à défaut du champ, la variable `RAILWAY_DOCKERFILE_PATH=scraper/Dockerfile.apply`) ;
   - **Source → Root Directory** : laisser vide (le build part de la racine du dépôt) ;
   - **Build → Watch Paths** : `scraper/**` (un changement de l'app ne redéploie pas l'exécuteur) ;
   - **Deploy → Healthcheck Path** : `/health`, délai 120 s ;
   - **Deploy → Restart Policy** : `On Failure`, 10 essais ; **Replicas** : 1.
3. Renomme le service **kairo-apply** (Settings → Service Name).
4. Settings → **Region** : **EU West (Amsterdam)** — au plus près de la base (eu-west-1).
5. Settings → **Networking** : ne génère **pas** de domaine public (le service n'en a pas
   besoin ; la sonde `/health` est interne).
6. Le premier build part seul (~4-6 min : dépendances Python + Chromium). Il tournera en
   boucle « file injoignable » tant que l'étape 3 n'est pas faite : c'est normal.

## 3. Railway — variables

Service **kairo-apply** → **Variables** → **Raw Editor** → colle, puis remplace les `⟨…⟩` :

```env
SUPABASE_URL=https://ealoldcwufvzytyhonpi.supabase.co
SUPABASE_SERVICE_ROLE_KEY=⟨clé service_role — Supabase → Project Settings → API⟩
KAIRO_APPLY_PROFILE_KEY=⟨valeur de l'étape 1⟩
# Envoi réel : 0 = essai à blanc seulement (défaut). 1 = les envois validés partent.
KAIRO_APPLY_SEND_ENABLED=0
```

C'est le **seul** endroit hors de ton Mac et de GitHub Actions où vit la clé `service_role`.
Elle n'est jamais sur Vercel.

## 4. Vérifier

1. **Deployments** → le dernier est vert ; **Deploy Logs** :
   ```
   exécuteur <hôte>:<pid> — envoi réel fermé
   ```
   et plus de ligne « file injoignable ».
2. Dans l'app, avec un **deuxième compte** (pas le tien) : Réglages → Profil candidat →
   remplis, dépose un CV → ouvre une offre Greenhouse → **Préparer la candidature** → la
   fiche passe de « Préparation… » à un dossier → **Essai à blanc** → ~1 min → résultat et
   capture dans la fiche.
3. Journal Railway pendant l'essai : des lignes `✓ First Name ← •••` — **aucune valeur**.
   Si tu vois une valeur en clair, coupe le service et préviens.
4. Supabase → Storage → `apply-captures` : un dossier au nom de l'identifiant du compte de
   test, avec sa capture. `apply-documents` : son CV. Les deux compartiments sont **privés**.

## 5. Vercel — la clé du profil

`KAIRO_APPLY_PROFILE_KEY` (même valeur) dans les variables **serveur** du projet Vercel
`app` (Production) : `deploy.sh` la prend dans sa liste blanche. Sans elle, Réglages
enregistre le profil mais refuse la partie « Droit au travail et questions facultatives »
avec un message clair.

## 6. L'envoi réel : fermé en v1

Décision de Ben du 07/10 (`docs/archive/copilote/COPILOT-SPEC.md` § 13) : **le cloud ne clique pas
en v1**, c'est la personne qui envoie (elle-même ou avec Claude ; le copilote est retiré le 02/12). Le travail `send` reste dans le modèle, fermé à deux endroits :

- l'app ne le propose pas et le refuse (`CLOUD_SEND_OPEN = false`, `app/src/lib/apply-cloud.ts`) :
  un dossier validé dont l'essai est passé affiche « ouvre la page de l'annonce » ;
- l'exécuteur ne clique pas (`KAIRO_APPLY_SEND_ENABLED` ≠ `1`) : une demande d'envoi finit en
  « à toi de finir », sans ouvrir de navigateur.

L'ouvrir un jour = passer le drapeau de l'app à `true` (changement de code, PR), PUIS poser
`KAIRO_APPLY_SEND_ENABLED=1` sur Railway. Refermer : la variable à `0` suffit, c'est le
coupe-circuit.

## 7. Surveiller / réagir

- **Tout couper** : Railway → service → **Settings → Remove deployment** (ou
  `KAIRO_APPLY_SEND_ENABLED=0` pour ne couper que l'envoi). Les demandes restent en file
  (« en attente ») et repartent au redémarrage ; l'utilisateur peut les annuler.
- **File** (Supabase → SQL) :
  ```sql
  select kind, status, count(*) from apply_job
   where created_at > now() - interval '24 hours' group by 1, 2 order by 1, 2;
  -- travaux bloqués ?
  select id, kind, status, attempts, started_at, heartbeat_at from apply_job
   where status in ('queued','running') order by created_at;
  ```
- Un travail `running` dont l'exécuteur est mort est repris au bout de 10 min (3 tentatives)
  — sauf un envoi, qui passe « à toi de finir ».
- **Mémoire** : un essai monte à ~600 Mo. Si Railway tue le conteneur (OOM), le travail est
  repris comme ci-dessus ; monte la limite mémoire du service à 1 Go.
- **Plusieurs replicas** : possible (la prise d'un travail est verrouillée en base), inutile
  avant plusieurs dizaines d'essais par heure.

## Dev local

```bash
cd scraper
./tests/pg/embedded.sh up                      # Postgres local + migrations
KAIRO_TEST_DB_URL=… uv run pytest tests/test_apply_cloud_db.py -q   # règles de la base
uv run pytest tests/test_apply_cloud.py tests/test_apply_egress.py tests/test_apply_sealed.py -q
uv run python apply_worker.py --once           # un travail de la vraie file (clé service dans .env)
```

L'image ne se construit pas en local (pas de Docker sur le Mac) : c'est Railway qui la
construit (réussi le 07/10). En cas d'échec de build, le journal Railway dit quelle étape.
