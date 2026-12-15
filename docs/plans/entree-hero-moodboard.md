# Verdict de Ben sur les références (10/12/2026), consigné tel quel

- ✅ **Handhold, page de connexion : « génial lui, mon préféré »**
- ✅ Raycast (accueil), ✅ Linear (accueil), ✅ Loopsii (hero), ✅ Cynx 2026, ✅ Mobbin (écrans de connexion)
- ❌ Brandon Yasin, Loopsii (horloge), Aspen Search, Chasing the Moment, ASTRODITHER, shader de tramage, Efecto, Linear (connexion), Vercel (connexion), Stripe (connexion), Dia, Rauno, Family

Ce que ça dit, confirmé sur les captures : oui à une matière vivante, douce et grainée (le dégradé fluide de
Handhold, les faisceaux grainés de Raycast), à un formulaire simple et net à côté, au vrai produit montré
(Linear), à un titre fort (Loopsii). Non à toute trame 1-bit ou dithering, aux concepts d'horloge, d'heure ou
de ville, aux connexions nues, au ludique pastel. Plus de métaphore « kairos » forcée : la qualité de la
matière et de la mise en page prime sur le concept. Les directions E à H du round 2, tirées des références
rejetées, sont **rejetées** (« atroces ») et leur code est retiré.

## Round 4 (11/12) : retours de Ben sur le round 3, deux décisions

Retours : la carte en verre de la 3 lui plaît mais c'est un « copier-coller de Raycast » ; le fluide ne lui
parle pas. Connexion : verre à gauche, titre à droite, seul le fond change (`?bg=`). Abonnement : base
Handhold sombre, tout sur un écran, le panneau montre ce que l'abonnement apporte (`?panel=`).

| `?bg=` | Fond de la connexion | Poids gzip |
|---|---|---|
| 1 | La lame d'acier, lumière rasante | +5,7 Ko (2,1 + 3,6 différés) |
| 2 | La stèle du logo en verre épais, entre la carte et le titre | +6,5 Ko (2,1 + 4,4) |
| 3 | L'aurore : rayons fins depuis un horizon bas, lisière d'or | +5,6 Ko (2,1 + 3,5) |
| 4 | Les filets : fils d'un pixel qui convergent sous la carte | +5,9 Ko (2,1 + 3,8) |
| 5 | Le verre cannelé devant deux lumières | +5,5 Ko (2,1 + 3,4) |

| `?panel=` | Panneau de l'abonnement (vrai HTML, démo annoncée) | Poids gzip |
|---|---|---|
| 1 | Aujourd'hui | +5,6 Ko |
| 2 | L'Inbox notée, avec ses raisons | +5,5 Ko |
| 3 | Le Pipeline qui avance | +5,4 Ko |
| 4 | Kairo dans Claude (connecteur MCP) | +2,7 Ko |
| 5 | L'e-mail du jour « Nuit » | +2,9 Ko |

CSS commun : 5,6 Ko gzip. Auto-revue (design-critique contre Raycast, Handhold, Linear) dans
`docs/plans/entree-hero.md`.

## Round 3 : les quatre directions (`?hero=1|2|3|4`)

| | Direction | Référence | Poids gzip |
|---|---|---|---|
| 1 | Handhold sombre : formulaire nu à gauche, grand panneau de fluide grainé (WebGL2) à droite | Handhold (connexion) | +5,4 Ko |
| 2 | Handhold clair : la même page en clair, au plus près de la référence | Handhold (connexion) | +5,4 Ko |
| 3 | Raycast : titre au centre, carte en verre, sept rubans de lumière grainés en diagonale | Raycast (accueil) | +5,7 Ko |
| 4 | Handhold + l'app : la 1, avec le vrai écran « Aujourd'hui » incliné dans le panneau | Handhold + Linear (accueil) | +8,7 Ko |

---

# Entrée de Kairo, round 2 : moodboard

08/12/2026. Corpus constitué de zéro après le « j'aime 0 » de Ben sur le round 1. Toutes les captures ont été
prises en Playwright sans fenêtre (1440 × 900) et relues une par une ; elles sont dans `entree-hero-refs/`.
Les notes détaillées (technique, poids réseau mesuré) sont dans `entree-hero-refs/_aw.md`, `_gal.md` et `_tech.md`.

