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
