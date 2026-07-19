# Design

Système visuel du Career CRM (`app/`). Référence : `design-refs/linear-issue-detail-dark.png` (vibe), `design-refs/huntr-kanban-wishlist-applied.png` (modèle fonctionnel kanban, transposé dark). Les tokens vivent dans `app/src/app/globals.css` — ce fichier documente l'intention.

## Theme

Dark uniquement (V1). Gris-bleuté profond façon Linear (teinte ~262), jamais de noir pur. Quatre niveaux de fond : app (sidebar) < contenu < surface (cartes, inputs) < raised (popovers, toasts, ⌘K). Les inputs de formulaire sont toujours sur `surface` ; seule exception assumée : le champ de recherche de la topbar sur `app` (affordance bouton, pas input). Les séparations se font par bordures 1px subtiles, pas par ombres.

## Color

- **Fonds** : `--bg-app` oklch(0.165 0.006 262) · `--bg-content` oklch(0.195 0.007 262) · `--bg-surface` oklch(0.225 0.008 262) · `--bg-raised` (hover/popover) oklch(0.26 0.01 262)
- **Bordures** : `--line` oklch(0.275 0.01 262), `--line-strong` oklch(0.33 0.012 262)
- **Texte** : `--ink` oklch(0.93 0.005 262) · `--ink-2` oklch(0.74 0.01 262) · `--ink-3` oklch(0.62 0.012 262). Contrainte : ink-3 tient 4.5:1 sur surface mais **pas sur raised** — sur `--bg-raised` (⌘K, popovers), le texte descend au maximum à ink-2.
- **Accent** (actions primaires, sélection, focus) : indigo Linear oklch(0.55 0.15 277) (hover 0.60) — seule couleur "de marque", ≤ 10 % de la surface. Texte accent sur fond teinté : `--accent-text` oklch(0.74 0.11 277).
- **Score (0-100), couleur = palier** : 90+ violet · 75-89 vert · 55-74 ambre · <55 rouge. Toujours accompagné du chiffre en mono.
- **Statuts kanban** : Wishlist violet · Candidaté bleu · Réponse ambre · Entretien turquoise · Offre rose · archivés gris.
- **Sémantique** : danger (deadline proche, relance dépassée) rouge ; warning (>7 j sans action) ambre.

## Typography

Inter (UI) + JetBrains Mono (scores, dates, données chiffrées) — déjà câblées via `next/font`. Base 13px, échelle serrée : 11 / 12 / 13 / 14 / 16 / 20. Poids : 450-500 courant, 600 titres. Pas de police display.

## Components

- **Feed row** : ligne dense (pas une card), séparée par border 1px ; badge score (pill mono teintée au palier), initiales entreprise en couleur dérivée du nom, titre 13/600, méta 12 secondary, raison LLM 12 tertiary sur une ligne ; actions au hover/sélection. Sélection clavier = fond subtil + barre accent 2px à gauche.
- **Carte kanban** : surface + border, barre de statut 2px à gauche (modèle Huntr), logo initiales 24px, titre 12.5/600, badge d'âge mono, score mono coloré. Drag : opacité + légère rotation, colonne cible en surbrillance subtile.
- **Drawer détail** : panneau droit 480px par-dessus le contenu (pas une page), header fin, hero (logo + société + score), grille de propriétés 2 colonnes bordée, sections (raison du score, description, timeline, notes), Escape ferme.
- **⌘K** : cmdk, fond raised, résultats denses 13px, groupes Navigation / Actions / Opportunités.
- **Toast** : sonner bas-droite, sobre, action Annuler pour Ignorer.

## Motion

CSS transitions uniquement, 120-150 ms, ease-out. Le drawer glisse en 200 ms cubic-bezier(0.2, 0.8, 0.2, 1). Pas de lib d'animation, pas d'entrées orchestrées au chargement. `prefers-reduced-motion` : tout passe en instantané/fondu.

## Interdits

Gradients décoratifs, glow néon, ombres > 8px de blur en décoration, spinners quand l'optimistic UI suffit, images/favicons distants (logos = initiales CSS).
