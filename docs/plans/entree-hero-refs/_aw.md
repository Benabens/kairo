# Recherche visuelle — Awwwards (hero de connexion, thème temps/opportunité)

Toutes les références ci-dessous ont été **réellement visitées** en Playwright headless (`chromium.launch({ channel: "chrome" })`, jamais de fenêtre visible), viewport 1440×900, capture JPEG qualité 70. Chaque capture a été relue (outil Read) pour vérifier qu'elle montre le hero réel et pas un écran de chargement, un bandeau cookies ou une page bloquée — plusieurs ont dû être reprises (clic « enter », acceptation cookies, scroll précis) avant d'obtenir la bonne image.

---

## 1. Brandon Yasin — portfolio (Site of the Day Awwwards, 24/10/2026)

- **Site** : https://brandonyasin.com
- **Capture** : `aw-brandon-yasin.jpg`
- **Ce qui le rend mémorable** : toute l'interface (fond, texte, photos) change de teinte selon l'heure locale réelle du visiteur — olive la nuit, doré au lever/coucher du soleil, blanc chaud le jour. En haut à droite, un petit cercle affiche l'heure locale (« LOCAL TIME 19·18 ») : on peut le faire glisser pour « voyager dans le temps » et voir la palette changer en direct. La navigation se comporte comme des couvertures de magazine posées côte à côte (zoom pour ouvrir une page, pas de rechargement).
- **Technique** : Nuxt (chunks `_nuxt/*.js`, ~205 Ko JS mesurés sur la page d'accueil, ~568 Ko décompressés total). Aucun `<canvas>` détecté à l'exécution : l'horloge est très probablement du SVG/DOM animé en GSAP, pas du WebGL — la richesse vient du système de couleur dynamique + de la précision du motion design (courbes GSAP sur-mesure), pas d'un shader.
- **Poids** : 8 scripts, ~568 Ko JS transférés.

## 2. Handhold — page de connexion (Awwwards Elements, catégorie Login/Sign up)

- **Site** : https://handhold.io/login
- **Capture** : `aw-handhold-login.jpg`
- **Ce qui le rend mémorable** : le panneau droit de l'écran de connexion est entièrement occupé par un dégradé organique animé façon « encre bleue et or dans de l'eau », en mouvement lent et continu — un fond vivant derrière un simple formulaire e-mail/mot de passe, qui donne du caractère à un écran habituellement nu.
- **Technique** : Next.js, un seul `<canvas>` détecté → shader/blob (probablement WebGL via une petite lib comme OGL/three, le dégradé a le grain et la fluidité typiques d'un fragment shader sur bruit de Perlin plutôt qu'un simple `background: conic-gradient` animé).
- **Poids** : 35 scripts (beaucoup de chunks Next.js très petits), ~2 Mo JS transférés au total (page complète, pas seulement le shader).

## 3. ASTRODITHER — expérience three.js (Site of the Day)

- **Site** : https://astrodither.robertborghesi.is/
- **Capture** : `aw-astrodither.jpg` (après clic sur l'écran d'intro « CLICK TO ENTER + ENABLE AUDIO »)
- **Ce qui le rend mémorable** : une expérience audio-réactive en dithering — une main dessinée uniquement en points colorés (style écran 1-bit) se déforme et se désagrège en particules qui s'envolent dans toutes les directions, avec un chrono et un mode vitesse (« HOLD FOR SPEED »). Rendu granuleux, presque rétro-8-bit, mais calculé en temps réel.
- **Technique** : confirmé par l'auteur (thread discourse.threejs.org) → **three.js + WebGPU avec TSL** (Three Shading Language), simulation fluide personnalisée, bloom sélectif, post-processing, dithering, « time warp ». Site Astro (`_astro/*.js`).
- **Poids** : 14 scripts, ~1,7 Mo JS transférés (hors Google Tag Manager).

## 4. Cynx — portfolio 2026, l'horloge (Awwwards Elements + Honorable Mention 23/05/2026)

- **Site** : https://cynx.io
- **Capture** : `aw-cynx-2026.jpg`
- **Ce qui le rend mémorable** : en haut du site, l'heure locale et la ville (« 7:19PM · AMSTERDAM ») sont affichées en permanence à côté du nom du studio — un repère de fuseau horaire discret mais omniprésent, qui ancre tout le site dans « maintenant ». Le defilement horizontal des travaux se fait entre deux bandeaux de texture noire en mouvement (motif organique). Tim Koree (dev/designer WebGL) signe le site.
- **Technique** : Astro (`_astro/*.js`), fichiers nommés explicitement `canvas`, `cursor_diffusion`, `shaders`, `backdrop` → rendu WebGL via canvas + shaders custom pour le curseur et le fond.
- **Poids** : 22 scripts, ~1,2 Mo JS transférés.

## 5. Loopsii — la pendule WebGPU (Codrops, 28/11/2026)

- **Site** : https://loopsii.com
- **Captures** : `aw-loopsii-hero.jpg` (hero, grille de tuiles colorées qui glissent comme un taquin autour du logo) + `aw-loopsii-clock.jpg` (la pendule, plus bas sur la page, section « Ready for an easier way to work? »)
- **Ce qui le rend mémorable** : une horloge analogique où le cadran se remplit peu à peu de petites formes colorées (les mêmes que celles du hero) qui s'accumulent en tas physique réaliste au fond du cadran ; les aiguilles tournent 11× plus vite que le temps réel et « labourent » le tas comme des chasse-neige, le poussant et le faisant rouler le long du bord. Le curseur peut brasser le tas comme de l'eau. Au-dessus, un compteur du nombre réel de freelances inscrits.
- **Technique** : confirmé par l'article Codrops → physique rigide maison (gravité, collisions résolues par position, mise en veille des corps immobiles) tournant en **WebGPU** (compute shader, 240 Hz fixe) avec repli automatique en **WebGL2** (fragment shader sur textures flottantes) si WebGPU indisponible ; même moteur de fluide que le fond de la hero. Stack : Astro + Svelte, GSAP (ScrollTrigger, SplitText, MorphSVG, MotionPath), Lenis, OGL (WebGL), WebGPU natif.
- **Poids** : 83 requêtes de script (beaucoup de petits modules Astro découpés), ~1,3 Mo JS transférés.

## 6. Aspen Search — cabinet de recherche de cadres (Site of the Day 15/09/2026 + Developer Award)

- **Site** : https://www.aspensearch.com
- **Capture** : `aw-aspen-search.jpg`
- **Ce qui le rend mémorable** : littéralement le bon mot pour Kairo — un cabinet de **recherche** (recrutement) dont le site affiche en permanence l'heure dans deux villes (« 10:19 AM LA », bascule New York ↔ Los Angeles toutes les 5 s, chiffres qui défilent comme un compteur mécanique) à côté du mot « Aspen » en très grand, sur un fond en dithering noir/blanc façon vieil écran, avec une tache de fumée menthe qui suit le curseur. Compteurs à molette pour les statistiques (500+ placements, 19+ années).
- **Technique** : décrit en détail par l'article Animorio → three.js r185 + React Three Fiber + postprocessing, mais uniquement des plans plein écran (pas de modèles 3D) : bruit de Perlin turbulent multi-octaves déformé, puis passe de dithering (matrice de Bayer 8×8) ; simulation fluide légère pour la traînée du curseur, elle-même repassée dans le même dithering. L'horloge « odomètre » est en CSS/JS (Intl.DateTimeFormat, deux fuseaux, easing `cubic-bezier(.16,1,.3,1)`), accessible (élément `<time>` + `aria-live`).
- **Poids** : 34 scripts, ~2,25 Mo JS transférés (le plus lourd des 7).

## 7. Chasing the Moment — webfilm par HOLM (2× Site of the Day GSAP, août 2026)

- **Site** : https://chasing-the-moment.byholm.co/
- **Capture** : `aw-chasing-the-moment.jpg` (après avoir déclenché le bouton « Enter without sound » — l'overlay de choix son/pas de son bloque le clic Playwright normal, il a fallu un `button.click()` JS direct)
- **Ce qui le rend mémorable** : un court-métrage qui se joue au scroll, rendu 3D en temps réel. Scène 1 (celle capturée) : un personnage sans visage court indéfiniment dans une ville nocturne, cernée de gratte-ciel aux fenêtres allumées qui se reflètent au sol, avec une légère aberration chromatique façon pellicule. Les scènes suivantes (non capturées ici) montrent une horloge qui le poursuit, une foule de visages qui se tournent vers lui, puis un diamant jamais atteint entre deux anneaux qui tournent — toute la pièce est une métaphore du bon moment qui ne vient jamais assez vite. Très aligné avec le nom « Kairo »/kairos.
- **Technique** : confirmé par l'article Codrops de l'auteur → three.js (les 5 scènes + la section invitation), shaders GLSL custom (fenêtres procédurales, transitions de scène, rendu de glyphes) chargés via `vite-plugin-glsl`, GSAP + ScrollTrigger (scroll virtuel propre au film), Lenis, modèles Blender/Mixamo joués par `AnimationMixer`, impression du ticket en Canvas 2D à l'heure réelle du visiteur, sons synthétisés en Web Audio API.
- **Poids** : 10 scripts, ~1,24 Mo JS transférés.

---

## Catégorie Elements « Login / Sign up » — accessible mais peu exploitée ici

La page de collection `awwwards.com/inspiration` liste bien une catégorie Login/Sign up (Handhold, LimeIQ, Travel Next Level, WDSGN Agency, etc.), mais la page de catégorie elle-même (`/inspiration/categories/login-sign-up`) a renvoyé une 404 au moment de la recherche — seule la recherche par mots-clés a fonctionné. Handhold (référence 2 ci-dessus) est la seule capture issue de cette catégorie ; les autres résultats listés (sign-in-limeiq, login-page-infinityfx, members-area-eixarcolant…) n'ont pas été visités faute de lien de site fiable trouvé dans le temps imparti — à explorer si besoin d'alternatives.

## Note sur les 7 captures

6 à 8 demandées, 7 livrées : les 5 pistes nommées par Ben (Brandon Yasin, Handhold, Astrodither, Cynx, Loopsii) + 2 trouvées en recherche complémentaire, choisies pour leur lien direct avec le thème temps/recherche/moment opportun : **Aspen Search** (cabinet de *recherche*, horloge double fuseau) et **Chasing the Moment** (webfilm entièrement construit autour de « le moment où on sera vu/prêt », à savoir kairos).
