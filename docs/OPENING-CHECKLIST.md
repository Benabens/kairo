# Ouverture des inscriptions — checklist

État au **09/10/2026**, sur `origin/main` 4f327cd + la branche `opening` (PR en brouillon).
Audit complet : `PRELAUNCH-AUDIT-2026-10-09-ouverture.md`. Simulation : `docs/opening-simulation/rapport.md`.

**Rien n'est ouvert.** `kairo_config.signup_open = false` en prod, `KAIRO_SIGNUP_OPEN` absent de
Vercel, un seul compte (Ben). Rien ne s'ouvre sans le feu vert explicite de Ben.

**Verdict : pas prêt à ouvrir aujourd'hui, prêt à un clic une fois les lignes ✗ ci-dessous
passées.** Le code est prêt (cette PR) ; ce qui reste est une migration à appliquer (Cowork)
et des réglages dans des consoles que seul Ben peut faire.

Deux façons d'ouvrir, à choisir par Ben :
- **Ouverture gratuite d'abord** (recommandée) : comptes Free seulement, bouton « Pro — bientôt ».
  Demande les blocs 1 à 5. Ni SIRET, ni médiateur, ni Stripe live.
- **Ouverture avec le plan Pro** : tout, bloc 6 compris.

## 1. Les bloquants

✓ fait · ✗ à faire · « moi » = cette session (kpub-tenancy).

