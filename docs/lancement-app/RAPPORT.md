# QA de lancement — correctifs app (08/11/2026)

## Livré

- Compte : « Supprimer mon compte » dans Réglages et sur `/abonnement`, export proposé, confirmation par `SUPPRIMER`, résiliation Stripe, suppression des fichiers, données du seul `user_id`, puis du compte Auth. Secret service-role uniquement dans la route serveur.
- CV collé : une entrée déjà datée ferme son bloc ; l'expérience ou le projet suivant reste une ligne distincte. Trois CV fictifs anonymisés couvrent français, anglais et projets.
- Premier passage : seul le niveau d'études est requis, « Plus tard » est visible ; les textes d'ancien compte et de retour dans l'Inbox ne sont plus montrés à tort.
- Pipeline : l'ancienneté part de la création/dernière mise à jour de la carte, jamais de l'âge de l'annonce.
- Textes : contact unique `ben@kairocareer.app`, raison anglaise masquée en attendant sa régénération française, fonctions indisponibles non promises, Labos renvoie vers la page officielle, fil d'Ariane « Offre », retour Checkout explicite.

## Migration

`208_account_delete.sql` et retour arrière associé. Fonction `security definer`, exécution réservée à `service_role`, suppression dynamique limitée aux tables par compte de `public` et `reseau`, toujours avec `where user_id = $1`. **Non appliquée.** Numéro revérifié après l'arrivée de la migration 207 sur `origin/main`.

## Validation

- `npx tsc --noEmit` : vert.
- `npx eslint src` : vert.
- Tests ciblés (38) : verts, dont trois CV collés anonymisés.
- Suite complète : premier passage a révélé trois attentes devenues obsolètes ; corrigées puis tests ciblés verts. La relance finale complète et le build sont consignés ci-dessous avant ouverture de la PR.
- Revue accessibilité : libellés reliés, état d'erreur annoncé, confirmation destructive explicite, boutons d'annulation et d'action nommés, action impossible désactivée ; contrôles clavier natifs.

## Rendu

Avant : captures QA non suivies du checkout principal, notamment `docs/qa-0811/captures/17-cv-decoupage.jpg`, `15-pipeline.jpg`, `05-abonnement.jpg`, `25-reglages-abonnement.jpg`.

Après : `captures/reglages-1440.png`, `captures/reglages-390.png`, `captures/cv-1440.png`, `captures/cv-390.png` (fixtures locales, Chrome headless). Aucun test ni écriture en production.
