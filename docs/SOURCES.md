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

- **Une requête par seconde et par hôte**, jamais plus — et moins encore quand le robots.txt du site le demande (`Crawl-delay` : 10 s chez Citadel et tal.net, 5 s chez Susquehanna). Au-delà d'une minute demandée, la source est considérée fermée à la collecte.
- **Identité** : `KairoBot/1.0 (+https://kairocareer.app)`. Aucun connecteur ne se fait passer pour un navigateur. Le brief disait qu'Eightfold l'exigeait : mesuré le 12/10, `campusjobs.mlp.com` répond 200 à KairoBot (liste, détail, sitemap). Le 403 rencontré vient d'ailleurs : les sites Eightfold récents refusent l'ancienne API (« Not authorized for PCSX »), le connecteur bascule alors sur la nouvelle.
- **robots.txt** lu une fois par hôte et appliqué selon la RFC 9309 : la règle la plus précise gagne (`Disallow: /` + `Allow: /careers` permet `/careers`), un robots.txt en erreur 5xx vaut interdiction, absent (4xx) vaut permission. Les paramètres de l'adresse comptent, et chaque saut d'une redirection est une requête comme une autre (robots.txt et débit de l'hôte d'arrivée).
- **Aucun contournement** : un défi anti-robot (Cloudflare, CAPTCHA, « Quick check needed ») lève `Blocked`. On ne réessaie pas, on ne change pas d'identité ; la source va en « non couvert ».
- **Données de personnes** : le détail Eightfold porte le recruteur et le manager, celui d'Oracle un contact. Jamais lus, jamais enregistrés, absents des fixtures.
- **Greenhouse, Lever et Ashby** passent par le même client depuis ce chantier (leurs robots.txt le permettent ; Lever demande d'ailleurs un délai d'une seconde).
- **SmartRecruiters** : le robots.txt de son API (`api.smartrecruiters.com`) interdit les robots, hors LinkedInBot (relevé du 12/10). Le seul board collecté (Ubisoft, 44 offres) l'était déjà avant ce chantier et reste lu par l'ancien client, en attendant une décision de Ben ; aucun nouveau board SmartRecruiters n'est accepté.
- **Ce qui vient d'un compte** (l'adresse qu'il colle, un board qu'il a fait ajouter) est lu par `public_client()` : chaque connexion sort par le relais de `scraper/apply/egress.py` — HTTPS seulement, nom résolu par le relais, adresse publique vérifiée là où la connexion s'ouvre. Ni une redirection ni un nom qui change d'adresse ne mènent à un hôte interne. Le scan quotidien lit tout le registre par ce relais.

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

Réglages → « Entreprises suivies ». Le compte colle l'adresse d'une page carrière. L'app **dépose** la demande dans `source_request` ; Vercel ne lit jamais l'adresse. `registry_jobs.py requests` (lancé avant chaque scan) :

1. contrôle l'adresse : https, hôte public — jamais une adresse IP, un port exotique ou un nom dont une adresse est interne ; la lecture passe par le relais de sortie (§ 2) ;
2. reconnaît la plateforme, par l'adresse seule quand elle suffit (Greenhouse, Workday, Oracle…), sinon en lisant la page une fois (board embarqué) ;
3. si le board est déjà au registre : inscrit le suivi, rien d'autre ;
4. sinon **valide** — la source répond et rend au moins une offre — puis l'ajoute au registre pour tous les comptes et inscrit le suivi.

