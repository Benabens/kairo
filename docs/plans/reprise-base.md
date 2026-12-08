# Reprise après le 402 Supabase (08/12/2026)

Objectif : la base est revenue (org passée en Pro le 08/12 ~19:05, plafond de dépense activé).
Remettre app + MCP + sentinelle au vert ce soir (entretien de Ben le 09/12), appliquer les
migrations en attente et relancer tout ce qui s'était arrêté.

Critère de fin : 235 et 234 en base (vérifiées), variables posées, services Railway et
LaunchAgents en marche, sentinelle verte, app et MCP testés en lecture, `CHANTIERS.md` à jour
(PR doc fusionnée).

## Étapes

1. [x] Migrations : 230-233 (déjà en base ? vérifier les objets), puis 235. Vérifier.
2. [x] `KAIRO_LISTEN_DB_URL` sur `kairo-llm-worker`, `kairo-apply` (référence à
   `kairo-backup.SUPABASE_DB_URL`) + secret Bitwarden pour le Mac.
3. [x] Bucket Railway `kairo-scan-memory` + 5 variables `KAIRO_MEMORY_S3_*` sur `kairo-scan`,
   `kairo-season`.
4. [x] Relancer services Railway en échec, LaunchAgents du Mac (`uv sync` + rechargement),
   synchro Gmail ; rattraper une passe (scan) si sûr.
5. [x] 234 : sauvegarde `--data-only` des tables du copilote, puis application seule.
6. [x] Vérifier : app (connexion, Aujourd'hui, Inbox, Entraînement, Leviers), MCP lecture,
   sentinelle, journaux backup/scan, `quota_guard.py --report`.
7. [x] `docs/CHANTIERS.md` à jour, PR doc fusionnée.

## État

08/12 soir :
- 230-233 déjà en base (objets vérifiés) ; 235 appliquée + vérifiée ; 234 appliquée après
  sauvegarde (9 tables, comptes de lignes vérifiés) et répétition locale (954 tests `*_db` verts).
  Correction : `kairo_account_export_catalog` STABLE (la 234 la recopiait IMMUTABLE).
- `KAIRO_LISTEN_DB_URL` déjà sur Railway ; secret Bitwarden créé ; LaunchAgents rechargés.
- Bucket `kairo-scan-memory` + variables ; scan de rattrapage lancé 18:14 UTC.
- Sentinelle verte (18:19 UTC) ; MCP en lecture OK ; sauvegarde de la nuit incrémentale (9,7 Mo).
- Scan de rattrapage tué à 19:09 UTC pendant `rerank.py` par le redéploiement de la fusion #241 ;
  classement complet relancé depuis le Mac (3 comptes, 44 977 offres relues, 79 lectures, sans IA).
- `quota_guard --report` vide jusqu'au résumé du 09/12 08:15 (le relevé est sa dernière étape).
- Reste (Ben) : `ANTHROPIC_API_KEY` vide sur Railway, jeton Gmail du Mac, 226.
- Incident mineur : 235-241 appliquées par erreur sur le Postgres local de répétition d'une
  ancienne session (port 54341, scratchpad egress3) — base jetable, pas la prod.
