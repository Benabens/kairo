# Catalogue public — quelles offres les autres comptes voient

## Règle

Un compte non propriétaire ne lit que les offres dont la source est sur la **liste blanche** de la migration 070 :

| Source | Origine | Visible des autres comptes |
|---|---|---|
| `ats:*` | pages carrières des employeurs : Greenhouse, Lever, Ashby, SmartRecruiters, et depuis le 12/10 Eightfold, Workday, Oracle Recruiting Cloud, Jane Street (`docs/SOURCES.md`) ; huit sources de plus sont prêtes et éteintes (13/10, voir plus bas) | oui |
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
3. Dans les tests, une offre de catalogue visible des autres comptes porte une source ouverte (`custom:test`), pas `test`.

### Conditions lues le 13/10/2026 — sources de l'étape B (`docs/SOURCES.md`)

Huit connecteurs sont écrits et testés ; leurs lignes du registre sont livrées **éteintes** (`enabled: false` dans `scraper/registry.yaml`) : rien n'est collecté, rien n'est ouvert. L'étape 1 ci-dessus a été faite, et aucune de ces sources ne la passe sans réserve. Ouvrir l'une d'elles à tous les comptes est une décision de Ben, source par source (retirer `enabled: false` de sa ligne).

| Source | Ce que disent ses conditions (page lue le 13/10/2026) | Lecture |
|---|---|---|
| Apple (`jobs.apple.com`) | « You may not use any "deep-link", "page-scrape", "robot", "spider" or other automatic device, program, algorithm or methodology […] to access, acquire, copy or monitor any portion of the Site or any Content » (`apple.com/legal/internet-services/terms/site.html`) | **accès automatisé interdit** |
| Two Sigma (`careers.twosigma.com`) | « You may not use any data mining, robots or similar data gathering and extraction programs or methods, whether automated or manual, to access, acquire, copy or monitor any portion of the Site […] unless such devices or methods are expressly approved in advance by Two Sigma in writing » (`twosigma.com/legal-disclosures`) | **accès automatisé interdit** sans accord écrit |
| Société Générale (`careers.societegenerale.com`) | « Toute reproduction, représentation, diffusion ou rediffusion, en tout ou partie, du contenu de ce site […] de même que toute vente, revente, retransmission ou mise à disposition de tiers de quelque manière que ce soit sont interdites sauf autorisation expresse et préalable » (`/informations-legales`) | **reprise du contenu interdite** sans autorisation ; rien sur l'accès automatisé |
| G-Research (`gresearch.com`) | licence limitée à « your own private, non-commercial information purposes only » ; « You may not […] distribute, transmit, […] reproduce, publish […] any text […] obtained from the Site » (`/terms/`) | **reprise du contenu interdite** ; rien sur l'accès automatisé |
| D. E. Shaw (`deshaw.com`) | « The reproduction or retransmission of the Content […] is prohibited without the prior written consent » (`/important-disclosures`) ; les conditions complètes sont un PDF, non lu | **reprise du contenu interdite** sans accord écrit |
| Google Careers | interdit « using automated means to access content from any of our services in violation of the machine-readable instructions on our web pages (for example, robots.txt files that disallow crawling […]) » (`policies.google.com/terms`) | accès automatisé admis **dans les limites du robots.txt**, que le connecteur respecte (première page seulement) ; rien de lu sur la reprise du contenu |
| Amazon (`amazon.jobs`) | la page « Legal disclosures and notices » du site ne dit rien de la collecte ; ses « Conditions of use » renvoient à amazon.com | **non lues** |
| Susquehanna (`careers.sig.com`) | le site carrière ne lie qu'une politique de confidentialité ; conditions du groupe non trouvées | **non lues** |

Pour mémoire : les reprises LinkedIn / Indeed sont collectées mais réservées au propriétaire pour la même raison (conditions qui interdisent la rediffusion). Réserver une source `ats:*` au propriétaire au lieu de l'éteindre demanderait d'étendre `public.kairo_source_is_public` (numéros 106 à 109 libres) ; ce n'est pas fait.

Les quatre plateformes de l'étape A (Eightfold, Workday, Oracle Recruiting Cloud, Jane Street) : leurs conditions n'avaient pas été lues par la session ; Ben a accepté leur collecte le 12/10.

## Reste à vérifier avant l'ouverture

- `custom:watcher` (9 offres) : pages surveillées une à une ; confirmer que chacune est une page publique d'employeur ou de programme.
- La fiche d'une offre renvoie vers l'annonce d'origine et nomme sa source : à garder pour les comptes publics.
