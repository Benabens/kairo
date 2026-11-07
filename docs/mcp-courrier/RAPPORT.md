# MCP — Courrier « À vérifier » et offres refusées (07/11/2026)

## Résultat

- `courrier_a_verifier(limite, curseur)` rend la file qui attend la personne : expéditeur, firme et intitulé trouvés, effet proposé, raison et candidatures possibles avec lieu/date. Ni corps, ni objet, ni citation de l'e-mail ne sortent.
- `appliquer_courrier(id, candidature_id?, action?)` appelle exclusivement `mail_apply`, `mail_found_add` ou `mail_dismiss`, comme l'app. Il suit la confirmation commune ; son jeton d'annulation appelle `mail_found_undo`, ou `mail_reopen` pour un message écarté.
- `inbox_view` et `inbox_queue` excluent désormais toute copie directe/agrégateur de l'annonce qui porte déjà une candidature du compte, quel que soit son statut — donc aussi Refusé.

## Validation

- `cd mcp && npm run verify` : vert, 625 tests ; le scénario moteur sans élicitation prouve aperçu → `confirme: true` → `annuler`.
- Postgres local : migrations complètes, migration 205, rollback 205 puis réapplication : verts. Le différentiel `kairo_same_posting` SQL = `samePosting` TypeScript et le cas « refus sur la copie directe » passent.
- App : `tsc --noEmit` et eslint ciblé verts. La suite différentielle existante garde un échec hors périmètre déjà présent (SQL rend `badges`, référence TypeScript de main non), tandis que les deux nouveaux tests passent.

## Migration et exploitation

Migration 205 additive, non appliquée : Cowork doit l'appliquer avant le code MCP. Elle ne dépend ni de 203 (`rank-visa`) ni de 204 (`eligibilite`), seulement des migrations déjà en prod 199-202. Le compte de test de production n'a pas été lu : cette session ne disposait pas d'un jeton utilisateur et n'a pas contourné la RLS avec la service-role.
