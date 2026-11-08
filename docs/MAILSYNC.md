# Suivi des e-mails de recruteurs (« Courrier »)

Idée #29 de Ben (16/10/2026), brief du 20/10 ; décisions Q4-Q6 du 07/10 (`docs/COPILOT-SPEC.md`
§ 11.2). Glossaire : `CONTEXT.md` § Suivi par e-mail. Décisions : `docs/adr/0001`, `docs/adr/0002`.
Migrations : **155** (journal, effet, annulation) et **156** (adresse de suivi), en prod depuis le
20/10 ; **176** (candidatures trouvées, § 7) ; **196** (preuve par le domaine de l'employeur et
rejeu, § 1 bis — en prod) ; **200** (réessai de tous les e-mails en attente, Oracle HCM, alias du
catalogue, intitulé deviné, § 1 ter — en prod) ; **202** (accusés après refus, domaines Apple /
Point72 et citations multilingues — 07/11, écrite et testée en local, **à appliquer par Cowork**).
**203** ajoute l'incident Gmail et le verrou d'e-mail unique (07/11, testée en local, à appliquer
par Cowork).

## 1. Ce que ça fait

Kairo lit les réponses des employeurs (accusé, refus, test en ligne, entretien, offre) et met la
candidature à jour tout seul quand c'est sûr ; le reste attend la personne dans l'écran
**Courrier** (sidebar).

1. **Rattachement** (`scraper/mail/attach.py`) : le message vient du domaine de l'employeur
   (`janestreet.com`, ou le domaine de l'annonce quand elle est sur le site de l'employeur), ou
   d'une plateforme de recrutement (Greenhouse, Lever, HackerRank… liste fermée,
   `mail/platforms.py`) et alors le nom de l'entreprise ou un alias déclaré dans le Réseau doit
   être écrit dans le message. Jamais par ressemblance. Plusieurs candidatures chez l'employeur :
   l'intitulé écrit dans le message départage, sinon la personne choisit. Un message rattaché à
   rien qui peut parler d'une candidature (accusé, refus, test, entretien) la **trouve** (§ 7) ;
   les autres ne sont ni lus par le modèle ni gardés.
   Un identifiant d'annonce explicitement cité (`ID`, `Job Number`, `Req`) et retrouvé tel quel
   dans l'URL officielle d'une seule carte prime sur les intitulés homonymes. Sinon l'intitulé
   cité dans le corps départage ; jamais un intitulé deviné. Les choix ambigus montrent aussi le
   lieu et la date de candidature.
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
     Google ou Resend à la réception) ET **prouvé pour l'employeur** (§ 1 bis), candidature en
     cours (Candidaté, Relancé, Réponse, Entretien — et, pour un refus, une carte en Refusé sans
     étape de refus ou en Sans nouvelles, 196), e-mail pas plus ancien que sa dernière étape ;
     accusé de réception **ou invitation à un test** d'une candidature en Wishlist ou Repéré
     (elle passe en Candidaté, et l'invitation ajoute l'étape test — décision du 07/11), ou accusé
     postérieur au refus de la même offre (nouveau cycle sur la MÊME
     carte, nouvelle étape Candidaté ; jamais une seconde carte) ;
   - **à vérifier** — tout le reste qui aurait un effet, dont toute offre ; la raison est dite
     (rattachement ambigu, expéditeur non prouvé, domaine inconnu, lecture incertaine — dont une
     citation introuvable —, candidature close ou pas encore envoyée, e-mail plus ancien) ;
   - **noté** — « rien à faire », accusé d'une candidature déjà envoyée (même quand plusieurs
     cartes sont possibles, aucune en Wishlist, 196), étape déjà notée ce jour-là, refus d'une
     carte déjà refusée par une étape.
4. **Effet** : une étape de la timeline (`application_event`, source `email`) — la colonne du
   Pipeline suit —, « en process » (126) posé sur l'entreprise pour un test ou un entretien
   (jamais par-dessus ce que la personne a écrit), et l'**échéance** dans la table de la page
   Échéances (`echeance`, migration 160 de la session agenda ; clé `email:<empreinte>` ; écrite
   seulement quand la table existe). **Annuler** retire les trois.
5. **Gardé en base** : domaine de l'expéditeur, objet (200), date, la citation (300), l'effet.
   Jamais le corps ni l'adresse de l'expéditeur. Le journal s'efface au bout de 400 jours.