Ce qui n'a pas pu être vu : Codrops (tympanus.net) et Land-book bloquent tout navigateur automatisé derrière un
challenge Cloudflare. Trois démos Codrops (Gommage WebGPU, loupe GLSL qui suit le curseur, 160 000 cubes en
dithering) sont donc connues par leur article, sans capture : elles sont citées à part, pas comptées.
Godly redirige désormais vers recent.design (micro-interactions isolées, hors sujet). La catégorie Awwwards
Elements « Login / Sign up » renvoie une 404 ; Handhold vient de la recherche par mots-clés.

## Références (17)

### Le temps, rendu visible
1. **Brandon Yasin** — SOTD Awwwards 24/10/2026 — https://brandonyasin.com — `aw-brandon-yasin.jpg`
   Toute la page prend la couleur de l'heure réelle du visiteur (olive la nuit, doré au lever et au coucher) ;
   on tire la petite horloge pour voyager dans la journée et la palette suit en direct.
2. **Cynx 2026** — Elements + mention 23/05/2026 — https://cynx.io — `aw-cynx-2026.jpg`
   L'heure et la ville (« 7:19PM · AMSTERDAM ») posées en permanence à côté du nom : le site vit dans le
   « maintenant » du studio, sans rien dire de plus.
3. **Loopsii** — article Codrops 28/11/2026 — https://loopsii.com — `aw-loopsii-hero.jpg`, `aw-loopsii-clock.jpg`
   Une pendule dont le cadran se remplit de formes qui s'entassent ; les aiguilles, 11 fois trop rapides,
   labourent le tas comme des chasse-neige. Physique WebGPU avec repli WebGL2. Le temps a une matière.
4. **Aspen Search** — SOTD 15/09/2026 + Developer Award — https://www.aspensearch.com — `aw-aspen-search.jpg`
   Un cabinet de recrutement quant (Jane Street, OpenAI dans ses références) : un mot énorme, une horloge
   odomètre qui bascule New York ↔ Los Angeles, un fond de bruit en trame Bayer 8×8 et une fumée menthe
   qui suit le curseur. Tout le spectacle tient dans une texture et une horloge.
5. **Chasing the Moment** (HOLM) — 2 × SOTD GSAP, août 2026 — https://chasing-the-moment.byholm.co — `aw-chasing-the-moment.jpg`
   Un film au défilement sur le moment qu'on poursuit : une silhouette court dans une ville de nuit aux
   fenêtres procédurales, avec une légère aberration de pellicule. Le ticket final s'imprime à l'heure réelle.

### Les matières (trame, grain, encre)
6. **ASTRODITHER** — SOTD — https://astrodither.robertborghesi.is — `aw-astrodither.jpg`
   Une main en points 1-bit qui se désagrège en particules sous l'audio ; « hold for speed » accélère le temps.
   three.js WebGPU + TSL : le dithering devient un geste, pas un filtre.
7. **Dithering shader (Codrops, N. Fanton)** — https://dithering.niccolofanton.dev — `gal-codrops-bayer.jpg`
   Un buste 3D rendu en trame Bayer noir et blanc pur : lisible, sobre, immédiatement reconnaissable.
8. **Efecto (Codrops 04/01/2026)** — https://efecto.app/fx — `gal-codrops-efecto.jpg`
   Une vidéo reclassée en caractères ASCII selon la luminance, en temps réel : le tri rendu littéral.
9. **Raycast** — https://www.raycast.com — `tech-raycast-home.jpg`
   Des rais rouges en grain, en diagonale sur le noir : une seule matière, une seule couleur, et la marque est là.
10. **Handhold — page de connexion** (Awwwards Elements) — https://handhold.io/login — `aw-handhold-login.jpg`
    Formulaire nu à gauche, encre bleu et or qui se déplace lentement dans le panneau de droite (fragment shader).
    La preuve qu'une page de connexion peut avoir un décor vivant sans toucher au formulaire.

### Les entrées de produits
11. **Linear** — https://linear.app/login, https://linear.app — `tech-linear-login.jpg`, `tech-linear-home.jpg`
    La connexion est volontairement vide ; ce qui marque, c'est l'accueil, où le vrai produit est le hero.
