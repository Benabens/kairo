# Courrier : plus aucun e-mail en attente en silence — rapport (04/11/2026)

Brief « mail-pending » de Cowork, décisions de Ben du 04/11. Règles : `docs/MAILSYNC.md` § 1 ter,
`docs/REGLES.md` § Courrier. Migration **200** (`supabase/migrations/200_mail_retry.sql`, retour
arrière `supabase/rollback/200_mail_retry_down.sql`), à appliquer par Cowork.

## Diagnostic (prod, lecture seule)

**a) JPMorgan du 14/10, jamais lu.** Les trois e-mails d'Oracle HCM
(`eino.fa.sender@workflow.mail.us2.cloud.oracle.com`, nom affiché « JPMorgan Chase & Co. Human
Resources », catégorie Mises à jour) étaient bien listés par Gmail (`subject:application`), puis
écartés sur leurs EN-TÊTES par `found.candidate` : `workflow.mail.us2.cloud.oracle.com` →
domaine `oracle.com`, absent des plateformes (la liste avait `oraclecloud.com`, le domaine des
liens), et l'objet « We received your **job** application » ne passait pas le tri
(`your application` exigeait les deux mots collés). Rien ne partait au modèle, rien en base. Les
Amazon / Microsoft / Dataiku de 22:00 passaient : leur domaine ou leur objet étaient reconnus.

**b) Le trou 08/10→22/10.** Il n'existe pas tel quel : la première passe (job créé à la connexion,
22/10 19:27) a relu du 09/10 11:57 au 23/10 (89 e-mails gardés). Mais elle partait de « maintenant
moins 14 jours » ; ses 9 premiers essais ont échoué sur le débit de Gmail, le 10e est passé le
23/10 à 11:57 — alors que le rattrapage s'arrêtait au 08/10 19:27 (connexion − 14 j). **Trou réel :
08/10 19:27 → 09/10 11:57 UTC (16 h 30)**, calculé par `connect.missing_windows`. Aucun autre :
le curseur a suivi sans trou depuis (`mail_source.cursor_at`). `backfill_read = 36 /
backfill_found = 0` (juillet → 08/10) : 33 e-mails gardés, dont 22 « rien à faire » (lettres de
UBS et Stripe, rattachées parce que Ben a une carte chez eux) et 11 accusés de candidatures déjà
dans Kairo (Pinterest, Jane Street, Cloudflare) — donc rien de « trouvé ». Ce qui manquait, ce sont
les e-mails écartés par les filtres (cause a), pas des semaines non lues. Autre perte possible
corrigée : une liste Gmail était tronquée à 200 identifiants (les plus anciens perdus).

**c) 61 en attente** (domain 15, other_post 14, reading 13, ambiguous 7, not_sent 5, no_title 4,
stale 2, not_live 1) : le rejeu de la 196 ne reprenait que `domain` et `reading`, une fois, et il
était éteint par défaut ; 45 n'avaient jamais été repris.

## Essai à blanc sur la prod (04/11, 20:30)

`mail_replay.py --user <propriétaire> --dry-run --details --rehearse-db <copie locale>` : la boîte
et la base de prod lues sans rien écrire (Gmail : 95 listes, 483 en-têtes, 80 messages entiers,
14 935 unités, aucun refus de débit ; 80 lectures par le modèle) ; la décision faite par la 200 sur
une copie locale des données du compte (la 200 n'est pas en prod), puis défaite.

- Boîte relue du 01/07 au 04/11 : 483 listés, 219 déjà en base, 184 hors candidatures, 68 remis à
  la base → 59 notés, 4 appliqués (JPMorgan, Pinterest ×2, Da Vinci), 5 en réessai.
- Les 61 en attente → **20 notés, 3 appliqués, 38 en réessai** (ambiguous 10, domain 9,
  other_post 8, reading 7, not_sent 4) ; 1 carte créée (Robotics and AI Institute, « à
  confirmer »). Restent en attente : 43, **tous en réessai, aucun silencieux**.
- **JPMorgan** : l'accusé du 14/10 (relu) rejoint la carte « Ignoré » par la même annonce (retirée
  le 02/11, retrouvée), elle passe en Candidaté ; le test HackerRank « EMEA SEP 2027 » du 15/10 s'y
  rattache → Test en ligne, En process ; son rappel du 15/10 est noté.
- **IMC** : l'invitation d'imc.com et celle de HackerRank (13/10), le « merci » du 22/10 → notés
  (le test est déjà dans la timeline de la carte IMC Trading, avant son refus).
- **Snowflake** : le 2e e-mail du test (HackerRank, 27/10) → noté (même test, même jour, sur sa
  carte).
- **Goldman Sachs** : l'invitation au test de careers.gs.com (22/10) → appliquée à sa carte
  (`gs.com` vérifié) ; l'accusé de `GSRecruiting@oracle.com` et le « merci » HackerRank du 28/10
  → notés.

Ce qui reste en réessai puis « À vérifier » : des domaines que rien ne prouve (Hudson River Trading
`hudson-trading.com`, Point72 `cubistsystematic.com`, GSA `gsarecruitment.com`, Graphcore
`graphcore.ai`, Flow Traders `tradinginterview.com`, Birthright), des cartes en double (Pinterest,
Brevan Howard, Millennium, Infosys), d'autres postes chez un employeur suivi (Optiver ×4, Ramp ×2,
Mirakl ×2), des cartes encore en Wishlist (redalpine, Resmed, AWS), des lectures incertaines
(Akuna, Squarepoint, BlockTech, D ONE, redalpine, Resmed, AWS). Chacune a sa raison et ses actions
dans Courrier ; un geste de Ben (un domaine appliqué une fois) débloque les suivants.

## Plateformes du même genre vues dans les e-mails en attente

Déjà reconnues : HackerRank (`hackerrankforwork.com`), Greenhouse, Ashby, Lever, Workday,
Workable, Personio, AmplifyME. Ajoutée : Oracle HCM (`*.cloud.oracle.com`). Vues, pas ajoutées :
`tradinginterview.com` (test de Flow Traders ; à confirmer comme plateforme partagée avant de
l'ajouter), `oracle.com` (Goldman écrit de `GSRecruiting@oracle.com` : Oracle y écrit aussi pour
lui-même, jamais une plateforme). iCIMS, Taleo, SuccessFactors, Codility, CodeSignal : déjà dans
`platforms.py`, aucun e-mail d'eux dans la boîte.

## À faire par Cowork

1. Appliquer la **200** (après la 196, en prod) — avant de fusionner ou dans la foulée : sans
   elle, le code tourne comme avant (rejeu de la 196, désormais allumé par défaut).
2. Fusionner ; Railway (`kairo-llm-worker`) suit main ; mettre à jour le checkout du Mac
   (`~/Projects/kairo`, LaunchAgent `com.ben.kairo-llm-worker`) puis
   `launchctl kickstart -k gui/$(id -u)/com.ben.kairo-llm-worker` ; déployer l'app (`./deploy.sh`).
3. Sur le Mac (`~/Projects/kairo/scraper`) :
   `uv run python mail_replay.py --user 18142fb3-2c50-439b-b672-07f75ea2f332 --dry-run --details`
   puis `… --apply` (applique le plan lu à blanc, 24 h).
4. Ben : Courrier › « Kairo réessaie » / « À vérifier » ; confirmer l'intitulé de Robotics and AI
   Institute ; appliquer une fois un e-mail de HRT / Point72 / GSA s'ils sont bien d'eux.
