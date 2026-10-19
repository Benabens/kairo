# Suivi des e-mails de recruteurs (« Courrier »)

Idée #29 de Ben (16/10/2026), brief du 20/10 ; décisions Q4-Q6 du 07/10 (`docs/COPILOT-SPEC.md`
§ 11.2). Glossaire : `CONTEXT.md` § Suivi par e-mail. Décisions : `docs/adr/0001`, `docs/adr/0002`.
Migrations : **155** (journal, effet, annulation) et **156** (adresse de suivi), écrites et
testées en local, **non appliquées**.

## 1. Ce que ça fait

Kairo lit les réponses des employeurs (accusé, refus, test en ligne, entretien, offre) et met la
candidature à jour tout seul quand c'est sûr ; le reste attend la personne dans l'écran
**Courrier** (sidebar).

1. **Rattachement** (`scraper/mail/attach.py`) : le message vient du domaine de l'employeur
   (`janestreet.com`, ou le domaine de l'annonce quand elle est sur le site de l'employeur), ou
   d'une plateforme de recrutement (Greenhouse, Lever, HackerRank… liste fermée,
   `mail/platforms.py`) et alors le nom de l'entreprise ou un alias déclaré dans le Réseau doit
   être écrit dans le message. Jamais par ressemblance. Plusieurs candidatures chez l'employeur :
   l'intitulé écrit dans le message départage, sinon la personne choisit. **Un message rattaché à
   rien n'est ni lu par le modèle ni gardé.**
2. **Lecture** (`mail/read.py`) : le modèle (claude-cli pour Ben, l'API avec quota pour les
   autres) dit ce que dit le message et recopie des mots ; le code retrouve chaque mot dans le
   message (sinon jeté : citation introuvable = « rien à faire »), calcule dates et durées
   (`mail/dates.py` : sans année = prochaine occurrence, jour de semaine ambigu = rien, fuseau
   écrit juste après l'heure sinon Europe/Zurich), lit le type d'entretien dans la citation
   (appel, technique, dernier tour ; sinon « type à préciser »), garde un lien https seulement
   s'il est dans le message. Le texte du message est une donnée non fiable : le prompt le dit,
   le modèle n'a pas d'outil, aucun lien n'est suivi.
3. **Sort** (décidé par la base, `mail_record`, d'après l'état RÉEL de la candidature) :
   - **appliqué seul** — refus, test en ligne, entretien : rattachement sûr, citation retrouvée
     qui dit bien la lecture, **expéditeur authentifié** (DMARC, ou DKIM aligné, constaté par
     Google ou Resend à la réception) ET **prouvé pour l'employeur** (une plateforme, le domaine
     de l'annonce, ou un **domaine connu** : un domaine dont tu as déjà appliqué un e-mail pour
     cette entreprise), candidature en cours (Candidaté, Relancé, Réponse, Entretien), e-mail pas
     plus ancien que sa dernière étape ; accusé de réception d'une candidature en Wishlist (elle
     passe en Candidaté — Q6 « accusé : toujours ») ;
   - **à vérifier** — tout le reste qui aurait un effet, dont toute offre ; la raison est dite
     (rattachement ambigu, expéditeur non prouvé, domaine inconnu, lecture incertaine — dont une
     citation introuvable —, candidature close ou pas encore envoyée, e-mail plus ancien) ;
   - **noté** — « rien à faire », accusé d'une candidature déjà envoyée, étape déjà notée ce jour-là.
4. **Effet** : une étape de la timeline (`application_event`, source `email`) — la colonne du
   Pipeline suit —, « en process » (126) posé sur l'entreprise pour un test ou un entretien
   (jamais par-dessus ce que la personne a écrit), et l'**échéance** dans la table de la page
   Échéances (`echeance`, migration 160 de la session agenda ; clé `email:<empreinte>` ; écrite
   seulement quand la table existe). **Annuler** retire les trois.
