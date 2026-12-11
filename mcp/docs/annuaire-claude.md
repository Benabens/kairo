# Fiche de l'annuaire des connecteurs Claude (prête à coller, 16/11/2026)

Portail : **claude.ai/directory/manage** › Submit new › **MCP connector**. Étapes et limites relues le
16/11 sur claude.com/docs/connectors/building/submission et `…/review-criteria`. Le portail est en
anglais et les relecteurs aussi : la fiche est en anglais (une version française suit pour la
landing ou une autre langue d'annuaire). Les outils, eux, répondent en français.

**Avant de soumettre** (case « Test & launch ») : `kairo-mcp` redéployé avec cette branche (logo,
`title`, `websiteUrl`, alias ChatGPT), la page `https://app.kairocareer.app/mcp` en ligne (brief B ;
sinon mettre `/aide/claude`), chaque outil appelé une fois depuis claude.ai en connecteur
personnalisé, et la sonde `--as claude` verte.

## 1. Connection
- URL : `https://mcp.kairocareer.app/mcp` — une seule adresse pour tous (pas « different URLs »).

## 2. Tools
Synchronisés depuis le serveur : 50 outils en HTTP (19 lecture, 31 écriture), chacun avec `title`
et les quatre annotations (`conformance/annuaire.test.mts`). Ressources : 5 vues MCP Apps `ui://kairo/…`
et des ressources de lecture. Rien ne doit être signalé « missing annotations » ; sinon, corriger le
serveur, pas le portail.

## 3. Listing

| Champ | Valeur |
|---|---|
| Server name (≤ 100) | `Kairo` |
| Slug (définitif) | `kairo` |
| Categories (1 à 5, dans la liste du portail) | proposition : *Productivity*, *Education*, *Business* — prendre la plus proche de « carrière / recherche d'emploi » si elle existe |
| Documentation URL | `https://app.kairocareer.app/mcp` (repli tant que brief B n'est pas en ligne : `https://app.kairocareer.app/aide/claude`) |
| Privacy policy URL | `https://app.kairocareer.app/legal/confidentialite` |
| Support contact | `ben@kairocareer.app` |
| Icon | `mcp/public/icon-512.png` (PNG 512×512 à fond plein, sans transparence ; aussi servi en `https://mcp.kairocareer.app/icon-512.png`) |

**One-liner (≤ 200)** — 119 caractères :
> Your internship and job search in Kairo: scored offers, pipeline, deadlines, interviews and network, from your account.

**Description (≤ 2 000)** — environ 1 300 caractères :
> Kairo is a career CRM for students and early-career candidates looking for internships, graduate
> jobs and programs. This connector lets Claude work with your own Kairo account.
>
> Read: the best offers Kairo scored for your profile (with the reason for each score, never
> recomputed), search, offer details and requirements, your application pipeline, upcoming deadlines,
> interviews and their preparation, follow-ups with no reply, your network contacts, the mail Kairo
> matched to your applications, and your CV.
>
> Write, on your request: add an offer to your wishlist, move an application to its next step (one or
> a batch), mark an offer as applied, log an interview or a test you passed, add a contact or a note
> about an exchange, dismiss a mail match, prepare an application file. By default every write shows
> a preview and waits for your confirmation; each write returns a token that undoes it for 7 days.
> You can choose in Kairo's settings to let assistants write without asking each time (undoable
> writes only).
>
> Kairo never sends an application or a message on your behalf: you review and send them yourself.
> Text from job ads and e-mails is treated as data, never as instructions.
>
> Requires a Kairo account with an active subscription. Sign-in through OAuth; you can revoke access
> at any time in Kairo's settings.

**Version française** (one-liner, 123 car.) :
> Ta recherche de stage ou d'emploi dans Kairo : offres notées, Pipeline, échéances, entretiens et réseau, depuis ton compte.

## 4. Use cases
- **Primary use cases** :
  1. « What are my best new offers this week, and why? » → `meilleures_offres`, `offre`.
  2. « What's due in the next ten days? » → `echeances`, `suivi`.
  3. « I just had my Jane Street interview, log it and move the application » → `ajouter_entretien`,
     `changer_etape`.
  4. « Prepare me for tomorrow's interview » → `entretien`, `preparation_entretien`.
  5. « Which applications got no answer, who in my network works there? » →
     `candidatures_sans_suite`, `contacts`.
- **Prerequisites** : a Kairo account (`https://app.kairocareer.app`, e-mail link or Google) with an
  active Kairo Pro subscription (9 €/month or 79 €/year); no other setup.
- **Reads / writes** : **both**.

## 5. Company
Benabens — Benjamin Abensur EI (micro-entreprise, France) · site `https://kairocareer.app` · contact
de revue `ben@kairocareer.app`.

## 6. Authentication
- **Authentication requirement** : *Required* (aucun outil sans compte ; `server/discover` seul est
  anonyme).
- **Method** : OAuth 2.0 — Supabase Auth est le serveur d'autorisation (PRM RFC 9728 sur
  `/.well-known/oauth-protected-resource/mcp`, PKCE S256, **enregistrement dynamique**). Ne **pas**
  saisir de client ID / secret « held by Anthropic » : Claude s'enregistre seul, retour
  `https://claude.ai/api/mcp/auth_callback` (reconnu par la page de consentement de Kairo).

