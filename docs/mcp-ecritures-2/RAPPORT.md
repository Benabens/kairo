# MCP — dernières écritures de suivi (07/11/2026)

## Livré

- `marquer_candidate(offre_id, date?, source?)` crée la carte si besoin et la passe en Candidaté après un seul accord ; `changer_etape` accepte aussi une date passée.
- `changer_etape_lot` accepte des lignes indépendantes (`candidature_id` ou `offre_id`, étape, date), crée la carte manquante, retire une carte Repéré intacte avec `etape: "retirer"`, rend chaque résultat et un jeton commun.
- `courrier` rend `message_id`, l'état explicite de reconnexion et la dernière lecture connue ; `ecarter_courrier` est annulable. `suivi` filtre par étape.
- `inbox` expose `video_requise` et `non_eligible.phrase` depuis le JSON `standing` de la même RPC, sans recalcul MCP.

## Vontobel

Aucune règle ajoutée : les recherches du 07/11 sur les pages officielles Vontobel n'ont retrouvé aucune phrase exacte prouvant « 2 candidatures max sur tous les stages ». Conformément au brief, `apply_policy.py seed` reste inchangé.

## Validation

- Pas de migration ni d'écriture en production.
- Tests ciblés des écritures et de l'aperçu/confirmation/annulation sans élicitation verts ; `npm run verify` à consigner après la passe finale.
