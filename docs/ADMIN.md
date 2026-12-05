# Administration du propriétaire (`/admin`)

Chantier `admin-backoffice` (05-06/12/2026). Une page de l'app réservée au compte du propriétaire : qui est
inscrit, qui paie, ce que coûte l'IA de chacun face à ce qu'il rapporte, les travaux d'IA en panne, et
quelques gestes sur un compte. Glossaire : `CONTEXT.md` § Exploitation. Décision de la vue lecture seule :
`docs/adr/0006-vue-lecture-seule-par-la-base.md`. Modèle de données : en-tête de
`supabase/migrations/240_admin_backoffice.sql`.

## Qui y entre

Le propriétaire seul (`kairo_is_owner()`, identifiant constant de la 030 ; jamais une adresse). Trois
verrous, chacun suffisant :

1. **Serveur de l'app** : `app/src/app/admin/layout.tsx` appelle `adminSupabase()` (`lib/admin/server.ts`),
   qui répond 404 à tout autre compte, connecté ou non. Chaque action serveur revérifie
   (`ownerClient()`), l'identifiant du compte visé est validé (UUID).
2. **Base** : chaque RPC `admin_*` commence par `kairo_private.admin_guard()` (refus 42501 hors
   propriétaire). Même appelée à la main avec un jeton d'abonné, elle ne rend rien.
3. **Tables** : `admin_audit_log`, `account_block`, `mcp_usage_daily` ont la RLS active sans politique et
   aucun droit pour `anon` / `authenticated` : la Data API ne les ouvre à personne.

Vercel n'a jamais la service-role : les RPC gardées sont la seule porte.

## Ce que montre la page

**Vue d'ensemble** (en tête) : comptes (dont inscrits du mois, accueils finis), payants (abonnements Stripe
`active` / `past_due` d'un compte Kairo, hors mois offerts), MRR (part mensuelle de chaque abonnement payant,
79 €/an comptent 6,58 €, remises déduites), churn du mois (abonnements payants terminés depuis le 1er,
rapportés aux abonnements en cours au début du mois ; les mois offerts n'y entrent pas), coût
IA du mois face au plafond du worker (`KAIRO_SPEND_CAP_USD`, 50 $ par défaut, lu aussi côté app).

**Comptes** : adresse, inscription, source d'acquisition (`signup_attribution` : utm ou lien de parrainage),
abonnement (Actif · Offert · Résiliation prévue · Paiement échoué · Annulé · Aucun), dernière activité
(dernière session active, à défaut la dernière connexion), accueil fini ou non, offres notées, candidatures, appels
de Claude sur 30 jours (MCP), coût IA du mois, revenu, marge. Recherche par adresse, tri.

**À surveiller** : travaux d'IA en échec depuis 14 jours ou bloqués (en cours depuis plus de 20 min, 7 h pour le CLI
Claude du Mac, ou en file plus d'une heure après leur heure prévue), avec « Rejouer » : le travail repart en file, essais remis à zéro,
erreur effacée (`admin_job_replay`). Le worker le prend à son prochain passage.

**Fiche d'un compte** (`/admin/comptes/<id>`) : coût et revenu (mois en cours, depuis l'inscription), coût
par mois et par travail, travaux récents, journal, actions.

### Coût et revenu

- **Coût IA** : `llm_usage` (une ligne par appel facturé, déjà écrite par le worker avec tokens, modèle,
  `cost_usd` et `user_id`), agrégée par compte dans les RPC. Pas de nouvelle table : la volumétrie
  (quelques centaines de lignes par jour) ne le justifie pas. Le compte du propriétaire passe par son
  abonnement Claude : son coût affiché est celui des rares appels payants.
- **Revenu du mois** : part mensuelle de l'abonnement Stripe, remise déduite. **Depuis l'inscription** :
  factures Kairo payées (EUR) depuis le 01/10/2026. Conversion pour la marge : 1 € = 1,1206 $
  (`USD_PER_EUR`, `lib/admin/admin-core.ts`).
- Stripe est lu à l'affichage (abonnements + factures, une fois par page) ; sans clé Stripe, revenus, MRR et
  churn affichent « — » avec une phrase qui le dit.

## Les actions (toutes au journal)

