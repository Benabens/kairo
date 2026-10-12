# Sources directes — registre, connecteurs, audit de couverture

Chantier du 12/10/2026 (branche `sources-1210`). Point de départ : Millennium publie 45 postes étudiants 2027 sur `campusjobs.mlp.com` (Eightfold) et Kairo n'en avait aucun — il ne voyait l'entreprise que par 55 reprises LinkedIn, toutes des postes confirmés. Le trou était général : la liste des pages carrières vivait en dur dans `scraper/config.yaml` (37 boards, quatre plateformes).

## 1. Ce qui existe maintenant

| Pièce | Où | Rôle |
|---|---|---|
| Registre | `scraper/registry.yaml` + table `source_registry` (095) | une ligne = une entreprise chez une plateforme ; le collecteur le parcourt |
| Collecteur | `scraper/sources/ats.py` | lit le registre, board par board ; note ce qu'il a vu dans `scrape_run.source_metrics.boards` |
| Connecteurs | `scraper/sources/boards/` | Eightfold, Workday, Oracle Recruiting Cloud, Jane Street ; Greenhouse, Lever, Ashby et SmartRecruiters restent dans `ats.py` |
| Client poli | `scraper/sources/boards/http.py` | débit, identité, robots.txt : tenus une fois pour tous les connecteurs |
| Audit | `scraper/audit_coverage.py` + `scraper/audit/reference.yaml` | plateforme réelle, offres étudiantes à la source, appariement au catalogue |
| Passes du registre | `scraper/registry_jobs.py` | fichier → table, demandes de suivi, description des ajouts à la main, réconciliation |
| Clé d'annonce | migration 096 | `opportunity.url_key` : la même annonce a la même clé sous toutes ses adresses |
| Réconciliation | migration 097 | une offre ajoutée à la main rejoint l'offre du catalogue de même clé |
| Écran | Réglages → « Entreprises suivies » | coller l'adresse d'une page carrière, voir ses suivis et ses demandes |

## 2. Règles de collecte (tenues par le client poli)

- **Une requête par seconde et par hôte**, jamais plus.
- **Identité** : `KairoBot/1.0 (+https://kairocareer.app)`. Aucun connecteur ne se fait passer pour un navigateur. Le brief disait qu'Eightfold l'exigeait : mesuré le 12/10, `campusjobs.mlp.com` répond 200 à KairoBot (liste, détail, sitemap). Le 403 rencontré vient d'ailleurs : les sites Eightfold récents refusent l'ancienne API (« Not authorized for PCSX »), le connecteur bascule alors sur la nouvelle.
- **robots.txt** lu une fois par hôte et appliqué selon la RFC 9309 : la règle la plus précise gagne (`Disallow: /` + `Allow: /careers` permet `/careers`), un robots.txt en erreur 5xx vaut interdiction, absent (4xx) vaut permission.
- **Aucun contournement** : un défi anti-robot (Cloudflare, CAPTCHA, « Quick check needed ») lève `Blocked`. On ne réessaie pas, on ne change pas d'identité ; la source va en « non couvert ».
- **Données de personnes** : le détail Eightfold porte le recruteur et le manager, celui d'Oracle un contact. Jamais lus, jamais enregistrés, absents des fixtures.
- Les quatre plateformes historiques gardent leur client d'avant : ce sont des API prévues pour la collecte (`boards-api.greenhouse.io`, `api.lever.co`…).

## 3. Écrire un connecteur

Un connecteur est un module de `scraper/sources/boards/` qui expose quatre fonctions et une constante `PROVIDER` (contrat : `core.Connector`) :

```python
listing(http, target) -> list[Stub]           # les annonces ouvertes, sans leur texte
detail(http, target, stub) -> RawOpportunity  # une annonce complète
detect(url, html) -> {"slug", "params"} | None  # reconnaître la plateforme d'une page
posting_id(url) -> str | None                 # l'identifiant d'une annonce dans son adresse
```

Tout le reste est commun (`core.collect`) : filtre de titres avant le détail, annonce sans titre lue puis filtrée, annonce déjà au catalogue non relue, erreur d'une annonce qui n'arrête pas le board. Écrire un connecteur, c'est décrire une API.

