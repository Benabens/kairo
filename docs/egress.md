# Egress et quotas Supabase (chantier du 30/11/2026)

Le 30/11/2026, le projet `ealoldcwufvzytyhonpi` (plan gratuit, cycle du 13/11 au 13/12) a passé son
quota d'egress (5,55 Go / 5 Go) et d'ingestion de logs (2,17 Go / 1 Go) : tous les services
répondent 402 jusqu'au 13/12. Objectif : tenir LARGEMENT dans le plan gratuit (< 1 Go/mois
d'egress, < 1 Go/mois de logs) sans rien perdre en vitesse perçue ni en fonctionnalité.
Trois briefs : A (workers), B (lectures de l'app), C (garde-fou et logs, ci-dessous).

## Garde-fou

### Ce qu'il fait

`scraper/quota_guard.py`, chaque jour, en dernière étape de `cron.py digest` (service Railway
`kairo-digest`, 08:15 UTC ; `always` : il tourne même quand le classement ou l'e-mail du jour ont
échoué, et surtout quand la base répond 402) :

1. Relève l'usage de l'**organisation** (le quota du plan gratuit est celui de l'organisation :
   tout projet qu'elle contient compte) : egress, egress en cache, ingestion de logs, taille de la
   base, comptes actifs (MAU), avec le quota du plan renvoyé par l'API (`pricing_free_units` ;
   repli : 5 Go, 5 Go, 1 Go, 0,5 Go, 50 000).
2. Projette la fin du cycle (dates de l'abonnement si l'API les donne, sinon du 13 au 13) : réalisé
   + rythme × jours restants, le rythme étant le plus fort de la moyenne du cycle et de celle des
   3 derniers jours complets (une montée de fin de cycle, comme fin novembre, ne se lisse pas).
   Avant 2 jours de cycle : réalisé seul. La taille de la base est un niveau : pas de projection.
3. **Alerte à 60 % puis à 80 %**, réalisé OU projeté : un e-mail « Kairo (ops) » à `KAIRO_ALERT_TO`
   (Resend, gabarit commun des e-mails techniques), **une fois par seuil, par mesure et par cycle**.
   L'e-mail donne toutes les mesures (réalisé, projection), l'état du mode sobre et un bouton vers
   la page d'usage de l'organisation.
4. **À 80 %** d'egress, d'egress en cache ou de logs (les mesures que des lectures font monter) :
   allume le **mode sobre** (`kairo_config.sober_mode`, `sober_since`). Il reste allumé jusqu'à la
   fin du cycle (pas de clignotement quand la projection redescend grâce à lui) et s'éteint au
   premier relevé d'un nouveau cycle sous 80 %. Une base pleine (taille) alerte sans l'allumer :
   lire moins ne la vide pas.

État du relevé : `kairo_config.quota_guard` (cycle, seuils déjà annoncés, dernier relevé ; des
nombres seulement). Base injoignable (402) : l'état ne se lit pas ; le relevé décide alors **sans
état**, en recalculant la veille depuis la série journalière (sans son dernier jour) et n'annonce
qu'un seuil franchi depuis la veille : pas de doublon quotidien pendant une panne. Le drapeau ne
s'écrit pas ; l'e-mail le dit et demande de poser `KAIRO_SOBER_MODE=1` (§ Contrat).

Coût du relevé : 4 appels à l'API de gestion (hors quota du projet) et 2 requêtes PostgREST par
jour (lecture + écriture d'une ligne) : négligeable.

### Source des chiffres (à savoir avant d'y toucher)

L'API de gestion **publique** (v1) n'a aucun endpoint d'usage ni de cycle de facturation (OpenAPI
`https://api.supabase.com/api/v1-json` relu le 30/11/2026). Le relevé lit donc les routes du
tableau de bord, relevées dans le code de `supabase/apps/studio` :

| Route | Sert à | Forme lue |
|---|---|---|
| `GET /v1/projects/{ref}` (publique) | slug de l'organisation | `organization_slug` (ou variable `SUPABASE_ORG_SLUG`) |
| `GET /platform/organizations/{slug}/billing/subscription` | dates du cycle | `current_period_start` / `_end` (Unix) ; absente → 13 au 13 |
| `GET /platform/organizations/{slug}/usage?start&end` | réalisé + quota | `usages[]` : `metric`, `usage` (Go pour les octets), `pricing_free_units`, `unlimited` |
| `GET /platform/organizations/{slug}/usage/daily?start&end` | série pour la projection | `usages[]` : `date`, `metric`, `usage_original` (octets) ; absente → projection linéaire |

Mesures : `EGRESS`, `CACHED_EGRESS`, `LOG_INGESTION`, `DATABASE_SIZE`, `MONTHLY_ACTIVE_USERS`.
**Non contractuel** : ces routes peuvent changer sans préavis, et **personne n'a encore vérifié
qu'elles acceptent un jeton personnel** (le tableau de bord y envoie son jeton de session). Un
refus (401/403) ou une forme inattendue fait échouer l'étape en le disant : la passe `digest`
rougit, l'e-mail d'échec nomme `quota_guard.py`, le journal Railway donne la raison. Jamais un
chiffre deviné. **Premier essai à faire** (Cowork, une fois le jeton posé) :
depuis `scraper/`, `railway run --service kairo-digest -- uv run python quota_guard.py --dry-run`
(les variables du service, rien d'écrit ni d'envoyé ; ou `bwsr all -- …` une fois le jeton rangé).
Si `/platform/` refuse le jeton : seul repli honnête, relever à la main sur la page Usage et poser
`KAIRO_SOBER_MODE` ; le dire dans `docs/CHANTIERS.md`.

### Mise en place (Cowork, après fusion)

1. **Migration 230** (`supabase/migrations/230_quota_guard.sql`, additive, testée en local :
   `scraper/tests/test_quota_guard_db.py`). À appliquer quand la base répondra de nouveau (13/12),
   AVANT de compter sur le drapeau. Sans elle, le relevé alerte quand même (sans dédoublonnage
   par cycle : décision « sans état » chaque jour) et le dit dans son journal.
2. **Jeton** : Ben crée un jeton d'accès personnel (supabase.com/dashboard/account/tokens, nom
   « kairo-quota-guard »). **Absent de Bitwarden au 30/11/2026** (seule `SUPABASE_SERVICE_ROLE_KEY`
   y est) : le ranger dans le projet `kairo` sous `SUPABASE_ACCESS_TOKEN`, puis le poser sur le
   service `kairo-digest` (variable Railway, jamais affichée). Attention : un jeton personnel ouvre
   TOUS les projets du compte en écriture ; il ne va que sur ce service.
