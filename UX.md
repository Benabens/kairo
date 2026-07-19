---
tags: [projet, kairo, ux]
créé: 2026-07-10
---

# Career CRM — Direction UX & références

> Copie synchronisée dans le repo : `~/Projects/kairo/UX.md` (c'est celle que Claude Code lit).

## Direction visuelle

**Un mot d'ordre : Linear.** Dense, sombre, rapide, keyboard-first. Pas un dashboard SaaS générique avec des gros cards arrondis — un outil de pro qu'on utilise tous les jours.

- Dark mode par défaut (light en option)
- Densité élevée : beaucoup d'infos par écran, typographie petite mais lisible
- Couleur = information : le score (0-100) a une échelle de couleur (rouge → orange → vert → violet pour 90+), les statuts kanban ont chacun leur teinte
- Animations sobres et instantanées (< 150 ms), jamais de spinner si on peut faire du optimistic UI

## Références à regarder (30 min de moodboard avant de coder)

- **linear.app** — LA référence : sidebar, densité, command palette (Cmd+K), transitions
- **huntr.co/product/job-tracker** — screenshots du kanban : structure des cartes (logo, titre, société, date), c'est le bon modèle fonctionnel
- **superhuman.com** — le modèle keyboard-first : j/k pour naviguer, e pour archiver, tout au clavier
- **raycast.com** — esthétique dark + gradients subtils, bon pour le feed
- **mobbin.com** (chercher "job tracker", "CRM", "inbox") — patterns d'écrans réels
- **ui.shadcn.com** — la lib de composants qu'on utilise, regarder les blocks "dashboard"
- **tremor.so** — pour les stats V2 (graphs taux de réponse)

## Stack UI

- **shadcn/ui + Tailwind** — composants de base (déjà le standard, gratuit, joli en portfolio)
- **dnd-kit** — drag & drop du kanban (plus maintenu que react-beautiful-dnd)
- **cmdk** — command palette Cmd+K (recherche globale + actions)
- **lucide-react** — icônes
- **Police : Inter** (UI) + **JetBrains Mono** (scores, données chiffrées)
- **sonner** — toasts (confirmation "Suivi ✓" avec undo)

## Layout global

```
┌──────┬──────────────────────────────────────────┐
│ Side │  Topbar: [Stages & Programmes | Jobs]    │
│ bar  │  🔍 Cmd+K   [Scanner maintenant] (3 min) │
│      ├──────────────────────────────────────────┤
│ Inbox│                                          │
│ Suivi│           Contenu de la page             │
│ Stats│                                          │
│ ⚙︎    │                                          │
└──────┴──────────────────────────────────────────┘
```

Le switch d'espace (Stages/Jobs) est global et persiste — il filtre tout : inbox, kanban, stats.

## Pages

### 1. Inbox (accueil)
- Liste verticale de cartes compactes (pas une grille) : badge score coloré + raison LLM en une ligne, titre, société · lieu · remote, kind (stage/bourse/hackathon...), source, deadline si proche (badge rouge)
- Sections : "Nouveau depuis ton dernier passage" puis "Plus ancien"
- Actions par carte : **Suivre** (→ kanban), **Ignorer**, **Ouvrir l'annonce** (lien externe)
- Clavier : j/k naviguer, e ignorer, s suivre, o ouvrir, Enter → vue détail
- Filtres en haut : kind, score min (slider), source, remote

### 2. Suivi (kanban)
- Colonnes : Repéré · Candidaté · Relancé · Réponse · Entretien · Offre — et une zone repliée en bas pour Refusé/Ghosté/Ignoré (pas des colonnes, ça pollue)
- Cartes : titre, société, score, jours depuis dernière action (badge orange si > 7 j sans action → penser à relancer)
- Drag & drop entre colonnes = changement de statut (+ event dans la timeline)
- Compteur par colonne, filtre par kind/score

### 3. Vue détail (panneau latéral, pas une page — comme Linear)
- S'ouvre par-dessus l'inbox/kanban (Escape pour fermer)
- Description de l'offre, score + raison complète, méta (source, dates, salaire)
- Timeline d'activité (emails envoyés, changements de statut, notes)
- Zone notes markdown + "Prochaine action" avec date (rappel de relance)

### 4. Réglages
- Profil de scoring : headline, keywords +/-, localisations, seuil d'alerte email
- Historique des runs du scraper (dernier scan, nb de nouveautés, erreurs)

## Trucs à essayer (à valider visuellement)

- [ ] Badge score : cercle progress vs simple pill colorée
- [ ] Raison LLM : visible sur la carte vs seulement au hover
- [ ] Inbox : swipe-like avec animations de sortie quand on ignore (façon Superhuman)
- [ ] Command palette Cmd+K : recherche + actions ("aller au kanban", "scanner maintenant")
- [ ] Vue liste alternative au kanban (table dense triable, façon Linear)
- [ ] Gradient subtil violet/bleu en fond du header (façon Raycast) vs flat pur

## Process d'itération

1. Claude Code build tout avec mock data → `npm run dev`
2. Je regarde chaque page, je note ce qui va/va pas
3. Screenshots → Claude (Cowork) pour design critique si besoin
4. Itérer jusqu'à validation, ensuite seulement brancher le backend

## Décisions moodboard (validées — prioritaires sur le reste du doc)

Références visuelles dans `design-refs/` — À REGARDER avant de coder l'UI :

- `design-refs/linear-issue-detail-dark.png` — LA référence visuelle globale. Réaction : "j'adore, c'est parfait". À reproduire : thème dark gris-bleuté, sidebar fine, densité, vue détail avec titre + description + timeline d'activité, panneau latéral par-dessus le contenu, méta à droite (statut, priorité, assigné).
- `design-refs/huntr-kanban-wishlist-applied.png` — LE modèle fonctionnel du kanban (mais à refaire en dark). À reproduire : colonnes Wishlist/Applied/..., cartes avec logo de l'entreprise (favicon), barre colorée à gauche, badge d'âge ("3w", "1mo"), compteur de jobs par colonne, bouton + par colonne.

Décisions actées :

1. **Mécanique "like" façon Tinder** : dans le feed (sorties du scraper), on like une offre → elle atterrit dans la colonne **Wishlist** du kanban. Ensuite elle progresse : Wishlist → Applied → ... C'est le cœur du flow, à soigner.
2. **Trois espaces** (switch global) : `Stages` (priorité n°1), `Jobs` (codé dès la V1 mais usage plus tard), `Programmes & Divers` (programmes d'excellence, crédits API, hackathons, funding, bourses). Ne pas mélanger.
3. **Cartes** : logo/favicon de l'entreprise ou du programme, dates (deadline mise en avant), couleurs par statut/kind. C'est ce qui lui plaît dans Huntr.
4. **Thème** : dark par défaut, palette Linear (gris-bleuté, pas noir pur).

## ✅ Maquette validée : "Signal"

`design-refs/maquette-signal-VALIDEE.html` — maquette interactive complète, direction visuelle favorite. À ouvrir dans un navigateur ET à lire en code source : la structure, la palette (`:root`), les composants (feed, kanban, drawer détail, toast, ⌘K) sont la référence d'implémentation. Points clés : fond #080a0f avec grille subtile, rail d'icônes 54px, feed latéral 344px "Incoming signals", pipeline 5 colonnes avec dots néon, cartes avec barre de signal (score en gradient), drawer détail 475px avec hero + props grid + timeline, accents cyan #64e4ff / violet #9f86ff, score coloré par palier (90+ vert, 85+ cyan, 80+ ambre, sinon rouge).