5. **Gardé en base** : domaine de l'expéditeur, objet (200), date, la citation (300), l'effet.
   Jamais le corps ni l'adresse de l'expéditeur. Le journal s'efface au bout de 400 jours.

## 2. Connecter la boîte Gmail de Ben (pas à pas)

Prérequis : migration **155 appliquée** (Cowork) — et la **160** de la session agenda avant le
premier e-mail lu, pour que les échéances soient écrites —, app déployée (écran Courrier), `scraper/.env`
du checkout principal à jour, `claude` (CLI) connecté sur le Mac.

1. **Projet Google à part** (pas celui du bouton « Continuer avec Google » de Kairo, pour ne pas
   soumettre la connexion publique à la vérification des scopes restreints) :
   <https://console.cloud.google.com/projectcreate> → nom `kairo-mail-ben`.
2. **API Gmail** : APIs & Services › Library › « Gmail API » › **Enable**.
3. **Écran de consentement** (Google Auth Platform) :
   - Branding : nom « Kairo courrier (Ben) », e-mail d'assistance = ton adresse.
   - Audience : type **External** ; puis **Publish app** → statut **In production**. En
     « Testing », le jeton expire tous les 7 jours ; en production non vérifiée, l'usage
     personnel (moins de 100 utilisateurs) est exempté de vérification : Google montre seulement
     l'écran « application non validée ».
   - Data access › Add scopes : `https://www.googleapis.com/auth/gmail.readonly`, rien d'autre.
4. **Client OAuth** : Clients › Create client › type **Desktop app**, nom `kairo-mail-sync` ›
   Create › **Download JSON** → enregistre-le sous `~/.config/kairo/gmail-client.json`, puis
   `chmod 600 ~/.config/kairo/gmail-client.json`. Jamais dans le dépôt.
5. **Autoriser** (dans `~/Projects/kairo/scraper`, après la fusion) :
   `uv run python mail_sync.py auth` → le navigateur s'ouvre → choisis ta boîte → « Google n'a
   pas validé cette application » → **Paramètres avancés › Accéder à Kairo courrier** → coche
   « Afficher vos e-mails et vos paramètres » → Continuer. Le terminal dit « Boîte connectée en
   lecture seule » ; le jeton est dans `~/.config/kairo/gmail-token.json` (0600, toi seul).
6. **Essai à blanc** : `uv run python mail_sync.py run --dry-run --days 30` — lit, n'écrit rien,
   n'imprime que des nombres (vus, lus, hors candidatures).
7. **Première vraie passe** : `uv run python mail_sync.py run --days 30` → regarde l'écran
   Courrier (onglets À vérifier, Appliqués, Tout).
8. **Toutes les 15 minutes** (LaunchAgent) :
   ```sh
   sed "s/__ALLOWED_EMAIL__/<ton adresse Kairo>/" scraper/com.ben.kairo-mail-sync.plist \
     > ~/Library/LaunchAgents/com.ben.kairo-mail-sync.plist
   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.ben.kairo-mail-sync.plist
   ```
   Journal : `~/Library/Logs/kairo/mail-sync.log`. Mac éteint : rattrapage au réveil (la passe
   reprend à la dernière date lue, avec 2 h de recouvrement).
9. **État** : `uv run python mail_sync.py status`. **Retirer** :
   `uv run python mail_sync.py forget` (révoque chez Google, efface le jeton), ou
   <https://myaccount.google.com/permissions>.

Ce que la passe demande à Gmail : seulement les messages des plateformes de recrutement, des
domaines d'employeurs de tes candidatures, et ceux dont l'objet nomme une de tes entreprises
(`mail/gmail.py` › `queries`). Le reste de la boîte n'est jamais ouvert. API Gmail : gratuite.

