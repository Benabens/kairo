# Rank visa et zones — rapport (07/11/2026)

## Livré

- `rank-v7` : visa à obtenir et pays hors listes gardent la note d'intérêt ; le refus explicite
  de sponsoring conserve × 0,2 et une entreprise cible reste au seuil Inbox 70. `score_version`
  ne change pas.
- Réglages et accueil : « Partout dans le monde », persisté par compte (`profile.worldwide`) ;
  sa modification enfile le job `rerank` existant.
- Inbox et fiche : badges « Visa à obtenir » (`rank_flags`) et « Vidéo requise » uniquement sur
  un champ vidéo obligatoire réellement relevé dans le dossier ; Amazon Jobs rejoint les
  plateformes « Compte requis ».
- Virtu Financial : règle 1 candidature, phrase exacte retrouvée sur son formulaire Greenhouse :
  « Please only apply to one internship position. If you are interested in other internship
  tracks, please select them below: ».
- Migration additive 203 et rollback : colonne de profil et wrappers compatibles des fonctions
  199 ; aucune application en production par cette session.

## Mesure en lecture seule et essai à blanc

Compte demandé, e-mail lu en mémoire depuis `auth.users`, jamais affiché ni écrit. Meta Software
Engineering Intern, Bellevue : **51 → 92**. Offres ≥ 70 : **907 → 3 740**. Tête : 26 → 210 offres
à 90–100. Le dry-run annonce 37 113 lectures à écrire, zéro appel IA.

## Vérifié

- TDD rank-v7 : 40 tests ; policy : 21 ; ruff ciblé.
- Migration complète locale, test différentiel `inbox_standing` SQL/TypeScript vert ; rollback et
  migration rejoués deux fois.
- Contrôles complets app et scraper consignés par la CI/les commandes de la PR.

## Après fusion (Cowork)

1. Appliquer la migration 203.
2. `cd scraper && uv run python apply_policy.py seed --apply`.
3. `cd scraper && uv run python rerank.py --all` (aucune renotation IA).
