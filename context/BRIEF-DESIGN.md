# Brief design — maquettes HTML Career CRM

## Le produit
CRM personnel de recherche d'opportunités de carrière. Un scraper tourne chaque jour et remonte stages, jobs, bourses, hackathons, programmes d'excellence et crédits API, scorés 0-100 par pertinence (règles + LLM, avec justification). L'utilisateur trie (like → Wishlist / ignorer), suit ses candidatures dans un pipeline, et reçoit ce qui est urgent (deadlines, relances) sur une page Aujourd'hui. Projet portfolio : le design doit impressionner sur GitHub ET rester utilisable tous les jours.

## Pages à maquetter (spec détaillée : `SPEC-PAGES.md`)
1. `aujourdhui.html` — accueil "quoi faire aujourd'hui" : deadlines imminentes (toutes opportunités, wishlist ou non, 3 espaces confondus), relances à faire, top signaux du dernier scan, statut scraper + bouton Scanner.
2. `inbox.html` — salle de tri : résultats du scraping triés par score, raison LLM visible, like → Wishlist / Ignorer, clavier j/k/s/e, filtres. **Inclut le drawer de détail** (description, propriétés, timeline, notes) qui s'ouvre par-dessus.
3. `pipeline.html` — kanban 5 colonnes (Wishlist, Candidaté, Réponse, Entretien, Offre), drag & drop, refusés/ghostés repliés, badge "X jours sans action".

Header commun : switch d'espaces Stages / Jobs / Programmes, recherche ⌘K, Scanner maintenant + timestamp.

## Références — LIRE ATTENTIVEMENT
Les PNG dans `design-refs/` montrent le NIVEAU de qualité, la densité et l'ambiance visés — ils sont parfaits en termes d'exécution :
- `linear-issue-detail-dark.png` : la vibe (dark gris-bleuté, dense, timeline d'activité, méta latérale)
- `huntr-kanban-wishlist-applied.png` : le modèle fonctionnel du kanban (cartes logo + dates + couleurs) — à transposer en dark

**MAIS interdiction de les copier.** Ne reprends ni leur layout exact, ni leurs composants signature, ni leur identité visuelle. Développe une identité PROPRE au produit — nom, logo/wordmark, couleur d'accent, signature graphique distinctive — qui joue dans la même ligue que ces références sans être un clone. Idem pour `maquette-signal-VALIDEE.html` : référence secondaire pour les patterns d'interaction (drawer, toast, ⌘K, mécanique like), pas pour le style.

## Direction
- Dark theme par défaut, esthétique 2026 : minimaliste, pas chargé, premium, calme. Sobriété > décoration : pas de gradients criards, pas de glow partout. La sophistication vient de la hiérarchie typo, de l'espacement, de la densité maîtrisée et des micro-interactions.
- Léger à l'afficher : un fichier HTML autonome par page, CSS/JS inline ou tokens.css partagé, Google Fonts max, aucune autre dépendance, 60fps.
- Score 0-100 coloré par palier ; cartes riches (logo initiales colorées, deadline, kind) ; navigation réelle entre les 3 pages.

## Données mock (identiques pour comparer les deux agents)
Réalistes : Anthropic, Jane Street, Linear, Citadel, DeepMind, Mistral, Stripe, Optiver + hackathons (LauzHack, HackZurich), programmes (crédits API Anthropic, bourse d'excellence). ~8 items inbox, ~12 cartes pipeline, ~5 items Aujourd'hui.

## Livrables
`mockups/<agent>/` : aujourdhui.html, inbox.html, pipeline.html, tokens.css. Drag & drop et drawer fonctionnels, liens de navigation réels entre pages.
