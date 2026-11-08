# QA de lancement — correctifs app (08/11/2026)

## Livré

- Compte : « Supprimer mon compte » dans Réglages et sur `/abonnement`, export proposé, confirmation par `SUPPRIMER`, résiliation Stripe, suppression des fichiers, données du seul `user_id`, puis du compte Auth. La route reste côté serveur ; la RPC vérifie `auth.uid()` et n'expose aucune clé privilégiée (la service-role reste interdite sur Vercel).
- CV collé : une entrée déjà datée ferme son bloc ; l'expérience ou le projet suivant reste une ligne distincte. Trois CV fictifs anonymisés couvrent français, anglais et projets.
- Premier passage : seul le niveau d'études est requis, « Plus tard » est visible ; les textes d'ancien compte et de retour dans l'Inbox ne sont plus montrés à tort.
- Pipeline : l'ancienneté part de la création/dernière mise à jour de la carte, jamais de l'âge de l'annonce.
- Textes : contact unique `ben@kairocareer.app`, raison anglaise masquée en attendant sa régénération française, fonctions indisponibles non promises, Labos renvoie vers la page officielle, fil d'Ariane « Offre », retour Checkout explicite.

## Migration

`208_account_delete.sql` et retour arrière associé. Fonction `security definer`, appel authentifié sans paramètre d'identité, `auth.uid()` obligatoire, suppression dynamique limitée aux tables par compte de `public` et `reseau`, toujours avec `where user_id = $1`. **Non appliquée.** Numéro revérifié après l'arrivée de la migration 207 sur `origin/main`.

## Validation

- `npx tsc --noEmit` : vert.
- `npx eslint src` : vert.
- Tests ciblés (38) : verts, dont trois CV collés anonymisés.
- Suite complète : 1 325 tests, 1 318 verts, 7 ignorés faute de base locale configurée, 0 échec.
- `npm run build` : vert.
- Migration rejouée sur Postgres 17 local jusqu'à 208 ; scénario à deux comptes vert : le compte appelant, sa ligne d'abonnement et son Auth disparaissent, l'autre compte et sa ligne restent.
- Revue accessibilité : libellés reliés, état d'erreur annoncé, confirmation destructive explicite, boutons d'annulation et d'action nommés, action impossible désactivée ; contrôles clavier natifs.

## Rendu

Avant : captures QA non suivies du checkout principal, notamment `docs/qa-0811/captures/17-cv-decoupage.jpg`, `15-pipeline.jpg`, `05-abonnement.jpg`, `25-reglages-abonnement.jpg`.

Après : `captures/reglages-1440.png`, `captures/reglages-390.png`, `captures/cv-1440.png`, `captures/cv-390.png` (fixtures locales, Chrome headless). Aucun test ni écriture en production.