| Action | Effet | Journal |
|---|---|---|
| Rejouer un travail | `llm_job` remis en file | `job_replay` |
| Suspendre l'accès | ligne `account_block` : le compte arrive sur « Ton accès est suspendu » (export et suppression restent possibles), plus aucune IA, aucun e-mail du jour, aucune notation (`kairo_blocked_accounts()` lu par `scoring/routing.py`, cache 30 s). Stripe n'est pas touché | `account_block` |
| Rendre l'accès | ligne supprimée | `account_unblock` |
| Offrir N mois | voir ci-dessous | `gift_months` (mois, façon, date de fin) |
| Voir comme ce compte | vue lecture seule, 30 min | `view_as_start` / `view_as_stop` |
| Ouvrir dans Stripe | lien vers le client (tableau de bord test ou live selon la clé) | — |

Le propriétaire ne peut ni se suspendre (contrainte en base) ni s'offrir de mois, ni se voir lui-même.
**Supprimer un compte** : pas depuis l'administration. La personne le fait dans Réglages › Supprimer mon
compte (chantier compte-legal) ; la fiche le dit.

### Offrir N mois (1, 2, 3, 6 ou 12)

Le brief disait « coupon Stripe ». Un coupon ne marche que sur un abonnement mensuel déjà payant ; la
façon est donc choisie selon l'abonnement, et la fiche l'annonce avant l'envoi :

- **mensuel payant** : coupon `kairo-gift-<N>m` (100 %, N mois, réutilisé s'il existe) posé sur
  l'abonnement. Les N prochaines factures passent à 0 €, puis le prix normal reprend.
- **annuel, ou déjà offert / en essai** : l'échéance est repoussée de N mois (`trial_end`, sans prorata).
  Rien n'est prélevé d'ici là.
- **aucun abonnement en cours** : un abonnement offert sans carte (`trial_end` à N mois,
  `missing_payment_method: cancel`) : il s'arrête seul à son terme, aucun prélèvement possible. Marqué
  `metadata.gift = "admin"` : compté « Offert », jamais dans le MRR ni le churn.

## Vue lecture seule (« voir comme »)

« Ouvrir la vue » pose un cookie httpOnly (`__Host-kairo-view-as` en https, 30 min) et ouvre l'app. Le
serveur de l'app, pour le propriétaire seulement, ajoute l'en-tête `x-kairo-view-as: <id>` à ses requêtes ;
`kairo_pre_request()` remplace alors les claims par ceux du compte visé (RLS et paywall compris) ET met la
transaction en lecture seule : Postgres refuse toute écriture, fonctions `security definer` comprises
(code 25006). Un bandeau en bas de l'écran le dit et ferme la vue.

Garanties en plus : le middleware refuse toute requête non GET pendant la vue (actions serveur comprises,
sauf `/admin` et la sortie de la vue) ; le client du navigateur n'envoie que des lectures (avec l'en-tête)
et refuse le reste avant le réseau ; un jeton MCP (`client_id`) ou un autre compte qui pose l'en-tête est
refusé (42501).

Limites connues, assumées :

- une **lecture faite par action serveur** (rare : quelques panneaux qui chargent à la demande) échoue
  pendant la vue, avec le message de lecture seule ;
- **Storage** (fichiers privés : CV, captures) n'est pas couvert par la base : la vue ne les ouvre pas ;
- les écrans hors base (état du Gmail connecté, Stripe du compte) montrent ceux du propriétaire ou rien.

## Vérifier

- Tests : `cd app && npx tsx --test src/lib/__tests__/{admin-core,view-as,view-as-browser,paywall-view}.test.mts` ;
  base à deux comptes : `scraper/tests/test_admin_backoffice_db.py` (Postgres local) ; plafonds et comptes suspendus :
  `scraper/tests/test_spend_caps.py`.
- Banc local (headless, base locale) : `scripts/perf/fluidite-bench.sh` avec `PGRST_DB_PRE_REQUEST=public.kairo_pre_request`,
  parcours complet (404 pour un abonné, page du propriétaire, rejouer, suspendre / rendre, vue lecture seule
  avec écriture directe refusée, mobile 390 px) : 26/26 le 06/12.
