# Brief — landing Kairo v3 (direction 03 · Kairos, build final en maquette)

Run autonome, Fable 5.1 effort max. Tu tranches, tu notes, tu ne poses pas de question.

## 0. Règle outils (décision de Ben, 27/09)

**Uniquement Claude (Claude Design + Claude Code).** N'utilise AUCUN asset ni outil ChatGPT / Gemini /
générateur d'images. Donc n'utilise PAS `design-refs/kairo-bg-*.png`, `mockups/landing/assets/stele-source.png`,
`stele-*.webp/avif` ni `mockups/landing/v2/assets/bg-*` (tous issus de ChatGPT). La stèle et sa scène
sont **fabriquées en code** (three.js), poster compris.

## 1. Sources

- **Référence visuelle à porter fidèlement puis améliorer** (faite dans Claude Design) :
  `design-refs/claude-design/Main.dc.html` (hero 1440×900), `Landing.dc.html` (page complète),
  `Mobile.dc.html` (390×844), `Stele.dc.html` (la stèle dessinée en CSS : c'est la composition
  cible — stèle en lévitation au-dessus d'un socle en marbre clair, halo chaud haut-gauche, nappe
  au sol). Ces fichiers sont du HTML ; ouvre-les, lis leurs styles inline.
- Décisions issues des 14 sites likés par Ben (à appliquer) : §3.
- Contenu : `context/LANDING-CONTENU.md` + données réelles (§4). Référence de style : `design-refs/resend-hero-ref.png`.
- Objet 3D existant à faire évoluer : `scripts/render-object/scene.js` + `mockups/landing/kairo-object.html`
  (v6 : contre-rotation, drag). Il fait « plâtre » : à corriger.

## 2. Livrable

`mockups/landing/v3/index.html` autonome (libs via CDN ou bundle inline, assets relatifs dans `v3/assets/`),
+ captures Puppeteer 1440×900, 1920×1080, 390×844 et 3 captures en cours de scroll dans `v3/shots/`.
Ne touche pas à `app/`, ne commit rien, ne déploie rien. Fin : `open -a "Google Chrome" …/v3/index.html`.

## 3. Décisions (verrouillées)

1. **Un seul objet éclairé** : la stèle i (sphère + 2 piliers arrondis, légère inclinaison ~-6°) en pierre
   claire mate à micro-relief (normal map procédurale fine, veines très discrètes), au-dessus d'un
   **socle en marbre clair** bas et large (veines beige/gris faible contraste, spéculaire doux).
   Key light chaude haut-gauche, côté ombre profond, rim froid très léger, **ombre de contact floue
   sur le socle** (c'est elle qui vend la lévitation), halo sable très faible derrière, nappe au sol.
2. **L'objet vit, la page reste calme** : rotation au pointeur/drag **amortie** (lerp ~0.06-0.08,
   inertie, retour lent au repos), flottement vertical de quelques px ; au scroll, 20-30° max ou léger
   recul caméra sur le 1er écran puis stop. **Poster d'abord** (rendu offline du MÊME scene.js via le
   pipeline puppeteer existant, AVIF/WebP ≤ 200 Ko), canvas en fondu une fois prêt. Fallback : pas de
   WebGL / reduced-motion / mobile faible → poster fixe. DPR plafonné 1.5, pause hors écran.
3. **Le produit prouvé par ses artefacts** : log du run nocturne, lignes de décisions Gardé/Écarté + raison,
   mur de sources en texte, bande de chiffres. Gabarit de section façon Linear (titre 2 lignes à gauche,
   texte à droite, artefact dessous). Pas d'illustration marketing.
4. **Étiquettes mono** (JetBrains Mono) : labels « LOG · RUN NOCTURNE », HUD « // … » près de la stèle.
5. **Typo** : Inter regular/medium, jamais bold ; titres deux tons (gris puis blanc). Pas de serif.
6. **Waitlist** : champ e-mail + bouton dans la même pilule ; sable (#d6c19a) sur ce bouton et
   quasi nulle part ailleurs. Formulaire non branché : état de succès simulé, honnête.
7. Palette : fond #07080c (noir bleuté), surfaces #0b0d12/#0c0e14, lignes #1b1f2a, texte #edebe6,
   muted #9a9da8/#7d808c, sable #d6c19a. Anti-slop : pas de dégradés violets, glass, grilles de
   3 cartes identiques, emojis, eyebrows capitales partout.

## 4. Données réelles (lecture seule, jamais inventées)

- Recompte au moment du build (base Supabase en lecture ou outputs du scraper) : offres en base,
  stages, stages notés ≥ 90, nombre de boards (`scraper/config.yaml`), stats du dernier run
  (lues / après dédoublonnage / nouvelles / durée). Valeurs du 26/09 si impossible : 18 965 · 8 952 ·
  62 · 35 boards · run 8 170 / 6 118 / 298 / 13 min 44 s — datées.
- Log : vrais slugs de `scraper/config.yaml`, horodatages en **durées écoulées** (pas d'heures inventées).
- Décisions : vraies lignes de `scraper/output/scored_*.csv` (score + reason), 3 gardées, 3 écartées.
- Le H1/sub/CTA du design sont du copy **[provisoire]** : garde-les, marque `data-copy`.

## 5. Skills obligatoires (outil Skill AVANT le code concerné ; Ben gagne en cas de conflit, signale-le)

`threejs-webgl`, `lightweight-3d-effects`, `impeccable`, `premium-web-design`, `frontend-design`,
`ui-ux-pro-max`, `web-design-guidelines`, `awwwards-animations`, `gsap-scrolltrigger`,
`gsap-performance`, `responsive-design`, `accessibility-review`, puis **`design-critique` en dernier**
(auto-revue sur captures vs la référence Claude Design, corrige, recapture).

## 6. Gates

Stèle crédible en pierre (pas plâtre) en capture 1440 et en zoom 2× · lévitation lisible (ombre de contact) ·
contrastes AA · cibles ≥ 44 px · 0 erreur console · pas de scroll horizontal à 390 · reduced-motion ·
poster ≤ 200 Ko · 60 fps visés.

## 7. Réponse finale

Ce qui a été fait, écarts vs la référence Claude Design et pourquoi, SKILLS (une ligne chacun :
invoqué oui/non + effet), chiffres (recomptés ou datés), limites.
