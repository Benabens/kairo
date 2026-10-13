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

Les gabarits par défaut sont en anglais. À remplacer pour *Magic Link* et *Confirm signup* :

- Objet : `Ton lien de connexion à Kairo`
- Corps :

```html
<p>Bonjour,</p>
<p>Voici ton lien pour entrer dans Kairo. Il est valable une heure et ne sert qu'une fois.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email">Ouvrir Kairo</a></p>
<p>Si tu n'as rien demandé, ignore ce message : personne ne peut entrer sans ce lien.</p>
<p>Kairo, édité par Benabens (Benjamin Abensur EI).</p>
```

Le lien pointe vers `/auth/confirm` de l'app (flux déjà en place), jamais vers `{{ .ConfirmationURL }}`.

## Alertes d'offres (`scraper/alerts.py`)

Une étape du scan quotidien, placée **après** le recalcul du classement (`scrape.yml`) : les
doublons du jour sont élus et les notes corrigées par la faisabilité. Ce qu'une alerte porte,
pour tout compte :

- des offres **récentes seulement** : vues pour la première fois depuis moins de 48 h
  (`RECENT_HOURS`). Aucun arriéré ne part, ni pour un compte qui vient de s'inscrire, ni après
  une période sans clé d'envoi. 48 h couvrent le scan, la notation de la nuit et le scan
  suivant ; une offre notée plus tard que cela ne part pas ;
- la **note corrigée** (`rank_version` posé) : une note brute attend le classement ;
- **jamais une copie** : ni une ligne cachée derrière une autre source, ni une annonce déjà
  partie sous sa première source, ni deux lignes de la même annonce dans le même e-mail ;
- ni une offre écartée par les règles du compte, ni une offre qu'il a ajoutée lui-même ;
- **20 lignes au plus**, les mieux notées, puis « Et N autres dans ton Inbox ». Tout ce qui
  est annoncé ou compté est marqué (`alerted_at`) : rien ne revient le lendemain.

L'alerte d'un compte part à l'adresse de ce compte ; `KAIRO_ALERT_TO` ne redirige que celle du
propriétaire. Aujourd'hui seul le compte du scan (le propriétaire) en reçoit : l'ouvrir aux
autres comptes demande un réglage d'adhésion, un lien de désinscription, et de compter avec le
plafond Resend ci-dessous (une alerte par compte et par jour). Sans `RESEND_API_KEY` :
simulation, rien n'est marqué. Aperçu : `uv run python alerts.py --test`.

## Plafonds à connaître

- **Resend gratuit : 100 e-mails par jour, 3 000 par mois.** Chaque connexion par lien en consomme un. C'est le premier plafond atteint si l'ouverture marche : au-delà de ~60 connexions par jour, passer à l'offre payante (20 $/mois, 50 000 e-mails). Google ne consomme aucun e-mail.
- Supabase refuse plus d'un lien par adresse toutes les 60 secondes, et plafonne le total horaire (réglage ci-dessus).

## Vérifier

1. `scripts/domain/check.sh` : SPF, MX, DKIM, DMARC en vert.
2. Demander un lien depuis `/login` ; dans Resend → Emails, l'envoi apparaît « Delivered ».
3. Dans Gmail, « Afficher l'original » : SPF, DKIM et DMARC à **PASS**.
