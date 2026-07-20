# Identité de marque — Kairo (VALIDÉE, définitive)

Le produit s'appelle **Kairo**. Ancien nom de travail "Vigie" — abandonné.

## Nom
**Kairo**, du grec *kairos* : l'instant opportun, le bon moment pour agir (vs *chronos*, le temps qui s'écoule). Le produit détecte l'opportunité et aide à la saisir pile au bon moment.

## Logo FINAL — lockup n°16 (validé le 21/07/2026)
Fichiers de référence : `context/logo-final/kairo-lockup-FINAL.svg` (+ .png). Assets app : `app/public/logo/`. Composant : `app/src/components/shell/brand.tsx` (entièrement vectorisé, aucune dépendance de police).

**Symbole (stèle)** : carré plein à coins arrondis (rx ≈ 23%) avec le **i-comète gravé en réserve** via masque : un disque (le point) en haut, un tiret arrondi (la traînée) au milieu, un fût arrondi (la jambe du i) en bas — vertical et centré.

**Wordmark** : le mot **« kairo »** entièrement vectorisé (contours, pas de police à charger). Détail signature : le **« i » du mot est lui aussi une comète** (point + traînée + fût), en écho au i gravé dans la stèle. Grotesque humaniste chaleureux.

**Couleur** : monochrome, pilotée par les tokens (`var(--ink)` / `currentColor`) → s'adapte au thème. Pas de dégradé. Off-white de référence : #F2EFE9 sur fond #0c0e17.

## Déclinaisons dans l'app
- `KairoLockup` — stèle + mot (sidebar, header)
- `KairoMark` — stèle seule (favicon, app icon)
- `KairoWordmark` — mot seul (sidebar repliée)
- Assets statiques : `kairo-lockup.svg`, `kairo-mark.svg`, `favicon.svg`, + PNG PWA (icon-192/512, apple-touch).

## Historique
Choisi après 7 rounds d'exploration (voir `context/logo-moodboard/`). Parcours : le point du i = l'instant → concept comète → stèle gravée → intégration de la comète dans le wordmark. Typo testée en parallèle GPT Image 2 + Claude Design ; lockup n°16 retenu.
