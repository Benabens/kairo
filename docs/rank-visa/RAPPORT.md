# Rank visa et zones — rapport (07/11/2026)

## Livré

- `rank-v7` : un visa à obtenir ou un pays hors des listes garde la note d'intérêt et reste
  visible dans `rank_flags` ; un refus explicite de sponsoring conserve le facteur × 0,2.
- Une entreprise cible avec refus explicite reste au seuil par défaut de l'Inbox (70).
- `score_version` et la note IA ne changent pas. Après fusion : `cd scraper && uv run python
  rerank.py --all`.
- La règle est reportée dans `docs/REGLES.md` et le tableau de `docs/RANKING.md`.

## Vérifié

- TDD : les nouveaux exemples visa/hors-zone ont échoué avec l'ancien barème, puis les 40 tests
  de `tests/test_feasibility.py` passent.
- L'essai à blanc demandé n'a pas pu être mesuré : `rerank.py --user` attend actuellement une
  adresse e-mail et répond `compte inconnu` à l'UUID fourni par le brief. Aucune écriture prod.
- La recherche officielle n'a pas retrouvé mot pour mot la phrase Virtu : conformément au brief,
  aucune règle Virtu n'a été amorcée.

## Non livré dans ce lot

Le réglage explicite « partout dans le monde », les badges vidéo/Amazon et leur éventuelle
migration ne sont pas inclus : ils exigent les miroirs SQL/app et leurs tests différentiels.
