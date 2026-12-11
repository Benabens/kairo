# Tenancy — le contrat « plusieurs comptes » (chantier 1, 06/10/2026)

Les chantiers 2, 3 et 5 codent **contre ce fichier**. Il précise le contrat commun de
`docs/prompts/LAUNCH-PUBLIC.md` ; un écart avec lui est signalé au § 9. Toute question : Cowork.

## 1. Vocabulaire

- **compte** : une ligne `auth.users`. **propriétaire** : le compte de Ben, reconnu par `kairo_is_owner()` et rien d'autre.
- **catalogue** : les offres scrapées, partagées par tous les comptes (`opportunity`, `added_by is null`).
- **offre privée** : une offre ajoutée à la main par un compte, visible de lui seul (`opportunity.added_by`).
- **fait de l'annonce** : ce qui se lit dans la page d'origine, identique pour tout lecteur (titre, lieu, échéance, **exigences**). Vit dans le catalogue, extrait **une fois**.
- **lecture personnelle** : ce qui dépend du profil du lecteur (note, raison, verdict des règles, **éligibilité**, écarts, alerte envoyée). Vit dans `opportunity_user`.

## 2. Carte des données

| Table | Nature | Clé de tenancy | `authenticated` peut |
|---|---|---|---|
| `opportunity` | catalogue + offres privées | `added_by` (null = catalogue) | lire le catalogue et ses offres privées ; écrire ses offres privées |
| `opportunity_user` | lecture personnelle | `(user_id, opportunity_id)` | **lire** ses lignes (écriture : workers seulement) |
| `application`, `activity`, `application_event` | par compte | `user_id` | tout sur ses lignes |
| `profile` | par compte, une ligne | `user_id` (unique) | tout sur sa ligne |
| `llm_job` | par compte | `user_id` | **lire** ses lignes ; enfiler par `llm_job_enqueue()` seulement |
| `llm_usage`, `llm_quota`, `subscription` | par compte | `user_id` | lire ses lignes |
| `reseau.*` (10 tables) | par compte | `owner_id` (inchangé) | tout sur ses lignes |
| `scrape_run` | exploitation | — | propriétaire seulement ; les autres : `catalog_last_scan()` |
| `billing_event`, `billing_secret`, `kairo_users` | service | — | rien |
| `rate_limit_rule`, `rate_limit_counter` (071) | service : plafonds et compteurs de cadence | `user_id` (compteur) | rien en direct ; `rate_limit_hit()` compte pour le compte connecté |
| `source_registry` (095) | registre des sources, partagé | — | **lire** (sans `params` ni l'erreur brute d'un scan) ; écriture : workers seulement |
| `company_follow` (095) | par compte : entreprises suivies | `user_id` | lire, ajouter, retirer ses lignes |
| `source_request` (095) | par compte : pages carrières à vérifier | `user_id` | lire ses lignes, en déposer une neuve ; le verdict est écrit par le worker |
| `opportunity_merge_log` (097) | service : offres privées reliées au catalogue | `user_id` | rien |
| `pipeline_pref` (120) | par compte, une ligne : réglages du tableau du Pipeline | `user_id` (clé) | tout sur sa ligne ; aucun worker |
| `company_process` (126) | par compte : entreprises où il est déjà en process (date, note) | `user_id` (+ `match_key`, unique) | tout sur ses lignes (`company_process_set` / `_list`) ; aucun worker |
| `todo` (130) | par compte : « À faire » d'Aujourd'hui (tâches écrites, clés des tâches auto vues), 1 000 lignes au plus | `user_id` | tout sur ses lignes ; aucun worker |

Règles valables partout :
- colonne `user_id uuid not null default auth.uid() references auth.users(id) on delete cascade` ;
- politique `using (user_id = (select auth.uid()))` (+ `with check` identique), toujours avec `(select …)` ;
- `anon` n'a aucune politique et aucun `execute` (le retirer **nommément** : Supabase l'accorde par défaut) ;
- supprimer un compte = supprimer la ligne `auth.users` : tout part en cascade (effacement RGPD).
- exception, les journaux d'exploitation sans aucun droit de compte (RLS sans politique, `revoke all`) : `account_deletion` (240) et `subscription_mrr_event` (245) portent `account_id` **sans** clé étrangère, pour que la preuve d'effacement et l'historique du revenu survivent au compte ; ils ne contiennent ni texte ni contenu du compte (un identifiant, des montants, des dates) et restent hors de l'export.

