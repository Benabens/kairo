# Ouverture des inscriptions — checklist

État au **09/10/2026** au soir, sur `origin/main` a8372db + la branche `opening` (PR #20, brouillon).
Audit complet : `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-10-09-ouverture.md`. Simulation : `docs/opening-simulation/rapport.md`.

**Rien n'est ouvert.** `kairo_config.signup_open = false` en prod, `KAIRO_SIGNUP_OPEN` absent de
Vercel, un seul compte (Ben). Rien ne s'ouvre sans le feu vert explicite de Ben.

**Décisions de Ben (09/10) : ouverture directement avec l'offre Pro, sans essai gratuit.** Le
jour J, un inscrit peut s'abonner, et il paie le jour même. Tout ce qui conditionne la *vente*
est donc bloquant, au même titre que le reste. **Prix arrêté le 09/10 au soir : 9 € par mois ou
79 € par an** (grille A de `docs/PRICING-COSTS.md`), codé dans cette PR.

**Décision de Ben (09/10 au soir) : on déploie et on ouvre sans attendre le SIRET ni le
médiateur** (« j'ai géré ça, ça arrive bientôt »). Le verrou qui fermait la vente en live tant
qu'ils manquaient est retiré ; les pages écrivent « en cours ». Reste le verrou « clé Stripe de
test + inscriptions ouvertes ».

**Verdict : le code est en prod, les inscriptions restent fermées.** Ce qui sépare encore un
inconnu de l'app : les e-mails de connexion ou l'écran Google à publier, puis les deux verrous
d'inscription (Cowork). Pour vendre : Stripe live.

## 1. Les bloquants

✓ fait · ✗ à faire · « moi » = la session kpub-tenancy.

### Ce qui prend des jours — à lancer tout de suite

| # | Bloquant | État | Qui |
|---|---|---|---|
| 1 | **SIRET** reçu (l'INSEE l'attribue ; « en cours d'attribution » dans les mentions) | ✗ en cours — **ne bloque plus** (décision de Ben) | Ben |
| 2 | **Médiateur de la consommation** : adhésion faite | ✗ en cours — **ne bloque plus** (décision de Ben ; les pages écrivent « adhésion en cours ») | Ben |
| 3 | **Compte Stripe live activé** au nom de l'EI (identité, SIRET, IBAN) — Stripe vérifie, compter quelques jours | ✗ | Ben |

### Code et base

| # | Bloquant | État | Qui |
|---|---|---|---|
| 4 | Migration **072** appliquée en prod | ✓ le 09/10 (contrôle relu en lecture seule : 7 verrous du copilote, 2 bornes, 0 exigence sur une offre ouverte, `anon` sans droit) | Cowork |
| 5 | Fusion de la PR #20, déploiement | ✓ le 09/10 au soir, sur confirmation de Cowork ; reste la mise à jour du checkout du Mac | moi |
| 6 | Bascule de l'app sur `app.kairocareer.app` (PR #16) — **avant** Stripe live : le script refuse une adresse `vercel.app` | ✓ le 09/10 (PR fusionnée, `app.kairocareer.app/login` répond) | kpub-ops |
| 7 | SIRET et médiateur écrits dans `app/src/lib/legal.ts` (deux constantes), `LEGAL_UPDATED` daté | ✗ dès que Ben les donne — ne bloque plus | moi |
| 8 | Deux projets Railway « kairo » : n'en garder qu'un | ✓ le 09/10 : le doublon est supprimé, il reste `048a0378…` | Cowork |

### Vente

| # | Bloquant | État | Qui |
|---|---|---|---|
| 9 | Stripe **live** : produit, prix 9 €/mois et 79 €/an, portail, webhook (`scripts/setup-stripe-live.sh`) | ✗ | Ben, juste après le déploiement |
| 10 | Stripe, réglages de console : URL des CGV, e-mails de facture et de paiement échoué, pied de facture (SIRET + mention de TVA) | ✗ | Ben |
| 11 | E-mail de confirmation de commande (promis par les CGV § 3) : `RESEND_API_KEY` + `KAIRO_MAIL_FROM` dans Vercel | ✗ | Ben |
| 12 | Vercel en offre payante (l'offre Hobby interdit l'usage commercial) | ✗ | Ben |
| 13 | Un vrai paiement de bout en bout, puis résiliation et remboursement | ✗ le jour J | Ben |
| 14 | Décisions d'offre : le prix est tranché (9 € / 79 €) ; restent **la rétractation sans essai gratuit** (renonciation ou remboursement sous 14 jours, `docs/PRICING-COSTS.md` § 9) et l'âge minimal de 16 ans | ✗ | Ben |

### Inscription et exploitation

| # | Bloquant | État | Qui |
|---|---|---|---|
| 15 | E-mails de connexion : Resend branché sur Supabase Auth, DKIM vert, gabarits en français | ✗ | Ben |
| 16 | Écran de consentement Google publié (« In production ») | ✗ | Ben |
| 17 | Défi anti-robot : clé Turnstile dans Vercel, puis CAPTCHA activé dans Supabase (`TURNSTILE_SITE_KEY` est dans la liste de `deploy.sh` ; le formulaire qui la lit arrive avec cette PR) | ✗ | Ben |
| 18 | Worker de notation : clé Anthropic, plafond de dépense posé chez Anthropic, `KAIRO_SPEND_CAP_USD` relevé (0 aujourd'hui d'après la note Railway du vault) | ✗ | Ben |
| 19 | Sauvegardes nocturnes vertes (rouges les 08 et 09/10) + une restauration essayée | ✗ | Ben |
| 20 | Suivi des erreurs (`SENTRY_DSN`) et sonde de disponibilité | ✗ | Ben |

### Déjà tenu

| # | Point | État |
|---|---|---|
| 21 | Isolation entre comptes, plafonds d'IA, verrou d'inscription | ✓ prouvés par la simulation |
| 22 | Copilote réservé au propriétaire jusqu'au jalon S4 | ✓ par la 072 (verrou en base) ; rien dans l'app sur main |
| 23 | **Une clé Stripe de test ne vend jamais quand les inscriptions sont ouvertes** (la carte 4242 donnerait le Pro à tous) : bouton « Pro — bientôt », route refusée. Avec une clé live, la vente est ouverte | ✓ dans cette PR |
| 24 | Mention « TVA non applicable, art. 293 B du CGI » dans les mentions légales et les CGV | ✓ (`EDITOR.vat`) |
| 25 | L'offre décrite (CGV, Réglages) est celle qui est livrée | ✓ dans cette PR (§ 2) |

## 2. Ce que cette PR corrige (fait)

Trouvé par l'audit, vérifié dans le code, corrigé, testé. Un commit par sujet.

| Sujet | Avant | Après |
|---|---|---|
| **Stripe** — webhook | Le compte Stripe sert aussi Cortex : une facture payée *ailleurs* avec l'adresse d'un compte Kairo le passait Pro, sans retour | Seuls les événements de Kairo sont appliqués (marque `app=kairo` ou produit `kairo_pro`) ; plus aucun rattachement par e-mail ; seul l'abonnement écrit plan et statut |
| **Stripe** — paiement | Second abonnement possible ; au retour du paiement, l'écran affichait « Free » et reproposait l'essai | Refus (409) d'un compte déjà abonné ; l'écran attend l'activation |
| **Vente** — garde-fou | Rien n'empêchait de vendre avec une clé de test (carte 4242 = Pro gratuit pour tous) | Paiement fermé avec une clé de test quand les inscriptions sont ouvertes (`lib/billing.ts`), visible du propriétaire dans `/api/billing/diag` (`checkoutClosed`). La condition SIRET + médiateur, ajoutée le 09/10, a été retirée le soir même sur décision de Ben : `legalPending` les rappelle seulement |
| **Vente** — offre | CGV et Réglages vendaient « 50 échéances par jour » en Pro : les échéances sont lues une fois pour tous, aucun compte n'en consomme ; « plafond API » affiché en dollars | Offre réduite à ce qui est livré : offres notées par jour, dossiers par mois |
| **Vente** — médiateur | `[À COMPLÉTER PAR BEN]` en dur dans deux pages | Une constante (`MEDIATOR`), affichée par les deux pages ; en attendant : « adhésion en cours, coordonnées publiées ici dès réception » |
| **Vente** — prix | 15 €/mois, mensuel seul | Grille A, décidée par Ben sur l'audit des coûts : 9 €/mois ou 79 €/an, deux boutons dans Réglages, deux prix Stripe |
| **Vente** — file | Un abonné attendait sa notation derrière les comptes gratuits | Les jobs des abonnés passent devant (worker facturé) |
| **Vente** — essai gratuit | Essai de 7 jours au premier abonnement (paiement Stripe, CGV, Réglages, e-mail de confirmation) | Retiré partout (décision de Ben) : payant dès la souscription ; la landing n'en parlait pas |
| **IA** — coût non compté | Une réponse tronquée, refusée ou illisible était payée sans entrer dans l'usage : aucun plafond ne la voyait | Tout appel reçu est compté ; un lot déjà soumis n'est jamais re-soumis ; passes et tentatives bornées |
| **IA** — taille des prompts | Profil et offres privées sans borne en base | Bornés dans le worker et en base (072), 500 offres privées au plus par compte |
| **Catalogue** | Une offre passant de LinkedIn / Indeed à une page carrière gardait ses « exigences », citations de l'annonce fermée | La base les retire à l'ouverture de l'offre (072) |
| **Connexion** | « conditions d'utilisation » ouvrait les CGV ; un refus de la base affichait « Envoi impossible : {} » ; pas de défi anti-robot | Lien vers les CGU + âge minimal ; messages fixes ; Turnstile prêt (inerte sans clé) |
| **Confidentialité** | Sentry et GitHub (sauvegardes) absents des sous-traitants | Ajoutés (adresses à relire par Ben) |
| **Sentry** | Les paramètres d'URL partaient dans le contexte | Retirés, testé |
| **Compte tiers** | Réglage « Seuil d'alerte e-mail » sans effet, « ton abonnement Claude Code », fournisseur / tokens / coût / sortie du worker | Masqués ou reformulés |
| **Divers** | Pas de `robots.txt` ; adresse e-mail dans les journaux du worker | `robots.txt` ; identifiant court |
| **Procédure** | Suppression / export d'un compte : promis dans les CGU, écrit nulle part | `docs/ACCOUNT-DELETION.md` |

## 3. Pour Cowork

1. **Migration `supabase/migrations/072_opening_guards.sql` : appliquée le 09/10.** Additive pour le code
   en service, rejouable, testée sur Postgres local (montée, descente, remontée :
   `scraper/tests/test_opening_guards_db.py`). À tout moment, avant l'ouverture. Une seule
   écriture de données : les exigences des offres *ouvertes* sont vidées (15 lignes en prod le
   09/10 ; donnée dérivée, la passe du propriétaire les recalcule). Retour arrière :
   `supabase/rollback/072_opening_guards_down.sql`.

   Requête de contrôle (résultat du 09/10 en prod : 7, 2, 0, false) :
   ```sql
   select (select count(*) from pg_trigger where tgname like '%\_owner\_only' and not tgisinternal) as verrous_copilote,   -- 7
          (select count(*) from pg_trigger where tgname in ('profile_bounds', 'opportunity_private_bounds')) as bornes,     -- 2
          (select count(*) from public.opportunity where added_by is null and not owner_only and requirements is not null) as exigences_ouvertes,  -- 0
          has_function_privilege('anon', to_regprocedure('public.copilot_task_daily_cap()'), 'execute') as anon_cap;         -- false
   ```
   Puis ouvrir l'app en tant que Ben : Inbox, une fiche, Réglages (enregistrer le profil),
   le copilote — rien ne doit avoir changé pour lui.
2. **Fusion de la PR #20 : sur ton signal seulement.** Ensuite déploiement de l'app et mise à jour
   du checkout du Mac (`~/Projects/kairo` : le worker `claude-cli` de Ben change aussi). Railway
   redéploie ses services depuis main tout seul. Après ce déploiement, tant que Stripe est en mode
   test, le bouton d'abonnement ne s'ouvrira à aucun compte tiers une fois les inscriptions
   ouvertes : c'est voulu.
3. **Railway** : un seul projet « kairo » depuis le 09/10 (§ 8).
4. **kpub-ops** : fait le 09/10 — `TURNSTILE_SITE_KEY` est dans `OPTIONAL_VARS` de `deploy.sh`
   et l'app est sur `app.kairocareer.app` (PR #16 fusionnée). Rien à transmettre.
5. **À transmettre à kcop-s1 (PR #17)** : la 072 réserve les tables du copilote au propriétaire
   par un trigger à l'insertion. Jalon S4 = section 3 du fichier de retour arrière. Côté app,
   garder `isOwner()` devant chaque écran et chaque route du copilote.
6. **Quand Ben donne son SIRET et son médiateur** : me les passer (ou à n'importe quelle session) —
   deux constantes dans `app/src/lib/legal.ts` (`EDITOR.siret`, `MEDIATOR`), `LEGAL_UPDATED`, puis
   déploiement. Elles ne ferment plus la vente ; `/api/billing/diag` les rappelle (`legalPending`).
7. **Le jour J**, sur feu vert de Ben : § 6.

## 4. Pour Ben — les clics, dans l'ordre

Aucune clé ne passe par une session : tu les colles toi-même. Les trois premiers blocs ont des
délais qui ne dépendent pas de toi : commence par eux.

### 4.1 SIRET (délai : INSEE)

1. **annuaire-entreprises.data.gouv.fr** → chercher `130 707 144` (ton SIREN). Dès que
   l'établissement apparaît, son SIRET (14 chiffres : le SIREN + 5) est attribué.
2. Sinon : **formalites.entreprises.gouv.fr** → ton espace → suivi de la formalité de création
   du 28/09.
3. Me donner les 14 chiffres. Garder l'avis de situation SIRENE (PDF) : Stripe peut le demander.

### 4.2 Médiateur de la consommation (quelques dizaines d'euros, quelques jours)

1. Choisir un médiateur agréé dans la liste officielle (**economie.gouv.fr/mediation-conso**,
   médiateurs référencés). `docs/LEGAL-TODO.md` en cite deux qui prennent les petites
   entreprises en ligne : **CM2C** et la **Société Médiation Professionnelle (SMP)**.
2. Sur son site : adhésion des professionnels → formulaire (SIREN, activité « édition de
   logiciels, abonnements en ligne vendus à des particuliers ») → paiement → convention.
3. Me donner : le nom exact, l'adresse postale et l'adresse du site où un client dépose sa
   demande. Ils s'afficheront dans les mentions légales et les CGV § 10.

### 4.3 Stripe live (activation : quelques jours ; le reste : 30 min)

Prérequis : la bascule sur `app.kairocareer.app` (faite) et le déploiement de cette PR (fait).
Le script rappelle le SIRET et le médiateur encore en cours, sans s'arrêter.

1. **dashboard.stripe.com** → activer les paiements : entreprise individuelle, SIRET,
   identité, IBAN, libellé de relevé `KAIRO`, e-mail de support.
2. *Settings* → *Business* → *Public details* : nom « Kairo », **Terms of service URL**
   `https://app.kairocareer.app/legal/cgv`, *Privacy policy*
   `https://app.kairocareer.app/legal/confidentialite`. Sans l'URL des conditions, la page de
   paiement renvoie une erreur.
3. *Settings* → *Billing* → *Subscriptions and emails* : cocher les e-mails de facture et de
   paiement échoué ; *Manage failed payments* : 3 ou 4 relances puis annulation de l'abonnement.
4. *Settings* → *Billing* → modèle de facture → pied de page par défaut :
   `Benjamin Abensur EI — SIRET <tes 14 chiffres> — TVA non applicable, art. 293 B du CGI`.
5. *Settings* → *Payment methods* : carte + Link. **Pas de Stripe Tax** (franchise en base).
6. *Developers* → *API keys* → deux clés restreintes : **mise en place** (Products, Prices,
   Customer portal, Webhook endpoints en écriture — à révoquer après) et **app** (Checkout
   Sessions, Customer portal, Customers en écriture ; Prices, Products, Subscriptions, Webhook
   endpoints en lecture).
7. Répétition sur la sandbox :
   `bash scripts/setup-stripe-live.sh --test --site https://app.kairocareer.app`
8. Live, à blanc puis pour de vrai :
   `bash scripts/setup-stripe-live.sh --dry-run --site https://app.kairocareer.app`, puis la
   même commande sans `--dry-run`. Saisie masquée des deux clés. Le script crée le produit
   `kairo_pro`, les deux prix (9 €/mois sous `kairo_pro_monthly`, 79 €/an sous
   `kairo_pro_yearly`), le portail, le webhook, et pose les clés dans Vercel.
9. `./deploy.sh` depuis un worktree propre.
10. Connecté à l'app, ouvrir `/api/billing/diag` : `"live": true`, `"checkoutClosed": null`,
    toutes les lignes `ok`. Si `checkoutClosed` porte un texte, il dit ce qui manque.

Détail et pièges : `docs/BILLING.md` § « Passer en live ».

### 4.4 Vercel payant (2 min)

**vercel.com** → ton compte → *Settings* → *Billing* → passer à l'offre Pro (20 $/mois). À faire
avant le premier euro encaissé.

### 4.5 E-mails (15 min) — sans cela, personne d'autre que toi ne reçoit de lien

1. **resend.com** → *Domains* → *Add Domain* → `kairocareer.app`, région *eu-west-1* → Resend
   affiche trois enregistrements (MX, TXT SPF, TXT DKIM `resend._domainkey`).
2. **Spaceship** → *Domains* → `kairocareer.app` → *DNS* → ajouter ces trois enregistrements
   tels quels → retour dans Resend → *Verify DNS Records* (quelques minutes).
3. Resend → *API Keys* → *Create API Key* → nom « Supabase SMTP », permission *Sending access*
   → copier la clé.
4. **Supabase** → projet Kairo → *Authentication* → *Emails* → *SMTP Settings* → *Enable custom
   SMTP* : expéditeur `connexion@kairocareer.app`, nom `Kairo`, hôte `smtp.resend.com`, port
   `465`, utilisateur `resend`, mot de passe = la clé → *Save*.
5. Même écran → *Templates* → *Magic Link* puis *Confirm signup* : coller l'objet et le corps de
   `docs/EMAIL.md`.
6. *Authentication* → *Rate Limits* → « Emails sent » : **90** par heure.
7. **Confirmation de commande** (bloquant de vente) : dans `app/.env.local`, `RESEND_API_KEY=…`
   et `KAIRO_MAIL_FROM=Kairo <bonjour@kairocareer.app>`, puis déployer.
8. Alertes : `gh secret set RESEND_API_KEY`, `gh secret set KAIRO_ALERT_TO`,
   `gh variable set KAIRO_ALERT_FROM --body "Kairo <alertes@kairocareer.app>"`.
9. Vérifier : `scripts/domain/check.sh` tout vert. À plus de ~60 connexions par jour, passer
   Resend à l'offre payante (100 e-mails par jour sur la gratuite).

### 4.6 Google (5 min) — sans cela, « Continuer avec Google » ne marche que pour toi

1. **console.cloud.google.com** → projet du client « Kairo » → *APIs & Services* → *OAuth
   consent screen* (ou *Google Auth Platform* → *Audience*).
2. Vérifier *Branding* : nom « Kairo », domaine autorisé `kairocareer.app`, politique de
   confidentialité `https://app.kairocareer.app/legal/confidentialite`, conditions
   `https://app.kairocareer.app/legal/cgu`.
3. *Publishing status* → **Publish app** → confirmer. Les seuls droits demandés sont l'adresse
   et le profil : pas d'examen des droits à attendre (Google peut demander de valider le logo ;
   sans logo, rien).

### 4.7 Défi anti-robot (10 min) — sans cela, une boucle vide ton quota d'e-mails

L'ordre compte : la clé dans l'app **d'abord**, Supabase **ensuite**. L'inverse casse la connexion.

1. **dash.cloudflare.com** → *Turnstile* → *Add widget* : nom « Kairo », hôtes
   `app.kairocareer.app`, `kairocareer.app`, `kairo-career.vercel.app`, mode *Managed* → noter
   la *Site Key* et la *Secret Key*.
2. `app/.env.local` : `TURNSTILE_SITE_KEY=<site key>` → déployer **après la fusion de cette
   PR** (c'est elle qui apporte le défi dans le formulaire). Vérifier : la page `/login`
   affiche le défi sous le champ.
3. **Supabase** → *Authentication* → *Attack Protection* → *Enable CAPTCHA protection* →
   fournisseur *Turnstile* → coller la *Secret Key* → *Save*.
4. Tout de suite après : te connecter par lien **et** par Google. Si l'un des deux échoue,
   désactiver le CAPTCHA dans Supabase (retour immédiat à l'état d'avant) et me le dire.

### 4.8 Worker de notation (10 min) — sans cela, un inscrit reste sur « Notation en cours »

1. **railway.com** → projet « kairo » → service `kairo-llm-worker` → *Variables* :
   `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, `ALLOWED_EMAIL` (ton
   adresse), `KAIRO_SPEND_CAP_USD=50`. Détail : `docs/LLM-WORKER.md`.
2. **console.anthropic.com** → *Settings* → *Limits* → limite de dépense mensuelle à **60 $**.
   C'est le seul plafond que le code ne peut pas contourner par un bug.
3. Dimensionner : un abonné Pro coûte au plus 4 $ par mois, un compte gratuit 0,50 $. À
   50 $, douze abonnés Pro au maximum de leurs quotas suffisent à arrêter la notation de tout
   le monde jusqu'au mois suivant : relever les deux plafonds ensemble dès qu'il y a des abonnés.
4. Service `kairo-apply` : laisser `KAIRO_APPLY_SEND_ENABLED` absent (aucun envoi de
   candidature par le cloud à l'ouverture).
5. Vérifier : *Deployments* → dernier en *Success*, *Logs* → une ligne « plafond global
   50.00 $ / mois ».

### 4.9 Sauvegardes (10 min) — rouges depuis le 08/10

1. `age-keygen -o ~/kairo-backup.key` → garder ce fichier hors du Mac aussi (gestionnaire de
   mots de passe) : sans lui, aucune sauvegarde ne se relit.
2. `gh variable set BACKUP_AGE_RECIPIENT --body "age1…"` (la clé publique affichée).
3. Supabase → *Project Settings* → *Database* → *Connection string* → *URI* (*Session pooler*)
   → copier, remplacer le mot de passe → `gh secret set SUPABASE_DB_URL` puis coller.
4. `gh workflow run backup.yml` → `gh run watch` : vert.
5. Une fois : la restauration de `docs/BACKUP.md` dans un projet Supabase jetable. Avec des
   clients qui paient, une base jamais restaurée n'est pas une sauvegarde.
6. `gh secret set ANTHROPIC_API_KEY` : pour la veille hebdomadaire des modèles.

### 4.10 Voir quand ça casse (10 min)

1. **sentry.io** → compte, *Data Storage Location : European Union* → projet « kairo »
   (Next.js) → copier le DSN → `SENTRY_DSN=…` dans `app/.env.local` → déployer. Alertes : « à la
   première occurrence », vers ton adresse.
2. **uptimerobot.com** → *New monitor* → HTTP(s), `https://app.kairocareer.app/login`, toutes
   les 5 minutes, alerte par e-mail.

### 4.11 À décider avant de vendre (des réponses, pas des clics)

1. ~~Le prix~~ : tranché le 09/10 — 9 € par mois ou 79 € par an.
2. **La rétractation.** Sans essai gratuit, le client paie le premier jour. Aujourd'hui les
   CGV lui font renoncer à son droit de rétractation de 14 jours ; l'autre mécanique est de le
   maintenir et de rembourser sur simple e-mail. Recommandation : le remboursement intégral
   sous 14 jours (même document, § 9), à faire valider par un juriste.
3. **L'âge minimal** : 16 ans pour créer un compte, majeur ou autorisé pour s'abonner (écrit
   par défaut dans les CGU).

Et, dans chaque console, accepter le contrat de sous-traitance (un clic) : Vercel, Supabase,
Railway, Resend, Anthropic, Google, Stripe, Sentry, GitHub.

## 5. Facturation et TVA de la micro-entreprise

Ce que le code et les réglages couvrent. Pour tout ce qui touche au régime lui-même, fais
confirmer par l'URSSAF, le service des impôts ou un comptable : je ne suis pas juriste.

| Point | État |
|---|---|
| Régime retenu : franchise en base de TVA → le prix affiché (15 €) est le prix payé, aucune TVA facturée | ✓ écrit dans les CGV § 2 |
| Mention « TVA non applicable, art. 293 B du CGI » sur les mentions légales et les CGV | ✓ (`EDITOR.vat`, `app/src/lib/legal.ts`) |
| Même mention **sur chaque facture**, avec ton nom suivi de « EI » et le SIRET | ✗ pied de facture Stripe (§ 4.3, étape 4) — à contrôler sur la première facture réelle (§ 6) |
| Pas de Stripe Tax, pas de taxe calculée à la commande | ✓ (`checkoutParams` n'active aucune taxe) ; ne pas l'activer dans le dashboard |
| Factures accessibles au client | ✓ portail Stripe (CGV § 3) |
| SIRET affiché dans les mentions légales | ✗ jusqu'à la ligne 7 du § 1 |

À savoir, hors du code :
- **Chiffre d'affaires à déclarer** : ce que les clients paient (15 €), pas ce que Stripe te
  verse après sa commission — en micro-entreprise les frais ne se déduisent pas.
- **Seuil de la franchise en base** : à vérifier sur impots.gouv.fr (il a été rediscuté en
  2025). Au-delà, la TVA devient due : la mention disparaît des factures et des pages (une
  ligne dans `legal.ts`) et le prix est à repenser.
- **Clients d'autres pays de l'Union européenne** : un abonnement en ligne vendu à un
  particulier est en principe taxé dans le pays du client. En dessous de 10 000 € par an de
  telles ventes, les règles françaises (donc ta franchise) continuent de s'appliquer ; au-delà,
  il faut passer par le guichet unique de TVA. À surveiller si Kairo sort de France et de Suisse.
- **Remboursements** : depuis le dashboard Stripe ; garder une trace (date, motif).

## 6. Le jour J — l'ordre

**Avant le jour J** (rien ne s'ouvre) :

1. SIRET et adhésion au médiateur : en cours, ne bloquent plus (décision de Ben) ; à écrire dans
   le code dès réception.
2. PR #20 fusionnée et déployée (la 072 est déjà en prod, la bascule sur `app.kairocareer.app` est faite).
3. Blocs 4.4 à 4.10, dans cet ordre de dépendance : Vercel payant → e-mails → Google →
   Turnstile → worker → sauvegardes → Sentry.
4. Stripe live : bloc 4.3, étapes 1 à 10. À ce stade le paiement est ouvert côté Stripe, mais
   personne d'autre que toi n'entre dans l'app.
5. Les décisions restantes du § 4.11 (rétractation, âge).

**Le jour J**, sur feu vert explicite de Ben :

1. Cowork : `update public.kairo_config set signup_open = true;` — la base d'abord.
2. `KAIRO_SIGNUP_OPEN=1` dans `app/.env.local`, puis `./deploy.sh`.
3. **Essai d'inscription** avec une adresse qui n'est pas celle de Ben : lien reçu →
   `/bienvenue` → profil → « Notation en cours » → notes dans l'Inbox en quelques minutes.
4. **Achat réel** avec ce même compte et une vraie carte : Réglages → Abonnement → « Passer en
   Pro » → page Stripe (case des conditions, le prix prélevé aujourd'hui) → retour dans l'app :
   « Paiement reçu », puis « Pro · renouvellement le … ». Vérifier que l'e-mail de
   confirmation de commande est arrivé.
5. **La facture** : dans Stripe, ouvrir celle de ce paiement — ton nom suivi de « EI », le
   SIRET, « TVA non applicable, art. 293 B du CGI ».
6. **Résiliation et remboursement** : Réglages → « Gérer l'abonnement » → portail → résilier.
   Puis rembourser le paiement depuis le dashboard.
7. Côté base, après ces essais :
   ```sql
   select u.email, p.onboarded_at is not null as accueil, s.plan, s.status, s.current_period_end,
          (select count(*) from public.opportunity_user ou where ou.user_id = u.id and ou.score is not null) as notes,
          (select coalesce(sum(cost_usd), 0) from public.llm_usage lu where lu.user_id = u.id) as cout_usd
     from auth.users u
     left join public.profile p on p.user_id = u.id
     left join public.subscription s on s.user_id = u.id
    where u.id <> public.kairo_owner_id();
   select type, count(*) from public.billing_event group by 1 order by 1;
   ```
8. Seulement alors : annoncer.

**La première semaine** : Sentry ; Resend → *Emails* ; Stripe → paiements et litiges ; la
dépense d'IA du mois, tous comptes confondus :
`select public.llm_spend_usd(date_trunc('month', now()), null);`.

**Refermer** — des gestes qui ne font pas la même chose :
- `update public.kairo_config set signup_open = false;` : plus de nouveaux comptes ; les
  inscrits, abonnés compris, continuent d'entrer. C'est le geste normal.
- retirer `KAIRO_SIGNUP_OPEN` et redéployer : plus personne n'entre sauf Ben, **abonnés
  compris** — leurs données restent mais leur abonnement continue de courir. À réserver à un
  incident, en mettant les abonnements en pause dans Stripe.
- arrêter de vendre sans fermer : archiver le prix dans Stripe (*Products* → Kairo Pro). Les
  abonnés gardent leur abonnement et le portail.

## 7. La simulation d'inscription

`scripts/opening/run.sh` monte tout en local — Postgres + toutes les migrations, PostgREST, un
faux Supabase Auth qui crée les comptes à travers le vrai verrou d'inscription, l'app compilée
servie deux fois (inscriptions fermées / ouvertes), le vrai worker `sdk` devant un modèle
factice — puis déroule le parcours d'un compte tiers au navigateur. Rien ne sort de la machine.

Résultat du 09/10 sur le code de cette PR : **78 constats sur 78 conformes**
(`docs/opening-simulation/rapport.md`, captures à côté).

| Étape | Ce qui est prouvé |
|---|---|
| Fermé (aujourd'hui) | un tiers est refusé par l'app avant tout envoi ; app ouverte mais base fermée, la base refuse la création du compte ; Ben entre toujours |
| Inscription | lien reçu, à usage unique, arrivée sur `/bienvenue` ; aucune page n'est accessible avant le profil |
| Profil | enregistré pour le compte ; première notation enfilée (`rescore`, backend `sdk`) ; l'Inbox dit « Notation en cours », pas « Inbox zéro » |
| Premier scan | 40 offres lues au plus, usage journalisé (0,0011 $), aucune offre réservée à Ben ; le prompt porte le profil du compte, rien de Ben |
| Plafonds d'IA | plafond global à 0 $ : aucun appel ; ensuite 10 offres par jour, en lot ; quota épuisé : le job attend demain ; redemander en boucle ne crée rien |
| Abus | Pro en base, job `claude-cli`, usage effacé ou négatif, limite de débit relevée, profil de 50 000 caractères, 500 mots-clés : tout refusé |
| Vente | clé Stripe de test + inscriptions ouvertes : bouton « Pro — bientôt », route de paiement refusée |
| Isolation | 32 tables et vues et 32 fonctions balayées avec le jeton du compte : rien de Ben ; 11 écritures sur ses données sans effet ; son empreinte identique avant et après |
| Offre qui s'ouvre | elle devient visible sans les exigences ni la description lues sur la source fermée |
| Refermer | base refermée : plus de nouveau compte, l'inscrit entre ; app refermée : l'inscrit n'entre plus |

Non couvert par la simulation, vérifié autrement : Storage (politiques de la 050, tests SQL),
le paiement lui-même (tests unitaires du webhook ; essais réels du jour J, § 6), Google OAuth
et l'envoi réel d'e-mails (réglages de console, § 4).

Relancer : `POSTGREST_BIN=/chemin/postgrest scripts/opening/run.sh` (≈ 3 minutes).

## 8. Railway

Un seul projet « kairo » depuis le 09/10 : `048a0378-e586-4674-bb07-f25b156f9c88` (créé le
07/10), services `kairo-llm-worker` et `kairo-apply`, déployés depuis main. Au repos, chacun
occupe 0,05 Go de mémoire : ≈ 1 $ par mois pour les deux (`docs/PRICING-COSTS.md`).

Le doublon `5dc4a317…`, créé le 09/10 à 10:39 UTC, a été supprimé. Je n'ai pas pu prouver qui
l'avait créé : aucune session Claude Code de ce Mac (aucun journal local ne porte son
identifiant), un rythme d'outil (deux services déployés 7 et 9 secondes après le projet), et
une note du vault datée du même jour qui décrivait exactement cet état — le plus probable
était une conversation Cowork passée par le connecteur Railway.

## 9. Connu, non bloquant

- **Ce que le Pro apporte aujourd'hui** : du volume — 150 offres notées par jour au lieu de 10,
  30 dossiers par mois au lieu de 3 — et ce volume ne se remplit pas : le catalogue visible
  apporte 27 offres nouvelles par jour. Sans essai gratuit, tout le monde commence en Gratuit,
  et s'abonner ne déclenche rien d'immédiat (les 300 offres de la première notation Pro ne
  servent qu'à qui s'abonne avant d'avoir été noté). La Capture par l'IA, les alertes e-mail et
  le copilote ne sont pas dans l'offre. Ce n'est pas un bloquant technique ; c'est ce qui doit
  décider du prix : `docs/PRICING-COSTS.md` § 7 et § 8.
- **Un seul worker de notation, séquentiel** : au-delà d'une vingtaine de comptes avec un lot
  en cours, une première notation peut attendre plusieurs minutes — y compris celle d'un
  abonné qui vient de payer. À reprendre vite si l'ouverture marche.
- **Ordre des événements Stripe** : deux événements d'abonnement arrivés dans le désordre
  laissent le dernier écrit. Rare ; le remède est de relire l'abonnement chez Stripe à chaque
  événement.
- **Pas de plafond de volume par compte** hors offres privées (candidatures, contacts, journal).
- **`profile_save`, `apply_job`, `account_export`** : règles de débit définies, non branchées.
- **Suppression de compte** : à la main (`docs/ACCOUNT-DELETION.md`), pas de bouton ; pour un
  abonné, résilier et supprimer le client Stripe d'abord.
- **Compte inactif deux ans → effacement** (promis dans la politique de confidentialité) : rien
  d'automatique.
- **`npm audit`** : 5 alertes (chaîne de compilation, et Next série 15) ; `npm audit fix` à relancer.
- **Contrastes** : annoncés ≥ 4,5 dans `DESIGN.md`, non remesurés par cet audit.
