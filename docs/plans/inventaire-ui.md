# Chantier inventaire-ui — tous les écrans de Kairo, avec un verdict

Brief : `PROMPT-INVENTAIRE.md` (racine du worktree, non versionné). Branche `inventaire-ui`, poussée sans PR.
**Rien n'est corrigé** dans ce chantier : ni code, ni fusion, ni déploiement.

## Objectif
Un inventaire complet de ce qu'un utilisateur peut voir (app, entrée, connecteur MCP, e-mails, landing), chaque écran
noté OK / À reprendre / Horrible par rapport à l'étalon `/login` + `/abonnement` (PR #236), avec la raison et l'effort.

## Étapes
1. Environnement : `app/node_modules` (copie APFS), serveur `next dev` en mode fixtures (`DEV_SKIP_AUTH=true`, sans
   Supabase) sur le port 3041 ; `emails/node_modules`.
2. Liste des écrans depuis le code : routes `app/src/app`, étapes de `/bienvenue`, états de `/oauth/consent`
   (`?etat=sans-abonnement`, problèmes lus dans le code), `not-found` / `error` / `loading`, états vides, modales.
3. Captures Playwright headless 1440×900 et 390×844 (police Outfit vérifiée chargée, indicateur de dev masqué),
   pleine hauteur de `.scroll` → `docs/inventaire-ui/caps/`.
4. Parcours MCP : page publique `kairocareer.app/mcp` (prod, lecture), métadonnées OAuth du serveur MCP en prod
   (lecture seule, aucune autorisation donnée), ce que Claude / ChatGPT affichent (décrit depuis le code et les métadonnées,
   marqué « non capturé » quand il n'y a pas de capture).
5. E-mails : `npm run build` vers un dossier temporaire (jamais les gabarits versionnés) puis `shots.mjs`.
6. Landing (prod) : pages FR/EN en revue rapide, captures 1440 et 390.
7. Revue de chaque capture (design-critique, accessibility-review, ux-copy, impeccable audit) → verdict + pourquoi + effort.
8. Livrables : `docs/inventaire-ui/INVENTAIRE.md` (trié par gravité), `docs/inventaire-ui/index.html` (galerie sombre,
   filtres verdict / zone, zoom), captures dans `caps/`.
9. Commit + push de la branche, sans PR.

## Critère de fin
`docs/inventaire-ui/index.html` s'ouvre en local, montre toutes les captures avec filtres et zoom (vérifié en headless),
`INVENTAIRE.md` couvre toutes les routes listées en 2, branche poussée.

## État
- 15/12 : plan écrit, environnement en cours.
- 16/12 : **TERMINÉ.** 129 écrans inventoriés (Horrible 5 · À reprendre 25 · OK 99 ; 5 non capturés, décrits depuis le code).
  Livrables : `docs/inventaire-ui/INVENTAIRE.md` (tableau trié par gravité, parcours MCP, incohérences, jargon, a11y, méthode) et
  `docs/inventaire-ui/index.html` (galerie autonome, filtres verdict × zone, agrandissement bureau/mobile ; vérifiée en headless :
  129 cartes, Outfit chargée, filtres et dialogue OK, 0 erreur console). Captures : `docs/inventaire-ui/caps/` (JPEG, ~18 Mo).
  Rien corrigé, rien fusionné, rien déployé ; branche `inventaire-ui` poussée sans PR. Serveur de dev 3041 arrêté.
- Suite proposée : refondre `/oauth/consent` (+ ses états Problem et la réponse au clic) sur la grammaire de l'entrée (hero + panneau), puis l'accueil de mcp.kairocareer.app.
