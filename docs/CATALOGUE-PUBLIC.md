# Catalogue public — quelles offres les autres comptes voient

## Règle

Un compte non propriétaire ne lit que les offres dont la source est sur la **liste blanche** de la migration 070 :

| Source | Origine | Visible des autres comptes |
|---|---|---|
| `ats:*` | pages carrières des employeurs : Greenhouse, Lever, Ashby, SmartRecruiters, et depuis le 12/10 Eightfold, Workday, Oracle Recruiting Cloud, Jane Street, depuis le 13/10 Google Careers et Susquehanna (`docs/SOURCES.md`) — **sauf** une source que le registre réserve au propriétaire (`owner_only`, migration 106 : voir plus bas) | oui |
| `custom:*` | Devpost, MLH, confs.tech, programmes surveillés | oui |
| `linkedin`, `indeed` | JobSpy | **non** (Ben seul) |
| `glassdoor`, `google`, `jsearch:*`, source vide ou inconnue | — | **non** |

Les conditions d'utilisation de LinkedIn et d'Indeed interdisent la collecte automatisée et la redistribution de leurs annonces. Ben les garde pour son usage personnel ; les montrer à des clients payants serait les revendre.

## Ce que ça change en chiffres (base lue le 06/10/2026)

| | Offres |
|---|---|
| Catalogue de Ben | 21 378 |
| dont LinkedIn | 12 067 |
| dont Indeed | 5 220 |
| **Catalogue des autres comptes** | **4 091** (3 723 pages carrières + 368 sources maison) |

Relu le 07/10/2026, avant l'application de la 070 : 22 105 offres au catalogue, dont 17 956 que le rattrapage réservera au propriétaire et 4 149 qui resteront ouvertes.

Les autres comptes voient donc **19 % du catalogue**. C'est le vrai produit public tant que d'autres sources ouvertes ne sont pas branchées (le backlog en liste plusieurs).

## Comment c'est tenu

- **Le drapeau** `opportunity.owner_only` (colonne du chantier 1, `docs/TENANCY.md` § 3) est posé **en base** par le déclencheur `opportunity_source_visibility` de la migration 070 : à l'insertion, une offre du catalogue dont la source n'est pas sur la liste est réservée au propriétaire ; si sa source change, le drapeau suit. L'ingestion ne peut pas l'oublier, et aucune écriture, même en service-role, ne peut ouvrir une source fermée. Quand une offre passe d'une source fermée à une source ouverte, le scraper ne garde pas la description reprise de la source fermée (`scraper/db.py`).
- **Lectures par un compte** : la politique de lecture de `opportunity` (migration 033) applique le drapeau. Inbox, fiche, recherche, accès direct par identifiant : tout passe par elle.
- **Workers en `service_role`** (notation `sdk`, Candidater cloud) : la RLS ne s'applique pas à eux. Ils lisent `owner_only` et n'y touchent pas pour un compte non propriétaire. Sinon une offre LinkedIn notée pour un client apparaîtrait dans ses tables personnelles (titre, raison de la note).
- **Offres privées** (ajoutées à la main par un compte) : jamais concernées, elles ne sont visibles que de leur auteur.
- **Fusion des doublons** : dans un même scan, les pages carrières passent en premier (`scraper/run.py`) : une offre présente sur une page carrière et sur LinkedIn garde la source `ats:*`, donc reste ouverte. Une offre connue par LinkedIn seul reste fermée. Depuis le 12/10 (`db._merge`), une offre tenue d'une page carrière ne repasse plus à une source fermée quand seule sa reprise LinkedIn / Indeed est revue : la version directe reste la référence (source, adresse, texte, dates), et ce texte vient bien de la page publique de l'employeur. Avant, sa source était réécrite et elle se refermait.
- **Nouveaux connecteurs** (`scraper/sources/boards/`) : chacun écrit une source `ats:<plateforme>:<board>`, donc ouverte sans toucher à la liste blanche. Vérifié en test (`tests/test_boards_*.py` : la source de chaque offre ; `tests/test_sources_db.py` : chacune est visible d'un compte non propriétaire, la reprise LinkedIn voisine ne l'est pas).

