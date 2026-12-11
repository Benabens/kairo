# Admin v2, lot 2 : l'onglet « Comptes » (le registre)

Brief : `~/.cowork-bridge/loop/etat/kairo/briefs/admin-lot-2.md`. Direction : la recommandation de la
recherche (`docs/plans/admin-v2-recherche.md` § d-2 et § e, direction C « Le registre ») et la maquette du
labo (PR #259, `mockups/labo-admin-v2/lab/admin.html`, captures `01-arrivee-c`, `02-fiche-timeline`).

## Objectif

`/admin/comptes` devient un registre maître-détail : liste dense (six colonnes : adresse, abonnement, dernière
activité, IA du mois en €, revenu du mois en €, signal), ligne de totaux, vues enregistrées en puces
(`?vue=`), tri par en-tête (`?tri=` / `?sens=`), fiche en panneau latéral (`?compte=<id>`, 440 px, plein
écran sur mobile) avec faits, barre d'actions existantes, chronologie unique et coût par travail. Clavier
j/k/Entrée/Échap. `/admin/comptes/<id>` mène à la même fiche.

## Décisions

- **Revenu du mois sans Stripe** : la liste lisait Stripe en direct à chaque affichage (v1). Le miroir en
  base (245) a déjà la part mensuelle par compte (`kairo_private.admin_money`) mais aucune RPC ne la rend
  par compte. Migration **246 additive** : `admin_accounts_money()` (part mensuelle, offert, paiement
  refusé, rythme, fin de la gratuité, par compte compté) et `admin_account_timeline(p_user)` (ligne
  d'abonnement enrichie + mouvements du MRR du compte), toutes deux gardées (`admin_guard`). Sans la 246
  (base pas encore migrée) : revenu « — », chronologie sans les mouvements d'abonnement, jamais d'erreur.
- **Appels** : liste = `admin_accounts` + `admin_accounts_money` + `admin_audit_recent` (journal replié) en
  un `Promise.all` ; fiche = `admin_account` + `admin_account_timeline` (2 appels), chargée par une action
  serveur de lecture quand on l'ouvre depuis la liste (la liste n'est pas relue), ou avec la page quand
  l'adresse porte `?compte=`. Plus aucun appel Stripe sur l'onglet Comptes (la façon d'offrir est relue
  chez Stripe au moment de l'envoi, comme avant).
- **Actions** : seulement celles qui existent (`app/admin/actions.ts`) : voir comme, offrir des mois,
  suspendre / rendre l'accès, ouvrir dans Stripe, supprimer (à la demande écrite). Barre compacte, un
  formulaire déplié à la fois.
- **Règles pures** dans `lib/admin/accounts.ts`, testées dans `lib/__tests__/admin-accounts.test.mts` :
  ligne du registre (état, libellé d'abonnement, signaux), vues, tri, totaux, lecture de l'adresse,
  chronologie fusionnée et triée.
- « En perte » = marge du mois négative (revenu du mois − coût IA converti), définition de `CONTEXT.md` :
  un offert qui consomme de l'IA y entre. « Inactifs 14 j » = abonnement en cours, aucune activité depuis
  14 jours (recherche § d-2).

## Étapes

1. Plan (ce fichier). 2. Règles pures, test d'abord, tranche par tranche. 3. Migration 246 + test SQL à deux
comptes + garde (Postgres local), non appliquée. 4. Chargement (`server.ts`, ajouts en fin de fichier),
action de lecture de la fiche. 5. Écran : registre, panneau, actions, `admin-comptes.css`. 6. Vérif : tsc,
eslint, tests, build ; banc local headless 1440/390 (liste, fiche, clavier, 404 non-propriétaire), captures
dans `docs/plans/admin-lot-2/`. 7. design-critique, mp-code-review, prelaunch. 8. PR, CI, non fusionnée.

## Critère de fin

Tests et build verts, captures jointes, CI verte (ou absente constatée), PR ouverte non fusionnée,
`docs/ADMIN.md` à jour.

## État (11/12/2026) : PR #262, non fusionnée — aucune CI déclenchée (seuls MCP et Sentinelle sont actifs, hors de ces dossiers), tout rejoué en local

- **Tests** : 54 tests TS du registre (1 349 dans l'app), 10 tests SQL de la 246 (Postgres local, abonné,
  anonyme et jeton MCP refusés, chronologie isolée par compte) ; tsc, eslint (0 erreur), `npm run build` verts.
- **Banc local headless** (Postgres + PostgREST + faux Auth, 11 comptes inventés couvrant chaque état) :
  40/40 à 1440 et 390 (6 colonnes, lignes de 36 px, vues et tri dans l'adresse, j/k/Entrée/Échap, focus
  rendu à la ligne, fiche partagée par l'adresse, `/admin/comptes/<id>` redirigé, suspendre puis rendre
  l'accès, mouvement réduit, 0 débordement, 0 erreur console, non-propriétaire → 404 sur les 3 chemins) ;
  8/8 à 1024 et 1280 (panneau de 440 px, liste visible à côté) ; 5/5 sans la 246 (revenu « — » + note,
  chronologie sans les mouvements). Captures `admin-lot-2/01` à `07`.
- **design-critique** (sur les captures) : « Paiement refusé » dit deux fois (Abonnement + Signal) masquait
  le « +1 » → le signal de paiement n'est plus répété dans la colonne Signal (il reste dans la fiche) ; marge
  négative en rouge contre « En perte » en orange → orange partout ; cibles tactiles → 44 px ; cadre de focus
  lourd sur le titre de la fiche → retiré (le focus y est posé par programme) ; « Supprimer… » isolé à droite
  → dans la rangée ; à 1024 px fiche ouverte, adresses coupées à 11 caractères → colonnes rééquilibrées.
- **mp-code-review** : Spec — `docs/ADMIN.md` pas à jour (fait), ordre de la fiche (faits, actions,
  chronologie, coût : corrigé), signal de paiement non répété (choix assumé, ci-dessus). Standards —
  raccourcis à 10,5 px sous le plancher de 11 px (corrigé), cibles tactiles 40 → 44 px (corrigé), état par
  défaut du registre écrit deux fois (→ `accountHref`, testé). Laissés : `num()` existe aussi dans
  `server.ts` (le fichier pur ne peut pas importer le serveur, et `server.ts` ne se modifie qu'en fin de
  fichier) ; la barre d'actions reçoit des valeurs à plat (lisible, une seule appelante).
- **prelaunch** : 0 🔴, rapport `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-12-11-admin-lot-2.md` (non
  versionné).
- **Reste** : Cowork applique la **246** AVANT de déployer l'app ; puis déploiement (`./deploy.sh`) et coup
  d'œil à `/admin/comptes` en prod (revenus affichés, vue « En perte » juste).
