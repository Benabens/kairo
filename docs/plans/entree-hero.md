# Chantier entree-hero — l'entrée de Kairo façon hero (labo)

Brief : `PROMPT-ENTREE-HERO.md` (racine du worktree, non versionné).

## Objectif
Un labo (procédure labo-ux) qui montre, sur la vraie page servie en local, 4 directions franches pour
le cadre d'entrée (`EntryFrame`) de `/login` et `/abonnement`. Rien en prod, rien fusionné.

## Étapes
1. Rebase sur origin/main — fait (à jour au 06/12).
2. Lire la landing (lame + bille, filaments, mot final) pour prolonger sa scène.
3. Coder les directions dans `components/onboarding/entry-hero/` (client, `?hero=a|b|c|d` lu par
   `useSearchParams`, scènes chargées en différé, carte SSR intacte). Sans paramètre : rendu actuel inchangé.
4. Labo `app/public/_labo/entree-hero.html` (ignoré par git), iframes = la vraie page sur le même port.
5. Vérif Playwright 1440 / 390 : 0 erreur console, chaque option change le rendu, ⤢ ouvre la bonne option,
   temps d'affichage de la carte (avant / après chaque direction), reduced-motion.
6. Auto-revue `design-critique` sur captures, corrections.
7. tsc / eslint / tests, push de la branche, PR brouillon.

## Critère de fin
Labo servi en local, vérifié en Playwright, PR brouillon ouverte, CI MCP verte (seule CI active).