## 1 bis. La preuve de l'employeur (196, 28/10)

Plainte de Ben du 28/10 : « Pinterest et plein d'autres m'ont refusé explicitement et ça n'apparaît
pas. » Les refus de `pinterest.com` étaient lus et rattachés, mais restaient « domaine inconnu » :
le domaine propre d'un employeur n'était jamais reconnu (ses annonces sont sur Greenhouse). Règle
(`scraper/mail/proof.py`, la même pour un message rattaché et une candidature trouvée) : expéditeur
**authentifié** à la réception, puis son domaine enregistrable (`mail.pinterest.com` →
`pinterest.com`) est, dans cet ordre :

| Preuve | Ce que c'est |
|---|---|
| `platform` | une plateforme de recrutement ou de test, ou un relais connu (listes fermées, `mail/platforms.py`) — le nom de l'employeur écrit dans le message |
| `posting` | le domaine de l'annonce, quand elle est sur le site de l'employeur |
| `known` | un domaine dont la personne a déjà appliqué un e-mail pour cette entreprise |
| `official` | un domaine relu à la main au dépôt, sous tous les noms d'une même firme de `top_firms.yaml` : la page carrière du registre (`registry.yaml` : `careers_url`, `params.domain`, `params.host`) ou un `mail_domains` de `top_firms.yaml`, vérifié à une source primaire (DRW : `drwholdings.com`, 301 vers `drw.com`) — c'est aussi la voie d'un code pays (`gresearch.co.uk`, `mistral.ai`) |
| `name` | le libellé du domaine ÉGAL au nom normalisé d'une entreprise où la personne a DÉJÀ une carte, ou à un alias explicite de son Réseau, mots collés, sur `.com`, `.net`, `.org`, `.edu` : `pinterest.com`, `mavensecurities.com`, `qube-rt.com` avec l'alias « Qube RT ». Jamais le seul nom cité par l'expéditeur : une candidature trouvée sans carte chez lui ne se prouve pas ainsi (il choisirait le nom ET le domaine — revue de sécurité du 28/10) |

Un domaine officiel d'une firme prouve aussi tous ses sous-domaines authentifiés et alignés DMARC
(`chicagotrading.com` → `mail.chicagotrading.com`). Exception étroite : un sous-domaine EXACT d'un service partagé peut être `official` seulement s'il
est écrit tel quel dans `mail_domains` pour cette firme (`email.apple.com` pour Apple) ; son domaine
parent (`apple.com`) reste refusé. Point72/Cubist est un seul groupe explicite et
`cubistsystematic.com` n'est officiel pour lui que parce qu'il est écrit et vérifié au catalogue.

Les accusés sont reconnus par leur citation originale en FR, DE, ES, IT, NL et PT (jamais par une
traduction). L'objet exact « Keep track of your application » est un e-mail de suivi Amazon, jamais
un accusé, même si le modèle en recopie une phrase qui parle d'une candidature.

Jamais une preuve (refus, chacun tenu par un test, `tests/test_mail_proof.py`) :

- un service grand public (`gmail.com`, `outlook.com`… `NOT_EMPLOYER`) ;
- un service qui envoie de SON domaine le texte de n'importe lequel de ses utilisateurs
  (`SHARED_SENDERS` : invitations Teams et iCloud, notifications GitHub, demandes PayPal, factures
  Stripe, messages de vendeurs Amazon…), même quand c'est le domaine de l'employeur — il rattache
  (nom écrit), l'effet attend la personne ; un outil d'agenda (Calendly…) non plus ;
- pour `name` : toute autre extension que `.com/.net/.org/.edu` — n'importe qui enregistre
  `janestreet.careers` (revue du 20/10), `janestreet.io` ou `janestreet.ch` ; un code pays passe par
  `mail_domains` ; un libellé qui est lui-même un suffixe (`co`, `com`) ;
- une inclusion (`pinterestcareers.com` n'est pas `pinterest`), un début de nom (`citadel.com` pour
  Citadel Securities), un nom réduit (`hudson-trading.com` pour Hudson River Trading,
  `careers.gs.com` pour Goldman Sachs), une ressemblance : jamais. Ceux-là s'apprennent en
  appliquant un de leurs e-mails (`known`), ou par un `mail_domains` vérifié.

