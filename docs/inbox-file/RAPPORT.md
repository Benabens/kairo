# Inbox = file « prochaines offres à candidater » — rapport (04/11/2026, branche `inbox-file`)

Demande de Ben du 04/11 (chantiers 1 et 2), brief `~/.cowork-bridge/briefs-1021/inbox-file.md`.
Règle posée : `docs/REGLES.md` § Inbox, file à candidater.

## 1. Ce qui change pour la personne

- **Inbox** : rien n'est masqué. Une offre d'une firme où une candidature est déjà partie reste
  à sa place (triée par note) et porte, sur sa propre ligne :
  - la marque **« Déjà candidaté chez JPMorgan (1, 14/10, test en attente) »** (nombre, date de la
    dernière, son étape) — un clic ouvre la fiche sur l'historique, comme avant ;
  - un **drapeau**, seulement avec une règle sourcée : rouge « LIMITE ATTEINTE 1/1 », « INTERDIT
    CETTE SAISON » ; orange « ATTENDRE JUSQU'AU 12/03 » — la phrase source au survol et pour le
    lecteur d'écran ;
  - le badge **« COMPTE REQUIS (WORKDAY) »** (Workday, Oracle, iCIMS, Taleo, Eightfold) — un
    badge, jamais un filtre.
  Seule sortie : une candidature à CETTE offre (règle de la 025, inchangée).
- **Fiche** : un encart « Avant de candidater » — le drapeau, **la phrase source** et la page qui
  la porte (lien), le **formulaire direct** quand l'offre vient de LinkedIn / Indeed et que le
  catalogue tient sa copie directe, « compte requis ».
