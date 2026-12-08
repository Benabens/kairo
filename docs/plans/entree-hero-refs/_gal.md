# Recherche visuelle — Codrops / Godly / Land-book / Mobbin (hero de connexion, thème temps/opportunité)

Périmètre : Codrops (tympanus.net), Godly (godly.website), Land-book, Mobbin (section auth/login). Captures en Playwright headless (`chromium.launch({ channel: "chrome" })`, jamais de fenêtre visible), viewport 1440×900, JPEG qualité 70, 4-6 s d'attente avant capture. Chaque image a été relue (outil Read) avant validation.

**Avertissement important** : depuis peu, **tympanus.net (Codrops) bloque les navigateurs headless par un challenge Cloudflare** (« Vérifiez que vous êtes humain » / « Checking your connection ») qui ne se résout pas même après 30 s d'attente passive, sur toutes les pages du domaine (articles ET démos `/Tutorials/*`). Je n'ai pas tenté de le contourner (pas de spoof de user-agent, pas de résolution du captcha, pas de passage par une copie archivée) — ce type de contournement m'a été explicitement refusé en testant la même approche sur Land-book. Pour 3 démos Codrops, j'ai donc le **contenu technique de l'article** (lu via fetch texte, qui passe) mais **pas de capture d'écran du rendu réel** : je le dis clairement plutôt que d'inventer. Pour 2 démos Codrops, j'ai trouvé un **hébergement indépendant** (hors tympanus.net, donc non bloqué) et j'ai pu capturer le rendu réel.

---

## 1. Efecto — effets ASCII & dithering en temps réel (Codrops, 04/01/2026)

- **Article Codrops** : https://tympanus.net/codrops/2026/01/04/efecto-building-real-time-ascii-and-dithering-effects-with-webgl-shaders
- **Démo visitée et capturée** : https://efecto.app/fx (le produit lui-même, hébergé hors tympanus.net — pas bloqué)
- **Capture** : `gal-codrops-efecto.jpg`
- **Ce qui le rend mémorable** : un panneau d'édition en direct (type Figma) applique un filtre ASCII à une vidéo/image en temps réel — un visage se transforme en grille de caractères colorés (orange/blanc/cyan) qui suit le mouvement de la source, avec des réglages live (taille de cellule, inversion, mode couleur, rotation des caractères). L'effet « tri/filtrage » est littéral : chaque pixel est reclassé en caractère selon sa luminance.
- **Technique** : dithering par diffusion d'erreur calculé côté CPU ; rendu ASCII en shader GPU qui génère les caractères procéduralement sur une grille selon la luminance, avec post-processing bloom/scanlines pour un rendu CRT (lu dans l'article). Le produit vit sur Next.js (`efecto.app`, chunks `_next/static/chunks/*`).
- **Poids mesuré** : ~3,16 Mo transférés sur la page `/fx`, dont ~184 Ko JS mesurables directement (Google Tag Manager) — la majorité des chunks Next.js n'exposent pas de `content-length` (compression chunked), poids réel donc plus élevé mais non quantifiable précisément depuis le réseau observé.

## 2. Dithering Shader — Bayer en temps réel (Codrops, 04/06/2025 et 30/07/2025)

- **Articles Codrops** : https://tympanus.net/codrops/2025/06/04/building-a-real-time-dithering-shader/ (Niccolò Fanton) et https://tympanus.net/codrops/2025/07/30/interactive-webgl-backgrounds-a-quick-guide-to-bayer-dithering/ (variante fond interactif)
- **Démo tympanus bloquée** : https://tympanus.net/Tutorials/BayerDithering (Cloudflare, capture impossible)
- **Démo visitée et capturée à la place** : https://dithering.niccolofanton.dev (hébergement perso de l'auteur, lien trouvé dans le README GitHub `niccolofanton/dithering-shader`)
- **Capture** : `gal-codrops-bayer.jpg`
- **Ce qui le rend mémorable** : un buste 3D tourne lentement, rendu entièrement en dithering Bayer noir et blanc (motif de trame façon gravure/BD, pas de dégradé lisse) — esthétique imprimante matricielle appliquée à une scène 3D vivante, sobre et très lisible même en noir et blanc pur.
- **Technique** : post-processing React Three Fiber, matrice de Bayer 4×4 appliquée en shader (ordered dithering), résolution de la grille et force de pixelisation réglables, mode niveaux de gris ou couleur, deux passes de bloom (avant/après dithering) — confirmé par le code source du repo.
- **Poids mesuré** : ~5,07 Mo transférés (scène 3D + décodeur Draco inclus), ~73 Ko JS mesurables directement (bundle principal + décodeur wasm Draco ~12 Ko) — le reste du poids est géométrie/texture, pas du JS.

