# Lien de connexion et antivirus de messagerie (02/11/2026, branche `lien-scanner`)

## Incident du 29/10

Un ami de Ben (adresse @epfl.ch, Microsoft 365) ne pouvait pas se connecter. Les journaux de
Supabase Auth (lus le 02/11) :

| UTC | Requête | IP | Lecture |
|---|---|---|---|
| 23:01:19 | `POST /otp` (inscription demandée) | 34.244.157.86 | Vercel dub1 (action `sendMagicLink`) |
| 23:02:14 | `POST /verify` → `user_signedup`, `login` | 54.247.212.233 | **Vercel dub1** : notre `GET /auth/confirm` appelait `verifyOtp` |
| 23:02:38 | `POST /otp` (second lien) | 34.244.157.86 | Vercel |
| 23:02:53 | `POST /verify` → `login` | 54.247.212.233 | Vercel, **15 s après l'envoi** |
| 23:04:20 | `GET /authorize?provider=google`, redirect_to `…/auth/callback` | 185.25.194.148 | le navigateur de la personne |
| — | aucun `/callback` | | jamais revenu de Google |

Le gabarit mène déjà à `/auth/confirm?token_hash=…` (pas au `/verify` de Supabase). Ce n'est
donc pas Supabase qui a consommé le jeton, c'est **notre route** : son GET appelait `verifyOtp`
dès que l'antivirus de la messagerie ouvrait le lien. Les deux `POST /verify` viennent d'AWS
eu-west-1, c'est-à-dire de nos fonctions Vercel (dub1), pas du scanner. Quand la personne a cliqué,
le jeton avait déjà servi : `/login?error=invalid`.

**Google** : l'adresse de retour était acceptée (GoTrue n'inscrit `redirect_to` dans `referer`
que si elle figure dans la liste autorisée). Mais aucun `/callback` n'a suivi : le navigateur n'est
jamais revenu de Google vers Supabase. PKCE, cookie, `/auth/callback` et paywall ne sont donc pas
en cause, ils viennent tous après. Le parcours s'arrête chez Google. Trois causes probables, à
confirmer auprès de la personne :