Tests : des réponses **enregistrées** sur le vrai site (`scraper/tests/fixtures/boards/<plateforme>/`), rejouées par `tests/boards_fixtures.replay`. Aucun test ne touche le réseau. Une URL que le rejeu ne connaît pas répond 404 : un connecteur qui invente un chemin se voit tout de suite.

Ce que chaque plateforme a appris :

- **Eightfold** : la liste rend 10 annonces par page quel que soit `num`, et son ordre bouge entre deux pages. Le 12/10 les cinq pages de Millennium donnaient 44 annonces distinctes et une en double, sur 45 ; l'annonce sautée était « 2027 Quantitative Researcher Intern, Paris ». Le sitemap du site les nomme toutes : il complète la liste. Au-delà de 500 annonces (Morgan Stanley, Microsoft) le site n'est pas lu en entier, on y cherche les mots étudiants.
- **Workday** : `total` n'est rendu qu'en première page et plafonne à 2 000. Le tri étudiant se fait par les facettes du site lui-même (« Intern (Fixed Term) », « New College Graduate », « Univ Employment » chez NVIDIA) : un poste « Software QA Engineer » de la facette « New College Graduate » est bien un premier emploi, alors que son titre ne le dit pas.
- **Oracle Recruiting Cloud** : la recherche par mot est très large (« intern » rend 3 700 annonces chez JPMorgan). Le registre porte donc des facettes : `student_facets` (tout y est étudiant) et `facets` (resserrent, le titre trie). Le détail donne la date de fin de publication : c'est la date limite.
- **Jane Street** : `main.json` dit la disponibilité (stage, premier poste, confirmé), que le board Greenhouse ne dit pas. Trente intitulés existent sous plusieurs disponibilités dans la même ville et partageaient une empreinte : le connecteur met le type dans le titre (« Cybersecurity Engineer (Summer Internship) »). Il remplace le board Greenhouse `janestreet` et reprend ses lieux et ses adresses, pour mettre à jour les offres existantes en place.

## 4. Le registre

`scraper/registry.yaml` est la liste auditée, versionnée. Une ligne : `company`, `provider`, `slug` (la clé du board, qui entre dans la source des offres : `ats:<provider>:<slug>` — elle ne change plus une fois des offres collectées), `params` selon la plateforme, `all_titles: true` pour un board réservé aux étudiants (collecté sans filtre de titres : le site campus de Millennium contient un « Compliance Analyst », sans quoi on ferait 44 sur 45).

La table `source_registry` (095) reçoit le fichier (`registry_jobs.py sync`, à chaque scan) et les sources que les comptes ont fait ajouter (`origin = 'user'`). Le collecteur lit le fichier puis ce que la table ajoute ; sur un doublon le fichier fait foi. Table absente : le fichier suffit, la collecte ne dépend d'aucune migration.

Ajouter une entreprise auditée : une ligne dans le fichier, puis `uv run python audit_coverage.py --only "<Entreprise>"` (ajouter d'abord l'entreprise à `audit/reference.yaml`) pour prouver que la source répond.

Le nom d'entreprise du registre est celui sous lequel le catalogue la connaît déjà (« JPMorganChase », « Tower Research Capital »…) : c'est ce qui permet à une offre directe et à sa reprise LinkedIn de se rapprocher.

## 5. Suivre une entreprise (côté compte)

Réglages → « Entreprises suivies ». Le compte colle l'adresse d'une page carrière (et, s'il veut, le nom de l'entreprise). L'app **dépose** la demande dans `source_request` ; Vercel ne lit jamais l'adresse. `registry_jobs.py requests` (lancé avant chaque scan) :

1. contrôle l'adresse : https, hôte public — jamais une adresse IP, un port exotique ou un nom qui résout vers un réseau interne ; le contrôle vaut aussi pour chaque redirection ;
2. reconnaît la plateforme, par l'adresse seule quand elle suffit (Greenhouse, Workday, Oracle…), sinon en lisant la page une fois (Eightfold sur un domaine maison, board embarqué) ;
3. **valide** : la source répond et rend au moins une offre ;
4. l'ajoute au registre pour tous les comptes, et inscrit le suivi du compte.

