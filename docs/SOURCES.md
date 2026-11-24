# Sources directes — registre, connecteurs, audit de couverture

Chantier du 12/10/2026 (branche `sources-1210`, PR #24), étendu le 13/10 (branche `sources-2` : neuf connecteurs de plus — huit sources livrées **éteintes** en attendant la décision de Ben sur leurs conditions d'utilisation, une sortie de la collecte —, empreinte des annonces homonymes, migration 105), puis le même jour (branche `sources-3` : Google et Susquehanna activées sur décision de Ben, option « source réservée au propriétaire », migration 106), puis encore (branche `sources-4`, étape D : Société Générale, G-Research et D. E. Shaw collectées pour le propriétaire seul ; connecteur Talentsoft ; CEA, Stellantis et Framatome réservés au propriétaire ; Airbus écrite et éteinte en attendant une décision ; six boards Greenhouse / Lever / Ashby d'employeurs de la tête du classement ; migration 107). Point de départ : Millennium publie 45 postes étudiants 2027 sur `campusjobs.mlp.com` (Eightfold) et Kairo n'en avait aucun — il ne voyait l'entreprise que par 55 reprises LinkedIn, toutes des postes confirmés. Le trou était général : la liste des pages carrières vivait en dur dans `scraper/config.yaml` (37 boards, quatre plateformes).

## 1. Ce qui existe maintenant

| Pièce | Où | Rôle |
|---|---|---|
| Registre | `scraper/registry.yaml` + table `source_registry` (095) | une ligne = une entreprise chez une plateforme ; le collecteur le parcourt |
| Collecteur | `scraper/sources/ats.py` | lit le registre, board par board ; note ce qu'il a vu dans `scrape_run.source_metrics.boards` |
| Connecteurs | `scraper/sources/boards/` | plateformes : Eightfold, Workday, Oracle Recruiting Cloud, Jibe (iCIMS), Avature, tal.net, Talentsoft (Cegid) ; sites maison : Jane Street, Amazon, D. E. Shaw, G-Research, Société Générale, Google Careers, Apple ; Greenhouse, Lever, Ashby et SmartRecruiters restent dans `ats.py` |
| Client poli | `scraper/sources/boards/http.py` | débit, identité, robots.txt : tenus une fois pour tous les connecteurs |
| Audit | `scraper/audit_coverage.py` + `scraper/audit/reference.yaml` | plateforme réelle, offres étudiantes à la source, appariement au catalogue |
| Passes du registre | `scraper/registry_jobs.py` | fichier → table, demandes de suivi, description des ajouts à la main, réconciliation |
| Source réservée | migration 106 | `owner_only: true` au registre : la source reste une page carrière, ses offres ne sont vues que du propriétaire |
| Clé d'annonce | migrations 096, 105, 107 | `opportunity.url_key` : la même annonce a la même clé sous toutes ses adresses |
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
- **Talentsoft** (Cegid ; `www.emploi.cea.fr`, `jobs.groupe-psa.com`, `framatome-career.talent-soft.com`) : pas d'API, la liste et la fiche sont des pages HTML. Le site range ses offres par CONTRAT (facette de la liste) : on lit les contrats étudiants qu'il nomme lui-même, reconnus par leur libellé ENTIER (« Stage », « Alternance », « Apprentissage », « Contrat prof. », « VIE », « Contrat VIE » — « Fonctionnaire stagiaire » ou « Assurance vie » n'en sont pas), dix offres par page, le titre de la page annonce le total ; une liste qui annonce des offres et n'en montre aucune est une erreur, pas un board vide. La fiche est une suite de champs étiquetés que chaque client nomme à sa façon : Framatome n'a pas de champ « Ville » mais un champ « Site », Stellantis fait commencer sa zone géographique par « Europe » et laisse la ville en saisie libre (« POISSY », « grEEn-campus Poissy »). Le lieu rendu est la ville (à défaut le site) puis la première zone retournée, de la plus précise à la plus large : le pays s'y lit. Un champ dont le libellé désigne une personne (contact, recruteur, tuteur, encadrant…) n'est pas repris ; le texte libre de l'offre l'est tel quel, comme pour tous les connecteurs. La date de parution n'existe que chez Framatome, dans la langue de l'OFFRE (« 13/10/2026 », « 18.06.2026 », « 9/29/2026 ») : reprise seulement quand jour et mois se départagent. Un contrat « Stage » fait un stage quel que soit le titre (`core.classify` lit le type de contrat pour lui-même). La même offre a une adresse par langue (`/offre-de-emploi/emploi-…_<n>.aspx`, `/job/job-…_<n>.aspx`) et une adresse dans les flux (`/Pages/Offre/detailoffre.aspx?idOffre=<n>`) : sa clé est son numéro (107), pour ces trois formes seulement.
- **Workday, Airbus** (`ag.wd3.myworkdayjobs.com/Airbus`, ligne éteinte : § 10) : les facettes étudiantes du site sont « Trainee / Student (Fixed Term) » et « Apprentice (Fixed Term) » ; le lieu est une zone (« Toulouse Area »), que la clé de ville ramène à « toulouse ». Une adresse en `_<n>.aspx` n'est pas un numéro de réquisition : le connecteur Workday ne lit un identifiant que sur un hôte `*.myworkdayjobs.com` (le test d'accord Python / SQL l'a vu avant la prod).
- **Jane Street** : `main.json` dit la disponibilité (stage, premier poste, confirmé), que le board Greenhouse ne dit pas. Trente intitulés existent sous plusieurs disponibilités dans la même ville et partageaient une empreinte : le connecteur met le type dans le titre (« Cybersecurity Engineer (Summer Internship) »). Il remplace le board Greenhouse `janestreet` et reprend ses lieux et ses adresses, pour mettre à jour les offres existantes en place.

## 4. Le registre

`scraper/registry.yaml` est la liste auditée, versionnée. Une ligne : `company`, `provider`, `slug` (la clé du board, qui entre dans la source des offres : `ats:<provider>:<slug>` — elle ne change plus une fois des offres collectées), `params` selon la plateforme, `enabled: false` pour une source prête mais éteinte (hors de la collecte et de l'audit), `owner_only: true` pour une source réservée au propriétaire (migration 106 : ses offres ne sont jamais montrées à un autre compte ; état de chaque source de l'étape B : `docs/CATALOGUE-PUBLIC.md`), `all_titles: true` pour un board réservé aux étudiants (collecté sans filtre de titres : le site campus de Millennium contient un « Compliance Analyst », sans quoi on ferait 44 sur 45).

La table `source_registry` (095) reçoit le fichier (`registry_jobs.py sync`, à chaque scan) et les sources que les comptes ont fait ajouter (`origin = 'user'`). Le collecteur lit le fichier puis ce que la table ajoute ; sur un doublon le fichier fait foi. Table absente : le fichier suffit, la collecte ne dépend d'aucune migration.

`season: true` : la page est relue aussi dans la journée (§ 13).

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

La même annonce a plusieurs adresses : avec ou sans titre dans le chemin (Eightfold), sur le board Greenhouse ou sur le site de l'entreprise, dans une langue ou une autre (Workday, Oracle), avec des paramètres de suivi. `kairo_url_key(url)` (096, étendue par la 105 : Amazon, tal.net, Avature, D. E. Shaw, Société Générale, Google Careers, Apple, les paramètres de langue `lang` / `locale`, et Workday, dont la clé devient le numéro de réquisition — un titre retouché par le recruteur ne fait plus une autre annonce ; puis par la 107 : Talentsoft, dont la clé est le numéro de l'offre) rend l'identifiant de l'annonce quand la plateforme en a un (`greenhouse:<id>`, `<hôte>/careers/job/<id>`…), sinon l'adresse normalisée. La règle n'est écrite qu'**en SQL** ; `opportunity.url_key` est une colonne calculée, l'app la demande à la base (`kairo_find_offer_by_url`). Elle est volontairement étroite : une clé trop large confondrait deux annonces et la réconciliation relierait une offre privée à la mauvaise. Hors des plateformes connues, seuls les paramètres de suivi sans ambiguïté (`utm_*`, `fbclid`…) sont retirés ; `ref`, `source`, `id` restent. La colonne est stockée : changer la règle demande une migration qui recalcule (`update opportunity set url = url`).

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

Soit ≈ 12 minutes pour une collecte complète (le lundi) et, les autres jours, les seules listes : ≈ 95 requêtes, moins de 2 minutes, plus une requête par annonce nouvelle. Les 43 boards Greenhouse / Lever / Ashby (dont les dix ajoutés) restent à une requête par board et par jour, désormais espacées d'une seconde par hôte : ≈ 45 secondes de plus. Au 12/10 (étape A), aucun site d'entreprise ne recevait plus de 236 requêtes un lundi, ni plus de 35 un autre jour ; les étapes B et D ont déplacé ces plafonds (ci-dessous). Coût en argent : nul (GitHub Actions, API publiques).

**Étape B**, collecte à blanc du 13/10/2026 (un board à la fois, sans base), faite AVANT la lecture des conditions d'utilisation — depuis, Google et Susquehanna sont ouvertes, Société Générale, G-Research et D. E. Shaw collectées pour le propriétaire seul (étape D) ; Apple, Two Sigma et Amazon restent éteintes, leurs chiffres disent ce qu'elles coûteraient :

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

**Étape D**, répétition légère du 13/10/2026 (sans base) : la liste complète de chaque site et cinq fiches par site, aucune erreur. La première collecte complète n'a PAS été jouée : son coût est la liste plus une requête par offre.

| Board | Offres étudiantes listées | Requêtes de liste | Durée de la liste | Première collecte (estimée) |
|---|---:|---:|---:|---:|
| CEA (Talentsoft) | 397 | 43 | 51 s | ≈ 440 requêtes, 8 min |
| Stellantis (Talentsoft) | 448 | 48 | 55 s | ≈ 500 requêtes, 9 min |
| Framatome (Talentsoft) | 247 | 29 | 42 s | ≈ 280 requêtes, 5 min |
| **Trois boards collectés** | **1 092** | **120** | **≈ 2 min 30** | **≈ 1 210 requêtes, 21 min** |
| Airbus (Workday) — ligne ÉTEINTE | 713 | 39 | 47 s | ≈ 750 requêtes, 13 min si elle est activée |

Les autres jours : les 120 requêtes de liste, plus une par offre nouvelle ; le lundi, tout est relu (≈ 1 210 requêtes). Le site le plus sollicité est désormais Stellantis : ≈ 500 requêtes un lundi, 48 un autre jour, toujours à une par seconde. S'y ajoutent les trois sources réservées activées à l'étape D (Société Générale, G-Research, D. E. Shaw : 379 requêtes à la première collecte, tableau de l'étape B) et les six boards de fournisseur (une requête chacun). Sources réservées : ≈ 1 490 offres de plus pour le seul compte du propriétaire, notées sur son abonnement (0 $), 500 par passe. Boards de fournisseur : une cinquantaine d'offres étudiantes de plus au catalogue de tous les comptes.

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

### Étape D (branche `sources-4`) : trois sources réservées activées, trois employeurs français, six boards de fournisseur

Décisions de Ben du 13/10 (usage personnel, jamais visible des autres comptes). Six sources réservées au propriétaire sont collectées après la fusion : Société Générale, G-Research, D. E. Shaw (étape C, activées) ; CEA, Stellantis, Framatome (nouvelles). Une septième, Airbus, est écrite au registre, réservée et ÉTEINTE : elle attend une décision (§ 10). S'y ajoutent six boards de fournisseur, ouverts à tous comme les autres boards Greenhouse / Lever / Ashby : Pinterest, MongoDB, Artefact (Greenhouse), Snowflake, Pinely (Ashby), RAI Institute (Lever) — une requête par board et par jour. 65 boards collectés.

```bash
# 1. Migration 107_url_key_talentsoft.sql — APPLIQUÉE le 13/10 (Cowork), avant la fusion.
#    Facultative pour le code : sans elle la clé d'une offre Talentsoft reste son adresse. Pas un simple ajout : comme la 105, elle remplace le
#    corps de `kairo_url_key` (même signature ; 105 + la règle Talentsoft) et recalcule la clé
#    stockée des seules lignes à l'adresse Talentsoft (aucune au catalogue avant la collecte).
#    Retour arrière : supabase/rollback/107_url_key_talentsoft_down.sql.

# 2. Après la fusion — la 106 doit être appliquée (elle l'est depuis le 13/10). L'ORDRE COMPTE :
#    la synchronisation d'abord, elle pose le drapeau des sources réservées (Airbus comprise,
#    en pause) ; sans elle l'écriture du catalogue retient leurs offres (fermé par défaut) et le
#    dit dans `scrape_run.errors`.
cd scraper && uv run python registry_jobs.py sync      # attendu : reserved_not_synced: 0
uv run python run.py --only boards                     # première collecte : ≈ 21 min pour les trois sites français (§ 8), 6 requêtes pour les six boards
uv run python score.py --backend none
uv run python ingest.py --trigger manual
uv run python rerank.py                                # élit les doublons : la reprise LinkedIn rejoint l'offre directe

# 3. Contrôle : la requête de l'étape C (« ouvertes » = 0 pour les sept lignes réservées), puis la mesure
uv run python head_text.py --top 100
```

Aucune de ces sources réservées n'est vue d'un autre compte : c'est la base qui le tient (106), pas le fichier.

**Activer Airbus** si Ben le décide : retirer `enabled: false` de sa ligne en GARDANT `owner_only: true`, fusionner, `registry_jobs.py sync`, puis un scan (≈ 750 requêtes la première fois).

Ce que chaque source coûte et rapporte : § 8. Projection toutes sources activées : `docs/audits/coverage-2026-10-13-apres-etape-b-repetition.md`.

Répétition locale du 12/10 (Postgres de test, offres réellement collectées) : 45 lignes Millennium, 45 clés distinctes, aucune réservée au propriétaire, toutes avec leur description ; les 4 ajouts à la main reliés, statut, notes et journal conservés, plus aucune offre privée.

## 10. Non couvert, et pourquoi

État au 13/10/2026 après l'étape D. Chaque ligne a été sondée par le client poli (identité déclarée, robots.txt respecté) ; aucune protection n'a été contournée. Seul écart, assumé et limité à des pages légales : les conditions d'Amazon et de Meta (étape C), d'Airbus, de Thales, d'EDF et de Safran (étape D) ont été lues par un outil de lecture web, ces pages étant fermées à notre robot (`docs/CATALOGUE-PUBLIC.md`).

**Ouvertes le 13/10** : Google Careers, sur décision de Ben (couverture partielle : son robots.txt interdit les pages suivantes des résultats, seuls les 20 stages les plus récents sont lus à chaque passage) ; Susquehanna (105 offres étudiantes à la répétition), activée parce qu'aucune interdiction n'a été trouvée dans ce qui a été lu — ce n'est pas une autorisation ; confirmée ensuite (Cowork, 13/10 après-midi ; `docs/CATALOGUE-PUBLIC.md`).

**Réservées au propriétaire** (`owner_only: true`, collectées pour son seul compte — décisions de Ben du 13/10 ; citations : `docs/CATALOGUE-PUBLIC.md`) :

| Entreprise | Connecteur | Offres étudiantes vues à la répétition | Pourquoi réservée |
|---|---|---:|---|
| Société Générale | `socgen` | 193 (sur 257 comptées par le site) | reprise du contenu interdite sans autorisation |
| G-Research | `gresearch` | 8 | reprise du contenu interdite |
| D. E. Shaw | `deshaw` | 13 | usage commercial et remise à des tiers interdits |
| CEA | `talentsoft` | 397 | collecte « à des fins commerciales » et reproduction interdites |
| Stellantis | `talentsoft` | 448 | idem (mêmes mentions Talentsoft) |
| Framatome | `talentsoft` | 247 | idem |

**Éteintes** — connecteur écrit, testé, répété sur le vrai site avant la lecture des conditions ; ligne du registre à `enabled: false` :

| Entreprise | Connecteur | Offres étudiantes vues à la répétition | Pourquoi | Suite |
|---|---|---:|---|---|
| Apple | `apple` | 81 | ses conditions interdisent tout accès automatisé | **rallumée le 21/10** sous la règle `tos_restricted` (§ 15) : 98 annonces relues sans défi |
| Two Sigma | `avature` | 10 | accès automatisé interdit sans accord écrit | **rallumée le 21/10** (`tos_restricted`, § 15) : 63 annonces, 11 étudiantes, sans défi |
| Amazon | `amazon` | 592 | ses conditions interdisent robots et outils d'extraction | **rallumée le 21/10** (`tos_restricted`, § 15) : 607 annonces sans défi |
| Airbus | `workday` (ligne écrite, `owner_only: true`) | 713 | les conditions d'airbus.com interdisent d'extraire et de réutiliser le contenu de « notre Site » ; ses offres sont sur son site Workday, qui n'en affiche pas d'autres | **décision de Ben attendue** : pas de collecte si ces conditions valent pour toutes ses offres, collecte pour le propriétaire seul sinon (§ 9) |

**Non couvertes** :

| Entreprise | Plateforme constatée | Pourquoi |
|---|---|---|
| Citadel, Citadel Securities | site maison WordPress | **couvertes depuis le 21/10** par leur sitemap carrière (`tos_restricted`, § 15) : titre reconstruit depuis l'adresse, région en guise de lieu ; les pages d'annonce servent un défi Cloudflare et ne sont jamais demandées — leur texte viendra du navigateur de la personne (ticket de capture, § 15) |
| Morgan Stanley (campus) | tal.net (`morganstanley.tal.net`) | 111 annonces lues le 12/10 ; depuis le 13/10 le site sert un défi anti-robot (« Quick Check Needed », en HTTP 200) à la place de sa liste. Ligne sortie du registre, connecteur `talnet` gardé ; pour reprendre, vérifier à la main que la liste répond et remettre la ligne (elle est en commentaire dans `registry.yaml`). Le site Eightfold (postes confirmés) reste lu. Revérifié le 21/10 (`docs/cibles/COUVERTURE.md`) : la liste répond sans défi à une requête isolée, robots.txt la permet (`Crawl-delay: 10`) ; les conditions de Morgan Stanley n'ont pas de clause robot mais interdisent la reprise « for commercial or public purposes » → au mieux `owner_only: true`, sur décision de Ben (et la même question vaut pour l'Eightfold, ouvert à tous). |
| Goldman Sachs | site maison (`higher.gs.com`) ; annonces servies par Oracle Recruiting (`hdpc.fa.us2.oraclecloud.com`, site `LateralHiring`, lisible par le provider `oracle`) | revérifié le 21/10 (`docs/cibles/COUVERTURE.md`) : le robots.txt de `higher.gs.com` permet les pages de poste (`Allow: /roles/`) et interdit tout le reste, dont les listes ; le tenant Oracle n'a pas de robots.txt. Mais les **conditions d'utilisation** de Goldman Sachs interdisent « any manual or automated device or system, including “robots,” “spiders,” […] to (a) retrieve, index, “scrape,” […] any Web site information or our systems » : pas de connecteur. Couvrent-elles le tenant Oracle ? À Ben de trancher (même question qu'Airbus) ; sinon, au mieux `owner_only` (leur clause de reprise) ; en attendant, **suivie à la main** |
| Jefferies | tal.net (`jefferies.tal.net`) | défi « Quick Check Needed » (ALTCHA) avant la liste : **suivie à la main** (un défi ne se contourne jamais) |
| BNP Paribas | site maison | pare-feu applicatif : « Access Denied » (403) pour un robot déclaré |
| Natixis | application du groupe BPCE (`recrutement.natixis.com`) | son robots.txt interdit les pages d'offres (`/emploi/`, `/emplois/`, la recherche) |
| UBS | BrassRing (`jobs.ubs.com`, TGnewUI) | la page ne porte que quelques offres mises en avant ; la recherche demande une session et un jeton anti-falsification, pas de sitemap des offres |
| Balyasny | portail Salesforce (`bambusdev.my.site.com`) | les annonces ne sont servies que par le protocole interne du framework (Aura), lié à des jetons de version : pas d'adresse publique stable ni de sitemap. Re-sondé le 20/10 : robots.txt permissif des deux côtés, mais le sitemap de bamfunds.com ne nomme que quatre pages carrières génériques et celui du portail renvoie une vue vide (404) ; aucun board Greenhouse / Lever / Ashby. Barrière technique, pas juridique : un connecteur Aura serait à réécrire à chaque version du portail — non écrit, à décider — **suivie à la main** (décision de Ben du 21/10) |
| Meta | site maison (`metacareers.com`) | **couverte depuis le 21/10** (`tos_restricted`, § 15) : sitemap des offres (numéros seuls) puis le bloc JSON-LD de chaque page — chemins permis par robots.txt, aucun défi ; lue seulement avec la mémoire des annonces écartées (migration 171) |
| Dassault Systèmes | site maison (`www.3ds.com/careers`) | ses conditions interdisent « the use of robots, data mining or any other similar data collection and/or extraction tool » : aucun connecteur |
| EDF | site maison (`www.edf.fr/edf-recrute`) | 403 pour un robot déclaré, et ses mentions interdisent « toute réutilisation, reproduction ou extraction » de ses bases |
| Safran | site maison (`www.safran-group.com`) | défi anti-robot (403) pour un robot déclaré : non contourné |
| MBDA | site maison devant Workday (`mbda.wd3.myworkdayjobs.com`) | sa page d'offres sert un défi anti-robot ; le robots.txt de son Workday n'ouvre que le site britannique (`/MBDA-UK/`), pas les offres françaises |
| Thales | Workday + site Phenom (`careers.thalesgroup.com`) | le robots.txt de son Workday interdit `/Careers/` ; le site Phenom est lisible, connecteur non écrit (§ 11) |
| Sopra Steria | Attrax (`careers.soprasteria.fr`) | son robots.txt interdit la recherche (`/jobs?*`) et ses conditions n'admettent que « l'usage d'une partie qualitativement ou quantitativement non substantielle du Site à des fins strictement privées et non commerciales » ; connecteur non écrit (§ 11) |
| SmartRecruiters (tout nouveau board) | `api.smartrecruiters.com` | son robots.txt interdit les robots : aucun board n'est ajouté ; Ubisoft, déjà collecté, est gardé (décision de Ben du 12/10) |

## 11. Ce qui n'a pas été fait

- **Thales et Sopra Steria** : plateformes vérifiées (Phenom, Attrax), aucun connecteur écrit. Les deux seraient au mieux réservées au propriétaire ; Sopra Steria ne laisse lire que ses pages d'offres une à une (recherche interdite aux robots), il faudrait un sitemap des offres.
- **Airbus : décision de Ben attendue** (§ 10). La ligne est écrite, réservée, éteinte ; l'activer est une ligne du fichier (§ 9).
- **Boards de fournisseur : conditions des employeurs non lues** (`docs/CATALOGUE-PUBLIC.md`) pour les six ajoutés comme pour les 43 précédents ; ils ne sont pas dans la liste de référence de l'audit.
- **Alias de sociétés** (« Airbus Aircraft », « Airbus Protect », « Cea - Commissariat à l'Energie Atomique », « … SGCIB ») : écrits puis retirés à la relecture. Un alias ne change que la clé de doublons des lignes lues APRÈS lui : `rerank.py --all` ne recalcule la clé que des annonces jamais lues ou dont les faits sont périmés (`refresh_facts`), pas celle des reprises LinkedIn déjà au catalogue — `docs/RANKING.md` § 7 dit l'inverse. À traiter côté classement (remettre les clés à zéro, ou monter la version des faits), avec les alias.
- **Le texte des offres de tête, ce que l'étape D ne règle pas** (§ 12) : une annonce fermée sur la page carrière mais encore reprise par LinkedIn, et une annonce à plusieurs lieux (une ligne côté employeur, une par ville côté LinkedIn — `docs/RANKING.md` § 11, point 3). NVIDIA écrit ses lieux « pays, ville » (« Switzerland, Zurich ») : la clé de ville en retient le pays, sa reprise LinkedIn de Zurich ne le rejoint pas. Clé de doublons du classement : pas touchée ici.
- **Texte libre des offres** : repris tel quel par tous les connecteurs ; une adresse ou un nom écrits dans le corps d'une annonce y restent (seuls les champs de personne sont écartés).
- **Mémoire des annonces déjà lues** : écrite le 21/10 (migration 171, `source_seen`, § 15) — d'abord pour Meta ; Société Générale pourrait s'en servir pour lire une fois ses 1 025 pages (non fait).
- **Une relecture de liste par passage** (Workday, Eightfold) : si un site annonce durablement un total que sa liste n'atteint pas, ses requêtes de liste doublent à chaque scan. Borné (une relecture), mais à surveiller dans `scrape_run.source_metrics.boards` (`requests`).
- **Rapprochement d'une offre directe et de sa reprise LinkedIn au titre reformulé** : ni l'empreinte ni la clé de doublons du classement ne les réunissent (§ 6).
- **Test de bout en bout à travers PostgREST** (`docs/TENANCY.md` § 10) pour l'écran « Entreprises suivies » : les droits sont prouvés en SQL à deux comptes, l'écran contre un faux client ; le binaire PostgREST n'était pas disponible en local.
- **Délai d'une demande de suivi** : une passe par scan quotidien. La brancher sur le worker de 30 minutes la ferait aboutir dans l'heure.

## 12. Mesure du 13/10 : le texte des 100 premiers stages (étape D)

Lecture seule de la prod (la requête de `head_text.py`, jouée en SQL : la session n'écrit ni ne collecte en base), compte propriétaire.

| | Avant (mesuré le 13/10) | Après l'étape D (projeté) | … si Airbus est activée |
|---|---:|---:|---:|
| 100 premiers stages : avec leur texte | 42 | 49 | 50 |
| … sans texte | 58 | 51 | 50 |
| 200 premiers stages : sans texte | 132 | 124 au plus | 123 au plus |

**« Projeté »** : la collecte n'a pas été jouée en prod (c'est Cowork qui la lance). Les listes complètes des nouveaux sites ont été lues à blanc et rapprochées des offres de tête par la clé de doublons du classement (`dedupe.cluster_key`, inchangée). « Au plus » : les boards de fournisseur n'ont été cherchés que pour les 100 premiers. Le chiffre réel se lit après la collecte et `rerank.py` : `head_text.py --top 100`.

Les 58 offres sans texte sont toutes des reprises LinkedIn, chez 40 employeurs :

| Employeurs | Offres de tête sans texte | Après l'étape D |
|---|---:|---|
| CEA | 3 | 2 retrouvées ; 1 n'est plus publiée |
| Stellantis | 1 | retrouvée |
| Framatome, Société Générale | 2 | aucune : l'annonce n'est pas (ou plus) sur la page carrière |
| Pinterest, MongoDB, Pinely, RAI Institute | 4 | 4 retrouvées (boards de fournisseur ajoutés) |
| Snowflake, Artefact | 2 | l'annonce entre au catalogue avec son texte, mais sous un autre libellé de lieu (« CH-Zurich-Observe », « 9th arrondissement of Paris… ») : la reprise LinkedIn ne la rejoint pas |
| Airbus (toutes entités) | 5 | source éteinte (décision attendue). À blanc : 1 retrouvée ; 4 ne sont plus sur la page carrière (recherche du site le 13/10 : aucune), dont 3 publiées sous un nom d'entité (« Airbus Aircraft »…) |
| MBDA 5, Dassault Systèmes 4, EDF 1 | 10 | non collectables (conditions, défi anti-robot : § 10) |
| Sopra Steria | 2 | connecteur non écrit (§ 11) |
| NVIDIA 2, Point72, Qube Research, Spotify, Virtu | 6 | déjà une source directe : pour 5, une annonce de même titre existe au catalogue avec son texte, sous un autre lieu (annonce à plusieurs villes, lieu écrit « pays, ville », autre ville) ; 1 absente de la page carrière |
| Station F 3, Amazon 2, et 18 employeurs à une offre | 23 | aucune source : pas de board Greenhouse / Lever / Ashby trouvé sous le nom de l'employeur, ou board sans l'offre (Qonto, Gravis Robotics) ; Amazon est éteinte |

Trois enseignements :

1. **Lire une page carrière ne donne le texte que des annonces encore ouvertes.** Sur les dix offres de tête des quatre employeurs français lus à blanc (Airbus compris), six ne sont plus publiées chez l'employeur : LinkedIn les garde plus longtemps. Elles tiennent la tête du classement sans pouvoir être vérifiées — c'est la règle de barème « texte absent » de `docs/RANKING.md` § 11 (point 2) qui les traiterait, pas une source de plus.
2. **Pour sept offres de tête, l'annonce de même titre est (ou sera) au catalogue avec son texte, sous un autre libellé de lieu** (une annonce à plusieurs villes, « pays, ville » chez NVIDIA, un nom de bureau chez Snowflake, une adresse chez Artefact). C'est l'élection des doublons (`docs/RANKING.md` § 11, point 3) ; rien n'y a été touché ici.
3. **Les boards de fournisseur rapportent plus que le connecteur maison, pour une requête par jour** (4 offres de tête contre 3) : avant d'écrire un connecteur, demander aux trois API (Greenhouse, Lever, Ashby) si l'employeur y est.

Audit de couverture rejoué en répétition le 13/10 (catalogue réel + listes à blanc ; fait AVANT la relecture : Airbus y figure comme collectée, les six boards de fournisseur n'y sont pas) : 2 967 offres étudiantes retrouvées sur 2 985 à la source, 29 entreprises mesurées sur 47, 376 requêtes — `docs/audits/coverage-2026-10-13-apres-etape-d-repetition.md`. Sans Airbus : 2 254 sur 2 270, 28 entreprises.

## 13. La passe « saison » : un stage qui s'ouvre, vu le jour même

Décision de Ben du 13/10 (à la place d'un service de surveillance de pages) : les pages carrières marquées `season: true` au registre sont relues **toutes les 3 h en journée**, par une passe à part du scan (08:23 → 20:23 UTC ; service cron Railway `kairo-season`, `scraper/cron.py season`, `docs/CRONS.md` — avant le 20/10 : `.github/workflows/season.yml`). Au départ : Jane Street, Hudson River Trading, Optiver, IMC, Jump Trading, DRW, Millennium (site campus), Susquehanna. Ajoutées le 20/10 (§ 14) : Five Rings, Akuna Capital, Radix Trading (board « University »), une requête Greenhouse chacune. Citadel n'y est pas (conditions d'utilisation et défi anti-robot, § 10), Two Sigma non plus (éteinte). Ajouter une page : `season: true` sur sa ligne.

```bash
cd scraper && uv run python run.py --only season   # listes, puis le détail des seules nouvelles
```

Ce que fait une passe :

1. **garde** : si le scan quotidien tourne ou attend, la passe se saute (la suivante vient dans 3 h) ; de son côté le scan attend la fin d'une passe en cours. Deux passes à la fois doubleraient le débit vers un même site. Pas de groupe de concurrence commun : GitHub ne garde qu'un run en attente par groupe, une passe en attente y ferait annuler un scan en attente ;
2. **collecte** : les listes des pages « saison », par le client poli (1 requête/s par hôte, robots.txt, `KairoBot`), jamais de relecture complète (même le lundi : c'est le scan qui la fait) ; puis ce que le catalogue ne tient pas encore, ni par son adresse ni par son empreinte d'upsert ;
3. **rien de nouveau** : ni notation, ni ingestion, ni ligne au journal des scans ; **du nouveau** : règles seules, ingestion (le run porte `source_metrics.scope = "season"`), et la notation du propriétaire est enfilée pour son Mac ;
4. **classement** du compte du scan (`rerank.py --stale-facts` : les seules annonces à relire) ;
5. ~~alerte~~ : plus d'e-mail dans la passe saison depuis le 24/11/2026 (e-mails v2) ; ce qu'elle a noté part dans le résumé du jour suivant, à heure fixe (`cron.py digest`, `docs/EMAIL.md`).

**Coût, mesuré le 13/10** (une vraie passe, catalogue à jour) : **19 requêtes, 33 secondes**, 0 annonce nouvelle sur 417 lues. Par site : Millennium 6, Susquehanna 5 (son délai de 5 s fait l'essentiel de la durée), Jane Street 2, une par board Greenhouse. Cinq passes par jour : ≈ 95 requêtes, 30 au plus chez un même site. Une annonce nouvelle coûte une requête de plus chez Millennium, aucune ailleurs (le texte est dans la liste). Côté GitHub Actions (estimation, à lire sur les premiers runs) : 2 à 3 minutes facturées par passe, soit 300 à 450 minutes par mois sur un dépôt privé.

**Délai réel jusqu'à l'e-mail** : une annonce est vue à la passe qui suit sa parution (3 h au plus en journée), notée par le Mac du propriétaire dans la demi-heure (s'il est éveillé), et annoncée à la passe d'après : entre 3 et 6 h en journée. Une annonce parue le soir est annoncée le lendemain. L'alerte suit les règles de toujours (`docs/EMAIL.md`) : note corrigée au-dessus du seuil du compte, une seule fois par annonce.

**Qui reçoit l'e-mail de la journée** : le seul compte du scan, s'il a demandé l'e-mail. Les autres comptes ont coché « E-mail du jour » — un par jour : il part au scan quotidien, avec ce que la journée a apporté. Leur ouvrir l'alerte de la journée demanderait une adhésion à part (une case de Réglages, une colonne) : pas faite.

**Limite connue : le cron de GitHub.** Le scan dit « 06:00 UTC » est parti entre 11:56 et 14:28 UTC du 8 au 13/10 : le retard des lancements planifiés atteint six à huit heures sur ce dépôt. Les passes sont planifiées hors de la minute 0 (la plus chargée), mais rien ne garantit leur heure, ni même qu'aucune ne saute. Si la mesure des premiers jours le confirme, la passe doit être déclenchée d'ailleurs (un cron Railway sur le projet existant, qui appelle `workflow_dispatch`, ou qui lance la passe lui-même).

## 14. Firmes de tête : couverture et garde-fou (20/10)

Demande de Ben (20/10) : savoir, firme par firme, si Kairo lit la source officielle des firmes de
tête, et qu'un trou comme Citadel (aucun stage officiel, douze copies LinkedIn notées au plus
46) ne passe plus inaperçu. Rapport, tableau et rattrapage : `docs/couverture/RAPPORT.md`.

- **Catalogue des firmes de tête** : `scraper/top_firms.yaml` (42 firmes, cinq catégories, noms
  exacts, raison de chaque firme non couverte). Il sert au classement (`docs/RANKING.md` § 13) et
  au garde-fou.
- **Boards ajoutés** (API Greenhouse, nom du board vérifié) : Five Rings (`fiveringsllc`), Akuna
  Capital (`akunacapital`), Radix Trading (`radixuniversity`, étudiants seulement, et
  `radixexperienced`), Old Mission (`oldmissioncapital`, vide le 20/10), Man Group (`mangroup`).
  Ouverts à tous comme les autres boards de fournisseur (conditions des employeurs non lues,
  `docs/CATALOGUE-PUBLIC.md`). Première collecte d'un board seul :
  `uv run python run.py --only boards --source ats:greenhouse:<slug>` (répétable).
- **Non couvertes au 21/10** : Google DeepMind (passe par Google Careers, lu en partie). Suivies à la main : Balyasny, Goldman Sachs, Jefferies. Citadel, Citadel Securities, Meta, Two Sigma, Apple, Amazon : couvertes sous la règle du 21/10 (§ 15).
- **Garde-fou** (`scraper/coverage_guard.py`, à chaque ingestion, scan comme passe saison) : une
  firme de tête est signalée quand Kairo ne tient AUCUN stage ouvert venu de sa page carrière
  (les copies LinkedIn / Indeed ne comptent pas) et que sa source officielle n'a pas été lue avec
  succès depuis 3 jours (`KAIRO_COVERAGE_STALE_DAYS` ; d'après `source_registry.last_ok_at`) — «
  en panne » — ou n'existe pas — « non couverte », avec la raison du catalogue. Une source lue
  récemment et sans stage ouvert n'est pas un trou. Le relevé part dans le journal de
  l'ingestion et dans `scrape_run.source_metrics.coverage` ; le propriétaire le voit dans
  Réglages › « Couverture des firmes de tête » (les pannes d'abord). Aucune migration ; il ne
  bloque jamais un scan.

## 15. Règle du 21/10 : les sources que seules leurs CGU interdisent

Décision de Ben (21/10, via Cowork) : collecter les offres de stage publiques est le but de
Kairo, et c'est lui qui décide du risque lié aux conditions d'utilisation. Elle remplace la
règle « CGU interdisent l'accès automatisé = pas de collecte ».

- **Autorisé** quand l'employeur l'interdit seulement dans ses CGU : lecture de pages publiques,
  sans connexion, une passe par jour au plus, débit bas, identité honnête (`KairoBot`). La ligne
  du registre porte `tos_restricted: true` : jamais en passe saison (`season` ignoré), et ses
  offres sont réservées au propriétaire tant que le réglage global `KAIRO_TOS_RESTRICTED_PUBLIC=1`
  ne les ouvre pas aux autres comptes (Kairo est payant : risque commercial). La base ne rouvre
  jamais seule une source fermée : après avoir posé le réglage, rouvrir les sources concernées
  reste un acte explicite en base (migration 106).
- **Toujours interdit**, non négociable : contourner un défi anti-robot / Cloudflare / captcha,
  se connecter, ignorer un robots.txt qui interdit le chemin.

Appliquée le 21/10 :

| Source | Ce qui est lu | État |
|---|---|---|
| Citadel, Citadel Securities | `career-sitemap.xml` (une requête par site et par jour ; Crawl-delay 10 s ; le robots.txt de citadelsecurities.com sert un défi, lu comme absent — citadel.com, même propriétaire, déclare ce sitemap) ; réserve ÉCRITE (`owner_only`) : usage privé selon leurs CGU | titre reconstruit depuis l'adresse (9 titres officiels sur 10 retrouvés à l'identique, « & » perdu), région en guise de lieu, pas de texte — page d'annonce derrière un défi, jamais demandée |
| Meta | `/jobsearch/sitemap.xml`, puis le bloc JSON-LD de chaque annonce | texte, lieux, type de contrat ; `needs_memory`, `students_only`, `max_reads: 300` ; ne tourne qu'avec la migration 171 |
| Two Sigma, Apple, Amazon | leurs connecteurs d'avant (éteints le 13/10) | rallumés ; listes relues sans défi le 21/10 |
| Goldman Sachs | — | robots.txt interdit : suivie à la main |
| Jefferies | — | défi anti-robot : suivie à la main |
| Balyasny | — | barrière technique (protocole Aura) : suivie à la main |
| Airbus | connecteur Workday écrit | autorisée, gardée éteinte : première lecture ≈ 750 requêtes, hors du budget du scan du lundi |

**Offres mortes** : une page d'annonce derrière un défi n'est jamais demandée, même pour savoir si
l'annonce vit encore (`READS_POSTINGS = False`, `liveness` rend « inconnu ») ; le sitemap est la
liste entière du board (`COMPLETE_LISTING`), c'est lui qui dit qu'une annonce est partie.

**Mémoire des annonces lues et écartées** (migration 171, `public.source_seen`, service_role seul).
Une liste sans titres (Meta) oblige à lire chaque annonce ; celles qu'on écarte sont retenues
(`registry_jobs.remember`, à l'ingestion) et le scan ne les redemande plus, même le lundi (jour
où tout le reste est relu). Un board `needs_memory` n'est pas lu tant que la table manque (le scan
le dit dans ses incidents).

**Texte des annonces Citadel** : Kairo ne le lit pas (défi). Il viendra du navigateur de la
personne qui ouvre l'annonce : capture côté utilisateur par l'extension — pas encore écrite,
ticket #75.

## 16. Startups à 100 M$ de revenu et trois firmes quant (26/10, branche `sources-6`)

Brief de Cowork (26/10) : la liste de Ben des 44 startups passées à 100 M$ de revenu annuel en
2026 (seule Linear était lue) et trois firmes quant absentes (TGS, Laurion, Chicago Trading
Company). Pour chaque entreprise : la page carrière officielle lue par le client poli, la
plateforme trouvée dans la page (lien, page embarquée, ou code de la page quand la liste
s'affiche en JavaScript : Emergent et Skild AI appellent l'API Greenhouse), puis le board
vérifié par l'API du fournisseur (nom du board ou de l'organisation). Les noms ambigus ont été
départagés par l'annonce du cap des 100 M$ : Lassie = lassie.co (assureur pour animaux,
Stockholm ; lassie.ai est une autre société, ≈ 10 M$), Pocket = heypocket.com (pas Pocket FM),
Arena = arena.ai (ex-LMArena), Monarch = monarch.com (ex-Monarch Money), Scribe = scribe.com
(ex-scribehow.com), Corgi = corgi.insure, Bowtie = bowtie.com.hk, Capacity = capacity.com,
Owner = owner.com, Venice = venice.ai, Tive = tive.com, Exa = exa.ai, Emergent = emergent.sh.

**Inscrites** (30 boards, 29 entreprises). Greenhouse : Tomorrow.io, Cresta, Payhawk
(`payhawkio`), Venice.ai, Emergent (`emergentlabsinc`), Skild AI (`skildai-careers`), Chicago
Trading Company (campus `chicagotradingcampus`, 100 % étudiant : `all_titles` ; postes
confirmés `chicagotrading`). Ashby : Genspark, Hightouch (`hightouch-inc` — `hightouch` est
l'ancien board), AfterQuery, Legora, turbopuffer, Scribe, Arena, Pliant, Paraform, Prime
Intellect, Owner.com, Pocket, Deepgram, Decagon, MaintainX, MeshyAI (nom du catalogue), Exa,
microagi, Monarch Money. Lever : ControlUp, Luxury Presence, TGS (`tgsmc`, lié par sa page
« Join our team », vide le 26/10). **Laurion n'est pas inscrite** : son site ne donne qu'une
adresse e-mail ; un board Greenhouse vide porte son nom, mais aucune page de Laurion n'y mène
(la plateforme n'est jamais supposée).

**Conditions des employeurs lues** (citations, et pourquoi : `docs/CATALOGUE-PUBLIC.md`,
§ étape 6). Robots interdits et reprise du contenu interdite (`tos_restricted` + `owner_only`) :
Genspark, Cresta, Scribe, Arena, Paraform, Owner.com, Pocket, Venice.ai, Exa, Monarch, Chicago
Trading Company. Robots interdits seulement (`tos_restricted`) : Emergent. Reprise interdite
seulement (`owner_only`) : Tomorrow.io, ControlUp, Deepgram, Pliant, microagi. **Ouvertes à
tous** (12) : Hightouch, AfterQuery, turbopuffer, MaintainX, MeshyAI, Legora, Luxury Presence,
Payhawk, Decagon, Skild AI, Prime Intellect, TGS. Ces conditions sont celles du SITE de
l'employeur, les offres étant lues chez le fournisseur. **Décision de Ben du 27/10 : elles ne
valent pas pour le board chez le fournisseur.** Les 17 sources ci-dessus sont donc ouvertes à
tous (drapeaux retirés du registre, `owner_only` remis à faux en base pour les sources et
leurs offres le 27/10), et le board campus de CTC passe en passe saison comme Five Rings.
Airbus, Goldman Sachs et les réserves plus anciennes (Citadel, D. E. Shaw, G-Research,
Société Générale…) ne sont pas touchées par cette décision.

**Firmes de tête** : Chicago Trading Company (trading quantitatif), TGS Management Company et
Laurion Capital Management (fonds) entrent dans `scraper/top_firms.yaml`, comme Five Rings et
Maven (proposées dans Réglages › Entreprises cibles, suivies par le garde-fou ; Laurion y est
« non couverte », avec sa raison). Pas l'alias « TGS » seul : c'est aussi TGS ASA.

**Mesure** (26/10, avant la lecture des conditions ; `audit_coverage.py --only …` puis
`run.py --only boards --source …` à blanc, sans base) : toutes les entreprises répondent ;
≈ 1 480 annonces listées, 28 étudiantes à la source dont 20 stages ; le filtre de titres en
garde 257 (20 stages, 237 postes), 34 requêtes, 36 s, aucun incident. Coût quotidien : une
requête par board. L'audit sait désormais lister un board Ashby ou Lever
(`audit_coverage.source_listing`, annonces non listées écartées comme par le collecteur).

**Non couvertes** (aucune plateforme non gérée n'en réunit quatre : pas de connecteur écrit) :

| Entreprise | Plateforme constatée | Pourquoi |
|---|---|---|
| Tive, Capacity | Rippling (`ats.rippling.com/tive-careers`, `/capacity`) | plateforme non gérée (2 entreprises) |
| Bowtie, Keepit | Teamtailor (`career.bowtie.com.hk`, `careers.keepit.com`) | plateforme non gérée (2) |
| Hugging Face | Workable (`apply.workable.com/huggingface`) | plateforme non gérée |
| Lassie | JOIN (`join.com/companies/pettechstartup`) | plateforme non gérée ; lassie.co n'a pas de page carrière |
| Kimi (Moonshot AI) | Moka (`app.mokahr.com/apply/moonshot`) | plateforme non gérée ; `careers.kimi.ai` ne l'affiche qu'en JavaScript |
| DeepInfra | Gem (`jobs.gem.com/deep-infra`) | plateforme non gérée |
| Horatio | JazzHR (`hirehoratiocx.applytojob.com`) | plateforme non gérée |
| Kahua | Paycor Recruiting (iframe) | plateforme non gérée |
| Raylo | Screenloop (`app.screenloop.com/careers/raylo`) | plateforme non gérée |
| Corgi | site maison (`corgi.insure/careers/<poste>`) | ni plateforme ni API publique repérées |
| WorldEngine | site maison statique (`worldengine.ai/careers/*.html`, 4 annonces) | sans plateforme |
| Base44 | SmartRecruiters (board `Wix2` de Wix) | robots.txt de l'API interdit, aucun nouveau board accepté (§ 2) |
| Workvivo | site carrière de Zoom (`careers.zoom.us`) | recherche refusée à un robot déclaré ; le robots.txt du Workday de Zoom interdit `/Zoom/` |
| AHOY | — | aucune page carrière ni plateforme : recrutement annoncé sur LinkedIn seulement |
| Laurion Capital Management | — (board Greenhouse vide à son nom, `laurioncapitalmanagement`, que rien ne relie au site) | aucune page carrière : le site ne donne qu'une adresse e-mail |
| Meshy (en partie) | Feishu (`jobs.feishu.cn/welcometomeshyai`) | les postes en Chine ; le board Ashby est lu |

**Pages rendues en JavaScript** : la skill `scrapling-official` a été regardée (brief, étape 4).
Ses outils de collecte se font passer pour un navigateur (empreinte TLS, en-têtes « furtifs »)
et savent passer un défi Cloudflare : contraire au § 2 (identité `KairoBot`, aucun défi
contourné). Elle n'a pas servi ; le code des pages a suffi à trouver leur API quand elle
existait (Emergent, Skild AI, Kimi).