Risque qui reste, assumé : un service partagé absent de la liste (liste fermée, forcément
incomplète), au nom d'un employeur où la personne a une carte, qui laisse ses utilisateurs écrire
un texte libre. L'effet reste annulable (Courrier › Annuler) ; la preuve est gardée
(`mail_message.sender_proof`) pour retrouver tout ce que `name` / `official` ont appliqué.
Le catalogue n'a pas de colonne « domaine de l'entreprise » : il prouve par l'adresse des annonces
(`posting`, et pour une trouvée celles de l'employeur que le compte voit).

**Rejeu** (196 ; remplacé par le réessai de la 200, § 1 ter, quand elle est appliquée —
`scraper/mail_redecide.py --dry-run | --apply` reste pour tous les comptes) : un message en attente d'une preuve (`domain`) ou
d'une lecture (`reading`) que les règles d'aujourd'hui tranchent reçoit le sort qu'il aurait eu —
la preuve REFAITE par son domaine gardé (aussi pour une lecture en attente : jamais supposée), la
lecture par sa citation gardée (`read.supports`), la décision par la base
(`mail_redecide` → `mail_decide` / `mail_found_settle`, les fonctions de `mail_record` et
`mail_discover`), dans l'ordre des dates, sur l'état réel des candidatures. Annulable comme
d'habitude ; idempotent ; l'essai à blanc fait tout puis le défait (point de sauvegarde : il prend
les verrous de ligne le temps de la transaction, rien n'est écrit). Appliquer un e-mail d'un
domaine inconnu le rend `known` : avec le rejeu de fin de passe allumé, les autres e-mails de cette
entreprise en attente suivent à la passe suivante.

## 1 ter. Plus aucun e-mail en attente en silence (200, 04/11)

Demande de Ben du 04/11 (brief « mail-pending ») : des e-mails de JPMorgan jamais lus, un trou dans
la relecture, 61 e-mails « à vérifier » jamais repris. Constat et causes (prod, lecture seule) :

- **Jamais lus** — les trois e-mails d'Oracle HCM pour JPMorgan du 14/10
  (`eino.fa.sender@workflow.mail.us2.cloud.oracle.com`, « JPMorgan Chase & Co. Human Resources »)
  étaient bien rendus par Gmail (objet « application »), puis **écartés sur leurs en-têtes**
  (`sync.read_all` › `found.candidate`) : `oracle.com` n'était pas une plateforme (la liste avait
  `oraclecloud.com`, le domaine des liens, pas celui de l'expéditeur), et le tri sur l'objet
  ne connaissait pas « your **job** application ». Rien n'en partait au modèle ni en base.
- **Le trou** — la première passe partait de « maintenant moins 14 jours » ; le premier job
  (connexion le 22/10 à 19:27) a échoué 9 fois sur le débit de Gmail (§ 8 de MAIL-CONNECT) et n'a
  réussi que le 23/10 à 11:57 : il a lu depuis le 09/10 11:57, alors que le rattrapage s'arrêtait
  au 08/10 19:27 (connexion − 14 jours). Trou de **16 h 30**, rien d'autre : le 08/10→22/10 a été
  relu par cette première passe (89 e-mails gardés du 09/10 au 22/10). `backfill_read = 36`,
  `backfill_found = 0` pour juillet→08/10 ne sont pas une panne : le rattrapage n'a lu que ce que
  les filtres d'alors laissaient passer — 33 e-mails gardés, dont 22 « rien à faire » (surtout
  des lettres de UBS et de Stripe : une carte chez eux suffit à tout rattacher) et seulement 11
  de candidatures (Pinterest, Jane Street, Cloudflare), toutes rattachées à des cartes
  existantes, donc aucune « trouvée ». Ben a
  postulé surtout à partir d'octobre. Corrigé : la première passe part de la connexion moins
  14 jours (`connect.run_account`), et une liste Gmail n'est plus tronquée à 200 identifiants
  (2 000, `Mailbox.list_ids` : au-delà, les plus anciens étaient perdus et le curseur passait
  par-dessus).
- **61 en attente** — le rejeu de la 196 ne reprenait que deux raisons (`domain`, `reading`),
  une fois, et il était éteint par défaut.

Ce qui change (décisions de Ben du 04/11) :

1. **Oracle HCM = plateforme d'ATS** (`platforms.HOSTED_ATS`) : un sous-domaine de
   `cloud.oracle.com`, reconnu comme Greenhouse ou Workday — expéditeur authentifié + nom de
   l'employeur écrit (le nom affiché « JPMorgan Chase & Co. Human Resources » suffit ; « Human
   Resources » est retiré du nom cité). `oracle.com` lui-même n'en est PAS une : Oracle y écrit
   aussi pour lui-même (Goldman écrit de `GSRecruiting@oracle.com` : ses e-mails se rattachent à
   la carte par le nom, sans prouver l'expéditeur). Aucune exception « nom affiché seul » pour un
   service grand public.
2. **Alias EXPLICITES du catalogue des firmes** (`top_firms.yaml`) : « JPMorgan Chase & Co. »,
   « JPMorganChase », « J.P. Morgan » sont JPMorgan ; « IMC » est « IMC Trading ». Ils
   rattachent (nom écrit, `Candidate.names`) et retrouvent les cartes d'un employeur cité (le
   worker les remet à la base, `found_names` → `mail_message.found_keys`) ; ils ne prouvent jamais
   un domaine (`name` ne lit que les noms des cartes et du Réseau : `hrt.com` ne prouve pas HRT).
   Ajouts du 04/11 : `mail_domains: [gs.com]` pour Goldman Sachs (www.gs.com → 301
   goldmansachs.com, DMARC p=reject), l'alias « Mistral » de Mistral AI (ses annonces LinkedIn).
