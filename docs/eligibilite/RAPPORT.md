# Éligibilité dure et offres mortes — 7 novembre 2026

## Résultat

| Cas | Avant en production (lecture seule) | Cause exacte | Après cette branche |
|---|---|---|---|
| Booking.com, Amsterdam | Indeed, intérêt/note 88 ; texte complet et `degree_country=NL` déjà extraits | rank-v6 ne confrontait aux profils que l'éligibilité des programmes de recherche | rank-v8 confronte aussi les stages : contradiction connue → `non éligible` et exigence citée ; profil incomplet → `éligibilité à vérifier`, jamais une supposition |
| CFM / « Time Series Foundation Models » | reprise sans texte et sans copie directe vérifiée | aucune phrase enregistrée ne permet de prouver « dernière année de Master » | `niveau à vérifier` ; l'exigence ne fermera la note qu'après lecture d'une copie directe et validation mot pour mot |
| NVIDIA JR2027497 | Workday, `expired_at` nul ; API CXS HTTP 403 et page publique = coquille JSON | les 404/410 et réponses vides étaient reconnus, pas le message Workday explicite hors de ces codes | message `JOB_POSTING_NOT_FOUND` / « doesn't exist » enregistré → expirée ; 403, défi ou coquille sans preuve → inconnue (essai réel du 07/11 : inconnue, aucune écriture) |
| BlockTech, Amsterdam | Indeed 88, pas de copie directe ni de board BlockTech au registre | l'âge seul gardait la reprise ; aucune liste employeur ne pouvait faire preuve | board Ashby ajouté au registre ; après son scan complet, absence du même intitulé **et** lieu → `absent_from_employer_board` ; couverture `partial` → jamais expirée |

## Règles et données

Les nouveaux faits durs (`degree_country`, nationalité, année de diplôme) restent dans
`requirements`, avec citation trouvée textuellement ou sont jetés. Le classement utilise le profil
du compte en base via `requirements.profile_for`, y compris pour le propriétaire : jamais
`me.yaml`. La migration additive **204** ajoute `profile.graduation_year` : l'année citée est
confrontée exactement ; champ vide = « à vérifier ». Le barème est **rank-v8**, volontairement
après le rank-v7 de la branche parallèle
`rank-visa`; aucune renotation IA (`score_version`) n'est demandée.

## Vérification

- Production : uniquement des `SELECT`/lectures API ; aucune écriture. Booking avait bien sa
  citation néerlandaise ; le profil de test ne déclare actuellement ni école ni pays d'inscription,
  donc son résultat réel après fusion sera « à vérifier » jusqu'à ce champ renseigné.
- Réponses enregistrées : Booking (citation et année 2028), Workday 422 explicite, repli page
  Workday, board complet BlockTech et garde-fou `partial`.
- Commandes : `cd scraper && uv run ruff check . && uv run pytest`; essais réels
  `offers_health.py check --offer <id> --dry-run` (NVIDIA : inconnu sans preuve ; BlockTech : le
  board doit d'abord être collecté).

## Après fusion (Cowork)

Appliquer la migration **204** (après la 203 `rank-visa` dans l'ordre de fusion prévu), puis lancer
`cd scraper && uv run python run.py --only boards`, puis
`uv run python offers_health.py check --offer db9c0b73-82af-4449-8e72-5aff11c428e6 --dry-run` ;
relire la raison, puis répéter sans `--dry-run`. Rejouer le classement sans IA avec
`uv run python rerank.py --all --dry-run`, relire le rapport, puis sans `--dry-run`.