Sinon la demande est refusée avec sa raison, affichée telle quelle : plateforme non reconnue, robots.txt, défi anti-robot, aucune offre, page injoignable. Bornes : dix demandes en attente par compte (base), dix par heure (cadence `source_request`), cinq traitées par passe.

Nom de l'entreprise d'une source ajoutée par un compte : celui que dit la plateforme (API Greenhouse) ou le site (`og:site_name`), sinon celui qu'a saisi le compte, sinon tiré de l'hôte. Il vaut pour tous les comptes : à corriger à la main si besoin (`update source_registry set company = … where origin = 'user'`), ou reprendre la ligne dans le fichier.

Une source ajoutée par un compte qui échoue cinq scans de suite passe à `broken` et sort de la collecte.

## 6. Clé d'annonce et réconciliation

La même annonce a plusieurs adresses : avec ou sans titre dans le chemin (Eightfold), sur le board Greenhouse ou sur le site de l'entreprise, dans une langue ou une autre (Workday, Oracle), avec des paramètres de suivi. `kairo_url_key(url)` (096) rend l'identifiant de l'annonce quand la plateforme en a un (`greenhouse:<id>`, `<hôte>/careers/job/<id>`…), sinon l'adresse normalisée. La règle n'est écrite qu'**en SQL** ; `opportunity.url_key` est une colonne calculée, l'app la demande à la base (`kairo_find_offer_by_url`).

Trois usages :

- **Ajout à la main** : l'app retrouve l'offre que le compte voit déjà pour l'adresse collée, même si l'adresse diffère caractère pour caractère, et la réutilise au lieu de créer une offre privée sans description.
- **Réconciliation** (`kairo_reconcile_private_offers`, 097) : une offre ajoutée à la main dont la clé est celle d'une offre du catalogue que ce compte voit lui est reliée. La candidature change d'offre et garde son identifiant, donc son journal, ses étapes, ses notes et son dossier ; la lecture du compte suit (sauf s'il en a déjà une sur l'offre du catalogue, faite sur le texte complet) ; une ligne du journal le dit ; l'offre privée est copiée dans `opportunity_merge_log` puis supprimée. Jamais reliée : une offre que le compte suit déjà des deux côtés, une offre du catalogue qu'il ne voit pas (reprise LinkedIn pour un compte non propriétaire). Essai à blanc par défaut, partout : l'ingestion compte après chaque scan ce qui serait relié, et ne relie que si `KAIRO_RECONCILE_APPLY=1` (variable de repo) ; à la main, `registry_jobs.py reconcile --apply`.
- **Description d'un ajout à la main** (`registry_jobs.py enrich`) : une offre privée sans description dont l'adresse est celle d'un site du registre reçoit le texte de l'annonce. Titre, société et lieu saisis par le compte ne sont jamais écrasés ; rien n'est lu hors des sites du registre.

### Directe contre reprise

`db._merge` : quand une reprise LinkedIn ou Indeed retombe sur une offre tenue d'une page carrière, la version directe reste la référence (source, adresse de candidature, texte, dates) ; seule la lecture du compte suit le scan. Avant, la source repassait à LinkedIn et l'offre se refermait aux autres comptes.

Ce chantier ne touche pas à `dedupe_hash` (il appartient au chantier classement / déduplication). Une offre directe et sa reprise ne se rapprochent donc que si leur titre, leur société et leur ville sont identiques une fois normalisés — ce qui est rare : le titre direct porte l'année et la ville (« 2027 Quantitative Researcher Intern, London »). Le rapprochement des titres reformulés est attendu de la nouvelle clé de déduplication ; `url_key` lui donne une identité exacte de l'annonce, et la règle de `_merge` s'applique dès que deux lignes se rejoignent.

## 7. L'audit de couverture

```bash
cd scraper
uv run python audit_coverage.py --print-sql > /tmp/audit.sql
supabase db query --linked -f /tmp/audit.sql --output-format json > /tmp/audit-db.json
uv run python audit_coverage.py --db-json /tmp/audit-db.json --label apres
```

