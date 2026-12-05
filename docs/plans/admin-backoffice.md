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
- Reste : relecture sécurité (mp-code-review) et ses correctifs → PR → CI → prelaunch → fusion → 241 en
  prod (`supabase db query --linked -f …` puis `migration repair`, jamais `db push`) → `./deploy.sh` →
  vérification en prod (base en 402 jusqu'au ~13/12 : REST et Auth refusés, vérifier ce qui peut l'être).