**Seule une source servie par le fournisseur lui-même entre sans relecture** : un board Greenhouse / Lever / Ashby (lu par l'API du fournisseur), un site `*.myworkdayjobs.com`, `*.oraclecloud.com`, `*.eightfold.ai`. Une plateforme sur un domaine maison (Eightfold sur `campusjobs.exemple.com`) attend une vérification à la main (`status = 'review'`) : n'importe qui peut monter un serveur qui imite l'API d'une plateforme, et ses « offres » entreraient au catalogue de tous sous le nom qu'il choisit. Pour la faire aboutir : ajouter le board à `registry.yaml` ; la demande passe à la passe suivante.

Pour la même raison, **le nom de l'entreprise ne vient jamais du compte** : c'est celui que donne la plateforme (API Greenhouse), sinon il est tiré du locataire chez le fournisseur (`nvidia.wd5…` → « Nvidia »). Il est donc parfois mal mis en forme : le corriger à la main (`update source_registry set company = … where origin = 'user'`) ou reprendre la ligne dans le fichier. Le nom saisi reste sur la demande du compte.

Refus dits en clair : plateforme non reconnue, robots.txt, défi anti-robot, aucune offre, page injoignable, adresse non publique. Bornes : dix demandes ouvertes par compte (base), dix par heure (cadence `source_request`), vingt traitées par passe, une passe par scan quotidien — une demande aboutit donc le lendemain matin au plus tard.

Une source ajoutée par un compte qui échoue cinq scans de suite passe à `broken` et sort de la collecte. Un board retiré du fichier (ou `enabled: false`) est mis en pause dans la table à la synchronisation suivante.

## 6. Clé d'annonce et réconciliation

La même annonce a plusieurs adresses : avec ou sans titre dans le chemin (Eightfold), sur le board Greenhouse ou sur le site de l'entreprise, dans une langue ou une autre (Workday, Oracle), avec des paramètres de suivi. `kairo_url_key(url)` (096) rend l'identifiant de l'annonce quand la plateforme en a un (`greenhouse:<id>`, `<hôte>/careers/job/<id>`…), sinon l'adresse normalisée. La règle n'est écrite qu'**en SQL** ; `opportunity.url_key` est une colonne calculée, l'app la demande à la base (`kairo_find_offer_by_url`). Elle est volontairement étroite : une clé trop large confondrait deux annonces et la réconciliation relierait une offre privée à la mauvaise. Hors des plateformes connues, seuls les paramètres de suivi sans ambiguïté (`utm_*`, `fbclid`…) sont retirés ; `ref`, `source`, `id` restent. La colonne est stockée : changer la règle demande une migration qui recalcule (`update opportunity set url = url`).

L'audit et l'enrichissement, eux, lisent l'identifiant d'annonce par `posting_id` des connecteurs : c'est un appariement de lecture, jamais une clé écrite au catalogue.

Trois usages :

- **Ajout à la main** : l'app retrouve l'offre que le compte voit déjà pour l'adresse collée, même si l'adresse diffère caractère pour caractère, et la réutilise au lieu de créer une offre privée sans description.
- **Réconciliation** (`kairo_reconcile_private_offers`, 097) : une offre ajoutée à la main dont la clé est celle d'une offre du catalogue que ce compte voit lui est reliée. La candidature change d'offre et garde son identifiant, donc son journal, ses étapes, ses notes et son dossier ; la lecture du compte suit (sauf s'il en a déjà une sur l'offre du catalogue, faite sur le texte complet) ; une ligne du journal le dit ; l'offre privée est copiée dans `opportunity_merge_log` puis supprimée. Jamais reliée : une offre que le compte suit déjà des deux côtés, une offre du catalogue qu'il ne voit pas (reprise LinkedIn pour un compte non propriétaire). Essai à blanc par défaut, partout : l'ingestion compte après chaque scan ce qui serait relié, et ne relie que si `KAIRO_RECONCILE_APPLY=1` (variable de repo) ; à la main, `registry_jobs.py reconcile --apply`.
- **Description d'un ajout à la main** (`registry_jobs.py enrich`) : une offre privée sans description reçoit le texte de l'annonce quand son adresse est celle d'un site du registre, ou une annonce Greenhouse / Lever (`boards.greenhouse.io/<board>/jobs/<id>`, `jobs.lever.co/<board>/<id>`, lues par l'API du fournisseur). Titre, société et lieu saisis par le compte ne sont jamais écrasés ; aucune autre adresse n'est lue. Non couvert : une annonce Greenhouse affichée sur le site de l'entreprise (`?gh_jid=`, le board n'est pas dans l'adresse), Ashby, SmartRecruiters — mais si l'annonce est déjà au catalogue, l'ajout à la main la réutilise.

### Directe contre reprise