3. Optionnel : `SUPABASE_ORG_SLUG` sur `kairo-digest` (économise un appel ; l'organisation est
   celle du projet). Rien d'autre : `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`,
   `KAIRO_ALERT_TO`, `KAIRO_OPS_FROM` y sont déjà.
4. Aucun service Railway à créer : l'étape part avec la passe `digest` dès la fusion (watch
   pattern `scraper/**`). Sans jeton, elle écrit « relevé désactivé » et sort verte.

### Contrat du mode sobre (pour les briefs A et B)

| Qui | Comment lire | Coût |
|---|---|---|
| Worker / script Python | `from sober import sober_mode` puis `sober_mode(client)` (`scraper/sober.py`) | une RPC au plus toutes les 30 min par processus |
| App (Vercel), MCP | RPC `kairo_sober_mode()` (booléen, exécutable par anon / authenticated / service_role) | à mettre en cache côté serveur (ex. 30 min), jamais à chaque requête |
| Ben / Cowork, à la main | variable `KAIRO_SOBER_MODE=1` (ou `0`) sur les services Railway et dans les LaunchAgents du Mac | — |

Ordre de `sober_mode()` : `KAIRO_SOBER_MODE` (`1`/`on`/`true`, `0`/`off`/`false` ; force, lisible
sans la base) → la base (mémoire de 30 min par processus) → base injoignable : une réponse 402
vaut sobre, sinon le dernier état lu (fichier `KAIRO_SOBER_CACHE`, défaut
`~/.cache/kairo/sober.json`), sinon faux. Ne lève jamais.

Ce que « sobre » veut dire est décidé par chaque brief, pas ici : par exemple espacer le
polling quand la file est vide, ne pas précharger, ne relire une liste que sur action. Règle
commune : jamais de fonctionnalité coupée en silence, jamais d'écriture perdue. Éteindre à la
main : `update public.kairo_config set sober_mode = false, sober_since = null where id = true;`
(le relevé ne le rallume que si une mesure est encore à 80 %).

### Si le seuil sonne

1. 60 % : regarder la ventilation sur la page Usage (egress REST / auth / storage / pooler) et
   comparer aux gains attendus des briefs A et B ; rien d'automatique.
2. 80 % : le mode sobre est allumé. Vérifier que les workers l'ont vu (journal Railway, LaunchAgents
   `com.ben.kairo-*`) ; si la base n'a pas pu l'écrire, poser `KAIRO_SOBER_MODE=1`.
