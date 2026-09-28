# Plan de migration multi-utilisateur (à NE PAS appliquer aujourd'hui)

État : Kairo est mono-utilisateur. Migration 003/005 : trigger `kairo_signup_allowlist` (seule
l'adresse de Ben peut créer un compte) ; migration 014 : RLS = rôle `authenticated` ET
`kairo_is_owner()` (email du JWT = Ben). Rien d'autre n'est ouvert.

## Ce qu'il faudra le jour du lancement

1. **Colonnes `user_id`** (uuid → auth.users, not null, default = propriétaire pour le backfill)
   sur `opportunity`, `application`, `activity`, `profile`, `scrape_run` — plus `reseau.*` si le
   pont reste (déjà `owner_id`). Backfill : toutes les lignes existantes → l'id de Ben
   (`18142fb3-2c50-439b-b672-07f75ea2f332`). Index `(user_id, …)` sur les tris de l'Inbox.
2. **Unicité par utilisateur** : `opportunity.url` / `dedupe_hash` deviennent uniques par
   `(user_id, …)` ; `application unique(user_id, opportunity_id)`.
3. **RLS par utilisateur** : remplacer `kairo_is_owner()` par `user_id = auth.uid()` (using +
   with check) sur chaque table ; `llm_job` / `llm_usage` / `llm_quota` idem. Garder le
   scraper en `service_role`.
4. **Inscriptions** : retirer le trigger d'allowlist (ou le remplacer par une allowlist
   d'abonnés), activer l'email/Google pour tous, `ALLOWED_EMAIL` ne sert plus qu'à
   `backend_for()` (propriétaire = CLI).
5. **Profil par utilisateur** : `profile` devient une ligne par `user_id` ; `me.yaml` et
   `apply/profile.yaml` (locaux) restent ceux de Ben ; les externes saisissent leur profil
   dans l'app (à concevoir).
6. **Scraper** : l'ingestion reste globale (offres partagées) OU par utilisateur (mots-clés
   propres) — décision produit ; le scoring, lui, est par utilisateur (profil ≠).
7. **Ordre d'application** : 016 (jobs / usage / quotas, déjà additive) → colonnes user_id +
   backfill → nouvelles policies → retrait de 014 → ouverture des inscriptions. Chaque étape
   avec sauvegarde `pg_dump` et test des deux JWT (propriétaire / tiers) comme pour la 014.
