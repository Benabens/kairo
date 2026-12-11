# Admin v2, lot 4 : l'onglet « Santé » et les actions rapides ⌘K

Brief : `~/.cowork-bridge/loop/etat/kairo/briefs/admin-lot-4.md`. Références : `docs/plans/admin-v2-recherche.md`
§ (d) 6 « Santé », 7 « Support », 8 « Actions rapides (⌘K) », tableau d'audit point 7 ; code des lots 1 à 3.

## Objectif

`/admin/sante` répond à « est-ce que tout tourne ? » : Tâches du jour (six crons : dernier passage, à l'heure ou en
retard, prochain passage), Travaux en attente (file de l'IA, échecs 14 j par cause, bloqués, « Rejouer » par ligne
et par cause), Marge de la base (part du quota du cycle, projection, mode sobre), Interrupteurs (les quatre,
basculables avec aperçu → confirmation → journal), Erreurs (lien Sentry), Support (suppressions en cours ou
échouées, comptes suspendus et leur raison). Une palette ⌘K dans tout `/admin` : chercher un compte, ouvrir sa
fiche, offrir un mois, voir comme, suspendre, rejouer les échecs, aller à un onglet ; toute écriture passe par un
aperçu puis une confirmation, et réutilise les actions serveur de `app/admin/actions.ts`.

## Données : ce qui existe, ce qui manque

- `admin_overview()` (245) n'a, côté santé, que la DERNIÈRE sentinelle (identifiants des étapes en échec), le dernier
  scan (sans distinguer scan du matin et passes de la journée), le quota et les échecs par cause. C'est un appel lourd
  (argent, parcours, inscriptions) pour un onglet qui n'en lit qu'une clé.
- `admin_jobs_health()` (241) : la liste des travaux en échec / bloqués, SANS `error_kind` (impossible de rejouer « par
  cause ») ; rien sur la file en attente (nombre, plus ancien).
- `kairo_switch_set()` (236) existe, réservé au propriétaire, mais n'écrit pas au journal d'administration
  (`admin_audit_log` n'accepte pas d'action « interrupteur »).
- Rien ne liste `account_deletion` ni `account_block` (raison) pour l'admin.
- Les crons : la sentinelle (étape `crons`) lit Railway chaque heure mais n'enregistre qu'une phrase ; seuls le scan et
  les passes de la journée (`scrape_run`, `source_metrics.scope = 'season'`), le résumé du matin (`quota_guard.at`, écrit
  en fin de passe) et la sentinelle elle-même (`sentinel_run`) laissent une date en base.

→ **Migration ADDITIVE `248_admin_health.sql`** (NON appliquée, l'orchestrateur l'applique avant la fusion) :
1. `admin_health()` (lecture, `admin_guard`) : un seul jsonb — dernière sentinelle avec l'étape `crons` (statut,
   phrase, mesures), dernier scan du matin, dernière passe de la journée, dernier résumé (`quota_guard.at`), file de
   l'IA (en attente, plus ancien, en cours, bloqués), échecs 14 j par cause avec leurs identifiants (pour « Rejouer
   cette cause »), quota et mode sobre, interrupteurs (état, raison, date), suppressions en cours / arrêtées, comptes
   suspendus (adresse, raison, date).
2. `admin_account_search(p_query, p_limit)` (lecture, `admin_guard`) : la recherche de la palette, une requête
   agrégée (adresse ou nom, 8 lignes, état d'accès et d'abonnement).
3. `admin_switch_set(p_name, p_enabled)` (écriture, `admin_guard`) : les quatre interrupteurs (pas les inscriptions),
   passe par `kairo_switch_set`, journalise `switch_set` ; la contrainte `admin_audit_log.action` est élargie (ajout).
4. Mesures par cron dans la sentinelle : l'étape `crons` ajoute `<service>_age_min` (minutes depuis le dernier
   passage) à ses mesures — déjà acceptées par `sentinel_record` (210) — pour dater sauvegarde et veille des modèles.

Appels : Santé = `admin_health` + `admin_jobs_health` (2, en parallèle) ; sans la 248, repli sur `admin_overview`
(3e appel, seulement dans ce cas) et les sections sans source disent « pas encore lisible en base ». Palette : rien
avant l'ouverture ; une recherche par frappe (délai 180 ms) ; « Rejouer les échecs » lit `admin_health` au moment où
on le choisit.

## Étapes

1. Tests d'abord (mp-tdd), règles pures : `lib/admin/health.ts` (horaire cron : créneau précédent / suivant ; tâche à
   l'heure / en retard / jamais vue / non vérifiée ; file ; échecs par cause ; marge de la base ; interrupteurs ;
   support) et `lib/admin/palette.ts` (filtrage et ordre, aperçu, action sans compte refusée, cas vides).
2. Migration 248 + test SQL (`scraper/tests/test_admin_health_db.py`, Postgres local, non-propriétaire refusé).
3. Chargeur `loadHealth` (`server.ts`, en fin de fichier), page, composants `components/admin/health-*.tsx`, styles
   `styles/admin-sante.css`.
4. Actions : `setSwitchAction`, `replayJobsAction` (boucle sur `admin_job_replay`, la seule implémentation du rejeu),
   `searchAccountsAction`, `failedJobsAction` dans `app/admin/actions.ts`.
5. Palette : `components/admin/admin-command-menu.tsx` (ouverture, chargement différé) + `admin-palette.tsx`, styles
   `styles/admin-palette.css`.
6. Sentinelle : mesures par cron (+ test).
7. Vérif : tsc, eslint, tests, build ; banc local (Postgres + PostgREST + faux Auth) ; Playwright headless 1440/390 ;
   design-critique, mp-code-review, prelaunch.
8. PR vers main, CI suivie, NON fusionnée.

## Critère de fin

Tests et build verts, captures 1440/390 dans `docs/plans/admin-lot-4/` jointes à la PR, parcours clavier de la palette
vérifié, non-propriétaire → 404, CI verte ou absente constatée, `docs/ADMIN.md` à jour, prelaunch 0 bloquant.

## État

En cours (11/12/2026).