- **MCP** : outil **`inbox`** (même file, pagination par curseur stable, `apply_url`, `ats`,
  `compte_requis`, `deja_candidate_entreprise`, `drapeau` + `phrase_source`) ; `meilleures_offres`
  lit la même RPC (offres déjà suivies exclues, comme l'Inbox).

## 2. Comment c'est fait

| Pièce | Où |
|---|---|
| Noms d'une même firme (catalogue) | table `company_alias` (199), tenue par `apply_policy.py aliases` depuis `top_firms.yaml` + `groups` de `apply_policies.yaml` |
| Firme d'un compte = catalogue ∪ son Réseau | `kairo_company_groups()` ; `company_alias_groups()` (150) rend désormais les deux → l'historique par entreprise de l'app et `recandidater` du MCP en profitent |
| Règles des firmes | table `company_apply_policy` (199) : `rule` (limit / after_application / after_rejection / after_test), `max_applications`, `period`, `cooldown`, `reapply_on`, `scope` (firm / post / family), `source_quote`, `source_url`, `source_kind`, `verified`, `updated_at` |
| Calcul par offre | `inbox_standing(ids, jour)` ; référence pure `app/src/lib/apply-standing.ts` |
| Inbox | `inbox_view` rend `standing` pour les lignes de sa fenêtre (corps de la 192, une clé de plus) |
| MCP | `inbox_queue(...)` + `mcp/src/kairo/file.ts` ; mots copiés de l'app par `npm run sync:standing` |
| Fiche | action `fetchApplyStanding` → `components/history/apply-queue.tsx` |
| Alimentation | `scraper/apply_policy.py` : `sync` (annonces), `seed` (registre lu à la main), `read` (job `apply_policy_read`) |

**Règles du drapeau** (référence = SQL, prouvées égales) :
- `limit` : candidatures PARTIES dans la firme (ou le même poste si `scope = post`, ou les annonces
  qui portent la même phrase si `family`), comptées dans `period` (« par saison » sans date = 12
  mois glissants) ; ≥ N → « Limite atteinte N/N » (rouge) ;
- `after_rejection` : depuis le refus (date de l'étape « Refus », sinon dernier contact) + délai →
  « Attendre jusqu'au » ; jusqu'à `reapply_on` (« next season begins in September 2027 » → le
  01/09/2027, le premier jour que la phrase permet) ; ni l'un ni l'autre (« new application in
  future program years ») → « Interdit cette saison » (rouge) pendant 12 mois après le refus ;
- `after_test` : depuis un test en ligne PASSÉ ou un entretien (test reçu pas encore fait : rien ;
  refus après un test : oui) ;
- `after_application` : depuis l'envoi (Google, « 90 days before re-applying for the same job ») ;
- le délai noté par la personne (150) remplace pour elle les délais de la firme (pas ses plafonds) ;
- délai écoulé → plus de drapeau ; une règle non vérifiée n'est vue par personne (RLS).

## 3. Choix faits ici (réversibles, à confirmer par Ben)

1. **Citadel et Citadel Securities réunies** (une candidature chez l'une compte chez l'autre) —
   demandé par le brief ; retirer = supprimer le groupe dans `apply_policies.yaml` puis
   `apply_policy.py aliases --apply`.
2. **ByteDance et TikTok réunies** : leurs annonces disent « across Our Company and its affiliates
   globally ». Même retrait.
3. **« Par saison » sans date = 12 mois glissants** (plafond par cycle, refus « cette saison »).
4. **Une recommandation n'est pas une règle** : Jane Street (« we usually recommend waiting… at
   least a year »), Anthropic (« we suggest only reapplying once per year »), NVIDIA, Five Rings —
   aucun drapeau.
5. **Citadel / Citadel Securities « Typically, candidates are only able to interview for one role
   at a time »** : « typically » + règle d'en-cours → pas de règle.
6. **Optiver** (P8M après un test) : portée = les annonces qui portent la MÊME phrase (quant, tech,
   FPGA ont chacune la leur) — jamais toute la firme.
7. « Compte requis » = Workday, Oracle, Eightfold (déjà « connexion d'abord » pour le copilote) +
   iCIMS et Taleo (plateforme Taleo ajoutée à `lib/ats.ts`).
8. **Effet sur le copilote** : la nouvelle tournure d'`apply_limits.py` (« We do not allow multiple
   applications. », « Please only apply to one job posting. ») écrit un plafond d'annonce (111) que
   le serveur du copilote TIENT déjà (409 `employer_limit`, comme Millennium depuis le 13/10) : une
   2e candidature HRT par le copilote sera refusée, avec la phrase. L'Inbox, elle, ne fait que
   marquer. Si Ben préfère une simple question au copilote, c'est `refuseOverEmployerLimit`
   (`app/src/lib/copilot-server.ts`) à changer — pas fait ici.

## 4. Règles amorcées (relues en direct le 04/11 par `PoliteHttp`, 7/7 vérifiées)

| Firme | Règle | Phrase | Page |
|---|---|---|---|
| Millennium | 2 candidatures | « Please note that individuals may only submit up to two (2) applications, including applications for different locations. » | mlp.com/careers/students/ |
| Google | 3 / 30 jours | « You can apply to up to three jobs within a rolling 30 day window. » | support.google.com/googlecareers/answer/6095391 |
| Google | 90 j après l'envoi, même poste | « You must wait 90 days before re-applying for the same job. » | idem |
| Optiver | 8 mois après un refus, même poste | « At Optiver, we have an 8-month waiting period for candidates following an unsuccessful application for a similar role. » | optiver.com/…/optiver-europe-recruitment-faq/ |
| JPMorgan | pas cette saison après un refus, même programme | « If you meet the eligibility requirements, you can submit a new application for the same program in future program years. » | jpmorganchase.com/careers/how-we-hire/faqs |
| G-Research | 1 candidature | « Please only apply for one internship position, choosing the role that best matches your skills and interests. » | gresearch.com/vacancies/quant-research-internship/ |
| Databricks | 1 / 30 jours | « We can only consider one application in 30 days. » | databricks.com/…/software-engineer---new-grad-… |

**HRT** : son site sert un défi anti-robot (jamais contourné). Sa règle est lue dans SES annonces
Greenhouse (`boards-api.greenhouse.io/v1/boards/wehrtyou`, 10 annonces sur 83 portent « We do not
allow multiple applications. ») par `apply_limits.py`, qui reconnaît désormais cette tournure (et
« Please only apply to one job posting. », « only submit one application ») ; `apply_policy.py
sync` en fait une règle de toute la firme → toute offre HRT porte « Limite atteinte 1/1 » dès
qu'une candidature HRT est partie.

Plus les règles déjà lues dans les annonces du catalogue (`sync`) : Millennium 2, ByteDance /
TikTok 2, BBH 2, World Bank 3, Figma 90 j après un refus (même poste), Optiver 8 mois après un
test (par famille), IMC et Optiver « next season » (même poste / famille), Maven 1 par cycle.

Écartées : voir `scraper/apply_policies.yaml` (en-tête). Pages illisibles le 04/11 : HRT (défi),
Squarepoint (robots.txt), XTX (JavaScript), IMC et Akuna (annonces retirées). Aucune phrase
officielle trouvée : Goldman Sachs, Amazon, Microsoft, Apple, Palantir, Stripe, Jump, Two Sigma,
SIG, Point72, DRW, Tower, Bloomberg — le job `apply_policy_read` relit les annonces directes des
firmes de tête (2 par firme et par passage, 40 sources au plus par passage).

## 5. Mise en prod (Cowork)

1. **Migration 199** (`supabase/migrations/199_apply_queue.sql`), AVANT le déploiement de l'app
   et du MCP. Additive ; `inbox_view` et `company_alias_groups` gardent leur signature. Rejouée
   deux fois et retour arrière répété en local (`supabase/rollback/199_apply_queue_down.sql`).
   La session `mail-pending` prépare la **200** (indépendante) : 199 puis 200.
2. **Amorçage** (depuis `scraper/`, service role) — chaque commande sans `--apply` montre ce qui
   serait écrit :
   ```
   uv run python apply_policy.py aliases --apply          # 109 noms, 56 firmes
   uv run python apply_limits.py --backfill --apply       # la tournure HRT sur le catalogue existant
   uv run python apply_policy.py sync --apply             # règles des annonces (+ aliases)
   uv run python apply_policy.py seed --apply             # les 7 règles du registre, relues en direct
   uv run python apply_policy.py enqueue                  # optionnel : lecture par le modèle (Mac de Ben)
   ```
   Ensuite le scan quotidien (`cron.py daily`) refait `sync` et `enqueue` seul.
3. **Déploiements** : app (`./deploy.sh` ou l'autodéploiement de Cowork) ; `kairo-mcp` se
   redéploie à la fusion (Railway, `watchPatterns` `mcp/src/**`) — vérifier qu'il est vert ; le MCP
   local de Ben (stdio) : `npm run build` dans le checkout qui le sert ; workers (Railway suit
   main) ; le checkout du Mac pour le job `apply_policy_read` (propriétaire, `claude-cli`).
4. Sans la 199 : l'app tourne comme avant (marque d'historique d'origine, pas de drapeau), le MCP
   `inbox` répond « pas encore disponible », `meilleures_offres` garde son ancienne lecture.

## 6. Mesures (base locale, 20 000 offres, 300 candidatures, 40 règles, rôle `authenticated`)

| Appel | Avant | Après |
|---|---|---|
| `inbox_view` (fenêtre 160) | 192 : ~118 ms (105-140) | 199 : ~129 ms (123-136) — `standing` ≈ 25 ms |
| `inbox_queue` (page de 20) | — | ~30 ms ; filtre firme ~33 ms ; « sans firmes candidatées » ~32 ms |

Deux pièges corrigés en route (mesurés) : le CTE `standing` non matérialisé recalculait
`inbox_standing` par ligne (650 ms), et la clé de firme calculée par offre plutôt que par nom
(3,5 s avec un filtre). À remesurer en prod sous un vrai jeton (`scripts/perf/`) : la base est
plus lente que la machine locale.

## 7. Vérifié

- `apply-standing-sql.test.mts` : `inbox_standing` = `applyStandingOf` sur un tirage à graine (2
  comptes × 4 jours × 70 offres, toutes les formes de règles, Réseau, délais notés, doublons) ;
  miroirs SQL de `platformOfOffer`, `aggregatorOf`, `isOfficialUrl`, `postKey`, `addWait` sur les
  vecteurs d'ATS communs (un vrai écart trouvé et corrigé : `\` termine l'hôte comme `/`).
- `inbox-view-sql.test.mts` : la vue est inchangée, `standing` couvre exactement sa fenêtre.
- `scraper/tests/test_apply_queue_db.py` (12 tests) : les deux critères de Ben (JPMorgan marqué
  « 1, 14/10, test en attente » sans drapeau ; HRT rouge avec sa phrase), statut et date, test
  non fait, règle non vérifiée invisible, RLS / écriture service seul, paywall, deux comptes,
  groupes d'alias, curseur sans trou ni doublon (offre ajoutée entre deux pages), filtres,
  adresse directe. `test_paywall_db.py` (toute table d'un compte porte le verrou) vert.
- `scraper/tests/test_apply_policy.py` (20) : les vraies phrases du catalogue rangées en règles,
  pages enregistrées, réponses du modèle relues par le code (phrase absente, nombre ou durée
  absents de la phrase, recommandation → jetées).
- MCP : `inbox.test.mts` (pagination, mots, curseur trafiqué, base sans la 199, parité et
  empreinte de la copie) ; `npm run verify` (576 tests, biome, build).
- App : tsc, eslint, 1 302 tests, `next build` ; rendu réel 1440 et 390 px (Inbox + fiche, données
  d'exemple : Datadog « Limite atteinte 1/1 » avec sa phrase, Amazon « Attendre jusqu'au »,
  NVIDIA « Compte requis (Workday) ») — ni erreur console ni défilement horizontal.
- Scraper : ruff, 3 262 tests.

**Pas vérifié** : l'état réel du compte de Ben en prod (la lecture de ses candidatures par la
session a été refusée par le garde-fou « lectures de prod ») — les ~258 offres JPMorgan et la
candidature 210776172 sont à regarder par Cowork après la 199 (et après `mail-pending`, qui crée
cette candidature) : `select public.inbox_standing(...)` sous le jeton de Ben, ou l'Inbox
filtrée sur JPMorgan. Le job `apply_policy_read` n'a pas tourné en vrai (testé avec un modèle
simulé).

## 8. Ce que Ben doit regarder

1. L'Inbox, filtre entreprise JPMorgan : les offres sont là, marquées, sans drapeau.
2. Une offre HRT (après une candidature HRT) : « LIMITE ATTEINTE 1/1 », la phrase dans la fiche.
3. Les choix du § 3 (Citadel, ByteDance, saison = 12 mois, recommandations écartées).
4. L'outil MCP `inbox` dans Claude : « mes prochaines offres à candidater », puis « la suite ».

## 9. Suites possibles

- Sortir de l'Inbox la COPIE d'une offre déjà candidatée (même annonce sur LinkedIn et sa page
  carrière, `duplicate_of`) : aujourd'hui seule la ligne candidatée sort.
- Plafonds par période lus dans les annonces par des règles du code (Goldman « up to 4 … in any
  given recruiting year » : `apply_limits.py` le refuse faute de période ; le job du modèle peut
  le lire avec sa fenêtre).
- Le formulaire direct d'une reprise LinkedIn sans copie au catalogue (page carrière de la firme).