## 3. WebGPU Gommage Effect — texte qui se dissout en poussière et pétales (Codrops, 28/01/2026) — pas de capture

- **Article** : https://tympanus.net/codrops/2026/01/28/webgpu-gommage-effect-dissolving-msdf-text-into-dust-and-petals-with-three-js-tsl/
- **Démo** : https://tympanus.net/Tutorials/WebGPUGommage — **bloquée par Cloudflare**, capture impossible (page de vérification humaine persistante)
- **Ce qui la rendrait mémorable** (d'après l'article) : un texte MSDF se désagrège progressivement via un bruit procédural, libérant une poussière de particules et des pétales qui tournent sur eux-mêmes en s'envolant, avec un bloom sélectif sur les particules seulement (pas sur le reste de la scène).
- **Technique** : Three.js WebGPU + TSL (Three.js Shading Language) ; shader de dissolution piloté par bruit qui révèle progressivement la transparence du texte ; meshes instanciés avec attributs par instance (position, durée de vie, rotation) pour les particules ; nodes MRT (Multiple Render Targets) pour isoler un masque d'intensité de bloom par matériau.
- **Auteur** : Thibault Introvigne (repo `WallabyMonochrome/WebGPU-clair-obscur-gommage-codrops` sur GitHub, site perso sans démo équivalente trouvée).

## 4. Mouse-Following Square Lens Effect — loupe qui suit le curseur (Codrops, 25/08/2026) — pas de capture

- **Article** : https://tympanus.net/codrops/2026/08/25/building-a-mouse-following-square-lens-effect-with-three-js-and-glsl/
- **Démo** : https://tympanus.net/Tutorials/PointerSquareLensDistortion — **bloquée par Cloudflare**, capture impossible
- **Ce qui la rendrait mémorable** (d'après l'article) : un carré suit le curseur sur une image en niveaux de gris ; à l'intérieur du carré, l'image apparaît en couleur avec une distorsion façon lentille (barrel distortion type « CC Lens ») et une séparation chromatique RGB radiale — littéralement une mise au point/sélection par la souris, thème très proche de Kairo (« trouver le bon moment, la bonne offre »).
- **Technique** : un seul fragment shader GLSL, deux textures superposées (grayscale + couleur), masque carré suivant la position du curseur, sans post-processing ni géométrie 3D — très léger a priori.
- **Auteur** : Tomoyuki Nakata (repo `tomoyukinakata/mouse-following-square-lens-effect` ; CodePen `Web_yuki1027` et portfolio Notion cités mais sans démo équivalente identifiée hors tympanus.net).

## 5. Animating 160,000 Cubes — visualiser le dithering (Codrops, 01/04/2026) — pas de capture

- **Article** : https://tympanus.net/codrops/2026/04/01/animating-160000-cubes-in-three-js-to-visualize-dithering/
- **Démo** : https://tympanus.net/Tutorials/VisualizingDitheringThreejs/ — **bloquée par Cloudflare**, capture impossible
- **Ce qui la rendrait mémorable** (d'après l'article) : une photo est transformée en grille de 400×400 (160 000) cubes instanciés en Three.js, dont la couleur, la position et l'échelle s'animent simultanément pour visualiser pédagogiquement l'algorithme de dithering — littéralement « une image qui se trie/se reconstruit cube par cube », thème proche du tri/classement de Kairo.
- **Technique** : `InstancedMesh` Three.js (un seul draw call pour 160 000 transformations) + shaders GLSL custom qui calculent position/couleur/échelle en parallèle sur GPU plutôt que sur CPU.
- **Auteur** : Damar Aji Pramudita — aucun hébergement alternatif trouvé (démo exclusivement sur tympanus.net).

