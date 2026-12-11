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
(mis à jour en fin de session)