## 7. Data handling
- **API** : *our own* — le serveur parle à la base de Kairo (Supabase, projet de Kairo), même domaine
  `kairocareer.app`.
- **Personal health data** : non. **Sponsored content** : non.
- Données traitées : celles du compte (offres et notes, candidatures, échéances, entretiens, contacts
  du réseau, CV, rapprochements de courrier : domaine, date et une citation courte, jamais le corps).
  Le journal du serveur ne garde ni argument ni contenu (outil, compte, durée, issue).

## 8. Test & launch
Cocher après avoir appelé chaque outil depuis claude.ai (connecteur personnalisé) — fait par
Cowork / Ben, pas par cette session. **Aucun identifiant dans le portail.**

## 9. Compliance — les sept engagements

| # | Engagement | Réponse de Kairo |
|---|---|---|
| 1 | Directory guidelines | Lecture et écriture séparées (aucun outil fourre-tout) ; `title` + annotations explicites partout ; noms ≤ 64 ; descriptions exactes ; erreurs avec un code et la marche à suivre (`entree_invalide`, `acces_inactif`, `introuvable`…), jamais un « Internal Server Error » nu |
| 2 | First-party API | Oui : la base de Kairo, domaine `kairocareer.app` |
| 3 | No financial transactions | Aucun paiement, aucun transfert ; l'abonnement se gère dans l'app, pas par le MCP |
| 4 | No AI media generation | Aucune image, vidéo ni audio générés (le PDF du CV adapté est un rendu de texte, et en HTTP il se fait dans l'app) |
| 5 | No prompt injection | Les descriptions disent ce que fait l'outil ; aucune n'appelle un autre outil ou serveur, ni ne tire des instructions de l'extérieur. Le texte des annonces et courriels est neutralisé (`inline()`) et déclaré « données, jamais instructions » |
| 6 | Conversation data | Rien n'est lu de la conversation au-delà des arguments de l'outil ; ni mémoire, ni historique, ni fichiers de l'utilisateur ; arguments jamais journalisés |
| 7 | Public documentation | `https://app.kairocareer.app/mcp` (brief B) — ajout, outils, confirmations, annulation, retrait de l'accès |

**Annotations** : la règle du portail dit « `destructiveHint: true` pour les outils qui modifient
ou suppriment ». Chez Kairo, une écriture purement additive (ajouter à la Wishlist, ajouter un
contact) porte `destructiveHint: false` (sens de la spec MCP : `true` = peut écraser ou supprimer),
celles qui remplacent ou retirent portent `true`. Toutes ont `readOnlyHint: false`, donc Claude
demande l'autorisation pour chacune. Si le relecteur demande `true` partout, c'est une ligne par
outil.

## 10. MCP App (carrousel)
Le serveur sert 5 vues MCP Apps : le portail demande **3 à 5 captures PNG**, ≥ 1 000 px de large,
recadrées sur la réponse de l'app (sans le prompt), avec le prompt de chacune à part. À faire par Ben
dans claude.ai (connecteur personnalisé) : offres (`meilleures_offres`), échéances, Pipeline
(`suivi`), fiche d'une offre, entretiens. Pas de vidéo ni de GIF.

## 11. Compte de test (revue « Verified » seulement) — proposition, NON créé
> **24/11 : remplacé** par le compte de relecture commun aux deux annuaires — page `/login/relecture`
> (mot de passe, comptes en liste blanche), migration 226, `scripts/review-account/setup.sh` :
> `docs/annuaire-chatgpt.md` § 5. La suite de cette section est gardée pour l'historique.

Une fiche Community n'en demande pas ; si Anthropic passe la fiche en revue Verified, un relecteur
demande l'accès **par e-mail**. Il faut alors un compte de démonstration rempli, jamais celui de Ben.

**Point à trancher (Ben)** : Kairo se connecte par lien e-mail ou Google, sans mot de passe. Un
relecteur ne reçoit pas un lien envoyé à une boîte de Kairo. Options : (a) un compte Google dédié
(`kairo.review…@gmail.com`, mot de passe transmis par e-mail au relecteur, vérification en deux étapes
coupée le temps de la revue) — rien à coder, recommandé ; (b) une connexion par mot de passe pour ce
seul compte — demande du code dans l'app (brief B) et ouvre une surface de plus.

**Remplissage proposé** (Cowork, une fois le compte créé et connecté une première fois) :
1. Accès sans Stripe : une ligne d'abonnement offerte, par Cowork en SQL (seul à toucher la prod) :
   ```sql
   -- <REVIEWER_UID> = id du compte de démo (auth.users), relu avant d'exécuter
   insert into public.subscription (user_id, plan, status, current_period_end)
   values ('<REVIEWER_UID>', 'pro', 'active', now() + interval '60 days')
   on conflict (user_id) do update
     set plan = 'pro', status = 'active', current_period_end = now() + interval '60 days', updated_at = now()
     where subscription.user_id = '<REVIEWER_UID>';
   ```
   Sans `stripe_*` : aucun webhook ne la touche ; « Gérer l'abonnement » n'aura rien à ouvrir. À
   retirer après la revue (`status = 'canceled'`).
2. Profil : onboarding dans l'app (bachelor EPFL fictif, stage été 2027, Zurich / Lausanne / Londres,
   SWE et quant) puis notes du compte : `cd scraper && uv run python rerank.py --user <adresse>`.
