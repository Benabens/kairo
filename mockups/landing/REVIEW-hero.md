# Revue finale — hero « la déchirure » (25/09/2026)

Cible : `mockups/landing/hero.html`, captures `shots/{1440,1920,390}.png`, gates `scripts/landing/check.mjs` + `verify.py`.

## design-critique

**Première impression** : le trou et la stèle accrochent l'œil en premier, puis le H1 — c'est l'ordre voulu (l'objet
est la promesse, le titre la nomme). Le papier sand plein avec la profondeur navy lit « matière », pas « template ».

| Constat | Sévérité | Décision |
|---|---|---|
| À 1440×900 le trou est rendu à 0,36× de l'asset : les fibres sont fines à 100 % | 🟡 modéré | Tailles des fibres, du cœur et de la tranche revues ×1,6 puis ×1,3 ; la déchirure lit « papier » à 100 % et 200 % (découpes `.build/review/`). Reste inhérent au viewport de 900 px |
| Grand espace sand entre le copy et le trou à 1440 (structure split 55/45) | 🟢 mineur | Voulu : respiration ; le copy réel de Ben (plus long) le remplira |
| H1 à 3 lignes possible si le vrai titre dépasse 15ch à 72 px | 🟢 mineur | `text-wrap: balance`, `max-width: 15ch` ; à ajuster avec le vrai copy |
| Nav réduite à lockup + 1 lien (structure Resend stricte) | ok | Décision du brief |

Hiérarchie : pill (13/560) < sous-titre (18/430, ink-2) < H1 (72/650, ink). Un seul CTA plein, le second en contour.
Cohérence : un seul accent (navy), rayons 10 px boutons / pleine pilule pour l'étiquette, aucune ombre CSS (les ombres sont
dans la matière), aucun dégradé hors la vignette du papier (≤ 10 %). **Aucun point bloquant.**

## styleseed-design-review (score indicatif)

Coherence 20/20 (un accent, une famille de rayons, une lumière) · Color 16/16 (pas de #000, tokens, contrastes AA) ·
Hierarchy 15/16 (échelle 13/15/18/72, interlignes) · Layout 12/12 (contenu sur la surface, grille 4/8 px) ·
States 12/12 (surface statique : hover/focus/active des CTA, rien d'asynchrone) · UX writing 8/12 (« Action
principale / secondaire » ne nomment pas l'action : **placeholders volontaires, le copy est à Ben**) ·
Motion 12/12 (une seule parallaxe, reduced-motion, transitions 150 ms). **≈ 95 / 100.**

## accessibility-review (WCAG 2.1 AA)

| # | Critère | Résultat |
|---|---|---|
| 1.1.1 | alt de la stèle ; liserés / papier `alt=""` ou `aria-hidden` | ✅ |
| 1.3.1 | `main`, `nav` (landmark « Principale »), h1 → h2, lien d'évitement vers `#contenu` | ✅ |
| 1.4.3 | ink 11.3:1 · ink-2 6.4:1 · sand/navy 12.9:1 · on-navy-2 8.2:1 (mesurés sur le rendu, pire centile) | ✅ |
| 1.4.11 | bordure CTA secondaire 4.3:1, anneau de focus navy sur sand 11:1 | ✅ |
| 2.1.1 | tout est `<a>` ; parallaxe = enrichissement, aucune action dépend du pointeur | ✅ |
| 2.4.7 | `:focus-visible` 2 px + décalage 3 px, vérifié en capture sur les 2 CTA | ✅ |
| 2.5.5 | cibles : nav 44 px, lockup 44 px, CTA 48 px (mesurées) | ✅ |
| 2.3.3 | `prefers-reduced-motion` : parallaxe coupée (transform `none` mesuré), transitions 0 s | ✅ |
| 1.4.4 / 1.4.10 | zoom non bloqué, aucun défilement horizontal à 390 (mesuré) | ✅ |
| 4.1.2 | liens nommés (`aria-label` sur le lockup) | ✅ |

**Aucun point bloquant.** Limite connue : les CTA pointent sur `#` (maquette).

## web-design-guidelines (Vercel) — passage rapide

✓ `<a>` pour la navigation · ✓ images avec dimensions, `fetchpriority="high"` sur la stèle · ✓ pas de `transition: all` ·
✓ `text-wrap: balance` · ✓ espaces insécables (`1440 px`) · ✓ `touch-action: manipulation`, tap-highlight ·
✓ `color-scheme`, `theme-color` · ✓ safe-area dans `--pad-x` · ✓ police `font-display: swap` (preload impossible en
`file://`, remplacé par l'inline `data:`).

## Skills appliqués (et ce que chacun a changé)

- **frontend-design** : direction unique et exécutée (matière papier / profondeur), pas de « slop » ; sa règle « pas Inter »
  cède devant la décision de Ben (Inter partout).
- **impeccable** (registre brand) : lettrage H1 ≥ −0.04em (−0.028), plafond H1 ≤ 6rem (4.5rem), pas d'eyebrow répété
  (une seule pill), pas de gradient text, pas de glass, contrastes vérifiés, reduced-motion obligatoire.
- **premium-web-design** : hero split (texte 55 % / objet 45 %), focal point à gauche, un CTA primaire, AVIF > WebP,
  `fetchpriority`, ease-out expo sur les CTA, alternance clair (papier) → sombre (navy).
- **modern-web-design** : reduced-motion en CSS + `matchMedia`, images `<picture>` AVIF/WebP 1×/2×, tokens.
- **ui-ux-pro-max** : checklist accessibilité / touch / perf (cibles 44, no-emoji, viewport meta, dvh→svh, z-index scale).
- **web-design-guidelines** : passage ci-dessus (nbsp, safe-area, `nav` landmark, images dimensionnées).
- **design-system** : `context/DESIGN-LANDING.md` (tokens, couches, règles de la déchirure, do/don't).
- **responsive-design** : mobile-first < 900 px (texte au-dessus, trou en dessous), `min-width` queries, clamp().
- **lightweight-3d-effects** : principe de la parallaxe au pointeur (sans lib : 30 lignes, rAF + lerp, coupée sur tactile).
- **design-critique / styleseed / accessibility-review** : les trois tableaux ci-dessus, à chaque itération.
- **ux-copy** : structure et longueur des placeholders seulement (H1 ≤ 9 mots, sous-titre 2 phrases, CTA = verbe) — rien rédigé à la place de Ben.