3. **Firme prouvée, pas d'intitulé** : chez un employeur où la personne a des cartes, le message
   les rejoint (une seule → elle ; celle qui porte déjà l'étape ce jour-là ou après ; sinon la
   personne choisit) ; sans carte, la candidature est **créée quand même** — intitulé = celui du
   test, sinon l'objet de l'e-mail (`found.subject_title` : « EMEA SEP 2027 » pour « Your
   HackerRank JPMorganChase - EMEA SEP - 2027 Invitation »), statut de l'étape lue (test reçu =
   « Test en ligne », colonne En process), marquée **« intitulé à confirmer »**
   (`mail_message.title_guess`) : Courrier › « Confirmer l'intitulé » / « Corriger l'intitulé »
   (`mail_found_confirm`, l'offre privée née du message est renommée). Un intitulé deviné ne
   désigne jamais une carte ni une annonce. Toujours : expéditeur authentifié, employeur prouvé,
   citation retrouvée, accès (paywall), Annuler.
4. **Réessai de TOUS les e-mails en attente** (`mail_retry`, `mail/redecide.py` › `attempt` /
   `retry`) : compteur d'essais (`tries`), prochain essai (`next_try_at`), dernier (`tried_at`) ;
   premier essai 15 min après l'arrivée en attente, puis 1 h, 6 h, 24 h, 72 h ; au 5e essai — tout
   de suite pour une offre ou un expéditeur non authentifié — l'e-mail attend la personne.
   Courrier : « Kairo réessaie » (avec l'essai en cours et le prochain) et « À vérifier » (ce qui
   attend la personne, avec la raison et les actions : rattacher, ajouter, écarter). Un geste de
   la personne dans Courrier, ou une candidature ajoutée, redonne un essai à ceux qui
   l'attendaient. Le worker refait sans relire le message : preuve par le domaine gardé, lecture
   par la citation gardée, carte dont l'intitulé est écrit dans l'objet, intitulé deviné, alias.
   Le réessai clôt chaque passe (Mac et Railway), **allumé par défaut** — sûr : la décision est
   celle de `mail_record` / `mail_discover`, annulable ; `KAIRO_MAIL_REDECIDE=0` l'éteint. Sans la
   200, le rejeu de la 196 tel quel.
5. Relevés pendant l'essai à blanc du 04/11 : une annonce RETIRÉE sur laquelle la personne a une
   carte reste trouvable par le nom (`mail_firm_offers` — l'annonce JPMorgan a été retirée le
   02/11, son accusé du 14/10 doit la retrouver) ; un message emporte au plus 10 cartes possibles
   (`record.MAX_CANDIDATES`, la contrainte de la 155 : un « rien à faire » de Pinterest rattaché à
   14 cartes était refusé) ; mots de lecture ajoutés : « successfully submitted », « as we
   review » (accusé), « take-home » (test).
6. Deux affinages de la décision : un accusé prouvé pour la **même annonce** qu'une carte
   « Ignoré » la fait partir (Candidaté) — la personne y a postulé ; un e-mail plus ancien que la
   dernière étape, ou d'une carte close, dont l'étape est **déjà dans la timeline** ce jour-là ou
   après, est noté au lieu d'attendre ; le même test lu par deux e-mails le même jour aussi.

**Rejeu d'un compte** (`scraper/mail_replay.py --user <id> --dry-run | --apply`) : relit la boîte
connectée depuis le début du rattrapage (ou `--since`) avec les règles d'aujourd'hui — un message
déjà en base n'est jamais relu par le modèle —, dit les fenêtres jamais relues
(`connect.missing_windows`, calculées par compte), puis remet le tout à la base EN UNE FOIS avec
les e-mails en attente, dans l'ordre des dates (`mail_retry` : un accusé relu fait partir la carte,
le test en attente qui suit s'y rattache). L'essai à blanc garde ce qu'il a lu
(`~/.config/kairo/mail-replay-<x>.json`, 0600, 24 h) ; `--apply` applique ce plan-là.
`--rehearse-db` : décider sur une copie locale quand la 200 n'est pas encore en prod.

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
   n'imprime que des nombres (vus, lus, hors candidatures, candidatures trouvées et sûres).
7. **Première vraie passe** : `uv run python mail_sync.py run --days 30` → regarde l'écran
   Courrier (onglets À vérifier, Trouvées, Appliqués, Tout).
7 bis. **Rattrapage des mois passés** (après la 176) : `uv run python mail_sync.py backfill
   --dry-run` d'abord (nombres seulement), puis `uv run python mail_sync.py backfill` — depuis le
   1er juillet de l'année en cours (`--since AAAA-MM-JJ` pour un autre jour), semaine par semaine,
   200 lectures par le modèle au plus par lancement (`--limit`). Arrêté avant la fin : relancer
   la même commande, il reprend à la dernière semaine finie (`~/.config/kairo/gmail-backfill.json`,
   des dates seulement). Idempotent ; il ne touche pas au curseur des passes régulières.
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
domaines d'employeurs de tes candidatures, ceux dont l'objet nomme une de tes entreprises et —
depuis la 176 — ceux dont l'objet parle d'une candidature (`FOUND_SUBJECTS` : application,
candidature, interview, entretien, assessment…, hors Promotions, Réseaux sociaux et Forums)
(`mail/gmail.py` › `queries`). Le reste de la boîte n'est jamais ouvert ; un message ouvert qui
ne passe pas la présélection (`found.candidate`) ne part pas au modèle. API Gmail : gratuite.

Un employeur qui écrit de SON domaine (`janestreet.com`) est prouvé par la règle `name` ou
`official` (§ 1 bis) ; un domaine qui ne reprend pas exactement son nom (`hudson-trading.com`)
arrive « à vérifier » (domaine inconnu) la première fois — l'appliquer en fait un domaine connu,
et les suivants s'appliquent seuls (ceux déjà en attente aussi, à la passe suivante). Un domaine
qui ressemble seulement au nom (`janestreet.careers`) n'est jamais une preuve (revue de sécurité
du 20/10).