12. **Vercel** — https://vercel.com/login — `tech-vercel-login.jpg`
    Le formulaire le plus dépouillé du corpus, une hiérarchie parfaite (e-mail, puis Google, GitHub, SSO,
    clé d'accès) : c'est le bon niveau de calme pour la carte.
13. **Stripe** — https://dashboard.stripe.com/login — `tech-stripe-dashboard-login.jpg`
    Une carte blanche posée sur une vague de couleur en diagonale : la carte ne bouge pas, le décor porte la marque.
14. **Dia** (The Browser Company) — https://www.diabrowser.com — `tech-dia-home.jpg`
    Une vraie fenêtre du produit sur un fond or texturé, avec la date et l'heure écrites en grand sur les côtés.
15. **Rauno Freiberg** — https://rauno.me — `tech-rauno-home.jpg`
    Un disque jaune qui suit le curseur et révèle le texte : une seule interaction, minuscule, inoubliable.
16. **Family** — https://family.co — `tech-family-home.jpg`
    Contre-exemple utile : beaucoup de personnalité grâce à l'illustration, mais 12 Mo et un ton enfantin
    qui ne vont pas à un outil de candidature.
17. **Mobbin, section connexion** — https://mobbin.com/explore/web/screens/login — `gal-mobbin-login.jpg`
    Le repère des conventions (Render, Coursera, ElevenLabs…) : aucun écran de connexion du catalogue n'a de décor
    vivant. C'est précisément l'espace libre.

### Vus par leur article seulement (Cloudflare)
- **WebGPU Gommage** (Codrops 28/01/2026) : un texte MSDF qui se dissout en poussière et en pétales.
- **Loupe GLSL qui suit le curseur** (T. Nakata) : une zone nette dans une image floue ou bruitée.
- **160 000 cubes** (Codrops 01/04/2026) : une photo reconstruite cube par cube pour montrer le dithering.

## Principes tirés du corpus

1. **Une variable vraie pilote la scène.** Brandon Yasin, Cynx, Aspen et HOLM branchent leur décor sur l'heure
   réelle du visiteur. Le décor dit quelque chose de vrai, maintenant, et c'est pour ça qu'on s'en souvient.
2. **Une seule matière, poussée jusqu'au bout.** Trame Bayer (Aspen, Fanton), grain (Raycast), encre (Handhold),
   caractères (Efecto) : jamais un dégradé décoratif, toujours une texture qui obéit à une règle.
3. **Le formulaire reste banal, exprès.** Vercel, Linear, Stripe, Handhold : la carte est un meuble calme,
   le spectacle se passe derrière ou à côté, jamais dessus.
4. **La matière réagit, elle ne boucle pas.** Les aiguilles qui labourent le tas, la fumée qui suit le curseur,
   le disque de Rauno : une réponse minuscule au temps ou à la main vaut mieux qu'une animation en boucle.
5. **Spectaculaire ne veut pas dire lourd.** Aspen fait tout avec des plans plein écran et une horloge ;
   les poids mesurés vont de 0,3 à 16 Mo, et les plus mémorables ne sont pas les plus lourds. Un seul
   fragment shader suffit à porter une entrée.

## Directions du round 2 et leur lien avec Kairo

| Direction | Descend de | Lien concret avec Kairo |
|---|---|---|
| E · L'heure | Brandon Yasin, Cynx | Kairos, c'est le moment : la page prend la lumière de ton heure, et l'horloge porte les deux heures où Kairo travaille vraiment pour toi (lecture des sources, résumé du jour, d'après les crons de prod). |
| F · La mise au point | Aspen Search, loupe GLSL, trame Bayer | Le marché des stages est un bruit ; Kairo fait la mise au point. Autour de la carte et de ton curseur, la trame devient fine et calme. |
| G · Les fenêtres | Chasing the Moment | Chaque matin à 07:00 (heure locale du vrai passage `kairo-scan`), Kairo lit les pages carrières : chaque fenêtre de la ville qui s'allume est une page lue, quelques-unes, d'une lumière froide, restent allumées pour toi. Aucun nombre n'est affiché ni sous-entendu. |
| H · Le tri | Gommage (Codrops), ASTRODITHER | Des intitulés génériques de toutes les langues (métier · ville, sans entreprise ni nombre) (stage, intern, Praktikum, Werkstudent, summer analyst…) se dissolvent en poussière ; il n'en reste qu'une phrase, la bonne. |

## Round 5 : ce que la comparaison a donné

Côte à côte avec Raycast et Handhold, ce qui rendait le round 4 cheap était clair : des objets imités en quelques lignes
de shader (acier, verre, aurore). Raycast et Handhold montrent une seule matière, finie. D'où trois sources déjà finies :
la scène de la landing, l'app elle-même (photographiée par un moteur de rendu), et un visuel que Ben génère.
