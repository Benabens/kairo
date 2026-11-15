# Vitesse de quatre RPC — 15/11/2026 (migration 215)

Brief : `shell_bundle`, `inbox_view`, `inbox_counts`, `inbox_queue` lentes en prod (pg_stat_statements),
des 500 à 11:43 UTC (statement_timeout 8 s du rôle authenticated). Compute Nano, ~200 Mo, 7 comptes.

## Méthode

- Définitions lues **en prod** (`pg_get_functiondef`, prod à 214), pas dans les fichiers.
- Profil en lecture seule, rôle `authenticated` + `request.jwt.claims` du propriétaire. Une fonction SQL
  non inlinée est planifiée **sans connaître ses paramètres** : les plans ont été relevés avec
  `prepare` + `plan_cache_mode = force_generic_plan` sur le corps de la fonction, pour voir le plan
  qu'elle exécute réellement.
- Temps : appel réel de la fonction, `clock_timestamp()` autour, 7 appels à chaud, médiane.
- Preuve d'égalité : **une seule transaction `repeatable read`** (même instantané avant et après,
  le scraper peut écrire pendant ce temps) → résultats « avant » gardés → migration 215 appliquée
  dans la transaction → résultats « après » comparés en `jsonb` (ordre des tableaux compris) →
  `rollback`. Le md5 du corps appliqué (`d385368b…`) est celui du fichier.

## Résultats (prod, compte du propriétaire, ms, médiane de 7 à chaud)

| RPC | avant | après | gain |
|---|---|---|---|
| `inbox_queue` (défaut, 20 lignes) | 779 | 181 | ×4,3 |
| `inbox_queue` (sans les firmes déjà candidatées, 50) | 1 001 | 398 | ×2,5 |
| `inbox_counts` | 70 | 62 | −11 % |
| `shell_bundle` (appelle `inbox_counts`) | 133 | 116 | −13 % |
| `inbox_view` (stages, réglages par défaut) | 388 | 385 | — |

Égalité : **34 comparaisons sur 34 identiques** — 17 jeux de paramètres (compteurs ; shell ; 8 vues de
l'Inbox : 3 espaces, tris score / échéance / fraîcheur, groupes palier / échéance / âge / entreprise /
lieu / aucun, fenêtres décalées, groupe replié, `only_new`, paliers écartés et non notés, 3 523 lignes
d'un coup ; 7 pages de la file : défaut, page 2 par curseur, `include_applied = false`, filtre
entreprise + espace, type + lieux + note min, firme déjà candidatée, note min négative) × 2 comptes
(propriétaire ; un compte sans abonnement, où tout est vide sous la paywall).

## Ce qui a changé

1. **`inbox_queue`** — le plan générique estimait la boîte à 2 lignes (filtres `p_x is null or …`
   aux paramètres inconnus) : 36 658 sondes d'index dans `opportunity_user` (110 000 accès au cache),
   puis l'anti-jointure aux offres suivies faite en boucle (`Rows Removed by Join Filter: 8 064 221`).
   Les notes du compte (`scored`) et les offres vivantes (`live`) sont maintenant lues chacune une
   fois en CTE matérialisées, sans index entre elles : seule une jointure par hachage reste possible,
   quelle que soit l'estimation. L'anti-jointure devient `not in (select … from mine)` (sous-plan
   haché) ; équivalent car `coalesce(duplicate_of, id)` et `mine.opportunity_id` ne sont jamais NULL.
2. **`inbox_counts`** — `set enable_indexscan = off` sur la fonction. `opportunity_user.user_id` a une
   corrélation de 0,99 (le propriétaire a 39 396 des 39 488 lignes) : le planificateur croit séquentiel
   le parcours de l'index (user_id, score), qui saute en fait de page en page (36 083 accès au cache
   pour 3 221 pages). Par bitmap : 7 300 accès. Réservé à `inbox_counts`, qui ne rend que des
   compteurs : sur `shell_bundle`, le même réglage change l'ordre de `found_marks` / `expiries` /
   `posting_rules` (agrégés sans `ORDER BY`), donc refusé ; sur `inbox_view`, aucun gain mesuré.

Rien d'autre : pas d'index, pas de `security definer`, RLS intacte (déjà en `(select …)` partout).

## Ce qui reste, et pourquoi je ne l'ai pas touché

- **`inbox_view` ≈ 385 ms** : ~170 ms partent dans `inbox_standing` (160 lignes), dont la plus grosse
  part dans de petites fonctions SQL appelées ligne par ligne (`kairo_is_aggregator` 33 ms /
  120 offres, `kairo_offer_platform` 42 ms, `kairo_post_key` 28 ms…) : ≈ 0,25 ms par appel, parce
  qu'une fonction qui porte `SET search_path` n'est jamais inlinée (et paie l'aller-retour du
  réglage à chaque appel). Les rendre inlinables = retirer `SET search_path` de ces fonctions, dont
  tous les noms sont déjà qualifiés — mais c'est revenir sur le durcissement (lint Supabase
  `function_search_path_mutable`, 213) et elles servent ailleurs : **décision de Ben**, chantier à part.
  Le reste de la vue (~200 ms) = trois tris / fenêtres sur ~18 000 lignes, le plancher de ce design.
- **`shell_bundle`** : la moitié est `inbox_counts` ; l'autre, la construction d'un JSON de 1,3 Mo
  (dossiers des candidatures). Rien à gagner sans changer ce qu'elle renvoie.
- **Les chiffres du brief** sont des moyennes depuis le **13/07** (dernier `pg_stat_statements_reset`) :
  elles mélangent d'anciennes versions des fonctions. Le minimum (11-25 ms, comptes presque vides) et
  l'écart-type (1,2 à 2 s) montrent surtout une base saturée par moments : à chaud et seules, ces
  RPC prennent 60-400 ms, pas 1-2 s. Les pics à 7-8 s viennent de la contention sur le compute
  Nano (scraper et worker en service_role en tête du total), pas d'un plan. La vraie marge reste
  celle du 26/10 : **passer en Small** (`docs/perf-2610/RAPPORT.md` § 8).

## Tests

- Prod : preuve d'égalité ci-dessus.
- Postgres local (`scraper/tests/pg/embedded.sh` + `test_apply_queue_db.py`, `inbox-view-sql.test.mts`,
  `shell-bundle-rest.test.mts`, `apply-standing-sql.test.mts`) : **non lancés dans cette session**
  (le script demande une approbation que la session ne pouvait pas obtenir) — à rejouer avant
  d'appliquer la 215.
