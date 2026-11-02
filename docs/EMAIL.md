# E-mails — Resend pour les liens de connexion et les alertes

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

## Expéditeurs

| Usage | Adresse | Où elle est réglée |
|---|---|---|
| Lien de connexion, confirmation | `connexion@kairocareer.app` | Supabase SMTP |
| Alertes d'offres, échec de sauvegarde | `alertes@kairocareer.app` | variable GitHub `KAIRO_ALERT_FROM` |

Aucune boîte de réception n'existe sur le domaine : le gabarit Supabase et les alertes indiquent l'adresse de contact des mentions légales pour répondre.

## Gabarits Supabase (Authentication → Emails → Templates)

Source : `supabase/templates/` (*Magic Link*, *Confirm signup*, *Invite*), posés par
`node scripts/auth/email-templates.mjs --apply` (jeton personnel `SUPABASE_ACCESS_TOKEN`, Cowork ;
copie de l'existant d'abord, `--restore <copie>` pour revenir). Sans `--apply` : lecture seule
(gabarits, longueur du code, Site URL, Redirect URLs, Google activé). Le test
`app/src/lib/__tests__/auth-link.test.mts` vérifie que chaque gabarit mène à ce que la page sait lire.

Chaque e-mail porte **un lien et un code à 6 chiffres** (`{{ .Token }}`, même clé que le lien :
l'un consommé, l'autre aussi) :

- le lien va vers `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email` — une page
  « Se connecter à Kairo » à UN bouton ; seul ce bouton (POST `/auth/verify`) consomme le jeton.
  Jamais `{{ .ConfirmationURL }}` ni un lien qui connecte au GET : l'antivirus d'une messagerie
  (Microsoft Safe Links…) ouvre chaque lien avant la personne (incident du 29/10,
  `docs/lien-scanner/RAPPORT.md`) ;
- le code se tape sur `/login` (« J'ai déjà un code ») : lien cassé par la messagerie, e-mail lu
  sur un autre appareil.

## Alertes d'offres (`scraper/alerts.py`)

Une étape du scan quotidien, placée **après** le recalcul du classement (`cron.py daily`) : les
doublons du jour sont élus et les notes corrigées par la faisabilité. Si le classement a
échoué, l'étape ne tourne pas : les offres du jour partent le lendemain, encore récentes. Un
`ingest.py` lancé à la main n'envoie plus rien : c'est `alerts.py` qui envoie.

**Dans la journée** (`cron.py season`, `alerts.py --scan-account-only`, `docs/SOURCES.md` § 13) : la passe
« saison » relance l'alerte toutes les 3 h, pour le SEUL compte du scan et s'il a demandé l'e-mail.
Les autres comptes ont demandé un e-mail par jour : rien ne leur part en dehors du scan quotidien.
Mêmes règles, même marque `alerted_at` : une annonce n'est jamais annoncée deux fois. Au plus cinq
e-mails de plus par jour sur le quota.

**Qui la reçoit** : les comptes qui l'ont demandée — case « E-mail du jour » de Réglages,
`profile.alert_email` (migration 101), **éteinte par défaut**. Le compte du propriétaire, qui
la recevait déjà, la garde. Chacun la reçoit à son adresse de connexion et à son seuil ;
`KAIRO_ALERT_TO` ne redirige que celle du propriétaire. Le pied de l'e-mail renvoie à Réglages
pour changer le seuil ou ne plus le recevoir. Avant la migration 101, seul le compte du scan
la reçoit, comme avant elle.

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
- **20 lignes au plus**, les mieux notées, puis « Et N autres dans ton Inbox ». Tout ce qui
  est annoncé ou compté est marqué (`alerted_at`) : rien ne revient le lendemain.

**Plafond** : au plus 50 e-mails d'alerte par scan (`KAIRO_ALERT_MAX_MAILS`, variable de
dépôt). Le compte du scan passe d'abord, les autres à tour de rôle (`alerts.turn` : l'ordre
avance d'un plafond par jour, ce ne sont jamais les mêmes qui attendent). La fenêtre couvrant
deux scans, personne ne manque une offre tant que les comptes abonnés ne dépassent pas deux
fois le plafond ; au-delà, passer à l'offre payante de Resend — son quota ci-dessous est
partagé avec les liens de connexion. Sans `RESEND_API_KEY` : simulation, rien n'est marqué.
Aperçu pour son compte, e-mail affiché en entier : `uv run python alerts.py --test`.

**Quota** : à partir de 80 e-mails estimés sur 24 h (`alerts.DAILY_WARN`), l'étape le dit,
même si aucun compte n'a demandé l'e-mail du jour. L'estimation additionne les alertes de ce
scan et les comptes connectés depuis 24 h. C'est un indice, pas un compteur : une connexion
par Google n'envoie rien, un lien demandé sans suite n'est pas vu, deux liens pour un même
compte comptent pour un. Le vrai chiffre est dans le tableau de bord de Resend. Où la ligne
apparaît : le résumé et une annotation du run GitHub Actions, et `scrape_run.errors` en base
(aucun écran de l'app ne l'affiche aujourd'hui). C'est le signal pour passer à l'offre
payante ; décision de Ben du 13/10 : on reste en gratuit jusque-là.

Le journal du scan ne porte que des nombres : ni adresse, ni identifiant de compte, ni titre
d'offre, ni raison d'une note — même en simulation. `scrape_run` (lu par le propriétaire)
reçoit le nombre d'offres annoncées au compte du scan, ses erreurs, et la ligne du quota.

## Plafonds à connaître

- **Resend gratuit : 100 e-mails par jour, 3 000 par mois.** Chaque connexion par lien en consomme un. C'est le premier plafond atteint si l'ouverture marche : au-delà de ~60 connexions par jour, passer à l'offre payante (20 $/mois, 50 000 e-mails). Google ne consomme aucun e-mail.
- Supabase refuse plus d'un lien par adresse toutes les 60 secondes, et plafonne le total horaire (réglage ci-dessus).

## Vérifier

1. `scripts/domain/check.sh` : SPF, MX, DKIM, DMARC en vert.
2. Demander un lien depuis `/login` ; dans Resend → Emails, l'envoi apparaît « Delivered ».
3. Dans Gmail, « Afficher l'original » : SPF, DKIM et DMARC à **PASS**.
