# Activer « Continuer avec Google » — procédure pour Ben

> **État au 09/10/2026.** Le fournisseur Google est activé (bouton actif sur `/login`). L'app a changé d'adresse le
> 09/10 : **https://app.kairocareer.app**. Deux gestes restent à Ben dans la console Google
> (`docs/DOMAIN.md` § 4) : ajouter l'origine `https://app.kairocareer.app` au client « Kairo », et
> **publier l'écran de consentement** avant l'ouverture des inscriptions (en statut « Test », seul
> un *Test user* peut se connecter). Kairo accepte plusieurs comptes depuis les migrations 030-036 ;
> les inscriptions restent fermées, donc ce qui suit (un seul compte admis) décrit toujours la prod.

Le code est déployé et prêt (bouton sur `/login`, callback `/auth/callback`,
verrou `ALLOWED_EMAIL` côté serveur, RLS renforcée par la migration 014). Tant
que le fournisseur n'est pas activé dans Supabase, le bouton est affiché
**désactivé** avec un message clair. Il ne manque que tes identifiants Google —
que personne d'autre que toi ne doit saisir. Compte 10 minutes.

Rappel : Kairo reste **mono-utilisateur**. Un autre compte Google est refusé
trois fois : par le trigger DB d'inscription (migration 003/005, le compte ne
peut pas être créé), par le callback (`ALLOWED_EMAIL`, déconnexion immédiate)
et par la RLS (migration 014, les tables ne répondent qu'au JWT portant ton
adresse). Ton compte Kairo existant (adresse du propriétaire, voir
`SECRETS.local.md` — même identifiant utilisateur) sera simplement **relié**
à Google : rien ne change côté données, ni pour le Réseau (`owner_id`).

## 1. Google Cloud — créer l'identifiant OAuth

Console : <https://console.cloud.google.com/> (n'importe quel projet, ou un
nouveau projet « Kairo »).

1. **APIs & Services → OAuth consent screen** (« Écran de consentement »).
   - Type d'utilisateur : **Externe** (obligatoire pour un compte Gmail
     personnel).
   - Nom de l'application : `Kairo`. Email d'assistance : le tien.
   - Domaines autorisés : `supabase.co` (et ton domaine custom s'il existe un
     jour).
   - Coordonnées du développeur : ton email. Enregistrer.
   - Champs d'application (scopes) : rien à ajouter — `email`, `profile`,
     `openid` sont fournis par défaut.
   - Statut de publication : **laisse en « Test »** et ajoute ton adresse dans
     **Test users**. Tu es le seul utilisateur, inutile de publier l'app (la
     publication demande une vérification Google et n'apporte rien ici).
2. **APIs & Services → Credentials → Create credentials → OAuth client ID**.
   - Type d'application : **Application Web**.
   - Nom : `Kairo (Supabase)`.
   - **Origines JavaScript autorisées** : rien d'obligatoire (le flux est
     serveur → Supabase). Ajouter `https://app.kairocareer.app` (adresse de l'app depuis le 09/10).
   - **URI de redirection autorisés** — EXACTEMENT cette valeur, une seule :

     ```
     https://ealoldcwufvzytyhonpi.supabase.co/auth/v1/callback
     ```

     (C'est Supabase qui reçoit le retour de Google, pas Kairo. Ni `/auth/callback`
     de l'app, ni `localhost` ici.)
   - Créer. Google affiche **Client ID** (`…apps.googleusercontent.com`) et
     **Client secret**. Garde la fenêtre ouverte.

## 2. Supabase — activer le fournisseur Google

Dashboard : <https://supabase.com/dashboard/project/ealoldcwufvzytyhonpi/auth/providers>

1. **Authentication → Sign In / Providers → Google** : activer
   (**Enable Sign in with Google**).
2. Coller **Client ID** et **Client secret** (« Client Secret (for OAuth) »).
   Laisse « Skip nonce checks » désactivé. Sauvegarder.
3. **Authentication → URL Configuration → Redirect URLs** : ajouter, s'ils n'y
   sont pas déjà, ces deux callbacks de l'app (en plus de `…/auth/confirm` du
   lien magique) :

   ```
   https://app.kairocareer.app/auth/callback
   https://kairo-career.vercel.app/auth/callback
   https://app-liart-one-13.vercel.app/auth/callback
   http://localhost:3005/auth/callback
   ```

   Sans cette liste, Supabase ignore le `redirectTo` de l'app et renvoie sur le
   *Site URL*. Le *Site URL* est `https://app.kairocareer.app` (adresse principale
   depuis le 09/10/2026 ; les deux anciennes adresses `vercel.app` restent dans la liste).
4. Rien d'autre : **ne pas** activer « Allow new users to sign up » pour
   d'autres adresses — le trigger refuse de toute façon, et le
   `ALLOWED_EMAIL` du serveur reste la référence.

## 3. Vérifier (2 minutes)

1. `https://app.kairocareer.app/login` → le bouton « Continuer avec
   Google » est actif (la page relit les réglages Supabase, cache 60 s).
2. Clic → écran Google → choisir ton compte (adresse du propriétaire, voir
   `SECRETS.local.md`) → retour sur `/` avec tes données. Dans la sidebar,
   l'email de session est le tien.
3. Contre-épreuve (facultative) : dans une fenêtre privée, choisir un **autre**
   compte Google → `/login` avec « Ce compte n'est pas autorisé sur ce Kairo. »
   et aucune ligne créée dans `auth.users` (Supabase → Authentication → Users).
4. Le lien magique fonctionne toujours (bouton sous « ou par email »).

## Dépannage

- **« Pas encore activé sur ce Kairo »** sous le bouton : l'étape 2.1 n'est pas
  faite, ou la page est encore dans son cache de 60 s.
- **Google : `redirect_uri_mismatch`** : l'URI de l'étape 1.2 n'est pas
  exactement `https://ealoldcwufvzytyhonpi.supabase.co/auth/v1/callback`.
- **Google : « Accès bloqué : cette application n'a pas été validée »** : ton
  adresse n'est pas dans *Test users* (étape 1.1), ou l'écran de consentement
  est en mode « Production » sans vérification.
- **Retour sur `/login?error=oauth`** : consentement refusé ou annulé, ou
  `/auth/callback` absent des *Redirect URLs* (étape 2.3).
- **Retour sur `/login?error=forbidden`** : compte Google différent de
  `ALLOWED_EMAIL` — c'est le comportement attendu.
- **`/login?error=network`** : Supabase injoignable au moment de rafraîchir la
  session. Ta session n'est pas perdue : recharge un peu plus tard.

## Ce qui a été fait côté code (pour mémoire)

- `app/src/app/login/` : bouton Google (action serveur `signInWithGoogle`,
  flux PKCE, `redirectTo = <origine de la requête>/auth/callback` → marche en
  prod et en local) au-dessus du lien magique.
- `app/src/app/auth/callback/route.ts` : échange du code, contrôle
  `ALLOWED_EMAIL`, déconnexion globale + purge des cookies sinon.
- `app/src/lib/auth-providers.ts` : lecture de `/auth/v1/settings` pour
  afficher le bouton dans le bon état sans écran cassé.
- `supabase/migrations/014_rls_owner_email.sql` : RLS = `authenticated` **et**
  adresse du JWT = propriétaire (`public.kairo_is_owner()`).
