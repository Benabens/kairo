# Spec pages & features — validée par Ben (13/07/2026)

Décisions ACTÉES pour la refonte UX (base des maquettes et de l'implémentation).

## Structure de l'app

**4 pages + 1 drawer.** Switch global `Stages / Jobs / Programmes` dans le header, filtre tout.

### 1. Aujourd'hui — PAGE D'ACCUEIL
La page "quoi faire aujourd'hui", façon assistant :
- **Deadlines imminentes** — ⚠️ pour TOUTES les opportunités scrapées, pas seulement celles en wishlist. Un stage, un job, un programme d'API credits ou une bourse dont la deadline approche doit remonter ici même si Ben ne l'a pas encore trié. Couvre les 3 espaces.
- **Relances à faire** — candidatures sans réponse depuis X jours (`next_action_date` dépassée ou N jours sans action).
- **Top signaux** du dernier scan (scores élevés non triés).
- **Statut du scraper** — dernier run, nouveautés, bouton "Scanner maintenant".

### 2. Inbox
La salle de tri : tous les résultats du scraping, triés par score, raison LLM visible, actions like → Wishlist / Ignorer, navigation clavier (j/k/s/e), filtres kind/score/source.

### 3. Pipeline
Kanban 5 colonnes (Wishlist, Candidaté, Réponse, Entretien, Offre) drag & drop, refusés/ghostés repliés en bas, badge "X jours sans action".

### 4. Réglages
Profil de scoring, mots-clés +/-, localisations, seuil d'alerte email, historique des scans. **Exclu des maquettes** (pas utile pour juger le design), inclus dans l'implémentation.

### Drawer détail (pas une page)
S'ouvre par-dessus Inbox ou Pipeline (façon Linear) : description, score + raison complète, propriétés (deadline, type, source, salaire), timeline d'activité, notes, prochaine action datée.

## Features V1 (inchangées vs SPEC.md, plus les ajouts)

- Scraper quotidien auto (GitHub Actions) + déclenchement manuel
- Scoring hybride règles + LLM (score 0-100 + raison)
- Mécanique like → Wishlist depuis l'Inbox
- Alertes email si score ≥ seuil (Resend)
- **Ajout** : page Aujourd'hui (ci-dessus)
- **Ajout** : relances datées exposées dans l'UI (le schéma DB a déjà `next_action_date`)
- V2 (hors scope) : stats taux de réponse, brouillons d'emails LLM, watchers de pages

## Maquettes à demander aux agents (Claude Code + Codex, en parallèle)

3 pages chacun dans `mockups/<agent>/` : **aujourdhui.html**, **inbox.html** (avec drawer détail intégré), **pipeline.html** + `tokens.css` partagé. Navigation réelle entre les pages.
