# Règles de candidature et Inbox — rapport (15/11/2026)

Branche `regles-inbox`, brief `cx-regles-inbox.md`. Aucun accès en écriture à la production.

## Livré

- Les citations de règles sont reconnues dans les annonces **et** les libellés publics des formulaires. Greenhouse est relevé par son API `?questions=true`; Lever et Ashby réutilisent le relevé déjà lu par le copilote. Seuls les libellés et les faits déterministes sont enregistrés, jamais une réponse ni un dossier.
- Témoins enregistrés : IMC (« one application per role each year » + saison suivante), Chicago Trading Company (« one application per position during the recruiting cycle »), Vontobel (« maximum of two applications across all internship positions »). Une simple question d’historique IMC ne devient pas une règle.
- Migration additive **212** : règle par compte (`interdit`, `limite_atteinte`, `attendre_jusqu_au`), RLS + paywall, source « moi », drapeau immédiat et annulable; faits publics de formulaire (`form_questions`, `form_flags`); Apple reconnu comme plateforme avec compte requis. Retour arrière fourni et rejoué.
- La fiche d’une offre permet de poser/retirer la règle personnelle. Le MCP expose `regle_entreprise`, sur la confirmation et l’annulation communes.
- `marquer_candidate` et `changer_etape_lot` acceptent des `offre_ids`, créent les cartes manquantes et n’affichent qu’une confirmation. Le moteur publie déjà `confirme` dans le schéma de **tous** les outils d’écriture pour les clients sans élicitation; le témoin de registre existant le couvre.
- Le cas Samsara est couvert par un témoin SQL : la migration 205 excluait déjà toute la racine `coalesce(duplicate_of,id)`, donc aucune règle de ressemblance n’a été ajoutée.
- Apple Jobs demande désormais un compte. Une question vidéo requise relevée sur Greenhouse, Lever ou Ashby produit le badge « Vidéo requise » avant la préparation du dossier.

## Migration et ordre après fusion

1. Cowork applique `supabase/migrations/212_inbox_declared_rules.sql` (ne pas appliquer depuis cette branche).
2. Déployer app, MCP et worker/scraper.
3. Depuis `scraper/` avec la service-role : `uv run python apply_policy.py sync --apply`. Cette passe relève au plus 100 nouveaux formulaires Greenhouse et synchronise leurs règles citées; les relevés Lever/Ashby arrivent aussi lors de l’ouverture du copilote.

## Validation

- Postgres local : migrations 001–212, tests ciblés IMC/deux comptes, Apple/vidéo et Samsara; retour 212 puis nouvelle application 212.
- MCP : `npm run verify` — 629 tests, Biome, typecheck et build.
- App : `npm test` — 1 332 réussis, 1 ignoré; `tsc`, ESLint et build.
- Scraper : Ruff et suite pytest complète; tests ciblés `apply_policy` + `copilot_worker` : 80 réussis + 11 sous-tests.

## Limite explicite

Les huit reprises Indeed nommées dans le brief ne sont pas réécrites sans identifiant officiel vérifiable dans le dépôt. La 210 garde donc `apply_url = null` plutôt que de deviner; leur copie officielle doit être ajoutée par le collecteur (`add_postings.py` / source ATS) une fois le numéro cité vérifié.
