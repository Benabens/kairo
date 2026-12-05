# E-mails — Resend pour les liens de connexion, le résumé du jour et les e-mails techniques

Prérequis : domaine `kairocareer.app` vérifié dans Resend (`docs/DOMAIN.md`, étapes 1 et 3).

## Pourquoi

Le serveur d'envoi intégré de Supabase est limité à **quelques e-mails par heure** et n'envoie qu'aux membres de l'organisation : inutilisable dès qu'un deuxième compte s'inscrit. Les liens de connexion passent donc par Resend, en SMTP.

## Supabase → Authentication → Emails → SMTP Settings

| Champ | Valeur |
|---|---|
| Enable custom SMTP | oui |
| Sender email | `connexion@kairocareer.app` |
| Sender name | `Kairo` |
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | la clé API Resend (Ben la colle) |

Puis **Authentication → Rate Limits** : « Emails sent » passe de 30 à **90 par heure** (le plafond Resend est en dessous, voir plus bas).

## Expéditeurs (e-mails v2, 24/11/2026)

| Usage | Adresse | Où elle est réglée |
|---|---|---|
| Code et lien de connexion, invitation, reçu Kairo Pro | `Kairo <connexion@kairocareer.app>` | Supabase SMTP ; `KAIRO_MAIL_FROM` (Vercel) |
| Résumé du jour, « Reconnecte Gmail » | `Kairo <kairo@kairocareer.app>` | `KAIRO_ALERT_FROM` (Railway) |
| E-mails techniques au propriétaire (échec d'une passe, sauvegarde, veille des modèles, sentinelle) | `Kairo (ops) <ops@kairocareer.app>` | `KAIRO_OPS_FROM` (Railway) |

Aucune boîte de réception n'existe sur le domaine : les pieds renvoient à l'adresse de contact des mentions légales pour répondre.

## Le gabarit commun (`emails/`)

Les neuf e-mails sortent d'UN gabarit React Email, direction « Nuit » choisie au labo le
24/11/2026 (`docs/plans/emails-v2.md`) : sombre, 560 px, logo PNG servi par l'app
(`app/public/logo/email/kairo-lockup-v1.png`, jamais de `cid:`), Outfit puis police système,
une phrase « pourquoi », UN bouton, les détails, un pied court ; toujours HTML et texte (sauf
Supabase, qui n'envoie que le HTML). `cd emails && npm run build` écrit les gabarits là où chaque
expéditeur les lit — `supabase/templates/`, `app/src/lib/mail/templates.gen.ts`,
`scraper/notify/templates/`, `sentinelle/src/templates.gen.ts`, `scripts/backup/alert.json` — et
`npm test` vérifie qu'ils sont à jour, lisibles (contraste ≥ 4,5:1) et sans accolade. Contrat de
remplissage, le même dans les trois langages : `{{nom}}` échappé, `{{nom_html}}` brut, une clé
absente est une erreur (`fill.ts`, `notify/render.py`, `sentinelle/src/templates.ts`).

## Gabarits Supabase (Authentication → Emails → Templates)

Source : `supabase/templates/` (*Magic Link*, *Confirm signup*, *Invite*), posés par
`node scripts/auth/email-templates.mjs --apply` (jeton personnel `SUPABASE_ACCESS_TOKEN`, Cowork ;
copie de l'existant d'abord, `--restore <copie>` pour revenir). Sans `--apply` : lecture seule
(gabarits, longueur du code, Site URL, Redirect URLs, Google activé). Le test
`app/src/lib/__tests__/auth-link.test.mts` vérifie que chaque gabarit mène à ce que la page sait lire.

Objet « Ton code Kairo : {{ .Token }} » (le code se lit sans ouvrir l'e-mail), invitation
« Ton invitation à Kairo ». Ces gabarits sont **générés** par `emails/` : ne pas les retoucher à la
main. La sentinelle lit l'ancien et le nouveau (`sentinelle/src/fixtures/login-v1-*`).

Chaque e-mail porte **un code à 6 chiffres, en premier, et un lien** (`{{ .Token }}`, même clé
que le lien : l'un consommé, l'autre aussi) :

- le lien va vers `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` — une page
  « Se connecter à Kairo » à UN bouton ; seul ce bouton (POST `/auth/verify`) consomme le jeton.
  Jamais `{{ .ConfirmationURL }}` ni un lien qui connecte au GET : l'antivirus d'une messagerie
  (Microsoft Safe Links…) ouvre chaque lien avant la personne (incident du 29/10,
  `docs/lien-scanner/RAPPORT.md`) ;
- le code se tape sur `/login` (« J'ai déjà un code ») : lien cassé par la messagerie, e-mail lu
  sur un autre appareil.

## Résumé du jour (`scraper/alerts.py`, `scraper/notify/digest.py`)

**Une passe à part**, à heure fixe : `cron.py digest`, service Railway `kairo-digest`, 08:15 UTC
(`docs/CRONS.md`), après la fin garantie du scan quotidien. Comme l'alerte d'avant, il ne part
qu'après un classement **réussi** de tous les comptes (doublons du jour élus, notes corrigées par
la faisabilité), qu'il refait lui-même sans IA ; si ce classement échoue, rien ne part, les offres
du jour partent le lendemain, encore récentes, et la passe rougit (e-mail « Échec »). UN e-mail par jour et par compte qui
l'a demandé, propriétaire compris : le scan et les passes saison n'envoient plus rien (avant le
24/11/2026, la passe saison écrivait au compte du scan toutes les 3 h). Un `ingest.py` lancé à la
main n'envoie rien non plus.

**Qui la reçoit** : les comptes qui l'ont demandée — case « E-mail du jour » de Réglages,
`profile.alert_email` (migration 101), **éteinte par défaut**. Le compte du propriétaire, qui
la recevait déjà, la garde. Chacun la reçoit à son adresse de connexion et à son seuil ;
`KAIRO_ALERT_TO` ne redirige que celle du propriétaire. Avant la migration 101, seul le compte
du scan la reçoit, comme avant elle.

**Ne plus le recevoir, en un clic** (migration 225) : le pied porte « Changer le seuil » (Réglages)
et « Ne plus le recevoir », un lien signé `/desinscription?t=…` (HMAC de `KAIRO_UNSUB_SECRET`, le
même secret côté scraper et côté Vercel, valable 365 jours, propre au compte). La page demande un
clic (un antivirus qui ouvre le lien n'éteint rien) ; les en-têtes `List-Unsubscribe` et
`List-Unsubscribe-Post` (RFC 8058) donnent le bouton « Se désabonner » de Gmail, qui poste sur
`/api/alerts/unsubscribe` sans connexion. Les deux n'éteignent que `profile.alert_email` du compte
signé, par la RPC `kairo_alert_unsubscribe` (secret partagé, comme la facturation) ; rien d'autre
n'est touché, et la case de Réglages la rallume. Sans `KAIRO_UNSUB_SECRET` : pas d'en-tête, et le
lien du pied renvoie à Réglages.

Ce qu'une alerte porte, pour tout compte :

- des annonces **récentes seulement** : vues pour la première fois depuis moins de 48 h
  (`RECENT_HOURS`, plus trois heures de marge : un scan ne part pas à l'heure dite et dure).
  Aucun arriéré ne part, ni pour un compte qui vient de s'inscrire, ni après une période sans
  clé d'envoi. La fenêtre couvre le scan, la notation de la nuit et les deux scans suivants ;
  une offre notée plus tard que cela ne part pas ;
- une annonce **déjà connue** du compte sous une autre source n'est pas une nouvelle : ni
  celle qui est déjà partie sous sa première source, ni celle qu'une page carrière rejoint
  alors qu'il la voyait depuis des semaines (une source qu'on ajoute ne rejoue pas l'arriéré) ;
- la **note corrigée** (`rank_version` posé) : une note brute attend le classement ;
- **jamais une copie** : ni une ligne cachée derrière une autre source, ni deux lignes de la
  même annonce dans le même e-mail ;
- ni une offre écartée par les règles du compte, ni une offre qu'il a ajoutée lui-même, ni
  une offre qu'il a déjà triée (Wishlist, Ignorer) : elle n'est plus dans l'Inbox où l'e-mail
  renvoie ;
- **5 lignes au plus** : les échéances des 7 jours qui viennent d'abord (« Clôture bientôt »,
  la plus proche en tête), puis les mieux notées ; puis « Et N autres dans ton Inbox ». Chaque
  ligne : note, titre, entreprise, ville, une **phrase lisible tirée des faits** (type, été,
  visa, entreprise cible, éligibilité à vérifier ; `notify/facts.py`) — jamais la raison brute
  de la note — et un lien vers la fiche DANS Kairo (`/offres/<id>`), jamais l'annonce brute.
  Un seul bouton : « Voir tout dans l'Inbox ». L'objet est celui d'avant : « Kairo : N nouvelles
  offres à S ou plus », N comptant toutes les offres retenues. Tout ce qui est annoncé ou compté
  est marqué (`alerted_at`) : rien ne revient le lendemain.

**Plafond** : au plus 50 e-mails par passe (`KAIRO_ALERT_MAX_MAILS`). Le compte du scan passe d'abord, les autres à tour de rôle (`alerts.turn` : l'ordre
avance d'un plafond par jour, ce ne sont jamais les mêmes qui attendent). La fenêtre couvrant
deux passes, personne ne manque une offre tant que les comptes abonnés ne dépassent pas deux
fois le plafond ; au-delà, passer à l'offre payante de Resend — son quota ci-dessous est
partagé avec les liens de connexion. Sans `RESEND_API_KEY` : simulation, rien n'est marqué.
Aperçu pour son compte, e-mail affiché en entier : `uv run python alerts.py --test`.

**Quota** : à partir de 80 e-mails estimés sur 24 h (`alerts.DAILY_WARN`), l'étape le dit,
même si aucun compte n'a demandé l'e-mail du jour. L'estimation additionne les alertes de ce
scan et les comptes connectés depuis 24 h. C'est un indice, pas un compteur : une connexion
par Google n'envoie rien, un lien demandé sans suite n'est pas vu, deux liens pour un même
compte comptent pour un. Le vrai chiffre est dans le tableau de bord de Resend. Où la ligne
apparaît : le journal de la passe, et `scrape_run.errors` en base (le run du scan du matin ;
aucun écran de l'app ne l'affiche aujourd'hui). C'est le signal pour passer à l'offre
payante ; décision de Ben du 13/10 : on reste en gratuit jusque-là.

Le journal du scan ne porte que des nombres : ni adresse, ni identifiant de compte, ni titre
d'offre, ni raison d'une note — même en simulation. `scrape_run` (lu par le propriétaire)
reçoit le nombre d'offres annoncées au compte du scan, ses erreurs, et la ligne du quota.

## Les autres e-mails

- **Reçu Kairo Pro** (`app/src/lib/billing-mail.ts`, webhook Stripe) : formule, prix, débit du
  jour, prochaine échéance, bouton « Gérer mon abonnement », puis le bloc légal (résiliation,
  rétractation, CGV, CGU, contact, identité de l'éditeur — sans son adresse personnelle, décision du 05/12) — `docs/BILLING.md`.
- **Compte et abonnement** (chantier compte-legal, 05/12/2026 ; textes `emails/src/copy.ts` `ACCOUNT`,
  gabarits générés `WELCOME_HTML` … `DELETED_HTML`, remplissage `app/src/lib/account-mail.ts`) :
  - **Bienvenue** : à la fin de l'accueil, une seule fois (`finishOnboarding`, au premier
    `onboarded_at`), envoyé après la réponse (`after`).
  - **Paiement reçu** (renouvellement) : `invoice.paid` avec `billing_reason = subscription_cycle`
    et un montant > 0 ; bouton vers la facture Stripe. Le premier paiement garde le reçu ci-dessus.
  - **Paiement refusé** : `invoice.payment_failed`, première tentative seulement ; bouton
    `/abonnement/carte` (portail Stripe ouvert sur la mise à jour de la carte, connexion exigée).
  - **Résiliation enregistrée** : `customer.subscription.updated` quand `cancel_at_period_end`
    passe à vrai (ou `cancel_at` est posé) ; bouton « Reprendre l'abonnement » → Réglages.
  - **Abonnement terminé** : `customer.subscription.deleted`, sauf résiliation par suppression
    du compte (commentaire `kairo:account-deleted`).
  - **Compte supprimé** : par `deleteAccount`, sans bouton ; « Tu n'as pas demandé cette
    suppression ? Écris-nous ».
  Les e-mails du webhook ne partent qu'à la première application d'un événement (`billing_event`) :
  un rejeu de Stripe n'en renvoie pas. Un envoi raté ne fait jamais répondre 500 au webhook.
  Destinataire : l'adresse de l'événement, sinon celle du client Stripe. Les e-mails clients de
  Stripe (reçus, échecs) sont à **couper** dans le dashboard Stripe pour éviter les doublons.
- **Reconnecte Gmail** (`scraper/mail/connect.py`) : à l'adresse du compte, une fois par incident,
  bouton vers Courrier.
- **E-mails techniques** (`scraper/notify/ops.py`, `scripts/backup/alert.json`,
  `sentinelle/src/render.ts`) : au propriétaire seul. Échec d'une passe (une ligne par étape,
  bouton vers les journaux Railway), sauvegarde, veille des modèles, sentinelle (« Panne », « Rétabli »,
  semaine du lundi, rappel quotidien seulement si une étape alertée est encore rouge ;
  la capture est un lien signé vers le bucket, plus une pièce jointe).

## Plafonds à connaître

- **Resend gratuit : 100 e-mails par jour, 3 000 par mois.** Chaque connexion par lien en consomme un. C'est le premier plafond atteint si l'ouverture marche : au-delà de ~60 connexions par jour, passer à l'offre payante (20 $/mois, 50 000 e-mails). Google ne consomme aucun e-mail.
- Supabase refuse plus d'un lien par adresse toutes les 60 secondes, et plafonne le total horaire (réglage ci-dessus).

## Vérifier

1. `scripts/domain/check.sh` : SPF, MX, DKIM, DMARC en vert.
2. Demander un lien depuis `/login` ; dans Resend → Emails, l'envoi apparaît « Delivered ».
3. Dans Gmail, « Afficher l'original » : SPF, DKIM et DMARC à **PASS**.
