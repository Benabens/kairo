# QA lancement backend — 08/11/2026

## Exigences

Cause reproduite hors réseau : `REQUIREMENTS_SCHEMA` fait 3 534 octets après les champs rank-v9,
au-delà du garde-fou Haiku 5.5 fixé à 3 000. Le SDK n'envoie plus de grammaire stricte pour ce
schéma seulement ; le prompt exige toujours du JSON et `parse_batch_response` puis `validate`
rejettent toujours toute exigence dont la citation n'est pas retrouvée verbatim. Tous les autres
schémas stricts recensés (notation, échéances, Capture/agenda, règle de candidature, courrier)
sont testés sous la limite. Une erreur de lecture ne laisse plus la fiche en chargement éternel.

La clé `ANTHROPIC_API_KEY` est absente de `scraper/.env` : essai réel Haiku non exécuté.

Rejeu par Cowork, après déploiement, dans l'éditeur SQL Supabase (écriture prod volontairement non faite ici) :

```sql
update public.llm_job
set status = 'queued', run_after = now(), last_error = null, finished_at = null
where kind = 'requirements' and backend = 'sdk' and status = 'failed';
```

Avant l'UPDATE, remplacer sa première ligne par `select count(*) from public.llm_job` et garder le
même `where`. Estimation prudente : **≤ 0,01 $ par annonce effectivement relue**, donc coût maximal
`nombre de jobs × eligibility_top × 0,01 $` (le plafond/quota du compte reste appliqué avant appel).

## Résiliation

Migration additive `208_subscription_cancellation.sql`, non appliquée, avec rollback. Rejouée sur
Postgres local le 13/11 : la version du 08/11 échouait au `grant` (signature à 12 types au lieu de
13), corrigée ; application, rollback et réapplication passent ; deux appels identiques → le
second rend `false`, `null` garde la valeur, `false` remet `cancel_at` à null. Le code a un repli
(webhook vers `billing_apply` sur PGRST202, lecture sans `cancel_at`) : la migration peut passer
avant ou après la fusion, avant de préférence. Le webhook
conserve `cancel_at_period_end` et `cancel_at`; Réglages affiche « se termine le … » et « Reprendre »
(même portail Stripe). Le test enregistré `subscription.updated` couvre le mapping.

## Validation

- `uv run ruff check scoring/backends.py tests/test_strict_schemas.py`
- `uv run pytest -q tests/test_strict_schemas.py tests/test_requirements.py` : 29 réussis
- app : `npm test`, `npx tsc --noEmit`, `npx eslint src`, `npm run build` réussis
- scraper complet : ruff réussi ; 2 546 tests réussis, 944 ignorés, 401 sous-tests réussis

## Compteurs

Le quota du jour expose désormais `scoresRemaining`, source unique utilisée par le shell et
Réglages. Les autres nombres sont explicitement nommés : « offres dans ce recalcul » pour le job,
« sans note dans le catalogue » pour l'Inbox ; ils ne sont plus présentés comme le quota restant.