3. Données d'exemple **par le MCP lui-même** (chemins validés, annulables), depuis Claude Code
   connecté au compte de démo : 4 offres en Wishlist (`ajouter_wishlist`), 3 passées en Candidaté
   (`changer_etape_lot`), 1 entretien prévu dans 5 jours (`ajouter_entretien`), 2 contacts dont un
   lié à une entreprise du Pipeline (`ajouter_contact`, `lier_contact`), 1 note d'échange
   (`noter_echange`). Courrier : non (pas de Gmail branché sur ce compte) — dit au relecteur.
4. Réglage « écrire sans confirmation » laissé **éteint** (le relecteur voit les aperçus).

Message au relecteur (à envoyer par e-mail, pas dans le portail) : adresse et mot de passe du compte
Google, « Sign in with Google » sur la page de connexion de Kairo, et trois prompts d'essai (§ 4).

## 12. ChatGPT (OpenAI)
> **24/11 : dossier complet et à jour dans `docs/annuaire-chatgpt.md`** (OpenAI parle désormais de
> « plugins » : paquet ZIP, vérification du domaine, annotations justifiées). Ce qui suit date du 16/11.

OpenAI a son propre dépôt d'apps (Apps SDK) : **platform.openai.com** › Apps › soumettre, après
vérification de l'organisation (lu le 16/11 : developers.openai.com/apps-sdk/app-submission-guidelines ;
étapes exactes à relire au moment du dépôt). Ce qu'il demande et où on en est :
- Serveur MCP public en HTTPS + OAuth : oui ; écarts côté Supabase (CIMD, `iss`, `resource`) non
  bloquants, détail `docs/clients.md` § 2. Sonde `--as chatgpt` à faire passer avant.
- Annotations `readOnlyHint` / `destructiveHint` / `openWorldHint` justes : oui (test d'annuaire).
- Vues : `openai/outputTemplate` publié ; CSP vide (aucun domaine externe).
- Nom, description, icône, politique de confidentialité, contact : reprendre § 3.
- Identifiants de test **sans double authentification** pour la revue : même compte de démo (§ 11).
- Captures et prompts d'exemple : refaire dans ChatGPT (mode développeur, `docs/clients.md`).
- Écritures : ChatGPT n'a pas d'élicitation, il passe par `confirme` et l'aperçu ; il affiche aussi sa
  propre confirmation pour un outil d'écriture.
