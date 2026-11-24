# Limites d'abus

Trois étages. Chacun couvre ce que les autres ne voient pas.

## 1. Avant toute session : inscription et demande de lien

Rien de tout cela n'est dans le code : ce sont des réglages.

**Supabase → Authentication**
- *Rate Limits* : e-mails envoyés par heure (voir `docs/EMAIL.md`), un lien par adresse toutes les 60 s (défaut), inscriptions et connexions par IP (défaut 30 par 5 min).
- *Attack Protection → CAPTCHA* : **Cloudflare Turnstile**, à activer à l'ouverture. Gratuit, sans puzzle dans la plupart des cas. Le formulaire de `/login` pose le jeton dès que `TURNSTILE_SITE_KEY` est définie (`app/src/lib/captcha.ts`) : la clé dans l'app **d'abord**, le CAPTCHA de Supabase **ensuite** — l'inverse casse la connexion (`docs/OPENING-CHECKLIST.md` § 4.3).
- *Email* : « Confirm email » activé ; fournisseurs d'adresses jetables non bloqués au départ (à revoir si l'abus apparaît).

**Vercel → Firewall**
- Une règle de limitation : `POST /login` et `POST /api/*`, 60 requêtes par minute et par IP, action « Rate limit ». Elle arrête une rafale avant qu'elle n'atteigne une fonction.
- *Bot Protection* en mode journal d'abord, puis défi si le trafic automatisé pèse.

## 2. Par compte : la cadence (migration 071)

`public.rate_limit_hit('<action>')`, appelée par la route serveur après l'authentification et avant le travail coûteux (`app/src/lib/rate-limit.ts`). Plafonds dans la table `rate_limit_rule` :

| Action | Plafond | Branchée dans |
|---|---|---|
| `capture` | 30 par heure | `/api/reseau/extract` |
| `capture_job` | 30 par heure | RPC `capture_job_enqueue` (migration 115) : note mise en file — bornée en base, un appel direct de la RPC n'y échappe pas |
| `scan` | — | route supprimée le 16/11/2026 : le scan est automatique (Railway `kairo-scan`), plus de déclenchement depuis l'app |
| `billing_checkout` | 10 par heure | `/api/billing/checkout` |
| `billing_portal` | 20 par heure | `/api/billing/portal` |
| `llm_enqueue` | 30 par heure | `saveProfile` (`app/src/lib/data-actions.ts`) ; l'appel direct de la RPC ne passe pas par elle — un seul job ouvert par compte, budget décidé par le worker |
| `rerank` | 20 par heure | DANS la RPC `llm_job_enqueue('rerank')` (migration 100), pas dans une route : l'appel direct est borné aussi. Compté seulement quand un job naît ; un job déjà ouvert est rendu tel quel. Aucune IA : la borne protège le worker, pas un budget |
| `apply_job` | 20 par heure | à brancher par le chantier 3 (essai, envoi) |
| `profile_save` | 60 par heure | à brancher par les chantiers 1 et 3 |
| `account_export` | 3 par jour | à brancher par le chantier 4 (export, suppression) |
| `source_request` | 10 par heure | `followCompany` (`app/src/lib/data-actions.ts`), migration 095 ; en base, dix demandes EN ATTENTE au plus par compte (`source_request_cap`), et le worker en traite cinq par passe |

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
- `/lecture/<nom>` (24/11/2026, chantier fluidité) : les lectures que les écrans lancent seuls, hors de la file des actions serveur. Liste fermée de lectures (`app/src/lib/read-registry.ts`, aucune écriture), session et paywall (402) comme une action, même origine exigée, 16 Ko d'arguments au plus. Hors de `/api/*` exprès : la règle du pare-feu (60 POST par minute et par IP) ne comptait pas les actions serveur qu'elles remplacent, et ouvrir une fiche en fait quatre — un campus derrière une seule adresse l'atteindrait.
- `/api/scan` : propriétaire seul. Avant le lancement public, tout compte connecté aurait pu relancer le scraper sur le compte GitHub de Ben.
- `/api/billing/webhook` : signature Stripe.
