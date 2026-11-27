# Chantier « e-mails v2 » — un gabarit commun pour les 9 e-mails

Branche `emails-v2`, worktree `worktrees/emails`. Brief : `PROMPT-EMAILS.md` (Cowork, 22/11/2026).
Verdict de Ben (22/11) : « Les mails qu'on reçoit, je suis pas fan de l'UX, faut changer ça. »

## Objectif

Les 9 e-mails de Kairo partent d'UN gabarit : wordmark v9 en PNG, accent de l'app, Outfit avec repli
système, version sombre, 560 px, HTML + texte, une phrase « pourquoi », une action, un pied court, un texte
d'aperçu écrit pour chacun. L'alerte d'offres devient un résumé du jour (5 offres, échéances en tête,
objet sans volume, désinscription en un clic). Les alertes techniques passent sur `ops@`.

## Étape 1 — le labo (ce run) · ÉTAT au 22/11

> Rapport gardé tel quel. Le labo (`emails/src/lab/`, `mockups/emails/`) a été retiré du dépôt à l'étape 2 :
> il reste lisible dans l'historique, commit `38493547`.

| Quoi | État |
|---|---|
| Paquet `emails/` (React Email 1.0.12, render 2.3.1, React 19.2) | fait |
| 3 directions × (alerte, connexion) : `emails/src/lab/directions/{nuit,lettre,fiche}.tsx` | fait |
| Phrase lisible tirée des faits (`emails/src/lab/facts.ts`) | prototype fait |
| Logos PNG 3x tirés du SVG v9 (`npm run lab:logos` → `mockups/emails/assets/`) | fait |
| Labo `mockups/emails/labo-emails.html` (port 8907) : Actuel + A/B/C, Gmail clair / Gmail sombre simulé / iPhone 390, ⤢ nouvel onglet, export | fait, vérifié Playwright 1440 + 390 (0 erreur, 0 débordement) |
| Contrastes : texte ≥ 4,5:1 partout (clair et sombre), logos ≥ 3:1 même inversés | mesuré |
| Envoi réel des 6 e-mails « [labo] » par Resend | **bloqué** : `bwsr kairo` n'injecte pas `RESEND_API_KEY` / `KAIRO_ALERT_TO` (rien n'est parti) ; la session n'a pas le droit de lire les secrets. À lancer par Ben/Cowork : `cd emails && bwsr kairo -- npx tsx src/lab/send.ts` (après avoir mis les deux secrets dans le projet Bitwarden `kairo`, ou avec le `.env` du scraper). Clé d'idempotence : relancer ne double rien pendant 24 h. |
| Domaine pour `ops@` | DNS public : DKIM ✓, DMARC ✓ (`p=none`) ; `scripts/domain/check.sh` marque SPF/MX de `send.` « absents » car ils pointent désormais vers `send.forge.rmta.net` (infra Resend ?). Un domaine vérifié couvre toutes les adresses : `ops@` et `kairo@` ne demandent rien de plus SI Resend affiche toujours le domaine « Verified » — à confirmer dans le tableau de bord (clé requise). |

Choix technique : **React Email** — même langage que l'app (TSX, tokens typés), HTML + texte depuis la même
source, et pré-rendu en gabarits statiques pour Supabase et le scraper Python ; MJML aurait ajouté un second
langage sans rien apporter à une colonne de 560 px.

Pièges vus dans le labo :
- L'app Gmail (iPhone) inverse les couleurs d'un e-mail mais pas ses images : un wordmark encre sur fond
  clair devient invisible. Les logos du gabarit sont donc en accent (clair) / pervenche (Nuit), lisibles sur
  les deux fonds ; le glyphe de la tuile est dessiné en blanc, pas découpé.
- La direction « Nuit » (toujours sombre) est retournée en clair par l'app Gmail sur iPhone. Si Ben la
  choisit, l'étape 2 ajoute le correctif Gmail (`u + .body` + `mix-blend-mode`) et le vérifie sur un vrai
  iPhone.
- Gmail web n'applique jamais de mode sombre aux e-mails ; `prefers-color-scheme` ne joue que dans Apple
  Mail, Outlook macOS/iOS, Hey ; `[data-ogsc]/[data-ogsb]` pour Outlook.com et l'app Outlook.

## Étape 2 — appliquer la direction choisie aux 9 e-mails

Choix de Ben au labo (24/11, `PROMPT-EMAILS-2.md`) : **A · Nuit** ; objet de l'alerte **inchangé**
(« Kairo : N nouvelles offres à S ou plus », N = toutes les offres retenues, 5 listées au plus). Cowork :
service cron `kairo-digest` oui, résumé hebdomadaire de la sentinelle le lundi oui.