## 3. `opportunity` — ce qui reste, ce qui part

**Reste (faits de l'annonce)** : `id, space, kind, title, company, location, remote, url, description,
salary_*, currency, source, posted_at, deadline, starts_at, ends_at, scraped_at, dedupe_hash,
deadline_llm_checked_at, requirements, requirements_checked_at`.

**Part vers `opportunity_user`** : `score, score_reason, score_version, rule_action, rule_flags,
fit_verdict, fit_gaps, skill_gaps, alerted_at`. Ces colonnes existent encore sur `opportunity`
jusqu'à la migration de nettoyage (§ 8) : **ne plus les lire ni les écrire**.

**Nouveau** :
- `added_by uuid null → auth.users on delete cascade` : null = catalogue. Une offre écrite par
  un compte est **toujours** privée : un trigger force `added_by = auth.uid()`, fige ce compte, et
  préfixe son `dedupe_hash` par `manual:<uid>:`. Un compte n'écrit jamais dans le catalogue et ne
  peut pas réserver l'empreinte (devinable) d'une offre à venir.
- `owner_only boolean not null default false` : offre du catalogue réservée au propriétaire
  (source dont les conditions interdisent la rediffusion). **Le chantier 5 pose le drapeau**
  (rattrapage par source + règle d'ingestion) ; la politique de lecture l'applique déjà.
- L'unicité d'URL ne vaut que **dans le catalogue** (index unique partiel `where added_by is null`) :
  deux comptes peuvent ajouter la même annonce à la main. Le scraper rapproche par URL puis met à
  jour par `id` — plus aucun upsert `on_conflict=url`.

Lecture : `added_by = (select auth.uid()) or (added_by is null and (not owner_only or (select kairo_is_owner())))`.
C'est la règle de visibilité d'une offre : vue et RPC sont `security invoker`, elles en héritent
(la vue la répète pour un worker en `service_role`, que la RLS ne filtre pas ; un test tient les
deux écritures égales).

Depuis la 035, un compte lit `opportunity` **colonne par colonne** : les faits de l'annonce, rien
d'autre. Une colonne ajoutée au catalogue n'est lisible par l'app qu'avec
`grant select (ma_colonne) on public.opportunity to authenticated;` — et une colonne qui dépend
du lecteur n'a rien à faire dans cette table.

## 4. `opportunity_user` — la lecture personnelle

```sql
user_id uuid, opportunity_id uuid,            -- clé primaire (user_id, opportunity_id), cascade des deux côtés
score int (0-100), score_reason text, score_version text,
rule_action text, rule_flags text[],          -- verdict des règles du profil ('drop' = écartée)
fit_verdict text, fit_gaps jsonb, skill_gaps jsonb, fit_checked_at timestamptz,
alerted_at timestamptz, updated_at timestamptz,
base_score int, base_reason text,             -- note d'intérêt (IA), avant faisabilité — migration 092
rank_version text, rank_flags text[]          -- classement par faisabilité : docs/RANKING.md
```

- **Deux notes** (12/10/2026, `docs/RANKING.md`) : `base_score` = la note d'intérêt de l'IA ;
  `score` = cette note corrigée par la faisabilité pour ce compte (lieu / visa, niveau, langue,
  doublon). L'app lit toujours `score`. Les deux s'écrivent ensemble (`scoring/ranking.py`).

- **Pas de ligne = pas encore lue pour ce compte** : l'offre apparaît « non notée ». Un nouveau
  compte a zéro ligne ; rien n'est recopié d'un autre compte.
- Mêmes conventions qu'aujourd'hui : `score <= 0` = écartée, `score_reason` préfixé
  `[heuristique]` = provisoire, `[écarté par règles]` = verdict des règles, `[doublon]` = la
  même annonce est gardée sous une autre source (`opportunity.duplicate_of`).
- **Écrite par les workers en `service_role` seulement**, par upsert sur `(user_id, opportunity_id)`.
  Python : `scraper/personal.py`, seul point d'écriture — le chantier 2 passe par lui :
  - `db.get_client()` rend un client qui **agit pour un compte** (`KAIRO_USER_EMAIL`, sinon le
    propriétaire ; ou `db.get_client(acting_for=<user_id>)`) ;
  - lire : `client.table(personal.VIEW)` — les offres que voit ce compte, avec SA lecture ;
    « pas écartée par ses règles » = `.or_(personal.NOT_DROPPED)` (une offre jamais lue ne l'est pas) ;
  - écrire : `personal.write(client, [{"opportunity_id": …, "score": …}])` (colonnes fournies
    seulement), `personal.mark(client, ids, {"alerted_at": …})`, ou `db.update_offer(client, id, payload)`
    pour un résultat mixte (les faits ne vont au catalogue que pour le propriétaire, sauf
    `shared_fact=True` : exigences lues dans l'annonce).
- « Écartée par la personne » n'est pas ici : c'est `application.status = 'ignored'` (inchangé).
  « Vue » reste l'horloge de dernière visite du navigateur.
- Une notation personnelle **ne modifie jamais le catalogue** (ni `kind`, ni `space`, ni `deadline`).

## 5. Lire

- **Vue `public.my_opportunity`** (`security_invoker`) : le catalogue visible + la lecture
  personnelle du compte connecté, sous les **mêmes noms de colonnes qu'avant** (`score`,
  `score_reason`, `fit_verdict`…). L'app lit elle, plus `opportunity`.
- **RPC** (mêmes signatures, même JSON) : `inbox_view`, `inbox_counts`, `reseau_network_opportunities`
  lisent la note du compte ; `application_save` est bornée au compte ; `llm_job_enqueue`
  devient `security definer` (pose `user_id` et le backend lui-même).
- **`public.kairo_uid()`** = le compte de la requête : `auth.uid()`, ou — pour `service_role`
  seulement — l'en-tête HTTP `x-kairo-user`. Un worker qui l'envoie lit `my_opportunity`
  **exactement comme ce compte** : mêmes offres visibles (jamais l'offre privée d'un autre, ni une
  offre `owner_only`), sa lecture. Sans en-tête : le catalogue ouvert, aucune note. Un compte
  connecté qui enverrait l'en-tête reste lui-même.
- `service_role` ne passe pas par la RLS : tout script qui lit `application` (ou une table par
  compte) **filtre sur le compte pour lequel il agit** (`personal.user_of(client)`).
- `catalog_last_scan()` → date du dernier scan terminé (pour « dernier scan » hors propriétaire).

## 6. Propriétaire

- `public.kairo_is_owner()` compare désormais **l'identifiant** du compte (`auth.uid()` =
  `kairo_owner_id()`), plus l'adresse du jeton. `kairo_owner_id()` rend l'uuid de Ben.
- Garde en base : un `llm_job` au backend `claude-cli` est refusé pour tout autre `user_id`.
  Aucun compte n'écrit `llm_job` directement ; par `llm_job_enqueue()`, un compte non propriétaire
  n'enfile que `rescore` — la notation de SES offres, lue et écrite pour lui. `score` (le scan du
  jour, ingéré au nom de Ben), `deadlines`, `requirements` (tout le catalogue) et `apply_plan`
  restent au propriétaire, dans la RPC et dans `llm_worker.py` (aux chantiers 2 et 3 d'ouvrir
  d'autres types, avec leur propre garde).
- `scraper/profile.yaml` est le profil de Ben : `db.merge_profile_from_db` n'en garde que le
  vocabulaire des règles pour un autre compte, dont le profil vient de SA ligne `profile`.
- Côté app : `isOwner()` (serveur) interroge la base ; `ALLOWED_EMAIL` ne garde plus l'entrée.
  Une fonction réservée à Ben n'est **ni rendue ni appelable** pour un autre compte.
- La Capture : **Gemini** en direct reste **propriétaire seulement** (sa clé). Depuis le 13/10
  (migration 115), la note de tout autre compte est lue par le worker Railway (job
  `capture_extract`, quota du plan et plafonds vérifiés avant l'appel, interrupteur
  `KAIRO_CAPTURE_PUBLIC`) — `docs/LLM-ROUTING.md`.

## 7. Inscription et nouveau compte

- Verrou réel = le trigger `kairo_signup_allowlist` sur `auth.users` : il laisse passer le
  propriétaire, et les autres seulement si `public.kairo_config.signup_open` est vrai (faux par défaut).
- `KAIRO_SIGNUP_OPEN` (env Vercel, faux par défaut) : l'app propose l'inscription et laisse entrer
  une session non propriétaire. **Ouvrir = les deux**, la base d'abord (runbook du chantier 5).
- `profile` gagne `study_level` (`highschool|bsc|bsc_final|msc|phd`, l'échelle de `fit.py`),
  `earliest_start` (`AAAA-MM`), `max_full_time_months`, `onboarded_at`. Pas de ligne ou
  `onboarded_at` null → l'app envoie sur l'accueil du nouveau compte.

## 8. Séquence de migration (plage 030-039)

| Étape | Contenu | Compatible avec le code en prod |
|---|---|---|
| **A — additive** (030-034) | colonnes + rattrapage vers Ben, `opportunity_user` + recopie, politiques par compte, RPC recalées, verrou d'inscription à drapeau | oui : un trigger recopie vers `opportunity_user` toute note encore écrite dans `opportunity`, et attribue à Ben une ligne écrite sans `user_id` |
| **B — code** | fusion de `tenancy` dans main, déploiement, scraper | lit `my_opportunity`, écrit `opportunity_user` |
| **C — nettoyage** (035, puis 036) | 035 : fin des triggers de transition, `application` unique par `(user_id, opportunity_id)` seulement, URL unique dans le catalogue seulement, lecture du catalogue colonne par colonne ; 036 : suppression des 9 colonnes parties | **non additive** : après vérification du commit en prod et sauvegarde |

**L'ouverture des inscriptions vient après la 035 ET la 036.** Avant la 035, deux comptes ne
peuvent pas suivre la même offre et `opportunity` montre à tout compte les notes de Ben ; la 035
les rend illisibles, la 036 les retire. Les chantiers 2, 3, 5 partent de l'état après A.

## 9. Écart avec le plan commun, et ce que j'attends de chacun

- **Écart assumé — les exigences restent dans le catalogue.** Le plan les range dans la table par
  compte. `requirements.py` les extrait de l'annonce sans lire le profil (citations mot pour mot) :
  c'est un fait de l'annonce. Partagées, elles sont extraites une fois au lieu d'une fois par
  compte ; seule l'éligibilité (`fit_*`, calculée sans LLM) est par compte. À contester avant la fusion.
  Depuis le 13/10, le worker lit les exigences de la tête du classement d'un compte public
  (`docs/RANKING.md` § 8) : elles vont au catalogue, donc au compte suivant sans nouvel appel ; son
  verdict, lui, est calculé avec le profil qu'il a déclaré (`requirements.profile_for`).
- **Chantier 2** : écrire par `personal.py` ; ne jamais créer de job `claude-cli` ; un compte
  sans profil complet (`onboarded_at` null) ne se note pas ; l'éligibilité d'un autre compte se
  calcule depuis `profile` (pas `me.yaml`). Le `payload` d'un `llm_job` est écrit par le compte :
  le worker n'en lit que des options d'une liste blanche (comme `llm_worker.command_for`) — et
  pas l'estimation de coût du contrôle de quota (`estimated_usd`, `items`, `limit` dans
  `llm_worker.run_job` : aujourd'hui lus dans le payload, à calculer côté serveur). Le
  texte d'une offre privée (titre, description) est saisi par le compte : il ne quitte jamais
  sa lecture (ni cache partagé, ni catalogue).
- **Chantier 3** : `apply_job` et le profil candidat suivent le § 2 ; toute écriture du service
  porte le `user_id` de la candidature.
- **Chantier 5** : poser `owner_only` ; l'ouverture suit le § 7 ; l'effacement d'un compte suit le § 2.

## 10. Gabarit d'une nouvelle table par compte

```sql
create table public.x (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  …
);
create index x_user_idx on public.x (user_id);
alter table public.x enable row level security;
create policy x_own on public.x for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- Paywall (migration 140) : sans abonnement en cours, rien (test_paywall_db.py refuse une table sans elle).
create policy paywall on public.x as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));
```
Preuve attendue : un test SQL sous le rôle `authenticated` avec les claims d'un **second** compte
(`scraper/tests/test_tenancy_db.py` sert de modèle, outils dans `tests/pgtenancy.py`) — il ne lit
et n'écrit rien du premier. Pour un script ou un écran : le même scénario à travers un vrai
PostgREST local (`tests/pg/rest.sh`, modèles `tests/test_tenancy_rest.py` et
`app/src/lib/__tests__/tenancy-rest.test.mts`).
