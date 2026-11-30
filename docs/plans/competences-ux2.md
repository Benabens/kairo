# Mes compétences — passe UX 2 (29-30/11/2026)

Brief Cowork du 29/11 (retours de Ben sur /competences). Orchestrateur : session `competences-ux2`,
worktree `worktrees/competences-ux2`.

## Objectif

A. Deux bugs corrigés tout de suite, en PR à part (fusion + déploiement sans attendre le labo).
B. La page allégée : liste qui ne montre que ce qui est à Ben (masquer, tri/filtre), séparateur
   redimensionnable mémorisé, en-tête nettoyé, cours « comme une page Obsidian ». Recherche → labo
   3 directions → **choix de Ben** → code.

## Critère de fin (vérifiable)

- PR(s) fusionnées, CI verte (seule la CI MCP tourne : app vérifiée en local et dit sur la PR).
- App déployée (app.kairocareer.app), page vérifiée dans Chrome : défilement OK, « Déplier » sans
  flash (image par image), séparateur qui glisse, cours éditable comme une note.
- `prelaunch` passé avant la prod.

## Étapes

| # | Étape | Exécutant | État |
|---|-------|-----------|------|
| A1 | Défilement : boucle `e2e/shell/scroll.e2e.mjs` (22 écrans × bureau/téléphone) → seule /competences figée (pas de `.scroll`) → corrigé | moi | ✅ |
| A2 | Flash « Déplier » : boucle `e2e/shell/sidebar-tip.e2e.mjs` (animations ×10, opacité de la bulle à chaque image) → 17/70 images avec bulle → corrigé (bulle éteinte au clic jusqu'à la sortie du pointeur + aucune bulle pendant le glissement) → 0 image, screencast vérifié | moi | ✅ |
| A3 | PR #206 fusionnée (8f667a6a), déployée le 30/11 00:17 (autodeploy, production vérifiée) ; vérif Chrome en prod à refaire une fois Ben connecté (la session Chrome de l'extension est déconnectée) | moi | ✅ |
| B1 | 3 recherches (éditeur en place, liste/tri/masquer, panneaux redimensionnables) | 3 sous-agents Sonnet | ✅ |
| B2 | Labo HTML statique, 3 directions franches, vrai design Kairo + vraies données (RAG, TypeScript, Kairo — prépa entretien) ; ouvert dans Chrome ; reply « labo prêt » | moi | ✅ labo `~/Documents/Claude/Projects/_labo/kairo-competences-ux2/lab/competences.html` (http://127.0.0.1:8831), 7 décisions |
| B3 | Choix de Ben (30/11) : A Note · B toute la note en texte · pas de dates · C tri dans le titre de groupe · A ⋯ au survol · B « à revoir » dans le bouton · séparateur actuel gardé (fixe, ne glisse plus : ce point du critère de fin tombe) | Ben | fait |
| B4 | Implémenté (commit « la page Note ») ; migration prête : `supabase/migrations/229_subject_hidden.sql` (NON appliquée, « Retirer de la liste » caché sans elle) | moi | fait |
| B5 | tsc/eslint/1 541 tests/build OK, Playwright headless (bureau + téléphone), prelaunch (0 🔴) ; PR #210 fusionnée (ae4d1fd), déployée 30/11 23:30 UTC (`deploy.sh --skip-env`, contrôles verts, source déployée = source fusionnée par SHA-1). Vérif avec session impossible : Supabase en 402 `exceed_egress_quota` (voir sentinelle-csp-mcp). Reste à Ben : appliquer 229, lever le 402 | moi | fait |

## Notes

- Diagnostic A1 : le shell bloque le document (`html:has(.app) { overflow: hidden }`, `.main`
  `overflow: hidden`) ; chaque page porte son `.scroll`. `SubjectsPage` rendait `.page` nu.
  Aucun autre écran touché (la boucle passe les 22 écrans).
- Diagnostic A2 : survol persistant pendant le clic → bulle opaque qui change d'ancrage (à droite
  en rail, dessous en déplié) et suit le glissement FLIP du bouton, s'estompant en ~90 ms.

- Règle « contenu à toi » (B, mesurée sur les vraies données le 30/11) : 23 sujets aujourd'hui = 7 avec un
  cours ou une question reliée à la main (`subject_course`, `interview_tag` mode `added`, `course_subject`)
  + 16 devinés seulement par `proposeTags` (Estimation, Finance et marchés, C++…). Les 16 sortent de la
  liste et se rouvrent en bas (« 16 sujets devinés · Afficher »). Retirer un sujet de la liste demandera
  une persistance (colonne ou table) → migration à écrire, NON appliquée par moi.
