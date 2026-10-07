# Limites d'abus

Trois étages. Chacun couvre ce que les autres ne voient pas.

## 1. Avant toute session : inscription et demande de lien

Rien de tout cela n'est dans le code : ce sont des réglages.

**Supabase → Authentication**
- *Rate Limits* : e-mails envoyés par heure (voir `docs/EMAIL.md`), un lien par adresse toutes les 60 s (défaut), inscriptions et connexions par IP (défaut 30 par 5 min).
- *Attack Protection → CAPTCHA* : **Cloudflare Turnstile**, à activer à l'ouverture. Gratuit, sans puzzle dans la plupart des cas. Demande un jeton posé par le formulaire de `/login` : le champ est à ajouter par le chantier 1 dans son formulaire d'inscription (`options.captchaToken`), et `challenges.cloudflare.com` à autoriser dans la CSP (`script-src`, `frame-src`). Sans cela, un script peut faire envoyer des liens de connexion à des adresses arbitraires et épuiser les 100 e-mails par jour de Resend.
- *Email* : « Confirm email » activé ; fournisseurs d'adresses jetables non bloqués au départ (à revoir si l'abus apparaît).

**Vercel → Firewall**
- Une règle de limitation : `POST /login` et `POST /api/*`, 60 requêtes par minute et par IP, action « Rate limit ». Elle arrête une rafale avant qu'elle n'atteigne une fonction.
- *Bot Protection* en mode journal d'abord, puis défi si le trafic automatisé pèse.

## 2. Par compte : la cadence (migration 071)

`public.rate_limit_hit('<action>')`, appelée par la route serveur après l'authentification et avant le travail coûteux (`app/src/lib/rate-limit.ts`). Plafonds dans la table `rate_limit_rule` :

| Action | Plafond | Branchée dans |
|---|---|---|
| `capture` | 30 par heure | `/api/reseau/extract` |
| `scan` | 4 par heure | `/api/scan` (réservée au propriétaire) |
| `billing_checkout` | 10 par heure | `/api/billing/checkout` |
| `billing_portal` | 20 par heure | `/api/billing/portal` |
| `llm_enqueue` | 30 par heure | à brancher par le chantier 2 (mise en file d'un job) |
| `apply_job` | 20 par heure | à brancher par le chantier 3 (essai, envoi) |
| `profile_save` | 60 par heure | à brancher par les chantiers 1 et 3 |
| `account_export` | 3 par jour | à brancher par le chantier 4 (export, suppression) |

Brancher une action :

```ts
const limit = await rateLimit(sb, "llm_enqueue");
if (!limit.allowed) return tooManyRequests(limit.retryAfter);
```

Changer un plafond : `update public.rate_limit_rule set max_hits = … where scope = '…'` (par Cowork), sans redéploiement. Une action nouvelle : une ligne dans la table et dans le type `RateScope`.

Propriétés prouvées par `scraper/tests/test_public_launch_ops_db.py` : un compteur par compte, aucune lecture ni réglage direct par un compte, refus sans session, remise à zéro à la fenêtre suivante. Si la base ne répond pas, la requête passe et `rate_limit.unavailable` est journalisé.

## 3. Par plan : le volume

Les quotas mensuels d'IA (`llm_quota`, `scoring/plans.py`) et le plafond de dépense global (`KAIRO_SPEND_CAP_USD`) sont l'affaire du chantier 2. La cadence ci-dessus ne les remplace pas : elle empêche qu'un quota soit consommé en une minute par une boucle.

## Autres garde-fous en place

- `/api/client-error` (publique) : même origine exigée, 2 Ko au plus, 30 rapports par minute et par instance.
- `/api/scan` : propriétaire seul. Avant le lancement public, tout compte connecté aurait pu relancer le scraper sur le compte GitHub de Ben.
- `/api/billing/webhook` : signature Stripe.