3. Projection > 100 % malgré le mode sobre : couper ce qui n'est pas vital jusqu'au 13 (passes
   saison `kairo-season`, workers du Mac), dans cet ordre, et le noter dans `docs/CHANTIERS.md`.

## Logs

Cible : < 1 Go/mois d'ingestion (2,17 Go sur le cycle du 13/11, soit ~130 Mo/jour).

### D'où viennent les logs

Supabase ingère ses propres journaux : passerelle API (une entrée par requête HTTP, avec ses
métadonnées : de l'ordre de 2 à 3 Ko chacune, d'après 2,17 Go pour ~45 000 requêtes/jour sur
17 jours), Postgres, Auth, pooler (Supavisor), Storage. **L'app n'envoie aucun journal à Supabase** :
`lib/log.ts` écrit dans Vercel, les erreurs vont à Sentry (`docs/OBSERVABILITY.md`) ; aucune table de
journal applicatif en base.

| Source | Volume (24 h du 28/11) | Levier | Où |
|---|---|---|---|
| Polling des workers (`llm_job`, `copilot_run`, `apply_job_claim`) | ~41 000 req/jour, l'essentiel | attente sur la file au lieu du polling, pause quand vide | brief A |
| App (bundles, `kairo_has_access` à chaque requête) | quelques milliers | cache, moins d'appels par page | brief B |
| Sentinelle (compte abonné, horaire) | ~1 300 req/jour (estimation : ~55 requêtes Supabase par passage dont ~47 pour les écrans et la Wishlist) | écrans de l'abonné toutes les 4 h | ce brief, ci-dessous |
| Relevé du quota | 2 req/jour | — | ce brief |
| Postgres | faible (réglages par défaut, ci-dessous) | rien à couper | ce brief |

### Sentinelle : écrans de l'abonné toutes les 4 h

`pages` (8 écrans) et `wishlist` passent de chaque heure à une fois toutes les 4 h
(`SENTINELLE_APP_EVERY_H`, défaut 4 ; aux heures 1, 5, 9… UTC, jamais à l'heure d'un e-mail de
connexion). Comme les étapes e-mail, une étape en échec rejoue **une fois l'heure suivante** : une
panne d'écran est toujours dite en une heure (2 échecs de suite). Ce qui reste horaire, sans
données de compte ou presque : landing, Google, retours d'auth, paywall + Checkout.
Rien de perdu pour le débogage : la panne est vue au pire 4 h plus tard au lieu d'1 h, et
`SENTINELLE_APP_EVERY_H=1` rétablit l'ancien rythme sans redéploiement de code.

Gain estimé : 18 passages d'écrans de moins par jour × ~47 requêtes ≈ **850 requêtes/jour** ≈
**2 Mo/jour de logs** (~65 Mo/mois) ; et en egress, 18 × (8 écrans de données, estimé 0,5 à 1,5 Mo
par passage) ≈ **9 à 27 Mo/jour** (0,3 à 0,8 Go/mois). Estimations, pas des mesures : la prod
répond 402 ; à vérifier sur la page Usage (egress REST) au prochain cycle.

### Postgres : réglages de journalisation

Aucune migration ne touche aux réglages de journalisation, et il n'y a ni `pg_cron` ni `raise log`
dans le schéma (vérifié le 30/11/2026). Les défauts de la plateforme sont sobres
(supabase.com/docs/guides/database/postgres/postgres-log-config) : `log_statement = ddl`,
`log_min_duration_statement = -1` (éteint), `log_min_messages = warning`,
`log_connections = false`, `log_disconnections = false`, pgaudit non réglé. **Rien à changer**,
à condition qu'aucun réglage n'ait été posé à la main sur un rôle. À vérifier une fois la base
revenue (lecture seule) :

```sql
select name, setting, source from pg_settings
where name in ('log_statement', 'log_min_duration_statement', 'log_min_messages',
               'log_connections', 'log_disconnections', 'log_duration')
   or name like 'pgaudit.%' or name like 'auto_explain.%';
select rolname, rolconfig from pg_roles
where rolname in ('postgres', 'anon', 'authenticated', 'service_role', 'authenticator')
  and rolconfig is not null;
```

Si un `log_statement = all`, un `log_min_duration_statement = 0` ou un `pgaudit.log` apparaît :
`alter role <rôle> reset <réglage>;` (et `log_connections` : `supabase --experimental
postgres-config update --config log_connections=false`). Ne pas baisser `log_min_messages` sous
`warning` ni couper `log_min_error_statement = error` : ce sont les erreurs qui servent au débogage.