### Exécution (24/11) — état

| # | Étape | Exécutant | Critère | État |
|---|---|---|---|---|
| 1 | Rebase sur `origin/main` | moi | propre | fait (6731557b) |
| 2 | `emails/` en production : `src/{tokens,layout,blocks,copy}`, `src/mails/*`, `build.ts` (+ `--check`), tests de rendu ; labo, Lettre, Fiche retirés | moi | `npm test` vert, 9 rendus | fait |
| 3 | Logo PNG servi par l'app : `app/public/logo/email/` (le middleware laisse passer `/logo/`, pas `/email/`) | moi | fichier versionné | fait |
| 4 | Supabase : 3 gabarits régénérés, objets dans `email-templates.mjs` (pas de `--apply`) | moi | `auth-link.test.mts` vert | fait |
| 5 | App : reçu Pro HTML + texte (prochaine échéance), désinscription (`/desinscription` + `POST /api/alerts/unsubscribe`, jeton HMAC `KAIRO_UNSUB_SECRET`, RPC **225** gardée par `billing_secret` : Vercel n'a jamais la service-role) | moi | tests app + SQL local verts | fait |
| 6 | Scraper : `notify/` (gabarits, résumé du jour, ops, jeton), `alerts.py` (5 lignes, échéances en tête, en-têtes List-Unsubscribe), `cron.py` (passe `digest`, plus d'alerte dans `daily`/`season`), Gmail, veille des modèles, sauvegarde | moi | `uv run pytest` + ruff verts | fait (3 échecs déjà sur main : registre, hors chantier) |
| 7 | Sentinelle : lecteur ancien + nouveau gabarit, résumé hebdo du lundi (rappel quotidien seulement si rouge), capture en URL signée, `ops@` | moi | `npm run verify` vert | fait |
| 8 | Docs : EMAIL, CRONS (`kairo-digest`), SENTINELLE, BILLING, CHANTIERS | moi | — | fait |
| 9 | Vérif : tsc, eslint, tests, build (app, scraper, sentinelle, emails) ; captures 680 / 390 ; envoi des 9 « [v2] » | moi | tout vert, 9 e-mails partis | fait (24/11 : 9 « [v2] » acceptés par Resend ; logo pas encore en ligne) |
| 10 | `mp-code-review` du diff, `design-critique` sur les captures, `prelaunch`, PR #189 prête | moi + 2 sous-agents (relectures) | CI MCP non touchée ; PR prête | fait (24/11) : relectures appliquées (classement réussi avant l'envoi, 08:15 ; reçu au montant encaissé ; témoin Python du jeton ; 225 dans les exceptions du paywall), semaine de la sentinelle resserrée, `PRELAUNCH-AUDIT-2026-11-24-emails.md` 0 🔴 |

Décisions prises en route :
- Heure du résumé : **08:15 UTC** (`kairo-digest`, `15 8 * * *`, 20 min) — 15 min après la fin
  garantie du scan (06:00 + 120 min de délai), la marge du dépôt entre deux passes ; il ne lit aucun
  site, il ne double donc aucun débit. Règle d'alerte gardée (revue du 24/11) : la passe reclasse
  tous les comptes sans IA et n'envoie que si ce classement réussit.
- Phrase lisible : faits structurés (`rank_flags` : `geo:visa`, `visa:sponsorisé`,
  `eligibilite:à-vérifier`), préfixe de lieu écrit par `feasibility._place` (gabarit fixe, pas
  d'IA), entreprise cible lue dans les drapeaux du classement (`entreprise:rêve` / `entreprise:cible`) ; jamais le reste de la raison. La ville n'est que dans la ligne du lieu, pas répétée dans la phrase.
- Capture de la sentinelle : objet `captures/<jour>-<heure>-<étape>.png` du bucket d'état,
  URL présignée 7 jours ; purgée après 8 jours par la sentinelle (ListObjectsV2 + DELETE).
- Sentinelle : plus de résumé quotidien ; la semaine le lundi, un rappel les autres jours
  seulement si une étape alertée est encore rouge ; état gardé sur 180 passages compactés.
- Hors chantier, rouges déjà sur main : `scraper/tests/test_registry.py` (2) et
  `test_coverage_guard.py` (1), données du registre ; `ruff check` de `test_mcp_preference_db.py`.

Démarre quand Ben a collé l'export du labo (direction + objet de l'alerte).

### Architecture (plan de départ ; ce qui est réellement en place : `emails/README.md`)

- `emails/` reste la SOURCE : `src/layout.tsx` (coquille de la direction choisie), `src/mails/*.tsx` (un
  fichier par e-mail), `src/copy.ts` (objets, aperçus, phrases), `src/facts.ts` (phrase lisible).
- `npm run emails:build` génère, versionnés :
  - `supabase/templates/{magic_link,confirmation,invite}.html` (variables Go `{{ .Token }}` laissées telles
    quelles) ;
  - `scraper/mail_templates/*.html` + `*.txt` : gabarits à emplacements (`$heading`, `$rows`…) remplis par
    `string.Template` côté Python, plus le fragment `offer_row.html` ;
  - `app/src/lib/mail/templates.gen.ts` et `sentinelle/src/templates.gen.ts` : chaînes + fonctions pures
    (aucune dépendance React dans l'app ni dans la sentinelle).
- Un test par consommateur vérifie que le fichier généré est à jour (`emails:build --check`), comme
  `auth-link.test.mts` vérifie les gabarits Supabase.
- Logos : `app/public/email/{lockup-accent,lockup-light,lockup-periwinkle,wordmark-*}.png` (servis par
  `app.kairocareer.app/email/…`, cache long, noms versionnés `-v1`).

### Les 9 e-mails

| # | E-mail | Fichier(s) touché(s) | Expéditeur | Objet | Action principale |
|---|---|---|---|---|---|
| 1 | Connexion | `supabase/templates/magic_link.html`, `scripts/auth/email-templates.mjs` (objet) | `connexion@` (SMTP Supabase) | « Ton code Kairo : {{ .Token }} » | Se connecter à Kairo (lien `/auth/confirm`, inchangé) ; code en tête |
| 2 | Inscription | `confirmation.html` | `connexion@` | « Ton code Kairo : {{ .Token }} » | Créer mon compte |
| 3 | Invitation | `invite.html` (pas de code) | `connexion@` | « Ton invitation à Kairo » | Accepter l'invitation |
| 4 | Confirmation Pro | `app/src/lib/billing-mail.ts` (+ HTML), webhook Stripe | `connexion@` (`KAIRO_MAIL_FROM`) | « Ton reçu Kairo Pro » | Gérer mon abonnement ; reçu lisible (plan, prix, prochaine échéance) ; mentions légales repliées en bas, adresse de l'éditeur GARDÉE |
| 5 | Résumé du jour (alerte) | `scraper/alerts.py` (`build_email` → gabarit), `scraper/cron.py` | `kairo@` | choix du labo (ex. « Tes meilleures offres du jour · Nutanix, NVIDIA ») | Voir tout dans l'Inbox ; chaque ligne → `/offres/<id>` |
| 6 | Reconnecter Gmail | `scraper/mail/connect.py` `notify_reconnect` | `kairo@` | « Reconnecte Gmail à Kairo » | Reconnecter Gmail (`/courrier`) |
| 7 | Sentinelle : panne / rétabli | `sentinelle/src/render.ts`, `notify.ts` | `ops@` « Kairo (ops) » | « Panne : <étape> » / « Rétabli : <étape> » | Voir la capture (URL signée, plus de pièce jointe de 1,9 Mo) |
| 8 | Sentinelle : résumé | `sentinelle/src/alerts.ts` `digestDue`, `main.ts` | `ops@` | « Sentinelle · semaine du <date> » | aucun bouton (rapport) ; plus d'envoi quotidien quand tout est vert, un résumé le LUNDI |
| 9 | Échec de tâche planifiée | `scraper/cron.py` `email_owner` | `ops@` | « Échec : <sauvegarde / veille des modèles> » | Ouvrir les journaux Railway |

Règles du résumé du jour (5) : 5 offres au plus, échéances ≤ 7 jours en tête, puis les mieux notées ; une
phrase par offre tirée des faits (`facts.py` : période du titre, ville, visa structuré, entreprise cible lue
dans `company_target`, éligibilité) — jamais la raison brute ni une IA ; pas d'identifiant, pas d'emoji.
« Jamais deux fois », `alerted_at`, fenêtre de 48 h, seuil, plafond et tour de rôle : INCHANGÉS (tout ce qui
est compté reste marqué, même au-delà des 5 lignes affichées). Un seul envoi par jour à heure fixe, le
propriétaire compris : retirer `alerts.py --scan-account-only` de la passe `season` (`cron.py`) et
`docs/EMAIL.md` § « Dans la journée ».

Heure fixe : recommandation = une passe `digest` dans `cron.py` jouée par un service cron Railway
`kairo-digest` à 07:00 UTC (création par Cowork, après `list-services`) ; repli si Ben ne veut pas de
service de plus : l'étape reste en fin de scan quotidien (heure variable de ±1 h).

Désinscription (5) : en-têtes `List-Unsubscribe: <https://app.kairocareer.app/api/alerts/unsubscribe?t=…>`
+ `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058). Jeton HMAC (`KAIRO_UNSUB_SECRET`, Vercel +
Railway) sur `user_id` + date ; POST = coupe `profile.alert_email` (service role, filtre sur le compte du
jeton, paywall sans objet : on ne fait qu'éteindre) ; GET (lien du pied) = page à UN bouton, jamais
d'effet au GET (les antivirus ouvrent les liens : même leçon que `/auth/confirm`). Migration **225**
(`kairo_alert_unsubscribe`, appelée par la route avec `BILLING_RPC_SECRET`, sans service-role sur Vercel).

### Tests (écrits avant le code, `mp-tdd`)

- `emails/` : rendu de chaque e-mail (HTML + texte), taille < 60 Ko, aucun `id`/UUID ni emoji dans le
  texte visible, aperçu présent, un seul bouton, `color-scheme` posé ; captures Playwright 680 / 390 / sombre.
- `scraper/tests/test_alerts.py` : 5 lignes max, échéances en tête, objet sans chiffre, phrase sans la raison
  brute, liens `/offres/<id>`, `alerted_at` posé sur tout ce qui est compté ; `test_cron.py` : plus d'alerte
  dans `season` ; `test_mail_connect.py` : expéditeur et gabarit.
- `scraper/tests/test_notify.py` : vecteur du jeton partagé avec l'app, en-têtes `List-Unsubscribe` envoyés
  à Resend, faits d'une ligne (ville, visa lu dans la phrase écrite par `feasibility._place`, période).
- `app` : `billing.test.mts` (reçu : prix, échéance, mentions, adresse de l'éditeur) ; route de
  désinscription (jeton faux, expiré, GET sans effet, POST un clic) ; `auth-link.test.mts` vert.
- `sentinelle` : `logic.test.mts` (résumé le lundi seulement, rien quand tout est vert les autres jours) ;
  **`parseLoginEmail` sur le NOUVEAU gabarit de connexion** (la sentinelle lit cet e-mail pour se connecter :
  le code doit rester trouvé) ; capture en URL signée, plus de pièce jointe.

### Ordre de déploiement

0. **Migration 225** (Cowork) avant la fusion : la route de désinscription l'appelle.
1. **App (Vercel, `./deploy.sh`)** : logo `app/public/logo/email/kairo-lockup-v1.png`, route de désinscription, reçu Pro.
   Les PNG doivent être en ligne AVANT tout e-mail qui les cite.
2. **Scraper + sentinelle (Railway, suivent main)** : résumé du jour, Gmail, `email_owner`, sentinelle
   (résumé hebdo, capture signée, `ops@`). Variables : `KAIRO_ALERT_FROM=Kairo <kairo@kairocareer.app>`,
   `KAIRO_OPS_FROM=Kairo (ops) <ops@kairocareer.app>`, `KAIRO_UNSUB_SECRET`. Service `kairo-digest` (choisi).
   La sentinelle (parseur compatible avec les DEUX gabarits) part avant l'étape 3.
3. **Gabarits Supabase** : `node scripts/auth/email-templates.mjs --apply` — **Cowork seul** (copie de
   l'existant d'abord, `--restore` pour revenir), puis un vrai lien demandé sur `/login` et la passe
   suivante de la sentinelle verte.
4. `prelaunch` (envoi d'e-mails à tous les comptes + route publique) avant la fusion : rapport
   `PRELAUNCH-AUDIT-2026-11-24-emails.md` (0 🔴, prête sous conditions).

Critère de fin de l'étape 2 : les 9 e-mails reçus en vrai (Gmail web + app iPhone sombre + Apple Mail),
captures dans la PR, tests verts, `docs/EMAIL.md` à jour, sentinelle verte après l'étape 3.

## Décisions (Ben, 24/11/2026)

- Socle **A · Nuit** ; objet du résumé inchangé (« Kairo : N nouvelles offres à S ou plus »), N = toutes
  les offres retenues.
- Service cron `kairo-digest` à heure fixe : oui. Semaine de la sentinelle le lundi : oui.

## Encore ouvert
- Mettre `RESEND_API_KEY` et `KAIRO_ALERT_TO` dans le projet Bitwarden `kairo` (envoi du labo, et toute
  session future qui envoie un e-mail de test).
