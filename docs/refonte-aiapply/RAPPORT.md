# Kairo dans la DA « AIApply » — branche `ux-aiapply`, PR #84

Demande de Ben (25/10) : « refais une refonte UX sur la base de ça, propose — j'adore cette DA ». Proposition et labo le
25/10 (brief `docs/prompts/PROMPT-REFONTE-AIAPPLY.md`) ; **choix de Ben appliqués le 26/10** (brief
`docs/prompts/PROMPT-CHOIX-BEN-26-10.md`, captures `design-refs/aiapply/choix-ben-26-10/`). Aucune migration. Fusion et
déploiement : Cowork, après la validation de Ben dans l'app en local.

## Choix de Ben (26/10), appliqués

| Écran ou décision | Choix |
|---|---|
| Inbox | La structure de main (titre, chapeau, barre « une ligne » Filtrer · Affichage, puces, paliers) autour du tableau de sa capture 2 (Ignorer en rouge · Wishlist · Postuler en vert) ; **la note en première colonne** (« qu'on voit la note en premier ») ; le menu verre des espaces de sa capture 1 ; Outfit. Plus d'onglets, de bande d'état, de statut vivant ni de recherche dans la page (absents de ses captures → main). |
| Fiche, Courrier (liste et e-mail ouvert), Aujourd'hui, Pipeline, Réglages | La proposition, entière. |
| Thème | Sombre à l'ouverture, clair au choix (menu du compte, Réglages › Apparence). |
| Typo | **Outfit partout**, chiffres compris ; le code seul garde JetBrains Mono (`--font-code`). Inter n'est plus chargée. |
| Navigation | **Sidebar C** : panneau blanc flottant de 216 px, libellés en ligne (sa capture 3) ; rail d'icônes ≤ 920 px. |
| Accent | **L'actuel** : le périwinkle de Kairo (valeurs du 17/10). |
| « Postuler » | Vert. |
| Pastilles | **Violettes** (l'accent) : Aujourd'hui (actions en retard ou du jour), Inbox (nouveaux). |
| Bande d'état (7) | **C**, sans bande. |
| Raison de la note (8) | **B**, sous le titre (et plus de ⓘ). |
| Densité (10) | **A**, aérée. |
| Autres décisions | Les options proposées : note en pastille ★ teintée au palier, panneaux flottants, mots du glossaire (Ignorer, Wishlist). |

Interprétation à signaler : « Scanner » (propriétaire) vit dans l'en-tête de l'Inbox et d'Aujourd'hui, à côté du menu des
espaces — la topbar qui le portait sur main n'existe plus avec la sidebar C ; même bouton aux deux endroits. Ajout :
`/courrier?mail=<id>` ouvre le Courrier sur un e-mail (volet de lecture).

## Références

Les trois captures AIApply de Ben (`design-refs/aiapply/01-auto-apply-liste.jpg`, `02-fiche-offre.png`,
`03-inbox-mails.png`) ; police Outfit lue dans le CSS d'aiapply.co ; ses trois captures de choix
(`design-refs/aiapply/choix-ben-26-10/`). Le labo du 25/10 reste dans `mockups/labo-aiapply/` (historique des options).

## Ce qui est codé (app/)

- **Tokens** (`styles/tokens.css`) : sombre transposé (hue 270, surfaces plates), clair fidèle (`--bg-canvas` ≈ #f1f1f4,
  panneaux blancs) ; accent périwinkle ; `--go*` (« Postuler »), `--badge*` (= l'accent), `--r-5` 16, `--r-4` 14,
  `--side-w` 216, `--font-mono` = Outfit, `--font-code` = JetBrains Mono.
- **DA** (`styles/aiapply.css`, chargée après `globals.css` par `app/layout.tsx`).
- **Sidebar** (`shell/sidebar.tsx`), **en-têtes de page** (`shell/topbar.tsx` › `PageTools`), **Inbox**
  (`inbox/inbox-feed.tsx`), **fiche** (`modal/offer-fiche.tsx`, `modal/eligibility-section.tsx` › `FitQualifications`),
  **Courrier** (`mail/courrier.tsx`), **Postuler → copilote** (`lib/fiche-intent.ts` : la fiche garde toutes ses questions).

## Mesures (26/10)

- `tsc`, `eslint src`, `npm test`, `next build` : verts en local (CI : voir la PR).
- Contrastes sur le rendu, tout texte visible, 7 écrans × 2 thèmes : aucun sous 4,5:1 (`contrastes.txt`, `contrastes.mjs`).
- Débordement horizontal : aucun, 1440 et 390 px, deux thèmes (`mockups/labo-aiapply/tools/captures.mjs`).
- Clavier : ordre sidebar → en-tête → barre → rangées, focus visible ; j / k / s / e / o / Entrée inchangés.
- Avertissement d'hydratation intermittent (`useId` du logo, en dev) : déjà présent sur main, hors de ce chantier.

## Ce que Ben doit tester (app en local : `cd app && npx next dev -p 3141`, données de démo)

1. Inbox : la note en tête, Wishlist / Ignorer (et Annuler), Postuler (la fiche s'ouvre et lance le copilote), j / k.
2. Fiche, Courrier (`/courrier?mail=00000000-0000-4000-8000-000000000002` ouvre un e-mail), Aujourd'hui, Pipeline, Réglages.
3. Avatar (bas de la sidebar) → Thème clair, puis retour au sombre ; une fenêtre étroite (≤ 920 px) : le rail d'icônes.
