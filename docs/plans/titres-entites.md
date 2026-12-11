# Titres sans entités HTML (« R&amp;D » → « R&D »)

Brief Cowork 20261211-182026-19291 (tâche cl-20261211-182026-5157), PR #248.

## Diagnostic (11/12/2026)
- Prod : 15 titres encodés, tous `linkedin` (JobSpy) ; aucune entreprise ni aucun lieu.
- Le titre Wiz cité (« Cloud Security &amp; AI ») est propre en base et dans l'API Greenhouse.
- Aucun double échappement : app (React, titres en texte), MCP (`textContent`), résumé du jour
  (un seul `html.escape`, rendu vérifié).

## Fait
- `sources/base.py` : `decode_entities` appliqué par `RawOpportunity.__post_init__` (toutes les
  sources), plus `ingest.to_payload` et `add_postings.posting_row`. Tests : `tests/test_entities.py`.
- `supabase/migrations/244_decode_entities.sql` : rattrapage par lots de 300, ancien texte dans
  `kairo_private.entity_backfill_log`, idempotent. Testé sur base jetable (655 lignes, 3 lots,
  2e passage à 0).

## Reste
- **244 à appliquer par Cowork.** Ensuite : `select count(*) from public.opportunity where title ~
  '&(#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z]+);'` doit rendre 0.
- CI Scraper désactivée à la main (facturation) : vérification locale équivalente (base jetable,
  toutes les migrations dont 244, pytest : 3 342 verts). 3 échecs identiques sur main, sans lien
  avec ce chantier : `test_coverage_guard::test_reads_the_registry_and_the_catalogue`,
  `test_registry::…etape_b_apres_les_decisions_de_ben`, `test_registry::…regle_du_21_10` ; et
  48 erreurs ruff dans des tests `*_db.py` non touchés (dérive depuis la CI désactivée).