| # | Bloquant | État | Qui |
|---|---|---|---|
| 1 | Fusion de cette PR, déploiement de l'app, mise à jour du checkout du Mac | ✗ | Cowork (fusion) puis qui déploie d'habitude |
| 2 | Migration **072** appliquée en prod | ✗ | Cowork |
| 3 | Deux projets Railway « kairo », chacun avec ses deux services : n'en garder qu'un | ✗ | Ben ou Cowork |
| 4 | E-mails : Resend branché sur Supabase Auth, DKIM vert, gabarits en français | ✗ | Ben |
| 5 | Écran de consentement Google publié (« In production ») | ✗ | Ben |
| 6 | Défi anti-robot : clé Turnstile dans Vercel, puis CAPTCHA activé dans Supabase | ✗ | Ben (+ kpub-ops : une ligne dans `deploy.sh`) |
| 7 | Worker de notation : clé Anthropic collée, plafond de dépense posé chez Anthropic, `KAIRO_SPEND_CAP_USD` relevé (0 aujourd'hui d'après la note Railway du vault : aucun appel payant) | ✗ | Ben |
| 8 | Stripe en prod : soit en live, soit retiré — **jamais en mode test, inscriptions ouvertes** (mode test d'après la note du vault du 08/10) | ✗ | Ben |
| 9 | Sauvegardes nocturnes vertes (rouges les 08 et 09/10) + une restauration essayée | ✗ | Ben |
| 10 | Suivi des erreurs (`SENTRY_DSN`) et sonde de disponibilité | ✗ | Ben |
| 11 | Bascule de l'app sur `app.kairocareer.app` (PR #16) | ✗ en cours | kpub-ops |
| 12 | Plan Pro seulement : SIRET, médiateur, Stripe live, plan Vercel payant | ✗ | Ben |
| 13 | Copilote réservé au propriétaire jusqu'au jalon S4 | ✓ par la 072 (verrou en base) ; rien dans l'app sur main | moi → Cowork applique |
| 14 | Isolation entre comptes, plafonds d'IA, verrou d'inscription | ✓ prouvés par la simulation (77 constats) | moi |

## 2. Ce que cette PR corrige (fait)

Trouvé par l'audit, vérifié dans le code, corrigé, testé. Un commit par sujet.

| Sujet | Avant | Après |
|---|---|---|
| **Stripe** — webhook | Le compte Stripe sert aussi Cortex : une facture payée *ailleurs* avec l'adresse d'un compte Kairo le passait Pro, sans retour | Seuls les événements de Kairo sont appliqués (marque `app=kairo` ou produit `kairo_pro`) ; plus aucun rattachement par e-mail ; seul l'abonnement écrit plan et statut |
| **Stripe** — paiement | Second abonnement possible ; au retour du paiement, l'écran affichait « Free » et reproposait l'essai | Refus (409) d'un compte déjà abonné ; l'écran attend l'activation |
| **IA** — coût non compté | Une réponse tronquée, refusée ou illisible était payée sans entrer dans l'usage : ni plafond du compte, ni plafond global ne la voyaient | Tout appel reçu est compté ; un lot déjà soumis n'est jamais re-soumis ; passes et tentatives bornées |
| **IA** — taille des prompts | Profil et offres privées sans borne en base (le formulaire bornait, pas l'API) | Bornés dans le worker et en base (072), 500 offres privées au plus par compte |
| **Catalogue** | Une offre passant de LinkedIn / Indeed à une page carrière gardait ses « exigences », citations mot pour mot de l'annonce fermée | La base les retire à l'ouverture de l'offre (072) |
| **Connexion** | « conditions d'utilisation » ouvrait les CGV ; un refus de la base affichait « Envoi impossible : {} » ; pas de défi anti-robot | Lien vers les CGU + âge minimal ; messages fixes ; Turnstile prêt (inerte sans clé) |
| **Confidentialité** | Sentry et GitHub (sauvegardes) absents des sous-traitants | Ajoutés (à relire par Ben : adresses) |
| **Sentry** | Les paramètres d'URL partaient dans le contexte (`/capture?text=…`, jeton du lien) | Retirés, testé |
| **Compte tiers** | Réglage « Seuil d'alerte e-mail » sans effet, « ton abonnement Claude Code », fournisseur / tokens / coût / sortie du worker affichés | Masqués ou reformulés ; la Capture ne promet plus l'IA à qui ne l'a pas |
| **Divers** | Pas de `robots.txt` (redirigé vers la connexion) ; adresse e-mail dans les journaux du worker | `robots.txt` ; identifiant court à la place |
| **Procédure** | Suppression / export d'un compte : promis dans les CGU, écrit nulle part | `docs/ACCOUNT-DELETION.md` |

## 3. Pour Cowork

1. **Relire puis appliquer `supabase/migrations/072_opening_guards.sql`.** Additive pour le code
   en service, rejouable, testée sur Postgres local (montée, descente, remontée :
   `scraper/tests/test_opening_guards_db.py`). À tout moment, avant l'ouverture. Une seule
   écriture de données : les exigences des offres *ouvertes* sont vidées (15 lignes en prod le
   09/10 ; donnée dérivée, la passe du propriétaire les recalcule). Retour arrière :
   `supabase/rollback/072_opening_guards_down.sql`.

   Après application :
   ```sql
   select (select count(*) from pg_trigger where tgname like '%\_owner\_only' and not tgisinternal) as verrous_copilote,   -- 7
          (select count(*) from pg_trigger where tgname in ('profile_bounds', 'opportunity_private_bounds')) as bornes,     -- 2
          (select count(*) from public.opportunity where added_by is null and not owner_only and requirements is not null) as exigences_ouvertes,  -- 0
          has_function_privilege('anon', to_regprocedure('public.copilot_task_daily_cap()'), 'execute') as anon_cap;         -- false
   ```
   Puis ouvrir l'app en tant que Ben : Inbox, une fiche, Réglages (enregistrer le profil),
   le copilote — rien ne doit avoir changé pour lui.
2. **Fusionner la PR** (main n'a pas bougé depuis 4f327cd), **déployer l'app**, puis mettre à
   jour le checkout du Mac (`~/Projects/kairo` : le worker `claude-cli` de Ben change aussi).
   Railway redéploie les deux services depuis main tout seul.
3. **Railway** : deux projets « kairo ». Celui du 07/10 (`048a0378…`) tourne sur main, ses deux
   services en succès. Celui du 09/10 10:39 UTC (`5dc4a317…`) a un `kairo-llm-worker` déployé
   et un `kairo-apply` en échec. Deux workers sur la même file ne se marchent pas dessus (prise
   de job atomique) mais l'un des deux projets est en trop — je n'y ai pas touché.
4. **À transmettre à kpub-ops (PR #16)** : ajouter `TURNSTILE_SITE_KEY` à `OPTIONAL_VARS` de
   `deploy.sh` (je n'y touche pas).
5. **À transmettre à kcop-s1 (PR #17)** : la 072 réserve les tables du copilote au propriétaire
   par un trigger à l'insertion. Jalon S4 = section 3 du fichier de retour arrière. Côté app,
   garder `isOwner()` devant chaque écran et chaque route du copilote.
6. **Le jour J**, sur feu vert de Ben : § 5.

## 4. Pour Ben — les clics, dans l'ordre

Aucune clé ne passe par une session : tu les colles toi-même.

### 4.1 E-mails (15 min) — sans cela, personne d'autre que toi ne reçoit de lien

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
7. Vérifier : `scripts/domain/check.sh` tout vert, puis demander un lien depuis `/login` avec
   une adresse qui n'est pas la tienne *après l'ouverture* (avant, seul ton compte en reçoit).
8. Pour l'e-mail de confirmation de commande et les alertes : dans `app/.env.local`,
   `RESEND_API_KEY=…` et `KAIRO_MAIL_FROM=Kairo <bonjour@kairocareer.app>` ; côté GitHub,
   `gh secret set RESEND_API_KEY`, `gh secret set KAIRO_ALERT_TO`,
   `gh variable set KAIRO_ALERT_FROM --body "Kairo <alertes@kairocareer.app>"`.

### 4.2 Google (5 min) — sans cela, « Continuer avec Google » ne marche que pour toi

1. **console.cloud.google.com** → projet du client « Kairo » → *APIs & Services* → *OAuth
   consent screen* (ou *Google Auth Platform* → *Audience*).
2. Vérifier *Branding* : nom « Kairo », domaine autorisé `kairocareer.app`, lien vers la
   politique de confidentialité `https://app.kairocareer.app/legal/confidentialite`, conditions
   `https://app.kairocareer.app/legal/cgu` (les adresses d'après la bascule du § 11).
3. *Publishing status* → **Publish app** → confirmer. Les seuls droits demandés sont l'adresse
   et le profil : pas d'examen des droits à attendre (Google peut demander de valider le logo ;
   sans logo, rien).

### 4.3 Défi anti-robot (10 min) — sans cela, une boucle vide ton quota d'e-mails

L'ordre compte : la clé dans l'app **d'abord**, Supabase **ensuite**. L'inverse casse la connexion.

1. **dash.cloudflare.com** → *Turnstile* → *Add widget* : nom « Kairo », hôtes
   `app.kairocareer.app`, `kairocareer.app`, `kairo-career.vercel.app`, mode *Managed* → noter
   la *Site Key* et la *Secret Key*.
2. `app/.env.local` : `TURNSTILE_SITE_KEY=<site key>` → déployer (une fois la ligne ajoutée à
   `deploy.sh` par kpub-ops). Vérifier : la page `/login` affiche le défi sous le champ.
3. **Supabase** → *Authentication* → *Attack Protection* → *Enable CAPTCHA protection* →
   fournisseur *Turnstile* → coller la *Secret Key* → *Save*.
4. Tout de suite après : te connecter par lien **et** par Google. Si l'un des deux échoue,
   désactiver le CAPTCHA dans Supabase (retour immédiat à l'état d'avant) et me le dire.

### 4.4 Worker de notation (10 min) — sans cela, un inscrit reste sur « Notation en cours »

1. **railway.com** → garder UN projet « kairo » (§ 3.3) → service `kairo-llm-worker` →
   *Variables* : `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`,
   `ALLOWED_EMAIL` (ton adresse), `KAIRO_SPEND_CAP_USD=50`. Détail : `docs/LLM-WORKER.md`.
2. **console.anthropic.com** → *Settings* → *Limits* → *Spend limits* → limite mensuelle à
   **60 $**. C'est le seul plafond que le code ne peut pas contourner par un bug.
3. Service `kairo-apply` : laisser `KAIRO_APPLY_SEND_ENABLED` absent (aucun envoi de
   candidature par le cloud à l'ouverture).
4. Vérifier : *Deployments* → dernier en *Success*, *Logs* → une ligne « plafond global
   50.00 $ / mois ».

### 4.5 Stripe — choisir AVANT d'ouvrir

En mode test, la carte `4242 4242 4242 4242` donne le plan Pro à n'importe qui, gratuitement.

1. Connecté à l'app, ouvrir `/api/billing/diag` : la ligne `"live"` dit le mode de la clé posée.
2. **Ouverture gratuite** : si `live` est `false`, retirer `STRIPE_SECRET_KEY`,
   `STRIPE_WEBHOOK_SECRET` et `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` de `app/.env.local` et de
   Vercel (*Settings* → *Environment Variables*), redéployer. Le bouton devient « Pro — bientôt ».
3. **Ouverture avec le Pro** : § 4.8.

### 4.6 Sauvegardes (10 min) — rouges depuis le 08/10

1. `age-keygen -o ~/kairo-backup.key` → garder ce fichier hors du Mac aussi (gestionnaire de
   mots de passe) : sans lui, aucune sauvegarde ne se relit.
2. `gh variable set BACKUP_AGE_RECIPIENT --body "age1…"` (la clé publique affichée).
3. Supabase → *Project Settings* → *Database* → *Connection string* → *URI* (*Session pooler*)
   → copier, remplacer le mot de passe → `gh secret set SUPABASE_DB_URL` puis coller.
4. `gh workflow run backup.yml` → `gh run watch` : vert.
5. Une fois : la restauration de `docs/BACKUP.md` dans un projet Supabase jetable.
6. `gh secret set ANTHROPIC_API_KEY` : pour la veille hebdomadaire des modèles (pas pour l'ouverture).

### 4.7 Voir quand ça casse (10 min)

1. **sentry.io** → compte, *Data Storage Location : European Union* → projet « kairo »
   (Next.js) → copier le DSN → `SENTRY_DSN=…` dans `app/.env.local` → déployer. Alertes : « à la
   première occurrence », vers ton adresse.
2. **uptimerobot.com** → *New monitor* → HTTP(s), `https://app.kairocareer.app/login`, toutes
   les 5 minutes, alerte par e-mail.

### 4.8 Plan Pro seulement

1. **SIRET** : dès réception, me le donner (une ligne dans `app/src/lib/legal.ts`).
2. **Médiateur de la consommation** : adhérer (CM2C ou SMP, 30 à 50 € pour trois ans), me donner
   nom, adresse et site : les mentions et les CGV affichent encore « [À COMPLÉTER PAR BEN] ».
3. **Stripe** : activer le compte live au nom de l'EI, puis
   `bash scripts/setup-stripe-live.sh --site https://app.kairocareer.app`. Dans le dashboard :
   *Settings* → *Public details* → URL des conditions = `…/legal/cgv` ; *Billing* → e-mail de
   rappel de fin d'essai activé.
4. **Vercel** : *Settings* → *Billing* → passer en **Pro** (20 $/mois). L'offre Hobby interdit
   l'usage commercial.
5. Accepter les contrats de sous-traitance (un clic par console) : Vercel, Supabase, Railway,
   Resend, Anthropic, Google, Stripe, Sentry, GitHub.
6. Relecture des pages légales par un juriste (`docs/LEGAL-TODO.md` § 6), recommandée.

## 5. Le jour J

Sur feu vert explicite de Ben, toutes les lignes ✗ du § 1 passées.

1. Cowork : `update public.kairo_config set signup_open = true;` — la base d'abord.
2. `KAIRO_SIGNUP_OPEN=1` dans `app/.env.local`, puis `./deploy.sh` (la variable n'est lue qu'au
   déploiement).
3. Essai réel avec une adresse qui n'est pas celle de Ben : lien reçu → `/bienvenue` → profil →
   « Notation en cours » → notes dans l'Inbox en quelques minutes. Puis, côté base :
   ```sql
   select u.email, p.onboarded_at is not null as accueil, j.status, j.last_error,
          (select count(*) from public.opportunity_user ou where ou.user_id = u.id and ou.score is not null) as notes,
          (select coalesce(sum(cost_usd), 0) from public.llm_usage lu where lu.user_id = u.id) as cout_usd
     from auth.users u
     left join public.profile p on p.user_id = u.id
     left join public.llm_job j on j.user_id = u.id
    where u.id <> public.kairo_owner_id();
   ```
4. Surveiller la première semaine : Sentry, Resend → *Emails* (100 par jour sur l'offre
   gratuite), et la dépense du mois, tous comptes confondus : `select public.llm_spend_usd(date_trunc('month', now()), null);`.

**Refermer** — deux gestes qui ne font pas la même chose (vérifié par la simulation) :
- `update public.kairo_config set signup_open = false;` : plus de nouveaux comptes ; les
  inscrits continuent d'entrer.
- retirer `KAIRO_SIGNUP_OPEN` et redéployer : plus personne n'entre sauf Ben, inscrits compris
  (leurs données restent).

## 6. La simulation d'inscription

`scripts/opening/run.sh` monte tout en local — Postgres + toutes les migrations, PostgREST, un
faux Supabase Auth qui crée les comptes à travers le vrai verrou d'inscription, l'app compilée
servie deux fois (inscriptions fermées / ouvertes), le vrai worker `sdk` devant un modèle
factice — puis déroule le parcours d'un compte tiers au navigateur. Rien ne sort de la machine.

Résultat du 09/10 sur le code de cette PR : **77 constats sur 77 conformes**
(`docs/opening-simulation/rapport.md`, captures à côté).

| Étape | Ce qui est prouvé |
|---|---|
| Fermé (aujourd'hui) | un tiers est refusé par l'app avant tout envoi ; app ouverte mais base fermée, la base refuse la création du compte ; Ben entre toujours |
| Inscription | lien reçu, à usage unique, arrivée sur `/bienvenue` ; aucune page n'est accessible avant le profil |
| Profil | enregistré pour le compte ; première notation enfilée (`rescore`, backend `sdk`) ; l'Inbox dit « Notation en cours », pas « Inbox zéro » |
| Premier scan | 40 offres lues au plus, usage journalisé (0,0011 $), aucune offre réservée à Ben ; le prompt porte le profil du compte, rien de Ben |
| Plafonds d'IA | plafond global à 0 $ : aucun appel ; ensuite 10 offres par jour, en lot ; quota épuisé : le job attend demain ; redemander en boucle ne crée rien |
| Abus | Pro en base, job `claude-cli`, usage effacé ou négatif, limite de débit relevée, profil de 50 000 caractères, 500 mots-clés : tout refusé |
| Isolation | 32 tables et vues et 32 fonctions balayées avec le jeton du compte : rien de Ben ; 11 écritures sur ses données sans effet ; son empreinte identique avant et après |
| Offre qui s'ouvre | elle devient visible sans les exigences ni la description lues sur la source fermée |
| Refermer | les deux gestes du § 5 |

Non couvert par la simulation, vérifié autrement : Storage (politiques de la 050, tests SQL),
Stripe (tests unitaires du webhook), Google OAuth et l'envoi réel d'e-mails (réglages de
console, § 4).

Relancer : `POSTGREST_BIN=/chemin/postgrest scripts/opening/run.sh` (≈ 3 minutes).

## 7. Connu, non bloquant

- **Un seul worker de notation, séquentiel** : au-delà d'une vingtaine de comptes avec un lot
  en cours, une première notation peut attendre plusieurs minutes derrière les autres. À
  reprendre si l'ouverture marche (servir d'abord les premières notations).
- **Ordre des événements Stripe** : deux événements d'abonnement arrivés dans le désordre
  laissent le dernier écrit. Rare ; le remède est de relire l'abonnement chez Stripe à chaque
  événement.
- **Pas de plafond de volume par compte** hors offres privées (candidatures, contacts, journal) :
  surveiller la taille de la base.
- **`profile_save`, `apply_job`, `account_export`** : règles de débit définies, non branchées
  (`docs/ABUSE-LIMITS.md`). La dépense est tenue autrement (un job ouvert par compte, budget
  décidé par le worker, 40 essais par jour en base).
- **Alertes e-mail** : au seul propriétaire ; le réglage est masqué aux autres comptes.
- **Capture du Réseau** : la lecture par l'IA (Gemini) reste réservée au propriétaire ; un autre
  compte obtient une fiche minimale, et c'est dit. L'ouvrir = une décision (quota, clé payante).
- **Suppression de compte** : à la main (`docs/ACCOUNT-DELETION.md`), pas de bouton.
- **Contrastes** : annoncés ≥ 4,5 dans `DESIGN.md`, non remesurés par cet audit.