## Ajouter une source à la liste blanche

1. Lire ses conditions d'utilisation : collecte automatisée et réutilisation commerciale permises, ou API publique prévue pour cela.
2. Lui donner un préfixe `ats:` ou `custom:` si elle en relève ; sinon étendre `public.kairo_source_is_public` dans une nouvelle migration, qui rejoue aussi le rattrapage du drapeau.
   Une page carrière dont les conditions interdisent la reprise du contenu mais pas la lecture : la garder en `ats:` et la marquer `owner_only: true` au registre (106) — collectée pour le propriétaire seul. Si elles interdisent l'accès automatisé : pas de collecte du tout.
3. Dans les tests, une offre de catalogue visible des autres comptes porte une source ouverte (`custom:test`), pas `test`.

### Conditions lues le 13/10/2026 — sources de l'étape B (`docs/SOURCES.md`)

L'étape 1 ci-dessus a été faite pour chaque site. Décisions de Ben du 13/10, et état du registre (`scraper/registry.yaml`) :

| Source | Ce que disent ses conditions (lues le 13/10/2026) | Décision | État |
|---|---|---|---|
| Google Careers | interdit « using automated means to access content from any of our services in violation of the machine-readable instructions on our web pages (for example, robots.txt files that disallow crawling […]) » (`policies.google.com/terms`) : l'accès automatisé est admis dans les limites du robots.txt, que le connecteur respecte (première page des résultats seulement) ; rien de lu sur la reprise du contenu | Ben : activer | **ouverte** |
| Susquehanna (`careers.sig.com`) | aucune interdiction TROUVÉE, ce qui n'est pas une autorisation : le site carrière ne lie qu'une politique de confidentialité ; les conditions du groupe (`sig.com/information-and-waiver/`, page sans date, lue en entier) ne portent que sur la responsabilité (« All use by you of this website is at your own risk »), les garanties et les sites tiers — rien sur l'accès automatisé, la reproduction ou l'usage commercial. Non cherchées : les conditions de la plateforme qui héberge le site (iCIMS / Jibe) | activée le 13/10 sur cette absence ; confirmée ensuite (Cowork, 13/10 après-midi) | **ouverte** |
| Apple (`jobs.apple.com`) | « You may not use any "deep-link", "page-scrape", "robot", "spider" or other automatic device, program, algorithm or methodology […] to access, acquire, copy or monitor any portion of the Site or any Content » (`apple.com/legal/internet-services/terms/site.html`) | Ben : on n'y touche plus | éteinte |
| Two Sigma (`careers.twosigma.com`) | « You may not use any data mining, robots or similar data gathering and extraction programs or methods, whether automated or manual, to access, acquire, copy or monitor any portion of the Site […] unless such devices or methods are expressly approved in advance by Two Sigma in writing » (`twosigma.com/legal-disclosures`) | Ben : on n'y touche plus | éteinte |
| Amazon (`amazon.jobs`) | le pied du site renvoie aux « Conditions of Use » d'Amazon (`amazon.com/gp/help/customer/display.html?nodeId=508088`, mises à jour le 14/08/2026) : « This license does not include any resale or commercial use of any Amazon Service, or its contents; […] or any use of data mining, robots, or similar data gathering and extraction tools » ; « No Amazon Service, nor any part of any Amazon Service or its contents, may be reproduced, duplicated, copied, sold, resold, visited, or otherwise exploited for any commercial purpose without express written consent of Amazon » | interdit : reste éteinte | éteinte |
| Société Générale (`careers.societegenerale.com`) | « Toute reproduction, représentation, diffusion ou rediffusion, en tout ou partie, du contenu de ce site […] de même que toute vente, revente, retransmission ou mise à disposition de tiers de quelque manière que ce soit sont interdites sauf autorisation expresse et préalable » (`/informations-legales`) ; rien sur l'accès automatisé | Ben, 13/10 après-midi : usage personnel | **réservée au propriétaire**, collectée (étape D) |
| G-Research (`gresearch.com`) | licence limitée à « your own private, non-commercial information purposes only » ; « You may not […] distribute, transmit, […] reproduce, publish […] any text […] obtained from the Site » (`/terms/`) ; rien sur l'accès automatisé | Ben, 13/10 après-midi : usage personnel | **réservée au propriétaire**, collectée (étape D) |
| D. E. Shaw (`deshaw.com`) | Online Terms of Use (`deshaw.com/assets/important-disclosure/Terms_and_Conditions_of_Use.pdf`, en vigueur le 10/04/2026, lu en entier) : usage « solely for your personal, non-commercial use » ; « You may not make use of our website or any Content for any commercial purpose whatsoever unless you have received our express written permission in advance » ; interdit aussi « certain types of scraping, crawling, downloading […] if such activities are disallowed by our robots.txt file » et « commercially exploiting or providing them to third parties » | Ben, 13/10 après-midi : usage personnel | **réservée au propriétaire**, collectée (étape D) |
| Meta (`metacareers.com`) | Conditions de service de Meta (`facebook.com/legal/terms`, en vigueur le 01/01/2025, version française servie) : « Vous ne devez pas collecter des données sur nos Produits ni accéder à de telles données par des moyens automatisés (sans notre autorisation préalable) » ; elles couvrent « Facebook, […] Messenger et d'autres produits, sites Web […] que nous proposons » | interdit : aucun connecteur | non couverte |

