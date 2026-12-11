# Admin v2 — couche données (chantier `admin-donnees`, 11/12/2026)

Brief : `~/.cowork-bridge/loop/etat/kairo/briefs/admin-donnees.md`. Recherche : `docs/plans/admin-v2-recherche.md`
(branche `loop/admin-recherche`), sections (c) Manquant 1, 2, 3, 6 et (d). AUCUNE UI.

## Objectif
Migration 245 strictement additive + écritures (webhook, worker, `kairo-digest`) + RPC `admin_overview()`
enrichie (mêmes clés que la v1, plus les nouvelles : la page v1 continue de marcher) + fonctions pures TS
qui disent la même chose que le SQL.

## Étapes
1. Tests rouges (TS) : MRR 2 008 / 2 458 depuis des lignes `subscription`, churn 25 %, variation J-1,
   projection 46 / 54 $, ratio 0,44, mouvement du MRR, lecture des montants d'un événement Stripe.
2. Fonctions pures `admin-core.ts` (`factsFromRow`, `mrrMovement`, `sinceYesterday`, `spendProjection`,
   `costRevenueRatio`) et `billing.ts` (`amounts` dans `SubscriptionUpdate`).
3. Tests rouges SQL `scraper/tests/test_admin_v2_db.py` (mêmes chiffres, garde 42501, webhook rejoué).
4. Migration 245 + retour arrière `supabase/rollback/245_admin_v2_data_down.sql`.
5. Webhook : `billing_apply_v3` (repli v2 tant que la 245 n'est pas en prod), remise lue chez Stripe
   (lecture seule) quand l'événement ne la porte pas.
6. Worker : `llm_job.error_kind` (catégorie fermée), repli sans la colonne avant la 245.
7. `kairo-digest` : étape `admin_daily.py` (tolérée) → `admin_daily_snapshot()`.
8. Rattrapage `scripts/admin/backfill-subscription.mts` (`--dry-run` par défaut, Stripe en lecture). PAS lancé.
9. `explain analyze` de `admin_overview()` (≈ 200 comptes, 50 k `llm_usage`) < 200 ms.
10. Vérifs : tsc, eslint, npm test, pytest DB (admin v1, v2, paywall, safeupdate, export), ruff ;
    mp-code-review, prelaunch (rapport `docs/audits/prelaunch/`) ; PR, `gh pr checks --watch`. NE PAS fusionner.

## Critère de fin
Tests verts (TS + SQL local), PR ouverte vers main, CI verte, 245 NON appliquée (l'orchestrateur l'applique).

## État
11/12, fin de session : tout est fait, la PR est ouverte vers main et **n'est pas fusionnée**.
- **Base** : la 245 n'est pas appliquée en prod (c'est l'orchestrateur qui l'applique avant la fusion). Le rattrapage n'a pas été lancé ; il se lance juste après la 245.
- **Tests locaux** :
  - `test_admin_v2_db.py` : 26 tests verts ;
  - suite scraper avec Postgres local : 3 354 verts, dont paywall et safeupdate. Les 3 rouges (registry, coverage_guard) l'étaient déjà sur main ;
  - app : tsc et eslint OK, 1 275 tests verts.
- **Mesure** : `admin_overview()` s'exécute en ~21 ms et pèse 17,7 Ko bruts (~3,4 Ko gzip), avec 200 comptes et 50 k `llm_usage`.
- **Revue mp-code-review** (Standards et Spec), corrigé dans 35439704 :
  - `error_kind` est posé sur toutes les écritures du worker ;
  - une erreur de montant n'empêche plus d'appliquer l'abonnement, et la lecture Stripe est limitée à 5 s ;
  - les départs des comptes supprimés sont écrits ;
  - le top 10 est trié par coût ;
  - ajout des offerts qui finissent sous 7 j et du MRR du 1er ;
  - l'exception à la cascade est écrite dans TENANCY ;
  - renommage `AdminSubscriptionRow`.
- **Écarté, avec raison** :
  - le churn logo garde la règle de la v1 (`churnOfMonth`), limites écrites dans ADMIN.md ;
  - `admin_jobs_retry` de la 241 ne remet pas `error_kind` à zéro, sans effet puisque seuls les travaux `failed` sont comptés ;
  - pas de test de `route.ts` de bout en bout : il faudrait la signature Stripe et le client Supabase. À la place, les montants sont testés en TS et rejoués en SQL.
- **Suite** :
  - l'UI de l'admin v2 (direction à choisir par Ben) ;
  - l'export « Mes données » des nouvelles colonnes de `subscription`.