## 3. Comptes publics : la décision Google

**Décision de Ben du 22/10 : « Connecter Gmail » pour tous les comptes** — `docs/MAIL-CONNECT.md`
(migration 177, projet Google à part, plafond de 100 comptes tant que l'application n'est pas
vérifiée, dossier de vérification `docs/mail-connect/VERIFICATION.md`). Le montage du § 2 reste
le secours du propriétaire. Ce qui suit est l'analyse du 20/10, gardée pour ses chiffres.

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

## 7. Candidatures trouvées (migration 176, 22/10)

Demande de Ben (22/10) : « que ça capte tout ce à quoi j'ai postulé ». Pour tous les comptes, par
le même chemin quelle que soit la source (`sync.read_all` : boîte Gmail lue du Mac, adresse de
suivi lue par le worker Railway) ; rien de codé pour une personne ou un employeur.

1. **Présélection** (`mail/found.py` › `candidate`, sans modèle) : un message rattaché à aucune
   candidature part au modèle seulement s'il vient d'une plateforme de recrutement ou d'un relais
   connu, ou d'un domaine qui n'est pas un service grand public et dont l'objet parle d'une
   candidature. Sinon il est oublié, comme avant.
   **Rattaché sans preuve du poste** : une seule carte chez l'employeur (ou plusieurs) dont
   l'intitulé n'est pas écrit dans le message ne prouve pas qu'il parle d'ELLE. Il est lu avec
   l'intitulé (même appel au modèle) : le poste d'une des cartes (`found.same_post` : même
   intitulé comparable, ou l'un écrit dans l'autre à partir de deux mots) → elle, règles de la
   § 1 ; un autre poste → trouvé (ci-dessous), jamais créé seul ; pas d'intitulé écrit → comme
   avant. Un refus pour le poste B ne s'applique donc plus à la carte A.
