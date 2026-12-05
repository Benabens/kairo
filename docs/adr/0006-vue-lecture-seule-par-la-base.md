# 0006 — La Vue lecture seule passe par la base : en-tête du serveur, claims du compte, transaction en lecture seule

Date : 05/12/2026 · Chantier admin-backoffice (brief Cowork) · Migration 241.

## Contexte

Le brief demande que le Propriétaire puisse « voir l'app comme l'utilisateur, en lecture seule, aucune écriture
possible ». Contraintes de Kairo : Vercel n'a jamais la clé service-role, l'app lit toutes ses données par
PostgREST sous le jeton de la personne connectée (RLS, politique RESTRICTIVE `paywall`), et une grande partie des
écrans passe par des RPC `security definer`.

Trois façons étaient possibles :

1. **Un jeton signé au nom du compte** (le serveur fabrique un JWT `sub = compte`). Il faudrait le secret de
   signature sur Vercel — c'est l'équivalent de la service-role — et rien n'empêcherait une écriture.
2. **Des écrans d'administration qui recopient chaque page** à partir de RPC dédiées. Lecture seule garantie,
   mais ce n'est pas « l'app comme l'utilisateur » et chaque page de l'app devrait être dupliquée.
3. **La base change d'identité pour la transaction** : le jeton reste celui du Propriétaire, le serveur de l'app
   ajoute l'en-tête `x-kairo-view-as: <compte>`, et `kairo_pre_request()` (déjà branché depuis la 187) remplace
   les claims de la transaction par ceux du compte et pose `transaction_read_only = on`.

## Décision

La troisième. Ce qui la rend sûre tient en base, pas dans l'app :

- **Seul un jeton `authenticated` du Propriétaire, sans `client_id`**, peut ouvrir la Vue (jamais un jeton MCP,
  jamais un autre compte, jamais anon ni service_role, pour qui l'en-tête est sans effet). Cible inconnue, mal
  formée ou Propriétaire : refus 42501.
- **`transaction_read_only = on`** est posé avant la requête : Postgres refuse alors toute écriture, y compris
  dans une fonction `security definer` (25006). Aucune liste de routes ou de tables à tenir à jour.
- Pendant la Vue, `auth.uid()` est le compte visé : la RLS, le paywall et l'Accès suspendu s'appliquent comme
  pour lui, et les RPC d'administration refusent (la garde lit `kairo_is_owner()`).
- L'en-tête n'est posé que par le serveur de l'app, depuis un cookie httpOnly ; le middleware refuse en plus
  toute requête non GET pendant la Vue (deuxième barrière, et un message clair au lieu d'une erreur Postgres).
- Ouvrir et fermer la Vue se journalise (`admin_audit_log`).

## Conséquences

- La pré-requête de la 187 gagne une branche, derrière des IF imbriqués (leçon du 27/10 : anon et service_role
  n'ont pas USAGE sur `kairo_private`). Le banc `mcp/scripts/pre-request-bench.mjs` reste vert (119/119) ; coût
  pour l'app : une recherche de sous-chaîne dans les en-têtes, pour le seul jeton du Propriétaire.
- Ce qui ne passe pas par PostgREST n'est pas couvert par la base : Storage (téléversements du navigateur) et
  les appels directs du navigateur portent le jeton du Propriétaire sans l'en-tête. Pendant la Vue, l'app
  coupe ces écritures côté client et le middleware refuse les routes d'écriture ; elles n'atteindraient de
  toute façon que les fichiers du Propriétaire, jamais ceux du compte visé.
- Revenir en arrière : rejouer le corps de `kairo_pre_request` de la 187 (+ `search_path` de la 213) ; la Vue
  cesse de fonctionner, rien d'autre ne change.
