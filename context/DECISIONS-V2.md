# Verdict de Ben sur les maquettes V2 (14/07/2026)

**Gagnant : Claude V2 "Vigie"** (`mockups/claude-v2/`). La série Codex V2 "KAIRO" est écartée mais conservée pour référence.

## Détail par page

- **inbox.html — ✅ VALIDÉE telle quelle.** Le modal centré avec le fond flouté est exactement ce que Ben voulait ("vraiment mieux"). Ne plus y toucher sauf harmonisation de tokens.
- **aujourdhui.html — ❌ à refaire.** "Trop de trucs, trop de couleurs, pas assez épuré." → Épurer drastiquement : moins de blocs, moins de couleurs (2-3 accents max), plus de respiration, hiérarchie calme.
- **pipeline.html — ⚠️ pas mal mais à rapprocher de la référence Huntr** (`design-refs/huntr-kanban-wishlist-applied.png`) transposée en dark : colonnes structurées pleine hauteur, cartes avec barre colorée à gauche, logo, badge d'âge, compteur par colonne, bouton + — tout en gardant les tokens et l'identité Vigie.

## Suite

Run V3 (Claude Code uniquement) → `mockups/claude-v3/`. Ensuite : implémentation complète dans `app/` avec la stack (la V3 devient la cible pixel-perfect), puis backend (scraper + Supabase + scoring).

**V3 VALIDÉE par Ben le 14/07** — `mockups/claude-v3/` = cible pixel-perfect pour app/.
