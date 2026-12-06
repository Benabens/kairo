# Chantier admin-backoffice — back-office du propriétaire

Brief Cowork du 05/12/2026 (tâche `cl-20261205-231733-bd71`). Worktree `worktrees/admin-backoffice`, branche
`admin-backoffice` partie d'`origin/main` (`880e5254`).

## Objectif
Une page `/admin` dans l'app (app.kairocareer.app), visible et accessible **uniquement** par le compte propriétaire :
contrôle côté serveur (404 pour tout autre compte) ET côté base (RPC `security definer` gardées par
`kairo_is_owner()`), jamais seulement côté client. Contenu : vue d'ensemble, liste des comptes, coût IA par compte
face au revenu, santé des jobs (rejouer), fiche d'un compte avec actions (voir comme lui en lecture seule, offrir N mois,
bloquer / débloquer, ouvrir dans Stripe, lien vers la suppression du chantier compte-legal). Toute action journalisée
(`admin_audit_log`).

## Contraintes
- Pas de service-role sur Vercel : toute lecture admin passe par une RPC gardée par `kairo_is_owner()`.
- Trafic Supabase minimal : une RPC par écran, agrégats quotidiens pour le coût, aucun sondage.
- Migrations additives, réversibles, avec RLS ; jamais d'action destructive ; aucun e-mail à un vrai compte en test.
- Ne pas toucher au périmètre d'observabilite / compte-legal / analytics-hygiene.

## Étapes (une PR par étape cohérente)
1. **Modèle de données + sécurité** (xhigh) — migration(s) : traçage du coût IA par compte et par jour, journal
   admin, blocage d'accès, séances « voir comme », RPC admin gardées ; tests SQL à deux comptes.
2. **Traçage du coût dans le worker** — chaque appel LLM facturé écrit tokens + coût dans l'agrégat du jour du compte.
3. **Page `/admin`** (high) — vue d'ensemble, comptes, coût / marge, santé (rejouer), fiche et actions Stripe.
4. **Voir comme l'utilisateur** — lecture seule garantie par la base, bandeau, aucune écriture possible.
5. Relecture sécurité (mp-code-review), prelaunch, CI, fusion, migrations, déploiement, docs.

## Critère de fin
CI verte, prelaunch passé, migrations appliquées en prod, app déployée, `/admin` vérifiée en vrai : 404 pour un compte
de test non propriétaire, page complète pour le propriétaire, « voir comme » sans écriture possible.

## État
- 05/12 : contexte lu ; modèle de données et sécurité (migration 241 + retour arrière testé 241 → retour →
  241, tests base à deux comptes `scraper/tests/test_admin_backoffice_db.py`, worker `routing.py`), ADR 0006.
  Écart assumé : pas de nouvelle table de coût, `llm_usage` porte déjà tokens + coût + `user_id` par appel.
- 06/12 : page `/admin` (vue d'ensemble, comptes, à surveiller + rejouer, fiche, journal), vue lecture seule
  (cookie httpOnly + en-tête + base en lecture seule + middleware + client du navigateur), état « suspendu »
  de la page d'abonnement. Banc local headless 26/26 (404 abonné, rejouer, suspendre / rendre, vue avec
  écriture directe refusée 25006, mobile 390 px sans débordement). Doc : `docs/ADMIN.md`.
- 06/12 (suite) : rebasée sur main (compte-legal fusionné avec sa 240) → migration renumérotée **241**.
  Suppression branchée sur `deleteAccountAsOwner` (journal avant / arrêt). Relecture mp-code-review (deux
  axes + sécurité) et correctifs : mois offerts sans coupon (remises gardées), abonnement offert borné
  (`cancel_at`), idempotence et façon lue chez Stripe (essayé en mode test) ; vue ouverte seulement après un
  `view_as_start` < 30 min non refermé ; garde refusant un jeton MCP ; journal fermé à service_role, valeurs
  contrôlées ; déconnexion qui referme la vue ; comptes suspendus hors reclassement ; 234 filtrée
  `to_regclass`. Tests : app 54/54, base 100/100 (avec sauvegarde / restauration), suite scraper sans
  régression (échecs registre / couverture déjà présents sur main).
- 06/12 : **EN PROD.** PR #231 fusionnée (7265f6f4) ; audit prelaunch « prête sous conditions », 0 bloquant
  (rapport local `docs/PRELAUNCH-AUDIT-2026-12-06-admin.md`, ignoré par git) ; 241 essayée en prod dans une
  transaction annulée, puis appliquée seule + `migration repair` ; vérifiée en base (compte tiers refusé,
  journal fermé, `pgrst.db_pre_request` en place) ; `./deploy.sh --skip-env` (aucune variable nouvelle :
  plafond 50 $ par défaut, comme le worker), vérification du script verte ; worker LLM et scan Railway
  redéployés depuis main. Banc local 31/31 (dont suppression d'un compte de test).
- Reste, hors de ce chantier : la base de prod est en 402 (quota d'egress) : l'app entière, `/admin`
  compris, attend le déblocage pour un essai réel avec la session du propriétaire. La suppression depuis la
  fiche attend la 240 de compte-legal en prod (sans elle : arrêt propre « avant de commencer »).