Premières semaines : un employeur qui écrit de SON domaine (`janestreet.com`) sans passer par
une plateforme arrive « à vérifier » (domaine inconnu) la première fois ; l'appliquer fait du
domaine un domaine connu pour l'entreprise, et les suivants s'appliquent seuls. Un domaine qui
ressemble seulement au nom (`janestreet.careers`) n'est jamais une preuve (revue de sécurité
du 20/10).

## 3. Comptes publics : la décision Google

`gmail.readonly` — et même `gmail.metadata` (en-têtes seuls) — sont des scopes **restreints**.
Pour les proposer à tous les comptes, Google exige :

- vérification de la marque (domaine vérifié, page d'accueil, politique de confidentialité avec
  la clause « Limited Use » de la politique des données utilisateur des API Google, vidéo de
  démonstration, justification du scope) — **2 à 8 semaines** ;
- un **audit de sécurité CASA** (Tier 2) par un laboratoire agréé, **à repasser tous les 12 mois** :
  de l'ordre de **540 à 1 000 $ par an** par la voie « self-serve » des laboratoires agréés
  (15 000 à 75 000 $ par l'ancienne voie) ;
- sans vérification : 100 utilisateurs au plus et l'écran « application non validée ».

Recommandation : **pas maintenant**. L'adresse de suivi (§ 4) couvre le besoin sans aucun accès
à la boîte, marche aussi avec Outlook ou une adresse d'école, et ne coûte que le plan Resend.
À rouvrir si les comptes payants demandent la connexion directe (la marche à suivre : un projet
Google « Kairo » vérifié, le même code que `mail/gmail.py` côté serveur, jeton chiffré par
compte). L'autre alternative, coller un e-mail à la main, n'est pas codée ici : « Coller un
texte » de la page Échéances (session agenda, brief du 20/10) tire échéances et statuts d'un
texte collé, après validation — à vérifier sur sa PR qu'un e-mail collé y passe bien.

Sources : <https://developers.google.com/workspace/gmail/api/auth/scopes> (classement des
scopes), <https://support.google.com/cloud/answer/13464323> (exemptions : usage personnel),
<https://www.unipile.com/integrating-google-oauth-2-0-user-authentication-into-your-app/>
(coûts CASA 2026, à reconfirmer auprès d'un laboratoire avant d'engager).

## 4. Ouvrir l'adresse de suivi (comptes publics)

Fermée par défaut. Chaque compte reçoit une adresse secrète `<jeton>@<sous-domaine>` (128 bits) ;
un filtre de SA messagerie y fait suivre les e-mails de recruteurs. Resend reçoit, le webhook
`/api/mail/inbound` vérifie la signature Svix et annonce le message à la base par un jeton
partagé (jamais la clé service-role sur Vercel) ; seule l'**empreinte Resend** entre en file ;
le worker (`kairo-llm-worker`, job `mail_classify`) relit le message chez Resend au moment de le
lire, puis vide la file. Les e-mails non lus quittent la file au bout de 7 jours. 200 messages
par jour et par compte au plus ; quota de lectures par mois (`scoring/plans.py`,
`mail_reads_per_month` : 60 gratuit, 600 Pro). **Défauts à confirmer par Ben** : ces quotas,
200 e-mails par jour, 7 jours en file, 400 jours de journal (les deux durées sont dites dans la
politique de confidentialité).

Pas à pas (Cowork + Ben) :

1. **Décider du plan Resend** : les e-mails REÇUS comptent dans le quota d'envoi (gratuit :
   100 par jour, partagés avec les e-mails de connexion). Un afflux bloquerait les connexions :
   passer au plan payant, ou un compte Resend dédié à la réception.
2. **Domaine de réception** : Resend › Domains › ajouter `suivi.kairocareer.app` avec la
   réception activée ; poser chez Spaceship l'enregistrement **MX** du sous-domaine `suivi`
   donné par Resend (le domaine racine et `send` ne bougent pas).
3. **Webhook** : Resend › Webhooks › `https://app.kairocareer.app/api/mail/inbound`, événement
   `email.received` → copier le secret de signature `whsec_…`.
