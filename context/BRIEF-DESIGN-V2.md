# Brief design V2 — maquettes HTML Career CRM

> Remplace BRIEF-DESIGN.md pour ce run. Même produit, même pages, mêmes données — mais direction corrigée suite au feedback de Ben sur les runs V1 (`mockups/claude/` et `mockups/codex/`, à NE PAS toucher : ils servent de comparaison).

## Feedback de Ben sur la V1 (à corriger absolument)

1. **Sidebar obligatoire.** La V1 mettait toute la navigation en haut — non. Navigation dans une sidebar gauche (fine, style Linear : icônes + labels, sections). Le header reste minimal (switch d'espaces, recherche ⌘K, Scanner).
2. **Le détail s'ouvre en MODAL CENTRÉ, pas en drawer latéral.** Quand on clique une offre : un panneau s'ouvre au milieu de l'écran (~720-880px de large), la page reste visible derrière, assombrie/floutée (backdrop blur). On ferme en cliquant n'importe où en dehors du cadre, ou Esc. Raison : "je ne veux pas décaler mon œil sur la droite, mais je veux voir que je suis encore dans l'Inbox derrière et y revenir facilement."
3. **Coller davantage à la DA des références.** La V1 s'est trop éloignée (identités vertes inventées). Cette fois : rester dans la famille visuelle des PNG de `design-refs/` — fond dark gris-bleuté profond type Linear, densité maîtrisée, accent sobre dans les tons froids (indigo/bleu/violet discret), cartes riches type Huntr transposées en dark (logo, dates, couleurs de statut). Toujours PAS de clone pixel-perfect ni de reprise de composants signature — mais l'ambiance, la palette et le niveau de raffinement doivent être ceux des références.
4. **Plus épuré, plus lisible, moins chargé.** Moins d'éléments par écran, plus de respiration, hiérarchie typographique nette. Premium 2026 : calme, précis, aucun effet gratuit.

## Rappel du scope (inchangé — détail : SPEC-PAGES.md)

3 pages : `aujourdhui.html` (deadlines toutes opportunités + relances + top signaux + statut scraper), `inbox.html` (tri par score, raison LLM, like → Wishlist / ignorer, clavier j/k/s/e, **modal détail intégré**), `pipeline.html` (kanban 5 colonnes drag & drop, archivés repliés). + `tokens.css` partagé, navigation réelle entre pages, un fichier autonome par page (Google Fonts max), données mock réalistes identiques à la V1 (Anthropic, Jane Street, Linear, Citadel, DeepMind, Mistral, LauzHack, crédits API...).

## Livrables

Chaque agent écrit UNIQUEMENT dans son dossier : Claude Code → `mockups/claude-v2/`, Codex → `mockups/codex-v2/`. Interdiction de toucher `mockups/claude/`, `mockups/codex/`, `app/`, ou le dossier de l'autre agent.