1. un navigateur intégré (Outlook, Teams), où Google répond « 403 disallowed_useragent » ;
2. pas de compte Google pour une adresse @epfl.ch (l'EPFL est sur Microsoft 365) ;
3. un abandon devant un écran Google qui affiche `ealoldcwufvzytyhonpi.supabase.co`, en attendant
   le domaine personnalisé de Supabase Auth (décision du 27-28/10).

## Ce qui change (aucune migration)

- **`/auth/confirm` ne consomme plus rien.** C'est une page « Se connecter à Kairo » à un seul
  bouton (`app/src/app/auth/confirm/page.tsx`, `noindex`, référent `same-origin`). Seul le POST
  de ce bouton, vers `/auth/verify` (`route.ts`, POST seulement, 405 sinon), appelle `verifyOtp`
  (`token_hash`) ou l'échange PKCE (`code`, ancienne forme). Ce POST vérifie qu'il vient de la
  même origine : l'hôte d'`Origin` doit être `x-forwarded-host` / `host`, et un `Origin: null`
  est refusé. Les réponses sont des 303 relatifs. Ce qui suit la connexion ne change pas :
  verrou d'inscription, source de l'inscription (`lib/auth-session.ts`), retour vers le
  consentement OAuth, `next` en liste blanche (chemin de l'app seulement, ni `/auth`, ni
  `/login`, ni `/api`), paywall au middleware.
- **Repli par code.** Les gabarits (`supabase/templates/`) portent le lien ET `{{ .Token }}`.
  Sur `/login`, « J'ai déjà un code » ouvre le champ, qui s'ouvre aussi seul après l'envoi et
  après un lien refusé. L'action `verifyEmailCode` appelle `verifyOtp({ email, token, type:
  "email" })` avec les mêmes verrous, puis fait une navigation COMPLÈTE (`window.location`) : un
  `redirect()` d'action rendrait `/` dans la même requête, sans le middleware, donc sans le
  paywall (trouvé par l'e2e).
- **Messages** (`lib/login-errors.ts`) : `used` (« Ce lien a déjà été utilisé (souvent par
  l'antivirus de ta messagerie) ou a expiré. Entre le code du dernier e-mail reçu, ou demande un
  nouveau lien. »), `invalid`, `rate`, `unavailable`. Supabase ne distingue pas « déjà servi »
  de « expiré » (403 `otp_expired` dans les deux cas), d'où la phrase double.
- **Navigateur intégré** (`lib/in-app-browser.ts`) : sur `/login`, un avertissement au-dessus de
  « Continuer avec Google » quand le User-Agent est une vue intégrée (WKWebView sans jeton
  `Safari/`, WebView Android `; wv)`, applications nommées). Le bouton reste actif : ce n'est
  qu'un indice.
- **Champs contrôlés** : React 19 vide les champs d'un formulaire après une action, ce qui
  effaçait l'adresse et bloquait le code sur `required` (trouvé par l'e2e).
- **Gabarits posés par script** : `node scripts/auth/email-templates.mjs` (lecture seule :
  gabarits, longueur du code, Site URL, Redirect URLs, Google activé) ; `--apply` copie
  l'existant dans `~/kairo-auth-templates-…json`, pose, relit ; `--restore <copie>`. Jeton
  `SUPABASE_ACCESS_TOKEN` fourni par Cowork, jamais écrit nulle part. Le script fixe aussi
  `mailer_otp_length` à 6, le nombre de chiffres que l'e-mail annonce (l'app accepte de 6 à 10).

## Mise en service

1. Fusion, puis déploiement de l'app. Le lien des e-mails ne change pas de forme : dès ce
   déploiement, un antivirus ne consomme plus rien, même avec les anciens gabarits.
2. **Ensuite** (sinon l'e-mail parle d'un code que l'ancienne page ne sait pas lire) :
   `SUPABASE_ACCESS_TOKEN=… node scripts/auth/email-templates.mjs`, puis la même commande avec
   `--apply`.
3. Ben, de bout en bout : demander un lien vers une adresse Outlook / Microsoft 365, attendre une
   minute (le scanner passe), cliquer puis « Se connecter ». Et refaire avec le code seul.

## Vérifié

- `npm test` (dont `auth-link.test.mts` : 20 tests, contrat gabarits ↔ page), `tsc`, `eslint`,
  `next build`.
- E2E `app/e2e/auth-link/scanner.e2e.mjs` (faux Supabase `fake-supabase.mjs`, `next dev`,
  Chrome) : 7 scénarios verts.
  1. Le scanner fait un GET simple puis passe dans un navigateur qui exécute la page : 0
     `verify`. La personne double-clique ensuite depuis un AUTRE navigateur (un seul `verify`) et arrive sur
     `/abonnement` (paywall), avec la source enregistrée.
  2. Lien rouvert : « déjà été utilisé », le code s'ouvre.
  3. Code après le scanner : faux code refusé, bon code (« 123 456 ») accepté.
  4. POST d'un autre site → 403 sans toucher au jeton ; GET → 405 ; `next=//evil` → `/`.
  5. Google, compte neuf : `authorize` (redirect_to `…/auth/callback`) → `callback` → PKCE
     vérifié (code verifier relu) → `/` → `/abonnement`, source enregistrée.
  6. WKWebView : avertissement affiché ; Safari : rien.
  7. Lien vide → `invalid`, erreur Supabase dans l'adresse → `used`.
- Captures 1440 / 390, deux thèmes : `captures/`.

Lancer l'e2e : `cd app && PLAYWRIGHT=<…>/node_modules/playwright/index.mjs node
e2e/auth-link/scanner.e2e.mjs [--shots <dossier>]` (ports 3093 et 54480 libres). Hors CI :
Playwright n'est pas une dépendance de l'app.

## Limites

- Un antivirus qui CLIQUE sur les boutons (rare, quelques bacs à sable) consommerait encore le
  jeton. Le code du même e-mail meurt avec lui, il faut alors demander un nouveau lien.
- La vérification du code passe par le serveur : le plafond « Token verifications » de Supabase
  (par IP) compte les IP de Vercel, pas celles des personnes. Il protège contre l'essai de tous
  les codes, mais une rafale pourrait gêner les autres pendant quelques minutes. Si ça arrive :
  limite par adresse côté app.
- Google ne dit jamais à l'app pourquoi la personne n'est pas revenue. L'avertissement « navigateur
  intégré » ne couvre que la cause 1.