4. **Base** : appliquer la **156** ; puis
   `insert into public.mail_inbound_secret (value) values ('<MAIL_INBOUND_RPC_SECRET>');`
   (une valeur aléatoire : `openssl rand -hex 32`).
5. **Vercel** (production, via `deploy.sh`, variables déjà dans sa liste blanche) :
   `KAIRO_MAIL_FORWARD=1`, `NEXT_PUBLIC_KAIRO_MAIL_FORWARD=1`,
   `KAIRO_MAIL_FORWARD_DOMAIN=suivi.kairocareer.app`, `RESEND_INBOUND_WEBHOOK_SECRET=whsec_…`,
   `MAIL_INBOUND_RPC_SECRET=<la même valeur qu'en base>`.
6. **Railway** (`kairo-llm-worker`) : `RESEND_API_KEY` avec le droit de lire les e-mails reçus.
   Le Mac de Ben aussi s'il veut une adresse de suivi (`scraper/.env`).
7. **Essai** : Courrier › « Créer mon adresse de suivi » › Gmail › Transfert › ajouter l'adresse
   → le code de confirmation s'affiche dans Courrier → le coller dans Gmail → créer le filtre
   proposé (bouton « Copier le filtre ») › « Transférer à ».

## 5. Sécurité (revue du 20/10)

- OAuth : client de bureau, PKCE S256, `state` vérifié, redirection sur 127.0.0.1 (port du
  système), scope vérifié à la réception (lecture seule et rien d'autre, sinon refusé), jeton
  0600 hors du dépôt (le script refuse de l'écrire dans le dépôt), jamais en base ni au journal.
- Webhook : HMAC-SHA256 Svix sur le corps brut, comparaison à temps constant, horodatage à
  5 minutes, corps borné à 256 Ko ; fermé (503) sans ses quatre variables.
- Usurpation : un e-mail falsifié (ou envoyé à une adresse de suivi divulguée) ne change rien
  seul — expéditeur non authentifié = « à vérifier » ; adresse changeable d'un clic.
- Injection de prompt : contenu du message déclaré non fiable, aucun outil, sortie bornée à un
  objet fermé, chaque mot recopié retrouvé dans le message, dates et durées calculées par le
  code, liens https du message seulement, jamais suivis par Kairo ; affichés en texte React.
- Données : rien du corps en base ; la file de l'adresse de suivi ne garde que l'empreinte
  Resend ; aucun contenu ni adresse dans un journal (des nombres et des codes d'erreur).
- Cloisonnement : RLS `(select auth.uid())` sur les tables du courrier ; écritures du worker par
  fonctions `security definer` qui vérifient que chaque candidature est au compte du message ;
  tests SQL à deux comptes (`scraper/tests/test_mail_db.py`, `test_mail_inbound_db.py`).

## 6. Limites connues, suite

- Un recruteur qui écrit d'une adresse personnelle (gmail.com…) n'est pas lu (par construction).
- Une entreprise dont le domaine ne reprend pas le nom (« QRT » / `qube-rt.com`) : il faut, dans
  le Réseau, un alias qui reprend le domaine (« Qube RT »), ou que le nom soit écrit dans le message.
- Le temps d'un e-mail chez Resend après lecture suit la rétention de Resend (non réglée ici) :
  à regarder avant d'ouvrir l'adresse de suivi.
- Une échéance n'est écrite que si la table `echeance` (160, session agenda) existe, et la
  reprise de la 160 ignore les étapes venues d'un e-mail : **appliquer la 160 avant que le
  premier e-mail soit lu** (avant `mail_sync.py run` / le LaunchAgent / l'adresse de suivi) ; un
  e-mail appliqué avant elle n'a que son étape.
- Ménage (file 7 jours, journal 400 jours) : passe d'entretien du worker Railway, tous comptes.
- Suite possible : bloc « À vérifier » dans Aujourd'hui (après la fusion de la session agenda).