## 6. Mobbin — section Login (accès partiellement limité)

- **URL** : https://mobbin.com/explore/web/screens/login
- **Capture** : `gal-mobbin-login.jpg`
- **État d'accès** : **pas totalement fermé** sans compte — la grille de captures réelles (Coursera, Render, Mintlify, Optimal Workshop, Hotjar, ElevenLabs, Biosites, ClickUp…) s'affiche sans connexion, mais un bandeau « Log in or join for free to continue browsing » bloque le défilement au-delà d'une dizaine d'écrans et empêche d'ouvrir une fiche en plein écran ou de filtrer. Capturé en l'état (ce qui est visible gratuitement).
- **Ce qui est visible** : des écrans de connexion SaaS classiques (formulaire e-mail/mot de passe en modale sur fond sombre pour un produit non identifié, écran « Sign In to Render » avec boutons OAuth + e-mail) — design fonctionnel, propre, mais **aucun des écrans visibles n'a de hero animé/WebGL** : Mobbin catalogue des patterns d'UX réels, pas des expériences créatives. Faible valeur pour le brief « hero singulier », utile seulement comme repère de conventions d'UX de formulaire.
- **Technique** : site Mobbin lui-même (pas d'effet notable sur la page catalogue).
- **Poids mesuré** : ~2,24 Mo transférés, ~1,58 Mo JS (dont Stripe `controller-with-preconnect` 399 Ko + `stripe.js` 280 Ko + Google Tag Manager/GTM ~360 Ko cumulés) — poids dominé par l'infra marketing/paiement du site, pas par la page elle-même.

## 7. Godly — inaccessible (changement de produit)

- **URL d'origine** : https://godly.website — **redirige en 301 permanent vers** https://recent.design/?ref=godly
- **Constat** : Godly n'est plus une galerie de sites web complets. `recent.design` est désormais une galerie de **micro-interactions et détails UI isolés** (animations d'icônes, étude de mouvement d'horloge, loader WebGL de Noël, police, badges, illustrations…) — aucune entrée n'est un hero de page d'accueil ou une page d'authentification. Vérifié en listant les 20 premières entrées de la page d'accueil : aucune ne correspond au besoin (hero/auth singulier). Je n'ai donc rien capturé ici plutôt que de forcer une référence hors-sujet.

## 8. Land-book — bloqué, inaccessible

- **URL** : https://land-book.com/websites?tags=login
- **Constat** : bloqué par un challenge Cloudflare (« Un instant… ») qui ne se résout pas même après 20 s d'attente, identique au blocage rencontré sur tympanus.net. Je n'ai pas tenté de le contourner (même refus explicite rencontré en testant un user-agent/flags différents sur ce même domaine). Le site n'est pas non plus bien indexé par la recherche web (contenu rendu côté client), donc impossible de retrouver des pages précises à visiter directement en contournement légitime.

---

## Résumé pour la suite (pertinence pour l'entrée Kairo)

- **Le plus proche du besoin** : #4 (loupe qui suit le curseur, GLSL) pour la métaphore de mise au point/sélection, et #1 (Efecto ASCII) + #2 (dithering Bayer) pour une esthétique "tri/filtrage" texturée et mémorable, tout en restant légère en poids (shader seul, pas de modèle 3D lourd).
- **Codrops reste la source la plus riche**, mais son accès headless est désormais cassé par Cloudflare — à refaire plus tard avec un accès non automatisé (Ben lui-même, ou capture manuelle) si ces 3 démos non capturées (#3, #4, #5) doivent être vues en vrai.
- **Mobbin et Godly apportent peu** pour ce brief précis (patterns UX conventionnels / micro-interactions hors-sujet) ; **Land-book est resté inaccessible**.
