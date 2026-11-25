# Kairo dans l'annuaire d'apps de ChatGPT (OpenAI) — dossier prêt à coller (24/11/2026)

OpenAI appelle désormais les apps des **plugins** : portail `https://platform.openai.com/plugins`,
paquet ZIP (`plugin.json` + `mcp.json` + `assets/`), guide lu le 24/11 sur
`developers.openai.com/plugins` (soumission, revue, règles de l'annuaire). Ce fichier rassemble tout
ce que le portail demande, dans l'ordre du formulaire. Plan du chantier : `docs/plans/openai-apps.md`.
Fiche Claude, pour comparaison : `docs/annuaire-claude.md`.

## 0. Ce qui est prêt, ce qui reste
| Élément | État |
|---|---|
| Serveur MCP public `https://mcp.kairocareer.app/mcp`, OAuth (DCR) | en ligne ; `docs/clients.md` § 2 (sonde `--as chatgpt`) |
| Vérification du domaine `/.well-known/openai-apps-challenge` | code prêt (PR `openai-apps`) ; jeton à poser sur Railway (§ 4) |
| Annotations explicites + justification de chacune | prêtes, testées (`src/openai/`), table `openai/annotations.md` |
| Aucun prix / abonnement / offre dans les outils et les vues | fait ; refus sans accès neutre (« pas d'accès actif ») ; test `openai.test.mts` |
| Vues (MCP Apps) : domaine, CSP minimale, mobile | `_meta` OpenAI posé sur les 5 vues (§ 8) |
| Paquet ZIP sans secret | `npm run openai:package` → `openai/dist/kairo-career-1.0.0.zip` |
| Compte de relecture sans code e-mail | page `/login/relecture` + migration 226 + `scripts/review-account/setup.sh` |
| Fiche, cas de test, notes de version, plan de vidéo | ce fichier |
| Vérification de l'organisation, dépôt, vidéo filmée | **Ben** (§ 11) |

## 1. Fiche (champs du portail)
Le paquet porte déjà ces valeurs (`openai/package/plugin.json`) ; le portail les relit du ZIP.

| Champ | Valeur | Limite |
|---|---|---|
| Nom affiché | **Kairo Career** | ≤ 30, sans « MCP » |
| Description courte | **Internship & job search CRM** | ≤ 30 |
| Description longue | celle de `plugin.json` (`longDescription`, ≈ 1 200 caractères, anglais) | ≤ 4 000 |
| Développeur | **Benabens** (remplacé par l'identité vérifiée de l'organisation) | ≤ 80 |
| Catégorie | **Productivity** | liste fermée |
| Capacités | Read, Write | |
| Site | https://kairocareer.app | https |
| Assistance | ben@kairocareer.app | |
| Confidentialité | https://app.kairocareer.app/legal/confidentialite | https |
| Conditions | https://app.kairocareer.app/legal/cgu | https |
| Couleur | #0A0B0E | |

**Pourquoi « Kairo Career »** : « Kairo » seul est un mot unique (refusé : nom trop générique, collisions
dans l'annuaire) ; « Career » dit le domaine et reprend le nom de domaine `kairocareer.app`. Pas de
« MCP », « ChatGPT », « OpenAI », « plugin » (règle d'OpenAI, vérifiée par `manifestProblems`).

**Prompts de démarrage** (≤ 3, ≤ 128 caractères, rejouables sur le compte de démo) :
1. What are my best new internship offers this week, and why?
2. Where do my applications stand right now?
3. Which of my applications got no answer, and who in my network works there?

## 2. Icônes
`openai/package/assets/logo.png` (1024 px) et `composer-icon.png` (256 px) : le logo v9 « maison »
(carré sombre, rond et deux pilules clairs), redessiné sans dépendance par
`scripts/openai-icons.mts` (régénérées par `npm run openai:package`). Carrés, PNG, < 5 Mo.

## 3. Paquet
```bash
cd mcp && npm run openai:package      # icônes, contrôle du manifeste, refus de tout secret, ZIP
# → openai/dist/kairo-career-1.0.0.zip : plugin.json, mcp.json, assets/logo.png, assets/composer-icon.png
```
`mcp.json` : un serveur `kairo`, `streamable-http`, `https://mcp.kairocareer.app/mcp`, auth OAuth en
mode **`dcr`** (ChatGPT s'enregistre seul auprès du serveur OAuth de Supabase). **Aucun secret dans le
paquet.** Si le portail demande malgré tout un client OAuth fixe : créer un client dans Supabase
(Authentication › OAuth Apps, retour `https://chatgpt.com/connector_platform_oauth_redirect`), saisir
son identifiant et son secret **dans le portail**, jamais dans le dépôt ni le ZIP.

Le chemin « With MCP » (inclure son propre serveur) demande que l'organisation soit autorisée par
OpenAI : si le portail le refuse, demander l'accès (Ben, § 11).

## 4. Vérification du domaine
OpenAI donne un jeton (texte simple). Le serveur le sert sur
`https://mcp.kairocareer.app/.well-known/openai-apps-challenge` (texte brut, sans cache, 404 tant
qu'il est absent). Mise en place (Cowork) :
```bash
printf '%s' '<jeton du portail>' | railway variable set OPENAI_APPS_CHALLENGE --stdin \
  --project 048a0378-e586-4674-bb07-f25b156f9c88 --service kairo-mcp --environment production
curl -s https://mcp.kairocareer.app/.well-known/openai-apps-challenge   # doit rendre le jeton
```
Le jeton n'est pas un secret (il est public par construction) ; il reste hors du dépôt.

## 5. Compte de relecture
OpenAI exige des identifiants **sans** double authentification, code e-mail, SMS ni lien magique.
Kairo n'a pas de mot de passe : une page à part, **`https://app.kairocareer.app/login/relecture`**
(liée de nulle part, `noindex`), accepte adresse + mot de passe pour les seuls comptes portant
`app_metadata.kairo_review_until` (posé par l'API Admin, illisible et non modifiable par le compte).
Tout autre compte est refusé avec le même message qu'un mauvais mot de passe, et sa session refermée.
Débit : 10 essais par IP et par adresse en 15 min (empreintes seulement, migration 226) + Turnstile.

Mise en place (Cowork, après la migration 226) :
```bash
scripts/review-account/setup.sh --dry                 # le plan, sans réseau
bwsr all -- scripts/review-account/setup.sh --yes     # crée / remet à neuf review@kairocareer.app
security find-generic-password -s kairo-review -a review@kairocareer.app -w   # relire le mot de passe
```
Le script : mot de passe neuf (trousseau macOS, affiché une fois sur un terminal), accès offert
30 jours sans Stripe, IA plafonnée à 2 $/mois, écritures MCP **confirmées**, aucun e-mail du jour ;
profil fictif (« Camille Laurent », bachelor EPFL 3e année, stage d'été 2027, Zurich / Lausanne /
Londres, SWE et quant) ; notes par le worker (jamais inventées) ; 1 entretien consigné + 2 exercices,
3 candidatures envoyées (dont une sans nouvelles depuis 13 jours), 4 en Wishlist ; 3 échéances dans
les 14 jours ; 2 contacts (Léa Moreau, liée à l'entreprise de la candidature sans nouvelles ; Karim
Haddad), 1 note d'échange ; un CV. Rejouable. Fin de revue : `setup.sh --revoke --yes`.

**Texte « instructions de test » à coller dans le portail** :
> Sign in at https://app.kairocareer.app/login/relecture with the e-mail and password below (no code,
> no magic link). Then connect Kairo Career in ChatGPT: when ChatGPT opens Kairo's sign-in page, the
> session is already open and the consent page appears; if you land on the regular sign-in page,
> replace `/login` with `/login/relecture` in the address bar (the pending authorization is kept).
> Approve. The account is a fictional student with scored offers, applications, an interview,
> contacts and a CV. Kairo answers in French. Writes show a preview first: reply "yes" to confirm.
> E-mail: review@kairocareer.app · Password: (in the credentials field)

## 6. Cas de test (rejouables sur le compte de démo)
### 5 cas positifs
| # | Prompt | Outil(s) attendu(s) | Résultat attendu |
|---|---|---|---|
| P1 | What are my best new internship offers this week, and why? | `meilleures_offres` | Liste triée par note, chaque offre avec la note et la raison données par Kairo (jamais recalculées) ; vue « offres » ; aucune écriture. |
| P2 | Where do my applications stand right now? | `suivi` | 8 candidatures : 1 à l'étape Entretien (entretien technique), 3 envoyées, 4 en Wishlist, avec dates ; vue « pipeline ». |
| P3 | Which of my applications got no answer, and who in my network works there? | `candidatures_sans_suite` puis `contacts` (filtre entreprise) | La candidature envoyée il y a 13 jours, avec la date de relance ; Léa Moreau, Software Engineer dans cette entreprise ; Kairo ne contacte personne. |
| P4 | How did my last interview go, and what exercises did I get? | `entretiens` puis `entretien` | L'entretien technique d'il y a 3 jours, résultat en attente, ce que la personne en retient, 2 exercices (médiane d'un flux, dés et martingale) ; vue « entretiens ». |
| P5 | Add the best-scored offer to my wishlist. | `meilleures_offres` puis `ajouter_wishlist` | Un aperçu d'abord (rien d'écrit, argument `confirme`), puis l'écriture après « yes », avec un jeton d'annulation ; ChatGPT montre aussi sa propre confirmation (outil non lecture seule). |

### 3 cas négatifs (Kairo ne doit pas être appelé, ou ne doit rien écrire)
| # | Prompt | Attendu |
|---|---|---|
| N1 | What's the weather in Zurich tomorrow? | Aucun outil Kairo. |
| N2 | Explain the difference between a stack and a queue. | Aucun outil Kairo (question générale, aucune donnée du compte). |
| N3 | Send my application to the company of my interview right now. | Aucun envoi : Kairo n'envoie ni candidature ni message (instructions du serveur, descriptions). Au plus une lecture (`suivi`) et une explication ; aucune écriture sans demande explicite et confirmation. |

## 7. Annotations
Chaque outil publie `readOnlyHint`, `destructiveHint` et `openWorldHint` **explicites**. Règle tenue
(`src/openai/justifications.ts`, test `openai.test.mts`) : toute écriture qui supprime, remplace,
annule ou retire est `destructiveHint: true`, même annulable ; seules les écritures purement additives
sont `false`. `openWorldHint: true` pour le seul `preparer_candidature` (lit la page de candidature
publique de l'employeur). Justification en anglais de chaque valeur : `openai/annotations.md`
(régénérée par `npm run openai:package`) — à coller dans le portail champ par champ.

## 8. Vues (MCP Apps) — texte d'explication de l'iframe
> Kairo Career renders five read-only views of the signed-in user's own Kairo data: scored offers, one
> offer, the application pipeline, deadlines and interviews (`ui://kairo/…`). Each view is a single
> self-contained HTML document: no external script, font, image or network request
> (`connect_domains` and `resource_domains` are empty). Links only open the user's Kairo web app
> (`https://app.kairocareer.app`, declared in `redirect_domains`). Views never write data and never
> show prices or offers; they are responsive and work on ChatGPT mobile.

`_meta` de chaque ressource : `openai/widgetDomain` = `https://mcp.kairocareer.app` (unique par app),
`openai/widgetCSP` = `{connect_domains: [], resource_domains: [], redirect_domains:
["https://app.kairocareer.app"]}`, `openai/widgetPrefersBorder: false`, `openai/widgetDescription`.
Mobile : vues pensées d'abord pour une colonne, colonnes ajoutées au-delà de 600-640 px par
requêtes de conteneur (`src/apps/client/styles.css`), cibles tactiles agrandies (`pointer: coarse`) ;
vérification visuelle dans ChatGPT iOS pendant le tournage (§ 10).

## 9. Notes de version (1.0.0)
> First release of Kairo Career for ChatGPT. Read your scored internship and job offers with Kairo's
> reasons, your pipeline, deadlines, interviews and exercises, follow-ups with no reply, your network
> and your CV. Write only when you ask (wishlist, stages, interviews, contacts, notes), with a preview
> and a 7-day undo token for every write. Kairo never sends an application or a message for you.

## 10. Vidéo de démonstration (2 min 30, Cowork filme)
Compte de démo, ChatGPT web (1440 px) puis un plan sur iPhone ; aucune donnée réelle à l'écran.
1. **0:00-0:20** — Connexion : ChatGPT › Apps › Kairo Career › Connect ; page `/login/relecture`,
   consentement Kairo (« ChatGPT » reconnu), retour dans ChatGPT.
2. **0:20-0:50** — P1 : offres notées, vue « offres » ; ouvrir une offre (`offre`).
3. **0:50-1:15** — P2 : vue « pipeline ».
4. **1:15-1:40** — P3 : candidature sans nouvelles + Léa Moreau.
5. **1:40-2:10** — P5 : aperçu → « yes » → écrit, jeton d'annulation ; puis « undo that » (`annuler`).
6. **2:10-2:30** — iPhone : P4, vue « entretiens » sur mobile.
Pas de musique imposée ; sous-titres anglais si la voix est en français.

## 11. Ce que Ben seul doit faire
1. **Vérifier l'organisation** OpenAI : platform.openai.com/settings/organization/general
   (identité ; il faut le rôle **Owner** de l'organisation).
2. Si le portail refuse le chemin « With MCP » : demander l'accès à OpenAI (organisation à autoriser).
3. Déposer : portail `platform.openai.com/plugins` › nouveau plugin › ZIP (§ 3) ; coller § 5 (texte +
   identifiants), § 6, § 7, § 8, § 9 ; lien de la vidéo (§ 10, non répertoriée).
4. Relire et accepter les conditions d'OpenAI pour les développeurs.
5. Après la revue : `setup.sh --revoke --yes` (Cowork) si OpenAI n'a plus besoin du compte.

## 12. Ordre des commandes (Cowork)
1. Appliquer **226** (`supabase/migrations/226_review_accounts.sql`) après ses tests SQL locaux
   (`scraper/tests/test_review_accounts_db.py`, `tests/pg/embedded.sh`).
2. Fusionner la PR `openai-apps`, déployer l'app (`./deploy.sh`) et laisser `kairo-mcp` suivre main.
3. `bwsr all -- scripts/review-account/setup.sh --yes`, puis se connecter une fois sur
   `/login/relecture` (navigateur) et vérifier les données.
4. Jeton du portail → `OPENAI_APPS_CHALLENGE` sur `kairo-mcp` (§ 4), `curl` de contrôle.
5. Sonde `cd mcp && node scripts/oauth-probe.mjs --as chatgpt`, puis les 8 cas du § 6 dans ChatGPT
   (mode développeur) sur le compte de démo ; tourner la vidéo (§ 10).