## État
- 06/12 : étapes 1 à 7 faites. Labo vérifié (Playwright 1440/390 : 0 erreur, 5 options × 2 pages, ⤢ ouvre
  la vraie page, reduced-motion = images fixes). Carte de connexion : même temps qu'avant pour les 4
  directions (écarts dans le bruit local, < 160 ms visible, CPU ×4). Poids gzip : A 3,8 Ko (dont 1,9 différés),
  B 2,9, C 2,0, D 2,5 ; CSS commun 2,3 Ko (dans le CSS global tant qu'on garde les 4).
- **Attend le choix de Ben** (export du labo). Ensuite : garder la direction choisie, retirer les autres et
  leur CSS, rendre le choix par défaut (plus de `?hero=`), puis PR prête.

## Round 2 (08/12) — Ben : « j'aime 0 » sur A-D, on repart de zéro (`PROMPT-ENTREE-HERO-2.md`)
1. Recherche : corpus de 12-20 références capturées soi-même (Awwwards SOTD / Dev Awards 2026, Elements
   login, heros shader ; Codrops, Godly, Land-book, Mobbin auth ; entrées Linear, Vercel, Raycast, Arc/Dia,
   Cursor, Perplexity, Stripe, Framer, Rauno, Family) → `docs/plans/entree-hero-moodboard.md` + captures
   `docs/plans/entree-hero-refs/`, 3-5 principes. Exécutants : 3 sous-agents Sonnet (Awwwards / galeries /
   produits tech), revue et tri par moi.
2. Lien concret référence → ce que fait Kairo, une phrase par piste.
3. 4 directions neuves (rien du round 1), `?hero=` sur /login et /abonnement, carte instantanée, shader en
   différé, reduced-motion, 390 soigné, poids. Puis retrait du code du round 1.
4. Labo mis à jour, Playwright 1440/390, design-critique, PR #236 mise à jour (brouillon).
- État (08/12) : étapes 1 à 4 faites. Moodboard `docs/plans/entree-hero-moodboard.md` (17 réfs capturées, 5 principes).
  Directions E L'heure, F La mise au point, G Les fenêtres, H Le tri ; code du round 1 retiré. Vérifié en local :
  Playwright 1440/390 sur /login et /abonnement, 0 erreur console ; mouvement réduit = fond figé (H : rien ne
  bouge) ; poids gzip E 6,9 Ko, F 5,4, G 5,9, H 4,4 (dont 4,0 / 3,3 / 3,7 / 2,3 chargés après l'affichage).
  **Attend le choix de Ben** (labo).
- Auto-revue (design-critique) : G est la plus forte en image fixe (lisible, aucun chiffre, le lien « pages
  lues » se comprend sans légende). E est la plus riche (vraie heure, vrais passages, lumière qui tourne) mais
  le soir la tache de lune est discrète et, sur /abonnement, la carte haute en cache une partie. F frappe sur
  ordinateur, chargée au-dessus de la carte en 390. H ne vit que 20 s puis le fond redevient uni : la plus
  faible au repos, à garder seulement si Ben veut un mouvement narratif et pas un décor.

## Round 3 (10-11/12) — E-H « atroces » ; verdict de Ben sur les références (`PROMPT-ENTREE-HERO-3.md`)
Verdict consigné en tête du moodboard. Famille imposée : Handhold (préférée) et Raycast.
1. Retirer E-H (code et CSS) ; `?hero=1|2|3|4`.
2. Fluide Handhold (`scene-fluide.ts`) : domain warping à deux replis sur un bruit lisse à deux octaves,
   grain fixe au pixel qui sable les frontières (pas de trame), tourbillon doux à la souris ; deux palettes
   (sombre nuit / pervenche / or, claire crème / abricot / pervenche). Mise en page `hero-panneau.tsx`.
3. Faisceaux Raycast (`scene-faisceaux.ts`) : sept rubans pleins aux flancs nets, bouts qui se défont en
   grain, fils fins autour, respiration lente ; `hero-faisceaux.tsx`.
4. Aperçu de l'app (`app-apercu.tsx`) : vrai HTML (atomes `Tile` / `ScoreBadge`), fixtures de `mock-data.ts`,
   annoncé « données de démonstration ».
5. Comparer chaque direction côte à côte à sa référence (montage harnais hors ligne + Playwright), refaire
   tant que grain, couleur ou mouvement ne sont pas au niveau.
6. Labo (Actuel + 1-4), Playwright 1440/390, tsc / eslint / tests, design-critique en dernier, PR #236 brouillon.

Critère de fin : labo vérifié en local, 0 erreur console 1440/390 sur /login et /abonnement, PR #236 à jour
en brouillon. Rien fusionné, rien déployé.

- État (11/12) : tout fait. 0 erreur console (5 options × 2 pages × 2 tailles, labo compris) ; mouvement réduit
  = image fixe (aucune animation, deux captures identiques) ; le fond bouge et suit la souris sinon. Carte
  visible en 53-81 ms (actuel 55-79), interactive en 181-234 ms (CPU ×4). Poids gzip : 1 et 2 +5,4 Ko
  (2,0 avec la page + 3,4 de shader après l'affichage), 3 +5,7 (2,0 + 3,7), 4 +8,7 (5,3 + 3,4).
  tsc, eslint, 1245 tests OK. **Attend le choix de Ben** (labo).
- Auto-revue (design-critique, contre les captures Handhold et Raycast) : 2 est la plus proche de sa
  référence (même marbrure crème / bleu / abricot, grain fin, formulaire nu) ; la page reste plus dense que
  Handhold parce que la carte porte les mentions légales et la note Google. 1 garde la matière en nuit, plus
  dramatique, avec la pointe d'or. 3 tient la référence Raycast en image fixe (rubans pleins, bouts grainés)
  mais en bleu sur bleu nuit elle a moins de contraste que le rouge sur noir d'origine. 4 montre le produit
  (le seul argument concret des quatre) ; c'est la plus lourde. Corrigé pendant la revue : panneau collant à
  hauteur d'écran (sur /abonnement la carte longue le faisait glisser sous la ligne de flottaison), grain
  du sombre adouci, titre de la 4 en 390 qui chevauchait la fenêtre.

## Round 4 (11/12) — retours de Ben sur le round 3 (`PROMPT-ENTREE-HERO-4.md`)
Deux décisions séparées.
- **Connexion** (`/login?bg=1..5`) : il aime la carte en verre de la 3 mais « copier-coller de Raycast ».
  Mise en page fixe : carte en verre à GAUCHE, « Le bon stage, au bon moment. » à DROITE en grand ; seul le
  fond change : 1 la lame d'acier en lumière rasante, 2 la stèle en prisme qui réfracte, 3 une aurore grainée
  derrière le titre, 4 des filets de lumière qui convergent vers la carte, 5 libre (verre cannelé).
- **Abonnement** (`/abonnement?panel=1..5`) : base « Handhold sombre », tout sur un écran sans défiler en
  1440×900 et 1280×800 (mentions repliées, « Ton compte » discret, « Supprimer le compte » en lien, aucune
  info légale retirée). Le fluide ne lui parle pas : 5 contenus en vrai HTML, démo annoncée : 1 Aujourd'hui,
  2 Inbox notée avec ses raisons, 3 Pipeline qui avance, 4 Kairo dans Claude (le connecteur MCP),
  5 l'e-mail du jour « Nuit ».
Étapes : retirer les directions 1-4 du round 3 (fluide, faisceaux) sauf l'aperçu « Aujourd'hui » ; écrire
les 5 scènes et les 5 panneaux ; compacter la carte de paiement sous `?panel=` seulement (l'actuel ne bouge
pas) ; labo à deux décisions ; Playwright 1440×900, 1280×800, 390 (0 erreur, aucun défilement sur
/abonnement aux deux tailles d'ordinateur, titre et bouton visibles en 390) ; design-critique contre
Raycast, Handhold, Linear ; PR #236 en brouillon. Critère de fin : tout ça vérifié, rien fusionné.

- État (11/12) : code écrit (`hero-verre.tsx` + `scene-{lame,prisme,aurore,filets,cannele}.ts` ;
  `hero-abo.tsx` + `panel-{aujourdhui,inbox,pipeline,claude,email}.tsx`, données communes `panel-data.ts`),
  fluide et faisceaux du round 3 retirés, `grain()` entier dans `gl.ts` (plus de moiré à grande coordonnée).
  /abonnement compacte seulement sous `?panel=` (mentions dans un `<details>`, compte sur une ligne,
  « Supprimer le compte… » en lien qui ouvre la même confirmation). Corrigé à la revue des captures : stèle
  posée entre la carte et le titre (elle masquait le titre), fentes visibles seulement à travers le verre,
  aurore en rayons nets avec grain fixe sur la lisière seulement, filets qui passent sous le verre, fenêtre
  du panneau calée au bord droit. Labo à deux décisions (`lab-entree-hero-v4`, vues 1440 / 1280 / mobile).
- Vérifié (11/12) : tsc, eslint, 1245 tests OK. Playwright sans fenêtre en 1440×900, 1280×800 et 390 : 0 erreur
  console (6 options × 2 pages × 3 tailles, labo compris), aucun débordement ; /abonnement sous `?panel=` :
  0 px de défilement aux deux tailles d'ordinateur (l'actuel défile de 191 / 239 px) ; en 390, titre et bouton
  dans le premier écran. Mouvement réduit : rien ne bouge (deux captures identiques), le pipeline montre la carte
  déjà en Entretien. Carte (CPU ×4, machine chargée, médianes bruitées) : connexion visible 90-155 ms (actuel 106),
  abonnement 74-87 ms (68) et interactive 269-311 ms (262). Poids : voir le moodboard. **Attend le choix de Ben.**
- Auto-revue (design-critique contre Raycast, Handhold, Linear) : la mise en page de Raycast sans ses rubans ;
  le fond 2 est le seul qui soit « à Kairo » (son logo en matière), les 1, 3, 5 sont les plus sûrs, le 4 se voit
  à peine en 390 (pas de place à droite de la carte : limite du concept, dite à Ben). Abonnement : le panneau
  joue le rôle de l'aperçu produit de Linear ; le 4 (Kairo dans Claude) est l'argument que personne d'autre n'a.


## Décision finale (15/12) : connexion = option 2, en prod
Export du labo : « Connexion : 2 · La même page que l'abonnement ». `/login` (et `/login/relecture`) prennent la mise en
page de `/abonnement` : formulaire à gauche, panneau « Aujourd'hui » à droite, un seul composant (`EntryFrame` → `HeroAbo`).
Supprimés : `?bg=`, la scène de la landing copiée (`entry-hero/landing/`, `hero-landing.tsx`, `backdrop.tsx`),
`hero-produit.tsx`, `hero-visuel.tsx`, `app/public/entree/`, `scripts/entree-visuel/`, l'ancienne colonne « ce qui va se passer »
(`EntryAside`, CSS `.onb-entry-aside` / `.onb-entry-steps`) et tout le CSS du verre. Le labo `app/public/_labo/` est supprimé.
`/auth/confirm` garde sa carte seule (une étape de passage, sans cadre d'entrée) ; les erreurs et liens expirés
reviennent sur `/login?error=…`, donc sur la nouvelle page. Prompts de l'option 4 : `entree-hero-prompts-visuels.md` (non retenu).

## Round 5 (14/12) : l'abonnement est choisi, connexion refaite avec des sources de qualité (`PROMPT-ENTREE-HERO-5.md`)
Choix de Ben : abonnement = panneau 1 « Aujourd'hui » sur la base Handhold sombre (décidé). Connexion = aucun des
5 fonds (« des trucs quali, tout était cheap là »). Plus aucun shader imité à la main.
1. `/abonnement` : la mise en page Handhold sombre + Aujourd'hui devient la page, sans paramètre ; panneaux 2 à 5
   et ancienne carte longue supprimés.
2. Connexion, `?bg=1..4` (Actuel sans paramètre) :
   1 la scène du hero de la landing (`production/hero.js` de `origin/landing-polish`, reprise telle quelle : lame, bille,
   studio, soie ; seul l'hôte est neuf, sans la rivière ni la lueur) ;
   2 la même page que l'abonnement ;
   3 la vraie UI (capture de l'app en démo) sur une dalle rendue dans Blender / Cycles (lumière, profondeur de champ,
   arête, ombres vraies), livrée en image : aucun JS ;
   4 l'emplacement pour un visuel de Ben (image ou vidéo) + `entree-hero-prompts-visuels.md`.
3. Captures avec le vrai GPU (Chrome for Testing, `--headless=new --use-angle=metal` : M3 Pro, sans fenêtre),
   côte à côte avec Raycast et Handhold ; toute option jugée cheap est refaite ou retirée.
4. Labo « Connexion » seul, poids, 0 erreur console, 1440 / 1280 / 390, mouvement réduit, tsc / eslint / tests,
   design-critique, PR #236 à jour en brouillon. Rien fusionné, rien déployé.

**État (15/12) : fait, attend le choix de Ben pour la connexion.**

| `?bg=` | Option | Poids en plus | Verdict |
|---|---|---|---|
| 1 | Le hero de la landing | 140 Ko de JS gzip (three + scène), après la carte | Pas cheap. Le vert de la landing côtoie le bouton pervenche de l'app. |
| 2 | La même page que l'abonnement | environ 1 Ko | Pas cheap, sobre. Moins marquant que 1 et 3. |
| 3 | Le produit en majesté | image de 42 Ko (1440), 75 Ko (2560), 26 Ko (téléphone) | Pas cheap. À refaire quand l'écran Aujourd'hui change (`scripts/entree-visuel/rendre.sh`, 2 min). |
| 4 | Le visuel de Ben | 0 Ko (vide) | Pas jugeable sans visuel. Prompts : `entree-hero-prompts-visuels.md`. |

Non mesuré au calme : la fluidité de l'option 1 (Mac à 36 de charge : 21 images/s, contre 24-26 pour la landing en ligne
et 27 pour la page actuelle, sans scène, au même moment). À refaire avant une mise en ligne.
Quand Ben a choisi : supprimer les autres options, `?bg=` et `BGS`, et `EntryAside` si l'actuel part.

## Servir le labo (local seulement)
1. `cd app && env -u NODE_ENV DEV_SKIP_AUTH=true npm run build` puis
   `DEV_SKIP_AUTH=true NODE_ENV=production npx next start -p 3031 -H 127.0.0.1`.
2. `node ~/Documents/Claude/Projects/_labo/frame-proxy.mjs 3032 3031` : la prod interdit l'iframe
   (`frame-ancestors 'none'`, `X-Frame-Options: DENY`, à garder) ; le proxy retire ces en-têtes en local.
3. Labo : http://127.0.0.1:3032/_labo/entree-hero.html

## Pièges
- `app/public/_labo/` est exclu de git (`.git/info/exclude`) mais `vercel deploy` envoie les fichiers non
  suivis : **supprimer `app/public/_labo/` avant tout déploiement depuis ce worktree**.
- `next start` ne sert que les fichiers de `public/` présents au démarrage : relancer après ajout.
- La promesse « relit chaque nuit » : le scan tourne à 06:00 UTC (07:00 à Lausanne), pas la nuit. B dit
  « lit les pages carrières à ta place » ; à trancher pour toutes les pages.
