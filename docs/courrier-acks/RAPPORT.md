# Courrier — accusés et rattachements (08/11/2026)

## Résultat

- Un accusé sûr avec intitulé explicite crée désormais une candidature distincte même chez une
  firme déjà suivie ; l'offre citée reste prioritaire, sinon l'offre privée est créée.
- Sans intitulé et avec plusieurs cartes, aucun rattachement silencieux : Courrier garde tous les
  choix (lieu et date). Les références `JR…` sont reconnues sans préfixe « Job ID ».
- Les domaines officiels couvrent déjà leurs sous-domaines ; CTC vient du registre et Thales
  `jobalerts.thalesgroup.com` était bien couvert par #142.
- L'objet Amazon « application is incomplete » remet la carte en Repéré et crée l'alerte
  Courrier/Aujourd'hui. `courrier_a_verifier` lit maintenant tous les `pending`, comme `courrier`.

## Rejeu production à blanc

Commande du 08/11, sans écriture : 50 lignes avant, 32 « à vérifier », 18 en réessai, exactement
l'état du brief. La prod n'ayant volontairement pas la 207, elle rend encore les anciens sorts :
Apple ×5, ANYbotics ×2, BlockTech, CTC et Thales restent pending. Tower, NVIDIA et Amazon, déjà
notés, sont réarmés de façon ciblée par la 207 pour le rejeu post-migration. Résultat attendu après
207 : Apple ×5, ANYbotics ×2, BlockTech, CTC, Thales et NVIDIA créés/rattachés ; Tower à vérifier
avec choix ; Amazon Repéré + alerte. Aucun corps d'e-mail n'a été écrit ou commité.

Commande Cowork après application de la 207 :

```sh
cd ~/Projects/kairo/scraper
uv run python mail_replay.py --user 18142fb3-2c50-439b-b672-07f75ea2f332 --dry-run --details --fresh --since 2026-10-01
uv run python mail_replay.py --user 18142fb3-2c50-439b-b672-07f75ea2f332 --apply
```

## Validation

Postgres local 001→207 répété ; tests ciblés SQL et lecture verts. Rejeu prod dry-run : rien écrit.
Scraper complet, MCP `npm run verify` et app validés (voir CI de la PR). Migration 207 additive,
non appliquée ; retour `supabase/rollback/207_mail_ack_routing_down.sql`.
