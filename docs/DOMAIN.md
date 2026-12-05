# Adresses de Kairo — DNS et branchement

Décision de Ben du 08/10/2026 :

| Adresse | Sert | Projet Vercel |
|---|---|---|
| `https://app.kairocareer.app` | **l'application** (adresse principale) | `app` |
| `https://kairocareer.app` (+ `www`) | **la landing** | `kairo-stage` |
| `kairo-career.vercel.app`, `app-liart-one-13.vercel.app` | anciennes adresses de l'app : redirigent (308) vers `app.kairocareer.app` depuis la bascule du 09/10 | `app` |

`kairocareer.app` n'est **jamais** une ancienne adresse de l'app : elle n'entre ni dans `LEGACY_SITE_URLS` ni dans `LEGACY_REDIRECT_HOSTS`.

Domaine acheté chez **Spaceship**, DNS chez Spaceship. État à tout moment : `scripts/domain/check.sh` (lecture seule).

**E-mail, vérifié le 05/12/2026** (en-têtes d'un vrai envoi reçu par Gmail) : DKIM `pass` (`d=kairocareer.app`,
`s=resend`), SPF `pass` (enveloppe `rsend.kairocareer.app`, Amazon SES eu-west-1), DMARC `pass` mais en
**`p=none` sans `rua`** (`_dmarc` = `v=DMARC1; p=none;`) : rien n'est bloqué, aucun rapport ne revient. À faire par Ben
dans Spaceship (pas d'accès API au DNS) : `_dmarc` → `v=DMARC1; p=quarantine; rua=mailto:ben@kairocareer.app; adkim=r; aspf=r`
(l'alignement passe déjà : DKIM signé par le domaine même). Les avertissements « Resend absent » plus bas datent du 09/10.

**Où on en est (09/10/2026)** : **la bascule est faite** (PR #16, main `9c60300`, déployée le 09/10). `check.sh` est vert sur les blocs DNS, App et Landing : CNAME `app`, `/login` 200, certificat, les deux anciennes adresses en 308, landing en 200. Restent, côté consoles :
- **Resend** (§ 1 et § 3) : domaine à créer, 4 enregistrements DNS absents (SPF, MX, DKIM, DMARC) — seuls points rouges de `check.sh` ;
- **Google** (§ 4) : origine `https://app.kairocareer.app` sur le client « Kairo », écran de consentement à publier ;
- **Supabase** (§ 4) : retirer des Redirect URLs les entrées `https://kairocareer.app/…` (la landing) ;
- **Stripe live** (§ 4) : avec l'ouverture (`docs/OPENING-CHECKLIST.md`, PR #20) ;
- **Ben** : se reconnecter une fois sur la nouvelle adresse, réinstaller le raccourci de l'iPhone ;
- **Landing** : ses boutons et liens légaux visent encore `kairo-career.vercel.app` (ça marche, en 308) ; à passer à `app.kairocareer.app` à la prochaine publication (`APP_URL` dans `build.mjs`).

## 1. Enregistrements dans Spaceship (Advanced DNS)

### Application

| Type | Hôte | Valeur | TTL | État |
|---|---|---|---|---|
| CNAME | `app` | `cfd2528c51f4282e.vercel-dns-017.com` | 30 min | en place (09/10) |

### Landing (déjà en place, pour mémoire)

| Type | Hôte | Valeur |
|---|---|---|
| A | `@` | `216.198.79.1` |
| CNAME | `www` | `cfd2528c51f4282e.vercel-dns-017.com` |

Ce sont les valeurs que Vercel recommande pour ce domaine (écran *Domains* du projet) ; si Vercel en affiche d'autres, les siennes font foi.

### E-mail (Resend, région Irlande `eu-west-1`) — sur le domaine racine

Les e-mails partent de `…@kairocareer.app` : le domaine Resend est `kairocareer.app`, pas le sous-domaine de l'app.

| Type | Hôte | Valeur | Priorité | TTL |
|---|---|---|---|---|
| MX | `send` | `feedback-smtp.eu-west-1.amazonses.com` | 10 | 30 min |
| TXT | `send` | `v=spf1 include:amazonses.com ~all` | — | 30 min |
| TXT | `resend._domainkey` | **la clé DKIM affichée par Resend** (commence par `p=MIG…`) | — | 30 min |
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:abensur.benjamin@gmail.com` | — | 30 min |

- La clé DKIM n'existe qu'une fois le domaine ajouté dans Resend (§ 3) : seule valeur impossible à écrire d'avance.
- Créer le domaine Resend en région **Ireland (eu-west-1)**, sinon l'hôte du MX change.
- Le MX est posé sur `send` : il ne sert qu'aux retours d'envoi. Aucune boîte `@kairocareer.app` n'est créée.
- DMARC démarre en `p=none` ; à durcir en `p=quarantine` après deux semaines de rapports propres.
- Spaceship ajoute le nom de domaine tout seul : saisir `send`, pas `send.kairocareer.app`.

## 2. Vercel

- Projet `app` : `app.kairocareer.app` ajouté (08/10). Le certificat est émis dès que le CNAME répond. Garder les deux adresses `vercel.app` sur le projet : c'est l'app qui les redirige (§ 5).
- Projet `kairo-stage` : `kairocareer.app` et `www` (landing). Rien à faire ici.

## 3. Resend

1. Domains → Add domain → `kairocareer.app`, région Ireland. Copier la clé DKIM dans Spaceship, puis *Verify*.
2. Créer une clé API « Kairo » limitée à l'envoi sur ce domaine. Ben la colle : Supabase (SMTP) et secret GitHub `RESEND_API_KEY`.
3. Suite : `docs/EMAIL.md`.

## 4. Supabase Auth, Google, Stripe, GitHub

**Supabase → Authentication → URL Configuration**
- Redirect URLs : celles de `app.kairocareer.app` sont posées (08/10). Garder celles des deux adresses `vercel.app` et de `http://localhost:3005` : un lien déjà envoyé doit aboutir là où il a été demandé. Celles de `kairocareer.app` (posées le 06/10, avant le changement de plan) ne servent plus : à retirer.
- **Site URL : `https://app.kairocareer.app`** — annoncé fait par Cowork avant la bascule du 09/10 ; ce réglage ne se relit pas par l'API publique, à contrôler dans la console en cas de lien de connexion qui retombe sur l'ancienne adresse.

**Google Cloud → client OAuth « Kairo »**
- Origines JavaScript autorisées : `https://app.kairocareer.app`. L'URI de redirection ne change pas (c'est celle de Supabase).
- Écran de consentement : domaine autorisé `kairocareer.app` (il couvre le sous-domaine), page d'accueil `https://kairocareer.app`, confidentialité `https://app.kairocareer.app/legal/confidentialite`, conditions `https://app.kairocareer.app/legal/cgu`.
- **Bloquant pour l'ouverture** : l'écran est en statut « Test » (`docs/AUTH-GOOGLE.md`). Tant qu'il n'est pas publié, seuls les *Test users* peuvent se connecter avec Google.

**Stripe**
- Webhook **live** : `https://app.kairocareer.app/api/billing/webhook`. Le script le crée : `bash scripts/setup-stripe-live.sh --site https://app.kairocareer.app`.
- Webhook de **test** : ne pas y toucher. Il reste sur `kairo-career.vercel.app/api/billing/webhook`, qui continue de répondre après la bascule (les `/api` ne sont pas redirigés).
- Paramètres publics et portail client : site `https://kairocareer.app`, CGV et confidentialité sous `https://app.kairocareer.app/legal/…`.

**GitHub (dépôt Benabens/kairo)**
- `KAIRO_APP_URL` (liens des e-mails d'alerte) : `https://app.kairocareer.app` depuis le 09/10.
- `gh variable set KAIRO_ALERT_FROM --body "Kairo <alertes@kairocareer.app>"` une fois le domaine Resend vérifié (remplacé le 24/11/2026 : `kairo@` et `ops@`, `docs/EMAIL.md` § Expéditeurs).

## 5. Bascule de l'app (faite le 09/10/2026)

Gardé comme marche de référence (et pour le retour arrière). Seul écart le 09/10 : pas de `./deploy.sh` (la session n'avait pas `app/.env.local`) mais `vercel deploy --prod` depuis un worktree propre, `NEXT_PUBLIC_SITE_URL` et `KAIRO_LEGACY_HOSTS` posées à la main, contrôles du script refaits un par un.

Les valeurs sont **déjà dans `deploy.sh`** : `PROD_SITE_URL="https://app.kairocareer.app"`, les deux adresses `vercel.app` en anciennes adresses redirigées. Le prochain `./deploy.sh` fait donc la bascule. Il refuse de déployer tant que `app.kairocareer.app` est absent du DNS (garde en tête de script) : sans cela, les anciennes adresses redirigeraient tout le monde vers un nom qui ne répond pas.

Dans l'ordre :
1. `scripts/domain/check.sh` : le bloc « App » est vert (CNAME, `/login` 200, certificat).
2. Vérifier quel commit tourne en prod et que main le contient.
3. Supabase → Site URL → `https://app.kairocareer.app` → Save.
4. `./deploy.sh` depuis un worktree propre : il pose `NEXT_PUBLIC_SITE_URL` et `KAIRO_LEGACY_HOSTS`, déploie, contrôle la nouvelle adresse, les pages légales, le webhook et le 308 des deux anciennes adresses.
5. `scripts/domain/check.sh` : les deux anciennes adresses affichent « → 308 app.kairocareer.app », la landing répond toujours 200.
6. `gh variable set KAIRO_APP_URL --body https://app.kairocareer.app`.
7. Ben se reconnecte une fois sur `https://app.kairocareer.app` (une session est liée à l'adresse) et réinstalle le raccourci de l'iPhone.

Ce que fait la redirection (`app/src/lib/canonical-host.ts`) : toute navigation sur une ancienne adresse part vers la même page de `app.kairocareer.app`. Les appels `/api/*` et `/auth/*` ne sont pas redirigés : un webhook Stripe encore branché sur l'ancienne adresse et un lien de connexion déjà envoyé continuent d'aboutir.

Retour arrière : remettre dans `deploy.sh` `PROD_SITE_URL="https://kairo-career.vercel.app"`, `LEGACY_SITE_URLS=("https://app-liart-one-13.vercel.app")`, `LEGACY_REDIRECT_HOSTS=""`, vider la variable Vercel `KAIRO_LEGACY_HOSTS`, remettre le Site URL Supabase, redéployer. Les enregistrements DNS peuvent rester.

## Lien entre la landing et l'app

La landing renvoie vers `https://app.kairocareer.app/login`. L'app ne sert rien sur `kairocareer.app` : un lien d'e-mail ou un favori doit toujours viser le sous-domaine `app`.
