# « Connecter Gmail » en un clic, pour tous les comptes

Décision de Ben (22/10/2026) : « mets en place le truc parfait, bien pour les users y compris pour
moi ». Brief « mail-connect » de Cowork. Migration **177** (écrite et testée en local, **non
appliquée**), sur la **176** (candidatures trouvées, `docs/MAILSYNC.md` § 7). Le montage du
propriétaire (projet Google « kairo-mail-ben », client de bureau, `mail_sync.py`, LaunchAgent,
`docs/MAILSYNC.md` § 2) reste en **secours**, documenté ; Ben passe désormais par le même bouton
que tout le monde.

## 1. Ce que ça fait

1. **Courrier › Boîte Gmail › « Connecter Gmail »** (aussi dans Réglages › Courrier, et à
   l'accueil : interrupteur « Retrouver mes candidatures dans Gmail »). Avant de partir chez
   Google, Kairo annonce l'écran « Google n'a pas validé cette application » et quoi cliquer.
2. **Autorisation côté serveur** (`/api/mail/google/start`, `/callback`) : client OAuth WEB d'un
   projet Google À PART de la connexion à Kairo (les scopes restreints ne touchent jamais l'écran
   de connexion public) ; scope `gmail.readonly` SEUL (tout autre jeton est révoqué et refusé) ;
   PKCE S256 ; état + vérificateur dans un cookie httpOnly SCELLÉ (`user_id` en donnée associée,
   dix minutes). Avant Google : session, abonnement (paywall), place libre, 10 tentatives par heure.
3. **Jeton de rafraîchissement SCELLÉ** (AES-256-GCM, clé `KAIRO_MAIL_TOKEN_KEY` hors de la base,
   format de `app/src/lib/sealed.ts` / `scraper/apply/sealed.py`, `user_id` en donnée associée :
   recopié sur la ligne d'un autre compte, il ne se descelle pas). La base n'a jamais le jeton en
   clair ; un compte ne lit jamais le scellé (droits par colonne), même le sien ; jamais dans un
   journal ni une réponse au navigateur.
4. **Lecture par le worker de la file** (job `mail_gmail`, `scraper/mail/connect.py`) : le worker
   Railway enfile une lecture par boîte toutes les **15 minutes** (`mail_gmail_enqueue`) ; le
   compte du propriétaire est lu par **son Mac** (abonnement Claude, LaunchAgent
   `com.ben.kairo-llm-worker`, toutes les 15 min, lots de 200 lectures), les autres par le worker Railway (API, quota
   `mail_reads_per_month` du plan, partagé avec l'adresse de suivi). Requête Gmail filtrée côté
   Google : plateformes de recrutement, domaines des employeurs, objets qui parlent d'une
   candidature. Mêmes règles que `mail_sync.py` : corps jamais gardé, citation vérifiée,
   DMARC / DKIM, candidatures trouvées (176).
5. **Rattrapage à la connexion** : depuis le 1er juillet (de la saison), semaine par semaine, dans
   la même limite de lectures (40 par job, job suivant une minute après tant qu'il n'est pas
   fini), jusqu'à là où la première passe a commencé ; progression dans Courrier (« jusqu'au
   12 sept. pour l'instant · 120 e-mails relus, 9 candidatures trouvées »).
6. **Plafond** : 100 comptes (`kairo_config.mail_gmail_cap`) tant que Google n'a pas vérifié
   l'application. Google compte chaque compte qui autorise **pour toute la vie du projet**, sans
   remise à zéro (<https://support.google.com/cloud/answer/13463817>) : Kairo tient le même
   compteur (`mail_gmail_granted`, `mail_gmail_ever`), qu'une déconnexion ne fait pas baisser.
   Au-delà, le bouton dit « complète pour l'instant » et propose l'adresse de suivi ; un compte
   déjà compté se reconnecte toujours. Le compte d'essai de Cowork compte aussi.
7. **Paywall** : réservé à l'abonnement (`kairo_has_access`) ; sans lui, rien n'est lu, aucune IA
   (`mail_gmail_accounts` ne rend que les comptes qui ont accès), et une lecture n'est jamais
   faite au-delà du quota restant du plan. **Déconnecter** est toujours permis — dans Courrier,
   Réglages, et sur la page d'abonnement pour un compte qui n'en a plus : la boîte est effacée, son
   jeton part dans la file `mail_gmail_revoke` (déclencheur ; aussi pour une boîte remplacée par
   une autre ou un compte supprimé) et le worker Railway le révoque chez Google dans les minutes
   qui suivent ; rien n'est rendu au navigateur ; courrier et candidatures restent.
8. **Autorisation retirée** (par la personne chez Google, ou expirée) : Courrier le dit
   (« Reconnecter Gmail », avec la même annonce de l'écran Google) et plus aucune lecture n'est
   enfilée pour elle jusqu'à la reconnexion.

## 2. Ce que Cowork fait (dans l'ordre)

1. Appliquer la **176** puis la **177** (Supabase). Retours arrière : `supabase/rollback/`.
2. Créer le projet Google et le client (§ 3), puis donner le fichier JSON du client à Ben.
3. Ben lance `bash scripts/setup-mail-oauth.sh <fichier JSON>` (§ 4).
4. Déployer l'app (`./deploy.sh` depuis un worktree propre : les variables posées par le script
   restent sur Vercel) ; le worker Railway suit main (et le script l'a redéployé).
4 bis. Le Mac (lecture de la boîte de Ben) : mettre à jour le checkout `~/Projects/kairo` qui sert
   les LaunchAgents (sans le nouveau code, son worker ne connaît pas le job `mail_gmail`), puis
   réinstaller `com.ben.kairo-llm-worker` (cadence passée à 15 min) :
   `cp scraper/com.ben.kairo-llm-worker.plist ~/Library/LaunchAgents/ && launchctl bootout
   gui/$(id -u)/com.ben.kairo-llm-worker; launchctl bootstrap gui/$(id -u)
   ~/Library/LaunchAgents/com.ben.kairo-llm-worker.plist`.
5. Ouvrir l'adresse de suivi à tous (§ 5) si ce n'est pas déjà fait.
6. Essai : Courrier › Connecter Gmail avec le compte de Ben, puis un compte d'essai abonné.
7. Si le LaunchAgent de secours `com.ben.kairo-mail-sync` avait été installé sur le Mac : le
   retirer (`launchctl bootout gui/$(id -u)/com.ben.kairo-mail-sync`) — deux lectures de la même
   boîte ne se gênent pas (un message n'est enregistré qu'une fois), mais elles lisent deux fois.

## 3. Google Cloud Console (Cowork)

1. **Projet à part** : <https://console.cloud.google.com/projectcreate> → nom `kairo-gmail`.
   Jamais le projet du bouton « Continuer avec Google » de Kairo.
2. **API Gmail** : APIs & Services › Library › « Gmail API » › **Enable**.
3. **Google Auth Platform › Branding** :
   - App name **« Kairo »** (c'est le nom que l'écran « non validée » montre : « Accéder à Kairo
     (non sécurisé) », comme le dit l'app) ; e-mail d'assistance : celui de Ben ; logo : le
     lockup de `app/public/logo/` (facultatif, le logo déclenche aussi une vérification) ;
   - **Application home page** : `https://kairocareer.app` (son pied de page lie la politique) ;
   - **Privacy policy** : `https://app.kairocareer.app/legal/confidentialite` (paragraphe « Boîte
     Gmail connectée » et clause Limited Use : `#gmail`, `#google-limited-use`) ;
   - **Terms of service** : `https://app.kairocareer.app/legal/cgv` ;
   - **Authorized domains** : `kairocareer.app` (vérifié dans Search Console au nom de Ben).
4. **Audience** : type **External** ; puis **Publish app** → statut **In production** (en
   « Testing », les jetons expirent au bout de 7 jours et seuls les testeurs entrent). Tant que la
   vérification n'est pas faite : 100 utilisateurs au plus et l'écran « non validée » (c'est le
   plafond de la 177).
5. **Data access › Add or remove scopes** : `https://www.googleapis.com/auth/gmail.readonly`, rien
   d'autre (pas `openid`, pas `email`).
6. **Clients › Create client** : type **Web application**, nom `kairo-gmail-web` ;
   - Authorized JavaScript origins : `https://app.kairocareer.app` ;
   - Authorized redirect URIs : `https://app.kairocareer.app/api/mail/google/callback` (et, pour
     un essai local, `http://localhost:3005/api/mail/google/callback`) ;
   - Create › **Download JSON**.

## 4. Les secrets (Ben)

`bash scripts/setup-mail-oauth.sh ~/Downloads/client_secret_….json` — vérifie que c'est un client
web avec la bonne redirection, puis pose sans rien afficher : `GOOGLE_MAIL_CLIENT_ID`,
`GOOGLE_MAIL_CLIENT_SECRET`, `KAIRO_MAIL_TOKEN_KEY`, `NEXT_PUBLIC_KAIRO_MAIL_GMAIL=1` dans Vercel ;
les trois premières dans Railway (`kairo-llm-worker`, redéployé) et dans `scraper/.env` du Mac
(0600) ; la clé et l'identifiant du client dans le vault (Comptes & accès (sensible)). Ensuite :
`launchctl kickstart -k gui/$(id -u)/com.ben.kairo-llm-worker`, et supprimer le fichier JSON.

## 5. L'adresse de suivi, ouverte à tous

Interrupteurs à basculer par Cowork (Vercel, `deploy.sh`) : `KAIRO_MAIL_FORWARD=1` et
`NEXT_PUBLIC_KAIRO_MAIL_FORWARD=1`, avec ce qu'exige `docs/MAILSYNC.md` § 4 (domaine de
réception `suivi.kairocareer.app` chez Resend, MX chez Spaceship, webhook, `RESEND_API_KEY` du
worker, `MAIL_INBOUND_RPC_SECRET`). Dans Courrier : pas à pas Gmail (filtre prêt à copier, code de
confirmation affiché), Outlook et autres messageries, et **« Vérifier la réception »** (combien
d'e-mails l'adresse a reçus aujourd'hui — un compteur, jamais un contenu). Elle n'a pas de
rattrapage, et Courrier le dit.

## 6. Sécurité

- OAuth : client web confidentiel (secret côté serveur seulement), PKCE S256, `state` aléatoire
  comparé à temps constant, cookie scellé lié au compte, `prompt=consent`, scope vérifié à la
  réception (lecture seule et rien d'autre, sinon révoqué), redirection fixe.
- Jeton : scellé AES-256-GCM, clé hors base (Vercel, Railway, Mac), `user_id` en donnée
  associée ; colonnes lisibles par un compte sans le jeton (`grant select (…)`) ; RLS
  `(select auth.uid())` + politique RESTRICTIVE `paywall` ; écritures par fonctions `security
  definer` seulement (`mail_gmail_save`, `_forget`, worker : `_accounts`, `_enqueue`, `_progress`).
- Un échec après l'échange révoque le jeton chez Google (un accès rendu sans jeton de
  rafraîchissement aussi) ; Déconnecter efface et le worker révoque. L'état d'une autorisation et
  un jeton portent leur usage dans le scellé : l'un ne se lit jamais comme l'autre.
- Erreurs reconnues par leur code, jamais par leur texte (`KG001` = complet, `42501` = paywall).
- `deploy.sh` ne liste VOLONTAIREMENT pas les quatre variables : seule `scripts/setup-mail-oauth.sh`
  les pose (même clé sur Vercel, Railway et le Mac), un `.env.local` ne peut pas les écraser.
- Journal : des codes et des nombres, jamais un jeton, une adresse ni un contenu.
- Tests : `scraper/tests/test_mail_gmail_db.py` (deux comptes, paywall, plafond, jeton jamais
  lisible), `test_mail_connect.py`, `test_mail_worker.py`, `app/src/lib/__tests__/mail-gmail.test.mts`.

## 7. La vérification Google (pour sortir des 100 comptes)

Dossier prêt à soumettre : `docs/mail-connect/VERIFICATION.md` (justification du scope, script
de la vidéo, CASA). Décision de Ben attendue : la lancer maintenant ou à l'approche des 100
comptes (coût et délais au § 3 de `docs/MAILSYNC.md`).
