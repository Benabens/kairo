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

## État

En cours (11/12/2026).