2. **Lecture** (`read.find`, prompt `FOUND_SYSTEM`) : le contrat de la § 1 plus l'employeur et
   l'intitulé du poste, recopiés mot pour mot. Le code les retrouve en mots entiers dans le
   message (nom affiché, objet, texte), sinon ils sont jetés ; jamais la plateforme qui envoie à
   la place de l'employeur ; un suffixe « Recruiting », « Careers »… est retiré (ce qui reste est
   toujours écrit). Sans employeur écrit ou sans candidature (« autre ») : rien n'est gardé.
3. **Preuve et offre** (`found.proof_of`, `found.offer_of`, RPC `mail_offers_of`) : employeur
   prouvé = plateforme de recrutement ou de test (pas un agenda : n'importe qui s'en sert), relais
   connu, domaine d'une annonce de cet employeur que le compte voit, ou son propre domaine
   (`official`, `name`, `known` — § 1 bis, 196). Offre du catalogue
   seulement si l'annonce est prouvée et unique, et un intitulé cité : un lien https du message
   qui a sa clé d'annonce (`kairo_url_key`) et dont l'intitulé contient le cité (deux mots au
   moins ; sans intitulé, un lien de pied de message ne prouve rien), ou employeur + intitulé
   exacts ; la ligne GARDÉE d'un groupe de doublons ; sinon une
   offre PRIVÉE du compte (source `custom:email`, rangée en stage si l'intitulé le dit, sinon en
   emploi), comme l'ajout à la main du kanban.
