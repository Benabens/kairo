# Réveil des workers sans sondage (LISTEN/NOTIFY) — 30/11/2026

Chantier « egress », brief A (`docs/plans/egress-workers.md`). Le projet Supabase a dépassé le
quota d'egress du plan gratuit le 28/11 ; les workers sondaient leurs files en boucle (~20 000
`GET llm_job`, ~17 000 `GET copilot_run`, ~4 300 `apply_job_claim` par jour, autant de lignes
de journal).

## Comment ça marche

- **Migration 230** (`job_notify`) : un job qui entre en file (`llm_job`, `copilot_task`,
  `apply_job` : insertion, retour à `queued`/`waiting`, `run_after` déplacé) envoie
  `pg_notify('kairo_jobs', {"t","k","b","due"})` — table, genre, backend, heure à venir. Ni
  compte, ni identifiant, ni contenu.
- **`scraper/wakeup.py`** : chaque boucle (llm : principale + voie rapide ; apply ; copilote jusqu'au 02/12/2026)
  écoute le canal sur UNE connexion Postgres (`KAIRO_LISTEN_DB_URL`, sinon `SUPABASE_DB_URL` ;
  **pooler en mode session, port 5432** — le mode transaction (6543) ne garde pas un LISTEN).
  Réveil dans la seconde ; sans notification, **un seul regard toutes les 5 min** (filet,
  `KAIRO_WAKE_FILET_S`, 30 s minimum) et un `select 1` au même rythme sur la connexion.
- **Coupure** (réseau, pooler, veille du Mac — vue par l'écart d'horloge, refaite tout de
  suite) : la boucle reprend son ancien rythme de sondage le temps de la reprise ; reprise avec
  attente exponentielle 1 s → 5 min, ± 20 % ; à la reprise, un regard sur la file.
- **Quota (402, projet « restricted »)** : une ligne au journal (`⏸ … en sommeil`), 30 min de
  sommeil par essai, une ligne au retour (`QuotaGate`) — boucles et connexion d'écoute.
- **Sans URL d'écoute** : exactement l'ancien comportement (dit une fois au démarrage).
- Lectures : la voie rapide ne lit plus le contenu (note, bilan) pour choisir un job, la boucle
  principale ne lit plus les jobs que la voie rapide sert ; le ménage des notes (2 RPC / 5 min)
  ne passe que si une note ou un bilan est entré depuis 20 min.

## Mesure (banc local, `scraper/bench/egress_workers.py`)

Les boucles du worker Railway (llm principale + voie rapide, apply ; copilote jusqu'au 02/12), file
vide, 30/11 :

| | requêtes/h | octets/jour | prise d'une note de la Capture |
|---|---|---|---|
| avant (sondage) | 2 202 | 18,9 Mo | 1,3 – 2,7 s |
| après, fenêtre de 170 s (filet pas encore passé) | 0 | 0 | 0,05 – 0,27 s |
| après, filet forcé à 30 s | 600 | 6,2 Mo | 0,02 s |
| **après, filet réel de 5 min** (÷ 10) | **≈ 60** | **≈ 0,62 Mo** | < 0,3 s |

Avant : `GET llm_job` 805/h, `apply_job_claim` 720/h, `GET copilot_run` 678/h. Les octets sont
ceux de la passerelle locale (en-têtes compris, ~360 o par réponse vide) ; derrière Supabase, les
en-têtes sont plus lourds, d'où l'estimation de la PR à ~0,8 Ko par requête.

## Mise en service (Cowork, après fusion)

1. Appliquer la migration **230** (additive ; retour : `supabase/rollback/230_job_notify_down.sql`).
2. Variable **`KAIRO_LISTEN_DB_URL`** = l'URL du *Session pooler* (même forme que
   `SUPABASE_DB_URL` du service `kairo-backup`, `docs/BACKUP.md` § 3) :
   - Railway : services `kairo-llm-worker`, `kairo-apply` (`kairo-copilot` arrêté le 02/12) (redéploiement
     automatique) ;
   - Mac : secret `KAIRO_LISTEN_DB_URL` dans Bitwarden (projet kairo), créé par un script qui ne
     l'affiche jamais (`bws secret create`).
3. Mac : `cd ~/Projects/kairo/scraper && uv sync` (le LaunchAgent lance `.venv/bin/python3`
   directement, plus `uv run` qui synchronisait à chaque départ), puis recharger les quatre
   LaunchAgents depuis les modèles (`ALLOWED_EMAIL` à remplir comme avant) :

   ```sh
   cd ~/Projects/kairo
   OWNER=$(grep '^ALLOWED_EMAIL=' app/.env.local | cut -d= -f2- | tr -d "\"'")
   for a in capture-worker llm-worker mail-sync; do
     launchctl bootout gui/$(id -u)/com.ben.kairo-$a 2>/dev/null
     sed "s|__ALLOWED_EMAIL__|$OWNER|" scraper/com.ben.kairo-$a.plist \
       > ~/Library/LaunchAgents/com.ben.kairo-$a.plist
     launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.ben.kairo-$a.plist
   done
   pgrep -fl 'kairo/scraper/.venv/bin/python3'   # un processus par worker, aucun « uv »
   ```

   Les clés sont lues dans Bitwarden **par le worker** (`KAIRO_SECRETS_FROM_BWS=1`,
   `scraper/local_secrets.py`, clé d'accès du trousseau) : `bws run` / `bwsr` lanceraient le
   worker en processus enfant, que `kickstart -k` laisserait orphelin.
4. Vérifier : chaque journal dit `▸ worker …` sans `pas d'écoute des jobs` ; une note de la
   Capture est prise en moins d'une seconde.
