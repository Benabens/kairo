# Garde-fou de quota sur l'API publique v1 (branche `egress-garde-v1`, 01/12/2026)

Objectif : `quota_guard.py --dry-run` sort 0 avec des chiffres, avec le seul jeton personnel
(les routes `/platform/…` du tableau de bord répondent 401 aux jetons personnels).

## Constats (01/12, en vrai)

- OpenAPI v1 relue (`api.supabase.com/api/v1-json`) : aucune route d'usage ni d'egress
  d'organisation. `/v1/organizations/{slug}` donne le plan (`free`), `/entitlements` aucun quota
  d'egress. `/analytics/endpoints/metrics` (Prometheus) : 402 tant que la base est bloquée.
- `logs.all` : 410 (retiré). Remplacé par `/analytics/endpoints/logs` : SQL ClickHouse sur une
  table unique `logs` (`source`, `event_message`, `log_attributes` map), 24 h max par requête,
  429 vite (≈ 3 requêtes rapprochées). Tout le cycle du 13/11 reste lisible.
- `edge_logs` : `response.headers.content_length` présent sur les petites réponses (sondages
  « [] » de 2 octets), absent des grosses (chunked) : 85 203 réponses sans taille sur 1,67 M
  (13 → 29/11).
- Texte brut des journaux 13 → 29/11 : 4,72 Go pour 2,17 Go facturés (rapport 0,46).

## Étapes

1. [x] Chercher une route v1 d'usage → aucune.
2. [x] Estimation par les journaux, calibrée sur le cycle de novembre (5,55 Go / 2,17 Go).
3. [x] Réécrire le relevé (`scraper/quota_guard.py`) + tests sans réseau.
4. [x] Doc (`docs/egress.md` § Garde-fou, `docs/CRONS.md`).
5. [x] Essai réel `railway run --service kairo-digest -- uv run python quota_guard.py --dry-run`.
6. [x] PR #217 vers main (pas de fusion), récap.

Critère de fin : essai réel sorti 0 avec des chiffres, `uv run pytest` + ruff verts, PR ouverte.

## État (01/12)

Essai réel (`railway run --service kairo-digest`) : sortie 0, 19 jours relus en 2 min 34 s,
egress estimé 5,75 Go (115 %), logs 2,20 Go (220 %), base en 402 donc décision sans état.
Tests : `tests/test_quota_guard.py` + `test_cron.py` 48 verts. Hors branche : `test_coverage_guard`
rouge (données du registre) et `ruff format` de `cron.py` déjà en écart sur main.
