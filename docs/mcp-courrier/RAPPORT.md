# MCP — Courrier « À vérifier » et offres refusées (07/11/2026)

## Résultat

- `courrier_a_verifier(limite, curseur)` rend la file qui attend la personne : expéditeur, firme et intitulé trouvés, effet proposé, raison et candidatures possibles avec lieu/date. Ni corps, ni objet, ni citation de l'e-mail ne sortent.
- `appliquer_courrier(id, candidature_id?, action?)` appelle exclusivement `mail_apply`, `mail_found_add` ou `mail_dismiss`, comme l'app. Il suit la confirmation commune ; son jeton d'annulation appelle `mail_found_undo`, ou `mail_reopen` pour un message écarté.
- `inbox_view` et `inbox_queue` excluent désormais toute copie directe/agrégateur de l'annonce qui porte déjà une candidature du compte, quel que soit son statut — donc aussi Refusé.

## Validation

- `cd mcp && npm run verify` : vert, 625 tests ; le scénario moteur sans élicitation prouve aperçu → `confirme: true` → `annuler`.
- Postgres local : `tests/pg/embedded.sh` complet, rollback 205 puis réapplication : verts. Le différentiel `kairo_same_posting` SQL = `samePosting` TypeScript et le cas « refus sur la copie directe » passent.
- Performance sous le rôle `authenticated`, base locale de 10 000 offres et 1 000 candidatures, 7 passages chauds : médiane `inbox_view` 8,69 ms avant / 9,09 ms après (+4,7 %). La 205 matérialise les racines puis fait une jointure sur `coalesce(duplicate_of,id)` ; aucun appel de fonction par ligne dans l'anti-jointure.
- App : `tsc --noEmit` et eslint ciblé verts. La suite différentielle existante garde un échec hors périmètre déjà présent (SQL rend `badges`, référence TypeScript de main non), tandis que les deux nouveaux tests passent.

## Migration et exploitation

Migration 205 additive, non appliquée : Cowork doit l'appliquer avant le code MCP. Ses définitions complètes de l'Inbox partent de l'état de `origin/main` après 203 (`rank-visa`) ; elle dépend donc de 203, pas de 204 ni de 206. Le compte de test de production n'a pas été lu : cette session ne disposait pas d'un jeton utilisateur et n'a pas contourné la RLS avec la service-role.