`db._merge` : quand une reprise LinkedIn ou Indeed retombe sur une offre tenue d'une page carrière, la version directe reste la référence (source, adresse de candidature, texte, dates) ; seule la lecture du compte suit le scan. Avant, la source repassait à LinkedIn et l'offre se refermait aux autres comptes.

Deux clés cohabitent, chacune pour sa question (aucune ne remplace l'autre, `dedupe_hash` reste la clé d'upsert de l'ingestion) :

| Clé | Question | Écrite par |
|---|---|---|
| `url_key` (096) | est-ce LA MÊME annonce, d'après son adresse ? | la base (colonne calculée) |
| `cluster_key` + `duplicate_of` (091, `docs/RANKING.md`) | est-ce la même annonce vue par une AUTRE source, d'après société, titre, ville ? | `rerank.py` |

`url_key` reconnaît l'annonce ; `duplicate_of` mène à la ligne gardée de son groupe de doublons, qui est une ligne ouverte à tous les comptes quand il y en a une — donc la version directe. `kairo_find_offer_by_url` et la réconciliation suivent ce lien : un compte qui a collé l'adresse LinkedIn d'une annonce retrouve sa candidature sur l'offre de la page carrière. L'élection de la ligne gardée ne cache jamais deux lignes d'une même page carrière (deux lignes = deux postes).

Reste hors de portée : une offre directe et sa reprise dont le TITRE diffère (« 2027 Quantitative Researcher Intern, London » contre « Quantitative Researcher Intern ») ne partagent ni `dedupe_hash` ni `cluster_key`, l'année restant dans la clé de titre. Elles restent deux lignes.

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

Soit ≈ 12 minutes pour une collecte complète (le lundi) et, les autres jours, les seules listes : ≈ 95 requêtes, moins de 2 minutes, plus une requête par annonce nouvelle. Les 43 boards Greenhouse / Lever / Ashby (dont les dix ajoutés) restent à une requête par board et par jour, désormais espacées d'une seconde par hôte : ≈ 45 secondes de plus. Aucun site d'entreprise ne reçoit plus de 236 requêtes un lundi, ni plus de 35 un autre jour. Coût en argent : nul (GitHub Actions, API publiques).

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
| SmartRecruiters (tout nouveau board) | `api.smartrecruiters.com` | son robots.txt interdit les robots : aucun board n'est ajouté ; Ubisoft, déjà collecté, attend une décision |
| Millennium (postes confirmés) | Eightfold (`mlp.eightfold.ai`, 220 annonces) | hors du périmètre étudiant : une ligne de registre suffirait |

Limite connue : deux annonces distinctes de même titre, même société et même lieu partagent l'empreinte d'upsert (`dedupe_hash`) et n'en font qu'une au catalogue — la seconde n'y entre jamais. Mesuré à la répétition : 13 annonces NVIDIA sur 215 et 5 Microsoft sur 72. La clé de doublons du classement (091) ne les cacherait pas (deux lignes d'une même page carrière restent visibles) ; il faut que l'identifiant d'annonce entre dans l'empreinte des sources directes. Prévu à l'étape suivante (branche `sources-2`).

## 11. Ce qui n'a pas été fait

- **Conditions d'utilisation des plateformes** : `docs/CATALOGUE-PUBLIC.md` demande de lire celles d'une source avant de l'ouvrir aux autres comptes. Celles d'Eightfold, de Workday, d'Oracle et du site de Jane Street n'ont pas été lues dans ce chantier (seuls leurs robots.txt l'ont été, et respectés). À faire avant la première collecte en prod, ou marquer ces sources réservées au propriétaire en attendant.
- **Rapprochement d'une offre directe et de sa reprise LinkedIn au titre reformulé** : ni l'empreinte ni la clé de doublons du classement ne les réunissent (§ 6).
- **Test de bout en bout à travers PostgREST** (`docs/TENANCY.md` § 10) pour l'écran « Entreprises suivies » : les droits sont prouvés en SQL à deux comptes, l'écran contre un faux client ; le binaire PostgREST n'était pas disponible en local.
- **Délai d'une demande de suivi** : une passe par scan quotidien. La brancher sur le worker de 30 minutes la ferait aboutir dans l'heure.