4. **La base décide** (`mail_discover`) :
   - **même candidature** (même employeur par nom normalisé + alias explicites du Réseau, même
     intitulé l'année et la mention de genre mises à part — `mail_post_key`, miroir de `postKey` de
     l'app —, en Wishlist ou envoyée à un mois près du message ; pour une réponse, refus, test,
     entretien ou offre, envoyée jusqu'à six mois avant ; ou la même annonce) : le message s'y
     rattache selon les règles de la § 1, **jamais une seconde carte** ;
   - **créée seule** : expéditeur authentifié ET employeur prouvé ET citation retrouvée ET
     intitulé écrit (depuis la 200 : ou deviné, « à confirmer », § 1 ter) ET pas une offre → la candidature naît à l'étape que le message prouve
     (Candidaté, Refusé, test en ligne, entretien), **datée du message**, marque « trouvée dans
     tes e-mails » (carte du Pipeline, fiche) et Annuler ;
   - **à vérifier** sinon, avec sa raison (expéditeur non prouvé, employeur non prouvé, lecture
     incertaine, offre, intitulé non écrit, plafond d'offres privées atteint). Un **accusé**
     authentifié et prouvé qui cite mot pour mot un autre intitulé chez un employeur déjà suivi
     crée au contraire sa propre candidature ; l'offre du catalogue est retenue par intitulé et
     identifiant cité, sinon une offre privée est créée. Courrier › « Ajouter au Pipeline » (intitulé à écrire s'il manque, type
     d'entretien), « Tout ajouter » (celles qui ont leur intitulé et aucune carte possible, de la
     plus ancienne à la plus récente ; une offre se confirme une par une), ou « Écarter ».
   - Un compte **sans accès** (paywall) : rien n'est créé, même par le worker (`mail_has_access`).
5. **Annuler** (`mail_found_undo`) : la carte créée part avec son offre privée si rien ne l'a
   touchée depuis (aucune autre étape, note, autre e-mail, modification, entretien noté,
   préparation « Mon CV », copilote, formulaire officiel, envoi, échéance autre que la sienne) ;
   sinon seule l'étape de ce message part, la carte reste. Rien d'autre n'est jamais supprimé ; effacer la ligne du
   journal laisse la carte.
6. **Affichage** : ce sont des candidatures comme les autres (Pipeline, Entreprises, historique par
   entreprise, Aujourd'hui) ; Courrier dit « N candidatures trouvées dans tes e-mails · M à
   ajouter ».
7. **Rattrapage** : `mail_sync.py backfill` (§ 2, étape 7 bis) pour la boîte Gmail ; à la
   reprise, les messages déjà lus de la semaine interrompue (même sans rien garder) ne repartent
   pas au modèle. Une erreur de la base sur un message est comptée, la passe continue. Pour
   l'adresse de suivi, il n'existe pas et Courrier le dit : un ancien e-mail transféré à la main
   vient de la personne, pas de l'employeur (rien ne le prouve).
8. **Gardé en plus** : l'employeur et l'intitulé cités, l'offre prouvée, la preuve, la candidature
   et l'offre créées. Jamais le corps. Les fonctions de la personne passent le paywall
   (`mail_found_guard` : abonnement en cours ou propriétaire) ; le worker n'est pas concerné.

Décisions prises par la session, à confirmer par Ben : « même mois » lu comme **à 31 jours
près** (pas le mois du calendrier : un accusé du 30/08 et un autre du 02/09 sont la même
candidature) ; une réponse rejoint une candidature envoyée **jusqu'à six mois** avant elle ;
une carte en **Wishlist** au même intitulé est toujours la même candidature ; « date de
candidature = date du message » vaut aussi pour un refus trouvé sans accusé (la vraie date est
plus tôt, inconnue) ; le relais **LinkedIn** (« jobs-noreply », candidature simplifiée) compte
comme plateforme ; « rien de supprimé » lu comme « rien supprimé par Kairo » — **Annuler**, geste
de la personne, retire la carte qu'un e-mail a créée si rien ne l'a touchée.

## 6. Limites connues, suite

« Your Amazon job application is incomplete! » remet la carte en Repéré et laisse dans
Aujourd'hui / Courrier l'alerte « candidature non terminée » ; la règle est déterministe.

- Un recruteur qui écrit d'une adresse personnelle (gmail.com…) n'est pas lu (par construction).
- Une entreprise dont le domaine ne reprend pas le nom (« QRT » / `qube-rt.com`) : il faut, dans
  le Réseau, un alias qui reprend le domaine (« Qube RT »), ou que le nom soit écrit dans le message
  (rattachement), puis l'appliquer une fois (preuve `known`) — ou un `mail_domains` vérifié dans
  `top_firms.yaml`.
- Le temps d'un e-mail chez Resend après lecture suit la rétention de Resend (non réglée ici) :
  à regarder avant d'ouvrir l'adresse de suivi.
- Une échéance n'est écrite que si la table `echeance` (160, session agenda) existe, et la
  reprise de la 160 ignore les étapes venues d'un e-mail : **appliquer la 160 avant que le
  premier e-mail soit lu** (avant `mail_sync.py run` / le LaunchAgent / l'adresse de suivi) ; un
  e-mail appliqué avant elle n'a que son étape.
- Ménage (file 7 jours, journal 400 jours) : passe d'entretien du worker Railway, tous comptes.
- Aujourd'hui montre le nombre d'e-mails qui attendent réellement la personne. Une autorisation
  Gmail expirée est aussi visible dans le shell entier (masquable pour la journée) et déclenche
  un e-mail Resend une fois par incident ; après reconnexion, la passe repart du curseur avec son
  recouvrement et rattrape automatiquement la période manquée.
- Candidatures trouvées (176) : un employeur qui écrit d'un domaine de service grand public
  (`google.com` est dans `NOT_EMPLOYER`) n'est trouvé que par sa plateforme de recrutement ;
  Indeed n'est pas un relais reconnu (format de ses accusés non vérifié) ; l'intitulé comparable
  de la base (`mail_post_key`, `unaccent`) et celui de l'app (`postKey` › `orgNameKey` du Réseau)
  diffèrent pour ø, æ, ß, ł (témoin `mail-post-key-sql.test.mts` sur le reste) ; l'export du compte
  (141) ne contient pas encore le journal du courrier (manque d'avant la 176).
