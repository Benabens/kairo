# Chantier compte-legal (05/12/2026) — compte, abonnement, e-mails clés, légal, support

Brief Cowork du 05/12 au soir (tâche `cl-20261205-231734-a19b`). Worktree `worktrees/compte-legal`.

## Ce qui existait déjà (vérifié le 05/12)
- Suppression de compte : bouton dans Réglages › Compte & abonnement et sur `/abonnement`, route
  `/api/account/delete`, RPC `kairo_delete_own_account` (209, **en prod**), résiliation Stripe immédiate,
  client Stripe supprimé, fichiers des 5 buckets effacés, révocation Gmail par `mail_gmail_revoke`
  (177, le scraper révoque). Confirmation par le mot SUPPRIMER. `docs/ACCOUNT-DELETION.md` était périmé.
- Résiliation : colonnes `cancel_at_period_end` / `cancel_at` (208, **en prod**) écrites par le webhook ;
  Réglages affichait « se termine le … » et un bouton « Reprendre » qui ouvrait le portail.
- Reçu Kairo Pro au premier paiement (gabarit « Nuit »).
- Compte Stripe dédié « Kairo » (`acct_1UegX0KFbjxTpoPy`) : existe, rien à demander à Ben là-dessus.

## Étapes
1. **Compte & abonnement (PR 1)**
   - suppression : confirmation par saisie de l'adresse du compte ; fonction serveur réutilisable
     `deleteAccount()` (`lib/account-delete-server.ts`) pour la page admin ; variante propriétaire
     `kairo_delete_account_as_owner` (migration 240, additive) + politique Storage du propriétaire ;
     e-mail « compte supprimé » ; doc ACCOUNT-DELETION réécrite.
   - résiliation : « Ton abonnement s'arrête le … », bouton « Reprendre l'abonnement » (route
     `/api/billing/resume`, Stripe `cancel_at_period_end=false`), même chose sur `/abonnement`.
   - e-mails (gabarit « Nuit », `emails/`) : bienvenue (fin de l'accueil), reçu de renouvellement
     (facture), paiement échoué (lien « Mettre à jour ma carte » → `/abonnement/carte` → portail),
     résiliation prévue, abonnement terminé, compte supprimé. Envoi par le webhook, un e-mail par
     événement (idempotence `billing_event`).
   - après paiement : écran de confirmation dans l'app.
   - tests d'abord (mp-tdd) : suppression (pure + SQL), webhook → e-mail.
2. **Légal + support (PR 2)**
   - adresse de l'éditeur retirée partout (emplacement « domiciliation en cours »), éditeur Benabens.
   - pages EN par défaut (`/legal/*`) + FR (`/fr/legal/*`) ; liens FR de l'app vers le FR.
   - bouton « Un souci, une idée ? » → e-mail à ben@kairocareer.app (page, compte, navigateur).
3. **Landing (PR kairo-landing)** : pages légales statiques EN + `/fr/`, liens du pied de page.
4. **Ops** : description du produit Stripe, DNS (SPF/DKIM/DMARC), migrations, déploiement, prelaunch.

## Critère de fin
CI verte, prelaunch passé, PR fusionnées, 240 appliquée, app + landing déployées, suppression testée
de bout en bout sur un compte de test créé pour l'occasion, e-mails rendus et vérifiés.

## État
- 05/12 : exploration faite, plan écrit.
- 05/12 nuit : **étape 1 codée** — 240 + tests SQL (52 verts, retour arrière rejoué), `deleteAccount` +
  `account-delete-server.ts` (propriétaire compris), route par saisie de l'adresse, 6 e-mails « Nuit »,
  webhook → e-mails, bienvenue en fin d'accueil, `/api/billing/resume`, `/abonnement/carte`, écran
  « Kairo Pro est actif », message après suppression sur `/login`. Adresse de l'éditeur déjà retirée
  (mentions, CGV, reçu) dans cette étape. Mentions « dossiers de candidature » retirées (copilote parti).
  Description du produit Stripe mise à jour **en live**. App : 1 203 tests verts, tsc OK ; captures
  1440/390 vérifiées (Réglages, suppression, confirmation, connexion).
- 06/12 : **étape 2 codée** — pages légales en anglais par défaut (`/legal/*`, 7 pages traduites) et en
  français (`/fr/legal/*`), lien de langue en tête, pied de page dans la langue, portail Stripe vers l'anglais,
  e-mails et consentement de paiement vers le français ; ville du siège retirée aussi de la clause du tribunal
  (et testée sur toutes les valeurs de `EDITOR`). Bouton « Un souci, une idée ? » (barre latérale, `<dialog>`
  natif, ⌘/Ctrl+Entrée) → `/api/support` (session, 5 messages/h via `rate_limit_rule` dans la 240) →
  e-mail à ben@kairocareer.app, réponse directe à la personne (`reply_to`). Landing : branche
  `landing-legal-fr` (liens FR → `/fr/legal/*`, sources régénérées), à publier après le déploiement de l'app.
  DNS vérifié sur un vrai envoi : DKIM/SPF/DMARC `pass`, DMARC en `p=none` sans `rua` → liste de Ben.
  App : tests verts, tsc OK, `next build` OK ; captures 1440/390 (pages EN/FR, fenêtre de support).
- 06/12 : **fusionné et en prod** — PR #227 (`857f4ea5`), app déployée avec main par une autre session ; audit
  prelaunch 0 🔴 (vault : « Audit prelaunch - compte, légal, support (2026-12-06) ») ; `sameOriginPost` ajouté
  aux 3 POST pendant l'audit. Landing : PR #233 fusionnée, publiée (kairo-landing `501b25c`), liens FR →
  `/fr/legal/*` vérifiés en ligne. **Migration 240 NON appliquée** : l'outil Supabase demande une validation
  manuelle (deux essais expirés). Sans elle : la suppression par soi-même marche (fonction 222 en prod, sans
  journal), le support n'a pas de quota (`rateLimit` laisse passer), la suppression par la page admin échoue.
  **Test de bout en bout en prod non fait** : les inscriptions sont fermées (`kairo_config.signup_open`), un compte
  de test ne peut pas se créer sans les ouvrir — décision de Ben. À faire, dans l'ordre : appliquer la 240
  (fichier tel quel, puis `insert into supabase_migrations.schema_migrations (version, name) values ('240',
  'account_deletion')`), puis créer un compte de test (inscriptions ouvertes une minute, ou ouverture publique),
  message de support, suppression par Réglages, vérifier l'e-mail et `account_deletion.finished_at`.
- 06/12 soir (suite, décisions de Ben) : **240 appliquée** par Cowork, inscrite au registre (`schema_migrations`).
  Suppression vérifiée **en prod, côté base**, sur deux comptes de test créés en SQL avec une donnée témoin :
  `kairo_delete_own_account` (mauvais jeton refusé ; vrai jeton → compte et données effacés, journal `self`
  terminé) et `kairo_owner_delete_begin` → `kairo_owner_deleting` → `kairo_delete_account_as_owner` (journal
  `owner` terminé). Aucun compte de test ne reste ; le propriétaire est intact. **Test dans l'app impossible** :
  l'API Supabase répond 402 à tout (auth/v1/otp, token refresh, REST) depuis le dépassement du quota de transfert,
  donc ni inscription ni connexion. À rejouer après la remise à zéro : inscription d'un alias
  `abensurbenjamin+…@gmail.com` (code lu dans Gmail), paywall, abonnement (mois offert depuis /admin, pas de
  vrai paiement), résiliation / reprise, support, suppression par Réglages (Stripe + e-mail). Clé Stripe
  restreinte de Bitwarden (`rk_live_`) : lecture et écriture sur abonnements, clients et portail vérifiées par des
  appels sans effet ; celle de Vercel est « sensible » (illisible), elle sera prouvée par la reprise
  d'abonnement réelle. DMARC (`p=none`) et e-mails clients de Stripe : le Chrome agent n'a aucune session Stripe ni
  Spaceship et il n'y a pas de clé API Spaceship → restent à Ben.
- 08/12 : **test de bout en bout en prod PASSÉ** (Supabase de nouveau joignable ; inscriptions déjà ouvertes).
  Compte de test `abensurbenjamin+kairo-e2e-1208@gmail.com` (code lu dans Gmail, navigateur headless) :
  inscription → paywall → Stripe Checkout ouvert depuis le paywall (prix, code promo, case CGV ; **non payé** :
  `payment_method_collection: "always"` exige une carte même avec un code 100 %, et la prod n'a que la clé live)
  → accès Pro donné comme « mois offerts » (abonnement `trialing` sans moyen de paiement, `metadata.user_id`,
  `missing_payment_method: cancel`), recopié par le webhook en 3 s → accueil en 7 étapes → « Aujourd'hui » →
  support (« Merci, c'est envoyé », e-mail chez ben@kairocareer.app) → résiliation au portail Stripe (le portail
  pose `cancel_at`, pas `cancel_at_period_end` ; Réglages affiche bien « Ton abonnement s'arrête le 11 décembre
  2026 ») → « Reprendre l'abonnement » OK (donc la clé Stripe de Vercel écrit sur les abonnements) → nouvelle
  résiliation → suppression par Réglages (saisie de l'adresse) → `/login?compte=supprime`. Base : compte, abonnement
  et fichiers effacés, journal `self` clos ; Stripe : abonnement `canceled`, client effacé, une seule facture à 0 €,
  aucun débit. E-mails reçus : code, « Bienvenue dans Kairo », « Ta résiliation est enregistrée », « Ton compte
  Kairo est supprimé ». Écarts mineurs : la 2e résiliation n'a pas renvoyé d'e-mail (une seule « résiliation
  enregistrée » pour deux résiliations) ; sur le paywall, « Supprimer mon compte… » passe sur trois lignes.
- 09/12 : les deux écarts du 08/12 traités (PR compte-legal-suite).
  - Bouton du paywall : la rangée de Réglages (libellé 200 px + bouton) laissait ~120 px au bouton dans la carte
    de 440 px. Sur le paywall, la section est à plat et sur une colonne, comme « Ton compte » (`globals.css`,
    `.paywall .set-sect`). Vérifié sur une page témoin avec le CSS de prod, à 1440 et 390 px : une ligne.
  - 2e e-mail de résiliation : **pas de bug**. Il est parti (18:22:14, événement `evt_1UkT1k…` appliqué en base),
    Gmail l'a rangé dans la même conversation que le premier, et le test du 08/12 comptait des conversations.
    Ajout d'un test sur les trois événements réels (résilier → reprendre → résilier : 2 e-mails, 0 pour la reprise).
  - Tâches planifiées après le 402 : scan vert le 09/12 (06:55 UTC) ; passe saison verte depuis le 08/12 20:26
    (5 passes vertes le 09/12) ; résumé du jour rouge le 09/12 à 08:19 sur `quota_guard.py` seul (plan « pro » :
    `KAIRO_QUOTA_EGRESS_GB` manquante, alertes envoyées quand même), variable posée et relance verte à 19:11 ;
    sentinelle verte. Reste ouvert, hors chantier : file IA `sdk` en retard (KAIRO-WORKERS-2B,
    `ANTHROPIC_API_KEY` vide sur Railway, à Ben).