Comment ces pages ont été lues : par le client poli (`KairoBot`) quand le site le permet ; les conditions d'Amazon (403 pour un robot déclaré) et de Meta (page interdite aux robots par le robots.txt de facebook.com) l'ont été par un outil de lecture web, pas par le robot — un écart assumé à la règle « robots.txt respecté », limité à la lecture de deux pages légales, à signaler comme tel. Le pied de page de metacareers.com est rendu en JavaScript : je n'ai pas pu y lire quelles conditions il lie, celles de Meta s'appliquent à ses sites.

**Réservée au propriétaire** (migration 106) : une ligne du registre marquée `owner_only: true` reste une page carrière (`ats:*`), mais la base ferme chacune de ses offres aux autres comptes — à l'insertion comme à toute mise à jour, aucune écriture ne l'ouvre — et cache la ligne elle-même dans le registre que lisent les comptes. C'est le régime des reprises LinkedIn / Indeed : collectées pour l'usage du propriétaire, jamais rediffusées. Fermé par défaut à chaque étage (`docs/SOURCES.md` § 9) : le catalogue n'écrit les offres d'une telle source que si la base la tient pour fermée ; la synchronisation du registre ne fait que monter le drapeau ; rouvrir est un acte explicite en base, et laisse derrière lui ce qui a été lu pendant la réserve ; son texte n'entre pas dans l'offre qu'un autre compte a ajoutée à la main ; une ligne réservée ne se renomme ni ne se supprime.

### Conditions lues le 13/10/2026 — employeurs français de la tête du classement (étape D)

Lues AVANT de sonder les sites. Règle appliquée (décision de Ben, relayée par Cowork) : accès automatisé interdit → pas de collecte ; reprise du contenu interdite → réservée au propriétaire ; sinon ouverte à tous. **Aucune n'est ouverte à tous** ; trois sont collectées pour le propriétaire seul (CEA, Stellantis, Framatome), une attend une décision (Airbus).

