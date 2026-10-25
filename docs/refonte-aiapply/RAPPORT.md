# Kairo dans la DA « AIApply » — proposition du 25/10/2026 (branche `ux-aiapply`)

Demande de Ben (25/10) : « refais une refonte UX sur la base de ça, propose — j'adore cette DA ». Brief :
`docs/prompts/PROMPT-REFONTE-AIAPPLY.md`. **Proposition seulement : rien n'est déployé, rien n'est fusionné, aucune
migration.** Ben tranche dans le labo ; une session applique ensuite ses choix.

## Références

Les trois captures de Ben, référence principale : `design-refs/aiapply/01-auto-apply-liste.jpg` (liste « Your Jobs »),
`02-fiche-offre.png` (carte « Perfect fit »), `03-inbox-mails.png` (inbox mails). Lues de près : deux panneaux blancs
flottants (rail ≈ 64 px, page) sur un fond gris pâle, rayon ≈ 16 ; **Outfit** (lue dans le CSS d'aiapply.co), graisses
400 / 500 / 600 ; un accent violet-indigo #5b5bf0 (action principale en pilule) et un vert « Apply » ; un tableau sans
bordure ni fond, statut en texte coloré, note en pastille verte ★ ; onglets soulignés à compteur ; bande d'état en trois
sections à filets ; fiche : logo carré, puces grises, badge vert « 92/100 | Perfect fit », colonne grise « Why / Key
Matches / Key Gaps » ; inbox mails : liste + volet de lecture vide « No email selected ».

## Labo

`mockups/labo-aiapply/index.html` — servir le dossier en http (`python3 -m http.server 8833` dans `mockups/labo-aiapply`)
puis `http://127.0.0.1:8833/index.html`. Huit vues d'écran (Inbox, fiche, Courrier, Courrier avec un e-mail ouvert,
Aujourd'hui, Pipeline, Réglages, téléphone 390 px) : la capture de Ben, l'actuel (main), la proposition en clair
(fidèle) et en sombre (transposée). Douze décisions, choix cumulatifs, ⤢ = nouvel onglet, « Exporter mes choix ».
Copies figées : `tools/captures.mjs` (reprise de `docs/refonte/captures.mjs`, + Courrier).

## Ce qui est codé (app/)

- **Tokens** (`styles/tokens.css`) : sombre = transposition (hue 270, surfaces plates, accent violet éclairci) ; clair =
  fidèle (fond `--bg-canvas` ≈ #f1f1f4, panneaux blancs, #5b5bf0 tel quel). Nouveaux : `--bg-canvas`, `--go`,
  `--go-solid`, `--go-solid-h`, `--go-ink` (« Postuler »), `--badge`, `--badge-ink` (pastilles du rail), `--r-5` 16 ;
  `--r-4` 12 → 14 ; `--side-w` 64. Police : Outfit (`next/font`), Inter reste chargée (option du labo).
- **DA** (`styles/aiapply.css`, chargée après `globals.css` par `app/layout.tsx`) : retirer cette ligne rend l'app d'avant
  (sauf le rail, la fiche et le Courrier, restructurés en TSX).
- **Rail** (`shell/sidebar.tsx`) : logo v9, ⌘K, une icône par écran, libellé en bulle au survol / focus (nom porté par
  `aria-label`), pastilles rouges sur Aujourd'hui (actions en retard ou du jour, `dueActions`) et Inbox (nouveaux,
  `selectInboxCounts().fresh`), avatar → menu du compte (thème, Réglages, Aide, déconnexion).
- **En-tête de page** (`shell/topbar.tsx`) : la barre du haut disparaît ; `Topbar` ne garde que les raccourcis 1 · 2 · 3 ;
  `ScanStatus` (« ● À jour · scan il y a 6 h ») et `PageTools` (quota de l'IA pour les comptes abonnés, sélecteur
  d'espace, « Scanner » en pilule) dans les en-têtes d'Aujourd'hui, de l'Inbox et du Pipeline.
- **Inbox** (`inbox/inbox-feed.tsx`, `inbox/job-tabs.tsx`) : bande d'état, onglets À trier · Wishlist · Envoyées ·
  Ignorées (les trois derniers = candidatures déjà dans le store, aucune lecture de plus), recherche = ⌘K, tableau ;
  « Postuler » ouvre la fiche et y lance le copilote (`lib/fiche-intent.ts`) — la fiche garde toutes ses questions
  (en process, trop tôt, extension, agrégateur).
- **Fiche** (`modal/offer-fiche.tsx`, `modal/eligibility-section.tsx` › `FitQualifications`) : puces, badge au palier,
  actions en ligne, colonne grise collante « Pourquoi ce score » + « Exigences » (Ce qui colle / Écarts, phrase de
  l'annonce repliée), « En bref ». Le bouton « Annonce » de l'en-tête de la fiche devient la puce « Voir l'annonce ».
- **Courrier** (`mail/courrier.tsx`) : liste à étiquettes pastel + volet de lecture (le détail d'avant, actions
  comprises) ; filtres journal / type / recherche ; état vide « Aucun e-mail sélectionné » avec les sources dessous.

## Écarts volontaires (aussi dans le labo)

Contraste relevé (gris ≥ 4,5:1, vert « Apply » assombri : 5,1:1 au lieu de 3,3) · « Updated At » → échéance (À trier) ou
« Mis à jour » · pagination → « Afficher N de plus » · recherche → ⌘K (chercher dans « À trier » demanderait une migration
d'`inbox_view`) · « Review mode » → Filtrer / Affichage (13/10) et en-têtes de palier gardés · pas de faux « Buy More
Credits » · « Why this might be a good fit » → « Pourquoi ce score », ✨ → glyphe de Kairo · « Summary » = « En bref »
(rien n'est résumé par l'IA) · Courrier sans « Unread only » ni « Important / Medium » (Kairo n'a pas ces données).
Mots : « Ignorer / Ignorées » et « Wishlist » gardés plutôt que « Écarter / Écartées / Retenues » du brief (« écartées »
désigne déjà les offres mises à 0 par les règles) — décision 11 du labo.

## Décisions de Ben qui entrent en conflit (signalées dans le labo)

- Sombre par défaut (17/10) ↔ la DA est claire → décision 1.
- Titres de section en capitales et étapes du Pipeline dans la sidebar (17/10) ↔ rail sans libellés → décision 3.
- « Pas de théâtre de productivité » (Aujourd'hui, 17/10) ↔ bande de chiffres de la référence → décision 7 (recommandé : B).
- Inter (décision d'origine) ↔ Outfit → décision 2.

## Mesures

- `tsc`, `eslint src`, `npm test` (1 118 passés, 0 échec), `next build` : verts en local.
- Contrastes sur le rendu, tout texte visible, 7 écrans × 2 thèmes : `docs/refonte-aiapply/contrastes.txt`
  (`contrastes.mjs`) — aucun sous 4,5:1 (séparateurs « · » et initiales décoratives exemptés, règle de DESIGN.md).
- Clavier (Inbox, deux thèmes) : ordre rail → en-tête → onglets → outils → rangées, anneau de focus sur chaque arrêt ;
  ← / → / Début / Fin sur les onglets ; j / k / s / e / o / Entrée inchangés sur « À trier ».
- Débordement horizontal : aucun, 1440 et 390 px, six écrans × deux thèmes (`tools/captures.mjs`).
- Avertissement d'hydratation intermittent (`useId` du logo du rail, en dev) : **déjà présent sur main** (mesuré sur une
  copie de main, même fréquence) — hors de ce chantier.

## Ce que Ben doit tester

1. Le labo : chaque écran à côté de sa capture, puis les douze décisions ; « Exporter mes choix » et coller ici.
2. En dev (`cd app && npx next dev -p 3141`, données de démo) : Inbox → onglets, ⓘ, « Postuler » (la fiche s'ouvre et
   lance le copilote), Wishlist / Ignorer ; Courrier → choisir un e-mail ; menu du compte (avatar) → thème clair.
