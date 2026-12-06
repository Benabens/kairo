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
