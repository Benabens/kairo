# Domaine kairocareer.app — enregistrements DNS et branchement

Domaine acheté chez **Spaceship** ; le DNS reste chez Spaceship (pas de changement de serveurs de noms).
Adresse principale : `https://kairocareer.app` (sans `www`). État à tout moment : `scripts/domain/check.sh` (lecture seule).

**Où on en est (06/10/2026)** : site fait (étapes 1 et 2, partie site ; Redirect URLs Supabase). Restent : Resend (étapes 1 e-mail et 3), Google, Stripe (étape 4), bascule de l'app (étape 5).

## 1. Enregistrements à créer dans Spaceship (Advanced DNS)

### Site (Vercel) — fait le 06/10/2026

| Type | Hôte | Valeur | TTL |
|---|---|---|---|
| A | `@` | `216.198.79.1` | 30 min |
| CNAME | `www` | `cfd2528c51f4282e.vercel-dns-017.com` | 30 min |

Ce sont les valeurs que Vercel recommande pour CE domaine (écran *Domains* du projet), pas les valeurs génériques `76.76.21.21` / `cname.vercel-dns.com`. Aucun enregistrement de parking n'était posé par Spaceship.

### E-mail (Resend, région Irlande `eu-west-1`)

| Type | Hôte | Valeur | Priorité | TTL |
|---|---|---|---|---|
| MX | `send` | `feedback-smtp.eu-west-1.amazonses.com` | 10 | 30 min |
| TXT | `send` | `v=spf1 include:amazonses.com ~all` | — | 30 min |
| TXT | `resend._domainkey` | **la clé DKIM affichée par Resend** (commence par `p=MIG…`) | — | 30 min |
| TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:abensur.benjamin@gmail.com` | — | 30 min |

- La clé DKIM est propre au domaine : elle n'existe qu'une fois le domaine ajouté dans Resend (étape 3). C'est la seule valeur qui ne peut pas être écrite ici d'avance.
- Créer le domaine Resend en région **Ireland (eu-west-1)** : sinon l'hôte du MX change (`us-east-1`).
- Le MX est posé sur `send`, pas sur `@` : il ne sert qu'aux retours d'envoi. Aucune boîte `@kairocareer.app` n'est créée ; les réponses vont à l'adresse de contact (Reply-To).
- DMARC démarre en `p=none` (observation). À durcir en `p=quarantine` après deux semaines de rapports propres.
- Spaceship ajoute le nom de domaine tout seul : saisir `send`, pas `send.kairocareer.app`.

## 2. Vercel — fait le 06/10/2026

`kairocareer.app` et `www.kairocareer.app` (redirection 308 vers l'apex) sont sur le projet `app`, certificat émis. Pour mémoire :

1. Projet `app` → Settings → Domains → ajouter `kairocareer.app` **et** `www.kairocareer.app` ; régler `www` en *Redirect to* `kairocareer.app` (308).
2. Attendre « Valid Configuration » et le certificat (quelques minutes). `.app` impose HTTPS (HSTS préchargé) : rien ne s'affiche tant que le certificat n'est pas émis.
3. Ne pas retirer `kairo-career.vercel.app` ni `app-liart-one-13.vercel.app` : c'est l'app qui les redirige (étape 5).

## 3. Resend

1. Domains → Add domain → `kairocareer.app`, région Ireland. Copier la clé DKIM dans Spaceship (tableau ci-dessus), puis *Verify*.
2. Créer une clé API « Kairo » limitée à l'envoi (*Sending access*) sur ce domaine. Ben la colle : Supabase (étape 4) et secret GitHub `RESEND_API_KEY`.
3. Suite (SMTP de Supabase, expéditeurs, plafonds) : `docs/EMAIL.md`.

## 4. Supabase Auth, Google, Stripe, GitHub

**Supabase → Authentication → URL Configuration** — Redirect URLs faites le 06/10/2026 ; le Site URL reste sur `kairo-career.vercel.app` jusqu'à l'étape 5
- Site URL : `https://kairocareer.app` (à basculer avec l'étape 5)
- Redirect URLs, à AJOUTER : `https://kairocareer.app/auth/confirm`, `https://kairocareer.app/auth/callback`.
- Garder pendant la transition celles de `kairo-career.vercel.app`, `app-liart-one-13.vercel.app` et `http://localhost:3005` (un lien déjà envoyé doit aboutir là où il a été demandé).

**Google Cloud → client OAuth « Kairo »**
- Origines JavaScript autorisées : ajouter `https://kairocareer.app`. L'URI de redirection ne change pas (c'est celle de Supabase).
- Écran de consentement : domaine autorisé `kairocareer.app`, page d'accueil `https://kairocareer.app`, confidentialité `https://kairocareer.app/legal/confidentialite`, conditions `https://kairocareer.app/legal/cgv`.
- **Bloquant pour l'ouverture** : l'écran est en statut « Test » (`docs/AUTH-GOOGLE.md`). Tant qu'il n'est pas publié (« In production »), seuls les *Test users* peuvent se connecter avec Google. Les portées demandées (e-mail, profil) ne déclenchent pas la vérification longue de Google.

**Stripe**
- Developers → Webhooks : nouveau point de terminaison `https://kairocareer.app/api/billing/webhook` (mêmes événements que l'actuel). Nouveau secret de signature → Ben met à jour `STRIPE_WEBHOOK_SECRET`. Supprimer l'ancien point seulement après un événement reçu sur le nouveau.
- Paramètres publics de l'entreprise et du portail client : site web, liens CGV / confidentialité en `kairocareer.app`.
- Les URLs de retour du paiement et du portail suivent l'adresse d'où part la demande : rien à changer dans le code.

**GitHub (dépôt Benabens/kairo)**
- `gh variable set KAIRO_APP_URL --body https://kairocareer.app` (liens des e-mails d'alerte) — fait le 06/10/2026.
- `gh variable set KAIRO_ALERT_FROM --body "Kairo <alertes@kairocareer.app>"` une fois le domaine Resend vérifié.

## 5. Bascule de l'app (un commit, un déploiement)

Dans `deploy.sh` :

```bash
PROD_SITE_URL="https://kairocareer.app"
LEGACY_SITE_URLS=("https://kairo-career.vercel.app" "https://app-liart-one-13.vercel.app")
LEGACY_REDIRECT_HOSTS="kairo-career.vercel.app,app-liart-one-13.vercel.app"
```

et `SITE_URL` dans `app/src/lib/legal.ts`. Puis `./deploy.sh` depuis un worktree propre : il pose `NEXT_PUBLIC_SITE_URL` et `KAIRO_LEGACY_HOSTS`, vérifie la nouvelle adresse et contrôle que les anciennes répondent **308** vers elle.

Ce que fait la redirection (`app/src/lib/canonical-host.ts`) : toute navigation sur une ancienne adresse part vers la même page de `kairocareer.app`. Les appels `/api/*` et `/auth/*` ne sont pas redirigés : un webhook Stripe encore branché sur l'ancienne adresse et un lien de connexion déjà envoyé continuent d'aboutir.

Conséquence pour Ben : une session est liée à l'adresse ; il se reconnecte une fois sur `kairocareer.app`. Le raccourci installé sur l'iPhone (PWA) est à réinstaller depuis la nouvelle adresse.

## Ordre et retour arrière

1 → 2 → 3 → 4 peuvent se faire sans toucher à l'app : `kairocareer.app` sert alors le même déploiement, sans redirection. L'étape 5 seule change le comportement. Retour arrière : remettre les trois lignes de `deploy.sh` et redéployer ; les enregistrements DNS peuvent rester.