Pour chaque entreprise de `audit/reference.yaml` : la page carrière officielle est lue et l'empreinte d'une plateforme y est cherchée (jamais supposée) ; chaque source du registre est interrogée (la liste, pas les détails) ; les offres étudiantes sont appariées au catalogue par l'identifiant d'annonce contenu dans l'adresse. « Étudiante » = ce que la source range elle-même chez les étudiants (facette, disponibilité, board campus), sinon le titre (`core.is_student`). Les reprises LinkedIn / Indeed et les ajouts à la main ne comptent pas. Le rapport va dans `docs/audits/`.

Tout est en lecture : un SELECT sur le catalogue (aucun identifiant de compte n'en sort), des GET et des POST de recherche sur les sites.

## 8. Fréquence et coût

**Fréquence** : les nouvelles sources suivent le scan quotidien (GitHub Actions, 06:00 UTC), comme les autres boards. Deux régimes, pour ne pas redemander chaque jour aux sites ce qu'on sait déjà :

- **chaque jour** : les listes seulement, puis le détail des annonces **nouvelles** (une annonce déjà au catalogue n'est pas relue) ;
- **le lundi** (ou `KAIRO_BOARDS_REFRESH=1`) : tout est relu, pour rattraper un texte ou une date limite modifiés.

**Coût réseau**, mesuré le 12/10/2026 par une première collecte complète à blanc (`run.py --only boards`, sans base, aucun incident) :

| Board | Annonces listées | Gardées | Requêtes | Durée |
|---|---:|---:|---:|---:|
| Millennium campus (Eightfold) | 45 | 45 | 51 | 56 s |
| Morgan Stanley (Eightfold PCSX) | 274 | 6 | 41 | 43 s |
| Microsoft (Eightfold PCSX) | 179 | 83 | 109 | 117 s |
| NVIDIA (Workday) | 215 | 215 | 236 | 273 s |
| JPMorganChase (Oracle) | 417 | 185 | 189 | 205 s |
| Jane Street (JSON du site) | 230 | 123 | 2 | 1 s |
| **Six boards des connecteurs** | | **657** | **628** | **≈ 11 min 30** |

Soit ≈ 12 minutes pour une collecte complète (le lundi) et, les autres jours, les seules listes : ≈ 95 requêtes, moins de 2 minutes, plus une requête par annonce nouvelle. Les 44 boards Greenhouse / Lever / Ashby / SmartRecruiters (dont les dix ajoutés) restent à une requête par board et par jour. Le débit est d'une requête par seconde et par hôte : aucun site ne reçoit plus de 236 requêtes un lundi, ni plus de 35 un autre jour. Coût en argent : nul (GitHub Actions, API publiques).

**Coût de notation** : la première collecte ajoute environ 1 080 offres au catalogue pour les entreprises de référence. Le compte de Ben est noté sur son abonnement (0 $), 500 nouvelles offres par passe (`KAIRO_MAX_NEW_SCORES`). Pour un compte public, 0,000078 $ par offre notée (`docs/PRICING-COSTS.md`, Haiku 5.5) : les noter toutes coûterait ≈ 0,08 $ par compte, dans la limite de son quota. Le filtre de titres (étudiants + termes de la configuration) tient ce volume : NVIDIA publie 2 000 annonces, 215 entrent.

## 9. Mise en service (Cowork)

Rien de ce chantier n'est appliqué ni écrit en prod. Dans l'ordre :

```bash
# 1. Migrations (additives ; la 096 réécrit `opportunity` une fois, quelques secondes sous verrou)
#    095_source_registry.sql → 096_opportunity_url_key.sql → 097_reconcile_private_offers.sql

# 2. Le registre du fichier dans la table (rejouable)
cd scraper && uv run python registry_jobs.py sync

# 3. Première collecte : les pages carrières du registre seules, tout relu
KAIRO_BOARDS_REFRESH=1 uv run python run.py --only boards
uv run python score.py --backend none
uv run python ingest.py --trigger manual     # écrit le catalogue, note la santé des boards, COMPTE les ajouts à relier

# 4. Les 4 offres Millennium ajoutées à la main (relier est un acte explicite)
uv run python registry_jobs.py reconcile            # essai à blanc : doit lister 4 « à relier »
uv run python registry_jobs.py reconcile --apply    # les relie ; rejouer : plus rien
#    Ensuite, pour que chaque scan le fasse seul : gh variable set KAIRO_RECONCILE_APPLY --body 1

# 5. Audit APRÈS
uv run python audit_coverage.py --print-sql > /tmp/audit.sql
supabase db query --linked -f /tmp/audit.sql --output-format json > /tmp/audit-db.json
uv run python audit_coverage.py --db-json /tmp/audit-db.json --label apres
```

Requête de contrôle de la réconciliation, en SQL (essai à blanc, ne change rien ; aucun e-mail n'en sort) :

```sql
select action, count(*) from public.kairo_reconcile_private_offers(null, false) group by 1;
-- pour relier :  select action, count(*) from public.kairo_reconcile_private_offers(null, true) group by 1;
-- trace :        select merged_at, url_key from public.opportunity_merge_log order by merged_at desc limit 10;
```

Le code peut être fusionné avant ou après les migrations : sans elles, le collecteur lit le fichier, la section « Entreprises suivies » ne s'affiche pas, l'ajout à la main retombe sur l'adresse exacte, et les passes du registre se sautent d'elles-mêmes. La skill `prelaunch` reste à passer avant le déploiement de l'app (la section accepte une adresse saisie par un compte).

Répétition locale du 12/10 (Postgres de test, offres réellement collectées) : 45 lignes Millennium, 45 clés distinctes, aucune réservée au propriétaire, toutes avec leur description ; les 4 ajouts à la main reliés, statut, notes et journal conservés, plus aucune offre privée.

## 10. Non couvert, et pourquoi

Mesuré le 12/10/2026 (`docs/audits/`). « Non sondé plus loin » veut dire que seule la page carrière a été lue.

| Entreprise | Plateforme constatée | Pourquoi |
|---|---|---|
| Citadel, Citadel Securities | site maison | annonces dans le HTML, pas d'API vue : un connecteur de lecture de pages reste à écrire |
| Susquehanna (SIG) | iCIMS / Jibe (`careers.sig.com`) | connecteur à écrire (l'empreinte Jibe suggère une API JSON, non sondée) |
| Two Sigma | Avature | liste en HTML, connecteur à écrire |
| Amazon | site maison | `amazon.jobs/search.json` répond : connecteur simple à écrire |
| D. E. Shaw, G-Research, Google | site maison | aucune empreinte de plateforme sur la page ; non sondés plus loin |
| Meta, Apple | site maison | pas d'API publique connue ; non sondés plus loin |
| Balyasny | portail Salesforce | pas d'API publique |
| Goldman Sachs | site maison (`higher.gs.com`) | son robots.txt interdit `/roles` : respecté |
| Jefferies | tal.net | défi anti-robot : non contourné |
| BNP Paribas | site maison | 403 pour un robot déclaré : non contourné |
| Société Générale | Taleo (`socgen.taleo.net`) | pas de connecteur Taleo |
| Natixis | application du groupe BPCE | page vide sans navigateur ; non sondée plus loin |
| UBS | `jobs.ubs.com` | erreur 500 à l'adresse essayée ; plateforme non établie |
| Morgan Stanley (campus) | tal.net | seul le site Eightfold (postes confirmés, 5 offres étudiantes) est collecté |
| Millennium (postes confirmés) | Eightfold (`mlp.eightfold.ai`, 220 annonces) | hors du périmètre étudiant : une ligne de registre suffirait |

Limite connue, hors de ce chantier : deux annonces distinctes de même titre, même société et même lieu partagent une empreinte (`dedupe_hash`) et n'en font qu'une au catalogue. Mesuré à la répétition : 13 annonces NVIDIA sur 215 et 5 Microsoft sur 71. `url_key` les distingue ; la nouvelle clé de déduplication devrait ne jamais fusionner deux offres `ats:*` de clés d'annonce différentes.
