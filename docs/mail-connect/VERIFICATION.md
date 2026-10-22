# Vérification Google de « Kairo » (scope restreint `gmail.readonly`) — dossier prêt à soumettre

Pour sortir du plafond de 100 comptes et de l'écran « Google n'a pas validé cette application »
(`docs/MAIL-CONNECT.md` § 7). À soumettre depuis Google Auth Platform › **Verification center**
du projet `kairo-gmail`, une fois l'app en production (statut « In production »).

Faits rappelés de `docs/MAILSYNC.md` § 3 (sources citées là-bas, à reconfirmer auprès d'un
laboratoire avant d'engager) : vérification de la marque puis du scope restreint, **2 à 8
semaines** ; **audit de sécurité CASA** (Tier 2) par un laboratoire agréé, **à repasser tous les
12 mois**, de l'ordre de **540 à 1 000 $ par an** par la voie « self-serve ».

## 1. Avant de soumettre (liste de contrôle)

- [ ] Domaine `kairocareer.app` vérifié dans Google Search Console par le compte propriétaire du
      projet.
- [ ] Page d'accueil `https://kairocareer.app` : décrit Kairo et lie la politique de
      confidentialité (pied de page, déjà en ligne).
- [ ] Politique `https://app.kairocareer.app/legal/confidentialite` : paragraphe « Boîte Gmail
      connectée » (`#gmail`) et clause **Limited Use** (`#google-limited-use`), sur le même
      domaine que l'app.
- [ ] Nom « Kairo », logo et e-mail d'assistance identiques sur l'écran de consentement et sur
      le site.
- [ ] Un seul scope demandé : `https://www.googleapis.com/auth/gmail.readonly`.
- [ ] Vidéo publiée (YouTube, non répertoriée) — § 3.

## 2. Justification du scope (texte à coller, en anglais)

> **Why does Kairo need `gmail.readonly`?**
> Kairo is a job-application tracker for students (internships and first jobs). When a user
> connects Gmail, Kairo reads — read-only — the emails that recruiting platforms (Greenhouse,
> Lever, Workday, HackerRank…) and employers send about the user's applications: application
> acknowledgements, rejections, online assessments, interview invitations and offers. It uses
> them to (1) update the status of applications the user already tracks in Kairo, and (2) find
> applications the user sent but never entered in Kairo, so the user's application board is
> complete. This is the core feature the user enables explicitly from Kairo's "Courrier" screen.
>
> **Why not a narrower scope?** `gmail.metadata` gives headers only: Kairo must read the first
> lines of the message to know whether it is a rejection, an assessment (with its deadline) or an
> interview (with its date), and to cite the exact sentence that justifies each update to the
> user. No narrower scope exposes message bodies. Kairo never sends, modifies or deletes email,
> so no write scope is requested.
>
> **Data minimisation.** Kairo only queries messages from recruiting platforms, from the domains
> of the user's employers, and messages whose subject is about a job application; the Gmail
> query is filtered on Google's side. Kairo never stores message bodies: it keeps the sender's
> domain, the subject, the date, and one quoted sentence (300 characters max) for each relevant
> email. The refresh token is encrypted at rest (AES-256-GCM) with a key held outside the
> database, is never sent to the browser, and is revoked when the user disconnects. Data is used
> only to provide this feature, is never sold, never used for advertising, and never used to
> train AI models (Limited Use).

## 3. Script de la vidéo (2 à 3 minutes, en anglais, écran enregistré)

1. Show `https://kairocareer.app` (home page) and the privacy policy link in its footer; open the
   policy at `#gmail` and `#google-limited-use`.
2. Sign in to `https://app.kairocareer.app` with a test account (subscribed).
3. Open **Courrier** → **Connect Gmail** → show Kairo's notice about the unverified-app screen.
4. Click **Continue to Google**: show the full OAuth consent screen, **with the URL bar visible**
   (client ID in the address), the app name « Kairo » and the single permission « View your email
   messages and settings ».
5. Grant access; back in Kairo, show « Gmail connecté » and the connected address.
6. Show how the data is used: after a read, the **Courrier** journal (sender domain, subject,
   quoted sentence — no message body), an application created from an acknowledgement email
   (« Trouvée dans tes e-mails » mark on the Pipeline card), and the backfill progress.
7. Show **Disconnect**: access revoked, then `https://myaccount.google.com/permissions` showing
   Kairo removed.

## 4. CASA (Cloud Application Security Assessment)

- Niveau attendu : **Tier 2** (application qui stocke et traite des données restreintes côté
  serveur). Choisir un laboratoire agréé de la liste de l'App Defense Alliance ; voie
  « self-serve » (scan + questionnaire).
- Ce que le dossier peut déjà montrer : chiffrement du jeton au repos (`sealed`, clé hors
  base), RLS par compte + paywall restrictif, fonctions `security definer` à droits minimaux,
  journaux sans contenu, sauvegardes chiffrées (`docs/BACKUP.md`), suivi des erreurs
  (`docs/OBSERVABILITY.md`), suppression du compte, révocation à la déconnexion, audits
  `prelaunch` du dépôt, tests de cloisonnement à deux comptes (`scraper/tests/*_db.py`, ci-rest).
- À préparer par Ben : questionnaire (politique de mots de passe des comptes d'administration,
  2FA sur Google, GitHub, Vercel, Supabase, Railway ; gestion des incidents ; liste des personnes
  ayant accès à la prod — Ben seul).

## 5. Après la vérification

Monter `kairo_config.mail_gmail_cap` (`update public.kairo_config set mail_gmail_cap = 100000;`,
Cowork) ; retirer de l'app l'annonce de l'écran « non validée » (`GmailConsentSteps`) ;
calendrier du renouvellement CASA (12 mois) dans le vault.
