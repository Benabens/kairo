# Sources directes — registre, connecteurs, audit de couverture

Chantier du 12/10/2026 (branche `sources-1210`, PR #24), étendu le 13/10 (branche `sources-2` : neuf connecteurs de plus — huit sources livrées **éteintes** en attendant la décision de Ben sur leurs conditions d'utilisation, une sortie de la collecte —, empreinte des annonces homonymes, migration 105), puis le même jour (branche `sources-3` : Google et Susquehanna activées sur décision de Ben, option « source réservée au propriétaire », migration 106). Point de départ : Millennium publie 45 postes étudiants 2027 sur `campusjobs.mlp.com` (Eightfold) et Kairo n'en avait aucun — il ne voyait l'entreprise que par 55 reprises LinkedIn, toutes des postes confirmés. Le trou était général : la liste des pages carrières vivait en dur dans `scraper/config.yaml` (37 boards, quatre plateformes).

## 1. Ce qui existe maintenant

| Pièce | Où | Rôle |
|---|---|---|
| Registre | `scraper/registry.yaml` + table `source_registry` (095) | une ligne = une entreprise chez une plateforme ; le collecteur le parcourt |
| Collecteur | `scraper/sources/ats.py` | lit le registre, board par board ; note ce qu'il a vu dans `scrape_run.source_metrics.boards` |
| Connecteurs | `scraper/sources/boards/` | plateformes : Eightfold, Workday, Oracle Recruiting Cloud, Jibe (iCIMS), Avature, tal.net ; sites maison : Jane Street, Amazon, D. E. Shaw, G-Research, Société Générale, Google Careers, Apple ; Greenhouse, Lever, Ashby et SmartRecruiters restent dans `ats.py` |
| Client poli | `scraper/sources/boards/http.py` | débit, identité, robots.txt : tenus une fois pour tous les connecteurs |
| Audit | `scraper/audit_coverage.py` + `scraper/audit/reference.yaml` | plateforme réelle, offres étudiantes à la source, appariement au catalogue |
| Passes du registre | `scraper/registry_jobs.py` | fichier → table, demandes de suivi, description des ajouts à la main, réconciliation |
| Source réservée | migration 106 | `owner_only: true` au registre : la source reste une page carrière, ses offres ne sont vues que du propriétaire |
| Clé d'annonce | migrations 096, 105 | `opportunity.url_key` : la même annonce a la même clé sous toutes ses adresses |
| Empreinte d'upsert | `scraper/dedupe.py` (`offer_hash`) | l'identifiant d'annonce entre dans l'empreinte des pages carrières : deux annonces homonymes sont deux offres |
| Réconciliation | migration 097 | une offre ajoutée à la main rejoint l'offre du catalogue de même clé |
| Écran | Réglages → « Entreprises suivies » | coller l'adresse d'une page carrière, voir ses suivis et ses demandes |

## 2. Règles de collecte (tenues par le client poli)

- **Une requête par seconde et par hôte**, jamais plus — et moins encore quand le robots.txt du site le demande (`Crawl-delay` : 10 s chez Citadel et tal.net, 5 s chez Susquehanna). Au-delà d'une minute demandée, la source est considérée fermée à la collecte.
- **Identité** : `KairoBot/1.0 (+https://kairocareer.app)`. Aucun connecteur ne se fait passer pour un navigateur. Le brief disait qu'Eightfold l'exigeait : mesuré le 12/10, `campusjobs.mlp.com` répond 200 à KairoBot (liste, détail, sitemap). Le 403 rencontré vient d'ailleurs : les sites Eightfold récents refusent l'ancienne API (« Not authorized for PCSX »), le connecteur bascule alors sur la nouvelle.
- **robots.txt** lu une fois par hôte et appliqué selon la RFC 9309 : la règle la plus précise gagne (`Disallow: /` + `Allow: /careers` permet `/careers`), un robots.txt en erreur 5xx vaut interdiction, absent (4xx) vaut permission. Les paramètres de l'adresse comptent, et chaque saut d'une redirection est une requête comme une autre (robots.txt et débit de l'hôte d'arrivée).
- **Aucun contournement** : un défi anti-robot (Cloudflare, CAPTCHA, « Quick check needed ») lève `Blocked`. On ne réessaie pas, on ne change pas d'identité ; la source va en « non couvert ». Un défi peut arriver en 403 ou en **200 à la place de la page** (tal.net) : le client reconnaît alors le titre de la page de contrôle, sans quoi un board paraîtrait vide, sans erreur.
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
- **Workday et Eightfold, pages décalées** : une annonce publiée pendant la lecture décale les pages — l'une passe deux fois, une autre jamais. À la première collecte en prod (12/10), la liste de NVIDIA a rendu 206 annonces pour 215 annoncées et celle de Microsoft 176 pour 180. Une liste (Workday) ou une recherche (Eightfold) qui rend moins que le total annoncé est relue **une** fois, et les deux lectures s'ajoutent.
- **Jibe** (sites carrière iCIMS, `careers.sig.com`) : `/api/jobs` rend les annonces avec leur texte, cent par page. Les catégories étudiantes du site se découvrent dans la réponse (« Interns + Co-ops », « New Graduates », « Student Discovery Program » chez Susquehanna) : pas de requête de détail.
- **Avature** (`careers.twosigma.com`) : pas d'API, la liste et l'annonce sont des pages HTML. La liste donne le niveau de chaque annonce (« Internship », « Early Careers ») ; le site ne donne pas de date de publication, elle reste vide.
- **tal.net** (site campus de Morgan Stanley) : tableau HTML, cinquante lignes par page. L'adresse d'une annonce porte un jeton de visite (`/xf-…`) qui change à chaque lecture : il est retiré. `Crawl-delay: 10` : 111 annonces demandent une vingtaine de minutes la première fois. Le site est passé derrière un défi anti-robot le 13/10 : sa ligne est sortie du registre (§ 10), le connecteur reste.
- **Amazon** : `amazon.jobs/en/search.json`, limité aux deux catégories que le site range chez les étudiants (`studentprograms`, `university`). Le texte est dans la liste.
- **D. E. Shaw** : toutes les annonces, texte compris, sont dans le bloc `__NEXT_DATA__` de la page « Choose your path » — une requête par passage. Le site range ses stages à part (« Industry Placement Year » n'a pas un titre de stage).
- **G-Research** (WordPress) : liste HTML, une page par annonce (bloc `JobPosting`). Son robots.txt interdit toute adresse à paramètres : aucune n'est demandée. La date du bloc est celle de la nuit précédente pour toutes les annonces (le site recrée ses pages) : elle n'est pas reprise comme date de publication.
- **Société Générale** : la recherche du site demande un jeton de session (`/sg-careers-offers/get-token`, puis un relais) — on ne s'en sert pas. Le sitemap liste les 1 025 offres ; chaque page d'offre porte un bloc `JobPosting` (contrat, lieu, date de clôture). Le sitemap ne dit pas le contrat et chaque page pèse ≈ 700 Ko : le **nom de la page** tient lieu de titre pour le tri. Limite mesurée le 12/10 : 193 offres sur les 257 que le site compte en stage, alternance, graduate programme ou V.I.E. ont un nom qui le dit ; les autres ne sont pas vues.
- **Google Careers** : la page de résultats embarque vingt annonces complètes (`AF_initDataCallback`). Son robots.txt interdit les pages suivantes (`…/jobs/results?*&page=`) : on lit la première page des stages, triée par date, et rien d'autre. Chaque nouveau stage est vu le jour où il paraît ; ceux d'avant la mise en service qui ont quitté la première page ne le sont pas (76 ouverts le 12/10, 20 lus).
- **Apple** : `jobs.apple.com` embarque ses données dans chaque page (`__staticRouterHydrationData`). On lit l'équipe « Students: Internships » (99 annonces sur 4 386), vingt par page, puis la page de chaque annonce nouvelle. Un poste ouvert dans deux villes figure deux fois dans la liste sous le même numéro : une seule offre, l'autre ville en note.
- **Jane Street** : `main.json` dit la disponibilité (stage, premier poste, confirmé), que le board Greenhouse ne dit pas. Trente intitulés existent sous plusieurs disponibilités dans la même ville et partageaient une empreinte : le connecteur met le type dans le titre (« Cybersecurity Engineer (Summer Internship) »). Il remplace le board Greenhouse `janestreet` et reprend ses lieux et ses adresses, pour mettre à jour les offres existantes en place.

## 4. Le registre

`scraper/registry.yaml` est la liste auditée, versionnée. Une ligne : `company`, `provider`, `slug` (la clé du board, qui entre dans la source des offres : `ats:<provider>:<slug>` — elle ne change plus une fois des offres collectées), `params` selon la plateforme, `enabled: false` pour une source prête mais éteinte (hors de la collecte et de l'audit), `owner_only: true` pour une source réservée au propriétaire (migration 106 : ses offres ne sont jamais montrées à un autre compte ; état de chaque source de l'étape B : `docs/CATALOGUE-PUBLIC.md`), `all_titles: true` pour un board réservé aux étudiants (collecté sans filtre de titres : le site campus de Millennium contient un « Compliance Analyst », sans quoi on ferait 44 sur 45).

La table `source_registry` (095) reçoit le fichier (`registry_jobs.py sync`, à chaque scan) et les sources que les comptes ont fait ajouter (`origin = 'user'`). Le collecteur lit le fichier puis ce que la table ajoute ; sur un doublon le fichier fait foi. Table absente : le fichier suffit, la collecte ne dépend d'aucune migration.

Ajouter une entreprise auditée : une ligne dans le fichier, puis `uv run python audit_coverage.py --only "<Entreprise>"` (ajouter d'abord l'entreprise à `audit/reference.yaml`) pour prouver que la source répond.

Le nom d'entreprise du registre est celui sous lequel le catalogue la connaît déjà (« JPMorganChase », « Tower Research Capital »…) : c'est ce qui permet à une offre directe et à sa reprise LinkedIn de se rapprocher.

## 5. Suivre une entreprise (côté compte)

Réglages → « Entreprises suivies ». Le compte colle l'adresse d'une page carrière. L'app **dépose** la demande dans `source_request` ; Vercel ne lit jamais l'adresse. `registry_jobs.py requests` (lancé avant chaque scan) :

1. contrôle l'adresse : https, hôte public — jamais une adresse IP, un port exotique ou un nom dont une adresse est interne ; la lecture passe par le relais de sortie (§ 2) ;
2. reconnaît la plateforme, par l'adresse seule quand elle suffit (Greenhouse, Workday, Oracle…), sinon en lisant la page une fois (board embarqué) ;
3. si le board est déjà au registre : inscrit le suivi, rien d'autre ;
4. sinon **valide** — la source répond et rend au moins une offre — puis l'ajoute au registre pour tous les comptes et inscrit le suivi.

**Seule une source servie par le fournisseur lui-même entre sans relecture** : un board Greenhouse / Lever / Ashby (lu par l'API du fournisseur), un site `*.myworkdayjobs.com`, `*.oraclecloud.com`, `*.eightfold.ai`. C'est une liste fermée (`registry_jobs.vendor_hosted`) : une plateforme nouvelle n'y entre que le jour où l'on sait en tirer un nom d'entreprise propre. Un connecteur de site maison (Amazon, Google, Société Générale…), Jibe (toujours sur un domaine maison), tal.net et Avature n'y figurent pas : une demande pour l'un d'eux attend une relecture. Une plateforme sur un domaine maison (Eightfold sur `campusjobs.exemple.com`) attend une vérification à la main (`status = 'review'`) : n'importe qui peut monter un serveur qui imite l'API d'une plateforme, et ses « offres » entreraient au catalogue de tous sous le nom qu'il choisit. Pour la faire aboutir : ajouter le board à `registry.yaml` ; la demande passe à la passe suivante.

Pour la même raison, **le nom de l'entreprise ne vient jamais du compte** : c'est celui que donne la plateforme (API Greenhouse), sinon il est tiré du locataire chez le fournisseur (`nvidia.wd5…` → « Nvidia »). Il est donc parfois mal mis en forme : le corriger à la main (`update source_registry set company = … where origin = 'user'`) ou reprendre la ligne dans le fichier. Le nom saisi reste sur la demande du compte.

Refus dits en clair : plateforme non reconnue, robots.txt, défi anti-robot, aucune offre, page injoignable, adresse non publique. Bornes : dix demandes ouvertes par compte (base), dix par heure (cadence `source_request`), vingt traitées par passe, une passe par scan quotidien — une demande aboutit donc le lendemain matin au plus tard.

Une source ajoutée par un compte qui échoue cinq scans de suite passe à `broken` et sort de la collecte. Un board retiré du fichier (ou `enabled: false`) est mis en pause dans la table à la synchronisation suivante.

## 6. Clé d'annonce et réconciliation

La même annonce a plusieurs adresses : avec ou sans titre dans le chemin (Eightfold), sur le board Greenhouse ou sur le site de l'entreprise, dans une langue ou une autre (Workday, Oracle), avec des paramètres de suivi. `kairo_url_key(url)` (096, étendue par la 105 : Amazon, tal.net, Avature, D. E. Shaw, Société Générale, Google Careers, Apple, les paramètres de langue `lang` / `locale`, et Workday, dont la clé devient le numéro de réquisition — un titre retouché par le recruteur ne fait plus une autre annonce) rend l'identifiant de l'annonce quand la plateforme en a un (`greenhouse:<id>`, `<hôte>/careers/job/<id>`…), sinon l'adresse normalisée. La règle n'est écrite qu'**en SQL** ; `opportunity.url_key` est une colonne calculée, l'app la demande à la base (`kairo_find_offer_by_url`). Elle est volontairement étroite : une clé trop large confondrait deux annonces et la réconciliation relierait une offre privée à la mauvaise. Hors des plateformes connues, seuls les paramètres de suivi sans ambiguïté (`utm_*`, `fbclid`…) sont retirés ; `ref`, `source`, `id` restent. La colonne est stockée : changer la règle demande une migration qui recalcule (`update opportunity set url = url`).

Le scraper, lui, lit l'identifiant d'annonce par `posting_id` des connecteurs (`boards.posting_id_of`) : pour l'audit et l'enrichissement c'est un appariement de lecture ; pour l'ingestion il entre dans l'empreinte d'upsert des offres directes (`dedupe_hash`, plus bas), jamais dans `url_key`. Les deux lectures rangent les adresses de la même façon : `tests/url_key_cases.py` liste les adresses et leur clé, le test SQL prouve que la base rend cette clé, `test_offer_hash.py` qu'à une clé répond un identifiant et un seul. Pour une source `ats:<fournisseur>:…`, seul le connecteur de CE fournisseur lit l'adresse.

Trois usages :

- **Ajout à la main** : l'app retrouve l'offre que le compte voit déjà pour l'adresse collée, même si l'adresse diffère caractère pour caractère, et la réutilise au lieu de créer une offre privée sans description.
- **Réconciliation** (`kairo_reconcile_private_offers`, 097) : une offre ajoutée à la main dont la clé est celle d'une offre du catalogue que ce compte voit lui est reliée. La candidature change d'offre et garde son identifiant, donc son journal, ses étapes, ses notes et son dossier ; la lecture du compte suit (s'il en a déjà une sur l'offre du catalogue, elle reste et reçoit ce qu'elle n'a pas — la note, l'éligibilité : migration 110, après la perte des 4 notes Millennium du 12/10, l'ingestion posant d'abord une lecture sans note) ; une ligne du journal le dit ; l'offre privée et la lecture du compte sont copiées dans `opportunity_merge_log` (`private_row`, `private_reading`) puis l'offre est supprimée. Jamais reliée : une offre que le compte suit déjà des deux côtés, une offre du catalogue qu'il ne voit pas (reprise LinkedIn pour un compte non propriétaire). Essai à blanc par défaut, partout : l'ingestion compte après chaque scan ce qui serait relié, et ne relie que si `KAIRO_RECONCILE_APPLY=1` (variable de repo) ; à la main, `registry_jobs.py reconcile --apply`.
- **Description d'un ajout à la main** (`registry_jobs.py enrich`) : une offre privée sans description reçoit le texte de l'annonce quand son adresse est celle d'un site du registre, ou une annonce Greenhouse / Lever (`boards.greenhouse.io/<board>/jobs/<id>`, `jobs.lever.co/<board>/<id>`, lues par l'API du fournisseur). Titre, société et lieu saisis par le compte ne sont jamais écrasés ; aucune autre adresse n'est lue. Pour un site dont le texte vient de la liste (D. E. Shaw, Amazon, Google, Jibe, Jane Street), l'annonce est retrouvée dans la liste du board par son identifiant, lue une fois par passe. Non couvert : une annonce Greenhouse affichée sur le site de l'entreprise (`?gh_jid=`, le board n'est pas dans l'adresse), Ashby, SmartRecruiters — mais si l'annonce est déjà au catalogue, l'ajout à la main la réutilise (par son adresse, sinon par son titre, sa société et son lieu : `findOpportunityByContent`).

### Directe contre reprise

`db._merge` : quand une reprise LinkedIn ou Indeed retombe sur une offre tenue d'une page carrière, la version directe reste la référence (source, adresse de candidature, texte, dates) ; seule la lecture du compte suit le scan. Avant, la source repassait à LinkedIn et l'offre se refermait aux autres comptes.

Trois clés cohabitent, chacune pour sa question (aucune ne remplace l'autre) :

| Clé | Question | Écrite par |
|---|---|---|
| `dedupe_hash` | quelle ligne cette collecte met-elle à jour ? (clé d'upsert) | l'ingestion (`dedupe.offer_hash`) |
| `url_key` (096, 105) | est-ce LA MÊME annonce, d'après son adresse ? | la base (colonne calculée) |
| `cluster_key` + `duplicate_of` (091, `docs/RANKING.md`) | est-ce la même annonce vue par une AUTRE source, d'après société, titre, ville ? | `rerank.py` |

`url_key` reconnaît l'annonce ; `duplicate_of` mène à la ligne gardée de son groupe de doublons, qui est une ligne ouverte à tous les comptes quand il y en a une — donc la version directe. `kairo_find_offer_by_url` et la réconciliation suivent ce lien : un compte qui a collé l'adresse LinkedIn d'une annonce retrouve sa candidature sur l'offre de la page carrière. L'élection de la ligne gardée ne cache jamais deux lignes d'une même page carrière (deux lignes = deux postes).

### Deux annonces homonymes d'une page carrière

Une entreprise publie souvent plusieurs annonces de même titre dans la même ville (deux équipes, deux sessions). Avec l'empreinte d'origine — titre, société, lieu — la seconde n'entrait jamais au catalogue : 13 annonces NVIDIA et 4 Microsoft à la première collecte en prod. Depuis l'étape B, `dedupe.offer_hash` ajoute **l'identifiant d'annonce** à l'empreinte quand la source est une page carrière (`ats:*`) et que l'adresse en porte un (`boards.posting_id_of`, le même identifiant que celui de l'audit) ; toute autre offre garde l'empreinte de contenu. Le dédoublonnage du scan et le nettoyage du catalogue (`collapse_fuzzy_duplicates`) ne fusionnent plus deux annonces directes d'identifiants différents ; la même annonce listée par deux boards d'une entreprise chez un même fournisseur (même numéro) reste une offre ; une reprise LinkedIn / Indeed du même poste s'efface toujours devant elles. Une seule fonction dit ce qu'est une annonce directe : `dedupe.direct_posting`.

L'empreinte d'une offre directe déjà au catalogue change donc. Pour qu'elle soit mise à jour **en place** (et non doublée), l'ingestion retrouve la ligne existante dans cet ordre : par empreinte, par adresse exacte, puis par clé d'annonce (`kairo_catalogue_by_url`, migration 105). D'où l'ordre de mise en service du § 9 : la 105 avant le code. Sans la 105 le code tient (ce dernier rapprochement se saute), mais une annonce dont l'adresse a changé de forme serait doublée. Seule l'ABSENCE de la fonction est tolérée : une panne de cette lecture arrête l'ingestion, au lieu de faire passer pour nouvelles des offres déjà au catalogue. Côté app, l'ajout à la main retrouvait une offre du catalogue par l'empreinte de contenu : il compare désormais titre, société et lieu sur les lignes (`findOpportunityByContent`).

Conséquence attendue au premier scan : une reprise LinkedIn qui partageait l'empreinte d'une offre directe (et s'y fondait) devient une ligne à part, que `rerank.py` range aussitôt derrière la version directe (`duplicate_of`).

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

**Étape B**, collecte à blanc du 13/10/2026 (un board à la fois, sans base), faite AVANT la lecture des conditions d'utilisation — depuis, seules Google et Susquehanna sont activées (§ 10) ; pour les autres, les chiffres disent ce qu'elles coûteraient :

| Board | Annonces listées | Gardées | Requêtes | Durée |
|---|---:|---:|---:|---:|
| Susquehanna (Jibe) | 105 | 105 | 5 | 21 s |
| Two Sigma (Avature) | 61 | 34 | 43 | 54 s |
| Amazon (catégories étudiantes) | 592 | 592 | 8 | 8 s |
| D. E. Shaw | 101 | 23 | 2 | 2 s |
| G-Research | 67 | 45 | 48 | 51 s |
| Google Careers (première page des stages) | 20 | 20 | 2 | 2 s |
| Apple (Students: Internships) | 81 | 81 | 101 | 234 s |
| Société Générale | 1 025 | 327 | 329 | 347 s |
| Morgan Stanley campus (tal.net) | défi anti-robot : sorti du registre | 0 | 2 | 10 s |
| **Neuf boards** | | **1 227** | **540** | **≈ 12 min** |

Trois annonces G-Research étaient en erreur à cette répétition (bloc `JobPosting` en JSON invalide) : corrigé, relues ensuite (45 gardées). Les autres jours ces neuf boards coûtent leurs listes, ≈ 40 requêtes, plus une requête par annonce nouvelle ; Société Générale ne reçoit qu'une requête par jour (son sitemap) hors nouveautés. Le lundi (tout relu) : ≈ 540 requêtes, dont 329 chez Société Générale à une par seconde.

**Coût de notation** : la première collecte ajoute environ 1 080 offres au catalogue pour les entreprises de référence. Le compte de Ben est noté sur son abonnement (0 $), 500 nouvelles offres par passe (`KAIRO_MAX_NEW_SCORES`). Pour un compte public, 0,000078 $ par offre notée (`docs/PRICING-COSTS.md`, Haiku 5.5) : les noter toutes coûterait ≈ 0,08 $ par compte, dans la limite de son quota. Le filtre de titres (étudiants + termes de la configuration) tient ce volume : NVIDIA publie 2 000 annonces, 215 entrent. L'étape B en ajoute environ 1 230 (dont 592 chez Amazon et 327 chez Société Générale) : ≈ 0,10 $ de plus par compte public qui les ferait toutes noter, trois passes de nuit pour le compte de Ben.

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

Fait par Cowork le 12/10 au soir : 095-097 appliquées, registre synchronisé (51 boards), première collecte (776 requêtes, 833 s, 1 066 nouvelles offres), les 4 ajouts Millennium reliés, audit APRÈS réel dans `docs/audits/coverage-2026-10-13-apres.md` (794 offres étudiantes retrouvées sur 824).

### Étape B (branche `sources-2`)

La fusion de la PR ne déclenche aucune collecte nouvelle : les huit sources ajoutées sont éteintes au registre. Elle change en revanche l'empreinte des offres directes déjà au catalogue, d'où l'ordre :

```bash
# 1. Migration 105 AVANT le code : clés d'annonce (Workday par numéro de réquisition, et les
#    plateformes de l'étape B) et kairo_catalogue_by_url, par où l'ingestion retrouve une
#    offre directe dont l'empreinte change. Rien n'est retiré ; elle remplace la règle de
#    `kairo_url_key` et recalcule `url_key` des lignes concernées.
#    105_url_key_platforms.sql

# 2. Fusion de la PR. Le premier scan complet réécrit l'empreinte des offres directes EN
#    PLACE (mêmes lignes, mêmes identifiants) et fait entrer les annonces homonymes :
cd scraper && uv run python registry_jobs.py sync
KAIRO_BOARDS_REFRESH=1 uv run python run.py --only boards     # ≈ 14 minutes, comme à l'étape A
uv run python score.py --backend none
uv run python ingest.py --trigger manual

# 3. Les reprises LinkedIn / Indeed qui se fondaient dans une offre directe sont des lignes
#    à part depuis ce scan : les ranger derrière la version directe
uv run python rerank.py

# 4. Audit (attendu : NVIDIA 215 sur 215, Microsoft au complet)
uv run python audit_coverage.py --print-sql > /tmp/audit.sql
supabase db query --linked -f /tmp/audit.sql --output-format json > /tmp/audit-db.json
uv run python audit_coverage.py --db-json /tmp/audit-db.json --label apres-etape-b
```

Contrôle après l'étape 2 (lecture seule) : aucune annonce directe en double.

```sql
select url_key, count(*) from public.opportunity
where added_by is null and source like 'ats:%' and url_key is not null and duplicate_of is null
group by 1 having count(*) > 1 order by 2 desc limit 20;
```

### Étape C (branche `sources-3`) : Google, Susquehanna, et l'option « réservée au propriétaire »

Décisions de Ben du 13/10 (`docs/CATALOGUE-PUBLIC.md`). La fusion active deux sources ; le scan quotidien les lira de lui-même.

```bash
# 1. Migration 106_reserved_sources.sql, de préférence AVANT la fusion. Elle remplace
#    `kairo_source_is_public` (070) et resserre la politique de lecture du registre (095) ;
#    sans ligne réservée au registre, rien ne change pour personne. Le code tient sans elle :
#    la synchronisation n'écrit alors pas le drapeau (`reserved_not_synced: 3` dans son compte
#    rendu) et rejouera quand elle sera là.

# 2. Après la fusion : Google et Susquehanna entrent (53 boards collectés) ; les trois sources
#    réservées sont inscrites EN PAUSE avec leur drapeau (la base les connaît déjà comme réservées)
cd scraper && uv run python registry_jobs.py sync
uv run python run.py --only boards        # Google : 2 requêtes ; Susquehanna : 5 (délai de 5 s)
uv run python score.py --backend none
uv run python ingest.py --trigger manual
uv run python rerank.py
```

**Activer plus tard une source réservée** (Société Générale, G-Research, D. E. Shaw — si Ben le décide) : la 106 étant appliquée, retirer `enabled: false` de sa ligne dans `scraper/registry.yaml` en GARDANT `owner_only: true`, fusionner, puis `registry_jobs.py sync` et un scan.

Ce qui tient la réserve, fermé par défaut à chaque étage :

- **la base** ferme toute offre de la source, à l'insertion comme à toute mise à jour, quoi qu'on lui écrive ; réserver une source ferme aussitôt les offres qu'elle a déjà ;
- **l'écriture du catalogue** (`db.upsert_opportunities`, par où passent l'ingestion et `add_postings.py`) n'écrit les offres d'une source que le fichier réserve que si la base la tient pour fermée ; sinon elles sont retenues et l'erreur est au journal (`scrape_run.errors`) ;
- **la synchronisation** porte le drapeau pour toute ligne du fichier, activée ou non, et ne fait que le MONTER : une ligne retouchée par erreur ne rouvre rien (`reserved_in_base_only` compte ces écarts) ;
- **les comptes** : la ligne est cachée dans le registre qu'ils lisent ; une demande de suivi de cette source, ou d'une clé voisine (autre casse, autre site du même hôte), est refusée ; son texte n'entre pas dans une offre qu'un autre compte a ajoutée à la main ;
- **le registre** : une ligne réservée ne se renomme pas et ne se supprime pas.

**Rouvrir** une source réservée est un acte explicite, en base, puis dans le fichier :

```sql
update public.source_registry set owner_only = false where provider = '<fournisseur>' and slug = '<board>';
```

Ses offres redeviennent visibles SANS ce qui a été lu pendant la réserve (texte, exigences, faits dérivés) ; tout revient au scan complet suivant (`KAIRO_BOARDS_REFRESH=1`). Retirer ensuite `owner_only: true` de la ligne du fichier.

Contrôle (lecture seule) — « ouvertes » doit valoir 0 partout :

```sql
select r.company, r.status, count(o.id) as offres, count(o.id) filter (where not o.owner_only) as ouvertes
from public.source_registry r
left join public.opportunity o on o.source = 'ats:' || r.provider || ':' || r.slug and o.added_by is null
where r.owner_only group by 1, 2;
```

Limites connues : un compte connecté qui devine la clé d'une source peut apprendre qu'elle est réservée (`kairo_source_is_public` lui répond) — rien d'autre. Une ingestion lancée à l'instant même où la synchronisation réserve une source peut écrire une offre que la base n'a pas vue se fermer : le contrôle ci-dessus la montrerait, la réécrire la ferme.

Ce que chaque source coûte et rapporte : § 8. Projection toutes sources activées : `docs/audits/coverage-2026-10-13-apres-etape-b-repetition.md`.

Répétition locale du 12/10 (Postgres de test, offres réellement collectées) : 45 lignes Millennium, 45 clés distinctes, aucune réservée au propriétaire, toutes avec leur description ; les 4 ajouts à la main reliés, statut, notes et journal conservés, plus aucune offre privée.

## 10. Non couvert, et pourquoi

État au 13/10/2026 après l'étape B. Chaque ligne a été sondée par le client poli (identité déclarée, robots.txt respecté) ; aucune protection n'a été contournée.

**Ouvertes le 13/10** : Google Careers, sur décision de Ben (couverture partielle : son robots.txt interdit les pages suivantes des résultats, seuls les 20 stages les plus récents sont lus à chaque passage) ; Susquehanna (105 offres étudiantes à la répétition), activée parce qu'aucune interdiction n'a été trouvée dans ce qui a été lu — ce n'est pas une autorisation, à confirmer par Ben (`docs/CATALOGUE-PUBLIC.md`).

**Éteintes** — connecteur écrit, testé, répété sur le vrai site avant la lecture des conditions ; ligne du registre à `enabled: false` (citations : `docs/CATALOGUE-PUBLIC.md`) :

| Entreprise | Connecteur | Offres étudiantes vues à la répétition | Pourquoi | Suite |
|---|---|---:|---|---|
| Apple | `apple` | 81 | ses conditions interdisent tout accès automatisé | on n'y touche plus (Ben, 13/10) |
| Two Sigma | `avature` | 10 | accès automatisé interdit sans accord écrit | on n'y touche plus (Ben, 13/10) |
| Amazon | `amazon` | 592 | ses conditions interdisent robots et outils d'extraction | reste éteinte |
| Société Générale | `socgen` | 193 (sur 257 comptées par le site) | reprise du contenu interdite sans autorisation | prête à être **réservée au propriétaire** (`owner_only: true`) : Ben tranchera |
| G-Research | `gresearch` | 8 | reprise du contenu interdite | idem |
| D. E. Shaw | `deshaw` | 13 | usage commercial et remise à des tiers interdits | idem |

**Non couvertes** :

| Entreprise | Plateforme constatée | Pourquoi |
|---|---|---|
| Citadel, Citadel Securities | site maison (annonces dans le HTML) | défi anti-robot : 403 pour un robot déclaré, dès la première requête et en respectant leur `Crawl-delay: 10` |
| Morgan Stanley (campus) | tal.net (`morganstanley.tal.net`) | 111 annonces lues le 12/10 ; depuis le 13/10 le site sert un défi anti-robot (« Quick Check Needed », en HTTP 200) à la place de sa liste. Ligne sortie du registre, connecteur `talnet` gardé ; pour reprendre, vérifier à la main que la liste répond et remettre la ligne (elle est en commentaire dans `registry.yaml`). Le site Eightfold (postes confirmés) reste lu. |
| Goldman Sachs | site maison (`higher.gs.com`) | son robots.txt interdit `/roles` |
| Jefferies | tal.net (`jefferies.tal.net`) | défi « Quick Check Needed » (ALTCHA) avant la liste |
| BNP Paribas | site maison | pare-feu applicatif : « Access Denied » (403) pour un robot déclaré |
| Natixis | application du groupe BPCE (`recrutement.natixis.com`) | son robots.txt interdit les pages d'offres (`/emploi/`, `/emplois/`, la recherche) |
| UBS | BrassRing (`jobs.ubs.com`, TGnewUI) | la page ne porte que quelques offres mises en avant ; la recherche demande une session et un jeton anti-falsification, pas de sitemap des offres |
| Balyasny | portail Salesforce (`bambusdev.my.site.com`) | les annonces ne sont servies que par le protocole interne du framework (Aura), lié à des jetons de version : pas d'adresse publique stable ni de sitemap |
| Meta | site maison (`metacareers.com`) | un sitemap public liste 1 153 annonces, mais les Conditions de service de Meta interdisent de collecter des données sur ses produits par des moyens automatisés sans autorisation préalable : aucun connecteur |
| SmartRecruiters (tout nouveau board) | `api.smartrecruiters.com` | son robots.txt interdit les robots : aucun board n'est ajouté ; Ubisoft, déjà collecté, est gardé (décision de Ben du 12/10) |

## 11. Ce qui n'a pas été fait

- **Décision de Ben sur les trois sources prêtes à être réservées** (Société Générale, G-Research, D. E. Shaw) : les activer pour lui seul (§ 9), ou les laisser éteintes.
- **Mémoire des annonces déjà lues** : le collecteur ne retient que les annonces GARDÉES ; une annonce lue puis écartée est relue au passage suivant. Sans objet pour Meta (collecte interdite par ses conditions). Elle ne servirait plus qu'aux 64 offres étudiantes de Société Générale au nom de page muet, si cette source est activée : pas écrite. Numéros 107 à 109 libres.
- **Une relecture de liste par passage** (Workday, Eightfold) : si un site annonce durablement un total que sa liste n'atteint pas, ses requêtes de liste doublent à chaque scan. Borné (une relecture), mais à surveiller dans `scrape_run.source_metrics.boards` (`requests`).
- **Rapprochement d'une offre directe et de sa reprise LinkedIn au titre reformulé** : ni l'empreinte ni la clé de doublons du classement ne les réunissent (§ 6).
- **Test de bout en bout à travers PostgREST** (`docs/TENANCY.md` § 10) pour l'écran « Entreprises suivies » : les droits sont prouvés en SQL à deux comptes, l'écran contre un faux client ; le binaire PostgREST n'était pas disponible en local.
- **Délai d'une demande de suivi** : une passe par scan quotidien. La brancher sur le worker de 30 minutes la ferait aboutir dans l'heure.