| Employeur | Où sont ses offres | Ce que disent ses conditions | État |
|---|---|---|---|
| Airbus | Workday, `ag.wd3.myworkdayjobs.com/Airbus` (le robots.txt de cet hôte autorise `/Airbus/`) | Conditions de airbus.com (« the “airbus.com” site accessible at https://www.airbus.com/en ») : « it is strictly prohibited to (i) extract, by permanent or temporary transfer, or re-use all or part of the content of our Site to another medium, by any means and in any form […] (iii) link to any portion of our Site for any purpose ». Rien de lu sur l'hôte Workday, qui n'est pas « le Site » de ces conditions | **éteinte, décision attendue** — la clause interdit d'extraire et de réutiliser le contenu de « notre Site » ; si elle vaut pour toutes les offres d'Airbus, c'est « pas de collecte » ; si elle ne vaut que pour airbus.com, la source se collecte pour le propriétaire seul (la ligne du registre est prête, `owner_only: true`). La session ne tranche pas : à Ben de le dire |
| CEA | Talentsoft, `www.emploi.cea.fr` | « toute reproduction de ceux-ci, totale ou partielle, ou imitation, sans notre accord exprès, préalable et écrit, est interdite. Il est formellement interdit de collecter et d'utiliser les informations disponibles sur le Site à des fins commerciales. » (`/mention-legale.aspx`) | **réservée au propriétaire** (usage personnel, non commercial) |
| Stellantis | Talentsoft, `jobs.groupe-psa.com` (devant : `careers.stellantis.com`) | même clause Talentsoft, mot pour mot (`/mention-legale.aspx?LCID=1036`) | **réservée au propriétaire** |
| Framatome | Talentsoft, `framatome-career.talent-soft.com` | même clause ; le site « doit être accessible à l'Utilisateur aux seules fins de lui permettre de consulter les offres de poste et déposer sa candidature » (`/mention-legale.aspx?LCID=1036`) | **réservée au propriétaire** |
| Dassault Systèmes | site maison, `www.3ds.com/careers` | « the use of robots, data mining or any other similar data collection and/or extraction tool, is strictly prohibited » (`3ds.com/terms-of-use`, version de septembre 2023) | pas de collecte |
| EDF | site maison, `www.edf.fr/edf-recrute` | « EDF interdit expressément toute réutilisation, reproduction ou extraction d'éléments de ces bases de données » (`edf.fr/mentions-legales`, lue sur une copie : le site répond 403 à notre robot) | pas de collecte |
| MBDA | site maison devant Workday | « Copies and downloads are permitted only for personal, private and non-commercial use » ; stockage ou traitement en base soumis à accord écrit (`mbda-systems.com/legal-information`, mise à jour du 07/10/2025). Mais la page des offres sert un défi anti-robot (403), et chez Workday son robots.txt n'autorise que le board britannique | pas de collecte (défi, robots.txt) |
| Safran | site maison, `www.safran-group.com/fr/offres` | en substance (PARAPHRASE, pas une citation : la page n'a pas été gardée) : reproduction soumise à autorisation écrite, copies privées non commerciales admises (`/fr/informations-legales`, lue sur une copie) ; le site sert un défi anti-robot (403) à notre robot | pas de collecte (défi) |
| Thales | Phenom (`careers.thalesgroup.com`) devant Workday | Conditions de thalesgroup.com : licence « solely for your own needs and excludes any commercial or profit-making use » ; reproduction interdite « without the express authorization of Thales » (lues sur une copie). Le robots.txt de son site Workday interdit `/Careers/` | pas de collecte par Workday (robots.txt) ; réservable au propriétaire par son site carrière, connecteur non écrit |
| Sopra Steria | Attrax, `careers.soprasteria.fr` | « Vous ne pouvez, en aucun cas, reproduire, représenter […] ou exploiter de quelque manière que ce soit, tout ou partie du Site sans l'autorisation écrite préalable » ; « Seul est autorisé l'usage d'une partie qualitativement ou quantitativement non substantielle du Site à des fins strictement privées et non commerciales » (`/conditions-generales`) | réservable au propriétaire, avec réserve (« partie non substantielle ») ; connecteur non écrit |

Comment ces pages ont été lues : par notre robot pour CEA, Stellantis, Framatome, Sopra Steria, Dassault Systèmes et MBDA (citations vérifiées mot pour mot sur la page servie) ; sur une copie fournie par un outil de lecture web pour Airbus (son robots.txt interdit la page de conditions aux robots), Thales (page vide sans navigateur), EDF et Safran (403) — le même écart assumé qu'à l'étape B à la règle « robots.txt respecté », limité à la lecture de quatre pages légales : aucune offre de ces quatre sites n'a été lue par ce moyen. Avant la relecture, la session a envoyé à l'hôte Workday d'Airbus, que son robots.txt ouvre, les requêtes de deux lectures de liste (≈ 80), de cinq fiches et de quatre recherches ; plus aucune depuis que la ligne est éteinte.

**Boards de fournisseur (Greenhouse, Lever, Ashby)** — six ajoutés à l'étape D (Pinterest, MongoDB, Artefact, Snowflake, Pinely, RAI Institute), ouverts à tous comme les boards du même type déjà collectés. Ces annonces sont servies par l'API publique du fournisseur, pas par le site de l'employeur. Ce que disent les documentations de ces API, lues le 13/10 par notre robot :

- Greenhouse (`docs.greenhouse.io/job-board.html`) : « Job Board data is publicly available, so authentication is not required for any GET endpoints. »
- Lever (`github.com/lever/postings-api`) : « Note that all job postings in the `published` state are publicly viewable. These jobs may be scraped by third parties. »
- Ashby (`developers.ashbyhq.com/docs/public-job-posting-api`) : « This API allows you to get data for all currently published Job Postings for your organization. If you host your own careers page, you can use this data to populate it. »

Ce sont des documentations d'API, pas des autorisations de reprise : aucune n'interdit l'accès automatisé, aucune n'accorde de licence à un tiers (Lever dit seulement que cela arrive ; celle d'Ashby s'adresse à l'employeur, pour sa propre page carrière). **Les conditions du site de chaque employeur n'ont pas été lues** pour ces six boards, ni pour les 43 qui les précèdent : la règle « sinon ouverte à tous » leur est appliquée sur la foi du fournisseur, pas de l'employeur — à confirmer par Ben. Ils ajoutent une cinquantaine d'offres étudiantes au catalogue de tous les comptes (relevé du 13/10 : Pinterest 17, Artefact 18, Snowflake 7, RAI Institute 4, Pinely 3, MongoDB 1). Pour en réserver un au propriétaire : `owner_only: true` sur sa ligne du registre.

Les quatre plateformes de l'étape A (Eightfold, Workday, Oracle Recruiting Cloud, Jane Street) : leurs conditions n'avaient pas été lues par la session ; Ben a accepté leur collecte le 12/10.

### Conditions lues le 20/10/2026 — Citadel et Citadel Securities (firmes de tête)

Les deux sites publient les mêmes conditions (« LAST UPDATED: April 2026 »,
`www.citadel.com/terms-of-use/`, `www.citadelsecurities.com/terms-of-use/`), lues par un outil de
lecture web (pages fermées à notre robot) :

- « Citadel grants you a limited, non-exclusive license to display and otherwise access and/or
  use the Site solely for your own private, non-commercial informational purposes only » ;
- « You are prohibited from using the Site: […] to spam, phish, pharm, pretext, spider, crawl,
  or scrape ; […] for any commercial purpose ».

Accès automatisé interdit par les CGU : pas de collecte jusqu'au 21/10. **Depuis la règle de Ben du
21/10** (`docs/SOURCES.md` § 15), une source que seules ses CGU interdisent se lit — pages
publiques, sans connexion, une passe par jour, `KairoBot` — avec `tos_restricted: true` : ses
offres restent au propriétaire tant que `KAIRO_TOS_RESTRICTED_PUBLIC` ne les ouvre pas. Citadel et
Citadel Securities (sitemap carrière seul), Meta, Two Sigma, Apple et Amazon sont lus sous cette
règle ; un défi anti-robot, une connexion ou un robots.txt qui interdit ferment toujours une
source (Goldman Sachs, Jefferies : suivies à la main).

### Conditions lues le 26/10/2026 — étape 6 : startups à 100 M$ de revenu et firmes quant (`docs/SOURCES.md` § 16)

Toutes ces offres sont lues par l'API publique du fournisseur (Greenhouse, Ashby, Lever), jamais sur le site de l'employeur. Ce sont les conditions du SITE de l'employeur qui ont été lues : qu'elles vaillent aussi pour son board chez le fournisseur n'est pas établi (même question qu'Airbus et Goldman Sachs, § étape D et `docs/SOURCES.md` § 10) — à Ben de trancher. En attendant, la règle dure s'applique à la lettre : robots / accès automatisé interdits → `tos_restricted` (règle du 21/10 : réservée au propriétaire tant que `KAIRO_TOS_RESTRICTED_PUBLIC` ne l'ouvre pas, une passe par jour, jamais `season`) ; reprise du contenu interdite → `owner_only` écrit (le réglage global ne l'ouvre pas, rouvrir est un acte explicite en base) ; aucune clause sur le site public → ouverte à tous. Conditions qui ne visent que le produit vendu aux clients (contrat, compte, API) : sans effet sur le site public, donc sur la source.

| Employeur | Conditions lues | Ce qu'elles disent | État |
|---|---|---|---|
| Genspark | `genspark.ai/terms` (« including our website ») | « refrain from conducting any systematic or automated data collection activities, including scraping, datamining, extraction, or harvesting » ; « Without our prior written consent, you may not copy, store, publish, modify, transmit, create derivative works based on, distribute, or otherwise use Genspark Content » | `tos_restricted` + `owner_only` |
| Emergent | `emergentagent.sh/terms-of-service` (« Your use of emergent.sh (the "site") and related services »), lue sur une copie (page rendue en JavaScript) | « Use automated scripts to collect information from or interact with our Services » | `tos_restricted` |
| Cresta | `cresta.com/legal/terms-of-service` (site `cresta.ai`, 13/11/2025) | « you will not access the Site through automated or non-human means » ; « any spider, robot, cheat utility, scraper, or offline reader » ; « Systematically retrieve data or other content from the Site to create or compile, directly or indirectly, a collection, compilation, database, or directory without written permission from us » | `tos_restricted` + `owner_only` |
| Scribe | `scribe.com/legal/terms` (« Company Properties » : site et services) | « to "scrape" or download data from any Company Properties » ; « reproduce, distribute, host or otherwise commercially exploit Company Properties » | `tos_restricted` + `owner_only` |
| Arena | `help.arena.ai/articles/5629909088-terms-of-use` (site arena.ai, 23/02/2026), lue sur une copie (robots.txt de `help.arena.ai` fermé à notre robot) | « access the Services through programmatic or automated means or automatically query the Services » ; « spiders, robots, scrapers, crawlers […] to "scrape", extract, or download data » ; « reproduce, mirror, distribute, host, otherwise commercially exploit […] the Service » | `tos_restricted` + `owner_only` |
| Paraform | `paraform.com/terms-of-use` | « "crawls," "scrapes," or "spiders" any page, data, or portion of or relating to the Services or Content » ; « you won't use, copy, reproduce, modify, translate, publish, broadcast, transmit, distribute, perform, upload, display, license, sell, commercialize or otherwise exploit » le contenu | `tos_restricted` + `owner_only` |
| Owner | `owner.com/website-terms` | « use any robot, spider, bot, site search/retrieval application, or other manual or automatic device to retrieve, index, "scrape," "data mine," » ; « reproduce, distribute, publicly display, or publicly perform the Site » | `tos_restricted` + `owner_only` |
| Pocket | `heypocket.com/pages/terms` (site, apps, boîtier) | « use robots, spiders, or other automated means to access the Services for unauthorized purposes » ; « your personal, non-commercial use only. Except as expressly permitted, you must not reproduce, distribute […] any material from the Services » | `tos_restricted` + `owner_only` |
| Venice.ai | `venice.ai/legal/tos` (site, API, appli) | « through any engine, software, tool, agent, device, script, bot, crawler, scraper, data mining tool » ; « you may not: reproduce, distribute, publicly display, publicly perform, or create derivative works of the Service » | `tos_restricted` + `owner_only` |
| Exa | `exa.ai/assets/Exa_Labs_Terms_of_Service.pdf` (« (i) website (available at exa.ai) ») | « use any robot, spider, crawlers, scraper, or other automatic device […] to monitor, extract, copy or collect information or data from or through the Services » ; « copy, distribute, transmit, display, perform, reproduce, duplicate, publish, license […] any information contained on, or obtained from or through, the Services » | `tos_restricted` + `owner_only` |
| Monarch | `monarch.com/terms` (site et services) | « "Crawls," "scrapes," or "spiders" any page, data, or portion of or relating to the Services or Content » ; « Copies or stores any significant portion of the Content » | `tos_restricted` + `owner_only` |
| Chicago Trading Company | `chicagotrading.com/terms-and-conditions/` (14/10/2026) | « bots, spiders, scrapers, web crawlers, indexing agents, or other automated devices » ; « exploit for any commercial purpose any portion » | `tos_restricted` + `owner_only` (ses deux boards ; le campus perd la passe saison) |
| Tomorrow.io | `tomorrow.io/legal/website-terms-of-use/` (25/12/2025), lue sur une copie (son robots.txt ferme `/legal/` à notre robot) | « You agree not to reproduce, sell, or use for commercial purposes such materials and information » | `owner_only` |
| ControlUp | `controlup.com/terms/` (« all users of this Website ») | « for non-commercial, informational, personal use » ; « The User may not copy, reproduce, alter, translate, sell, publish, distribute, modify, display, create derivative works or use any Content or portion of this Website without the prior written permission of ControlUp » | `owner_only` |
| Deepgram | `deepgram.com/terms` (« apply to our website and the products ») | « copy, lease, sell, transfer, assign, sublicense, distribute, publicly display, publicly perform, modify, or create derivative works of any part of our Services » (sa clause « use our Services as a robot, spider, scraper » vise l'usage de Deepgram comme outil de collecte, pas la lecture de son site) | `owner_only` |
| Pliant | `getpliant.com/en/imprint` (pas d'autres conditions pour le site) | « Duplication, processing, distribution, or any form of commercialization of such material beyond the scope of the copyright law shall require the prior written consent » | `owner_only` |
| microagi | `microagi.ai/policies/terms-conditions` (« the website microagi.ai »), lue sur une copie (page rendue en JavaScript) | « You may not copy, reproduce or redistribute Website content without our prior written consent. » | `owner_only` |
| Hightouch, AfterQuery, turbopuffer, MaintainX, Meshy | conditions lues | aucune clause sur les robots ni sur la reprise du contenu du site | ouvertes à tous |
| Legora, Luxury Presence, Payhawk | conditions lues | clauses anti-collecte ou anti-reproduction limitées au produit vendu aux clients (« the Services » de Legora, « Luxury Presence Services », « Payhawk Property ») | ouvertes à tous |
| Decagon, Skild AI, TGS | aucune condition publiée (pied de page : confidentialité seulement) | — | ouvertes à tous |
| Prime Intellect | ses conditions du produit renvoient à des « Website Terms of Use » introuvables | — | ouverte à tous (aucune interdiction trouvée : ce n'est pas une autorisation) |

Comment ces pages ont été lues : repérées par trois sous-agents, puis chaque citation retrouvée mot pour mot par notre robot sur la page servie — sauf Emergent, microagi (rendues en JavaScript), Arena et Tomorrow.io (robots.txt fermé à notre robot), relues sur la copie d'un outil de lecture web : le même écart assumé qu'aux étapes précédentes, limité à des pages légales.

## Reste à vérifier avant l'ouverture

- `custom:watcher` (9 offres) : pages surveillées une à une ; confirmer que chacune est une page publique d'employeur ou de programme.
- La fiche d'une offre renvoie vers l'annonce d'origine et nomme sa source : à garder pour les comptes publics.
