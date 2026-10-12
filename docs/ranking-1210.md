# Classement : mesure avant / après (12/10/2026)

Branche `ranking-1210`. Le calcul est décrit dans `docs/RANKING.md` ; ce rapport dit ce qu'il
change, sur les vraies données.

## Méthode

- **Lecture seule.** Le catalogue (23 515 offres) et les lectures du compte de test propriétaire
  ont été exportés de la prod par des `SELECT`, le 12/10 à 19 h 11. Rien n'a été écrit en prod,
  aucune IA n'a été appelée.
- **« Après » = le vrai code du job**, hors ligne : les trois plans de `scraper/rerank.py`
  (`plan_facts`, `plan_duplicates`, `plan_readings`) appliqués à l'export. C'est ce que
  `rerank.py --all` écrira. La même chaîne est prouvée de bout en bout sur une base locale à
  travers PostgREST (`tests/test_rerank_rest.py`).
- **Fenêtre** : offres ouvertes (échéance absente ou à venir) vues depuis 45 jours, soit 17 307.
- **Profil simulé**, celui du brief : travail sans visa dans l'UE / EEE et en Suisse ; visa
  nécessaire aux États-Unis, au Canada et au Royaume-Uni ; ailleurs hors zone ; bachelor en cours ;
  français et anglais. Au moment de la mesure le profil en base ne portait aucun de ces champs :
  le « après » de ce rapport est celui d'un profil renseigné ainsi (fait en base le 12/10 au
  soir). Pour un compte qui ne les a pas, seuls les doublons changent.

Ce qui reste à confirmer en prod, une fois le profil renseigné :
`rerank.py --all --dry-run --report 25` doit redonner ces chiffres, à l'écart près des offres
entrées depuis l'export.

## Pourquoi le score ne discriminait plus

1. La note mesurait l'intérêt du rôle, pas la faisabilité. Le barème du prompt donne 80 à 100 à
   tout « stage dans un des domaines », et le prompt dit en toutes lettres de ne jamais baisser
   une offre à cause de son pays.
2. L'IA ne voyait presque rien de l'annonce : 240 caractères de description, et aucune pour
   10 360 des 17 307 offres (LinkedIn n'en fournit pas). Niveau, langue et visa étaient hors de
   sa vue. Sur les 1 896 offres à 80 ou plus, 59 raisons évoquent l'un des trois.
3. L'éligibilité (`fit_verdict`) était calculée à part, sur 63 annonces, et n'entrait jamais dans
   la note : 4 offres « hors cible » étaient à 80 ou plus.
4. Les doublons entre sources n'étaient pas rapprochés : la clé d'ingestion compare les chaînes
   exactes.

Le « 4 400 offres à 80 ou plus » du brief est le compte des offres à 70 ou plus (4 402). À 80 ou
plus il y en avait 1 897.

## Répartition des notes

| Note | Avant | Après |
|---|---:|---:|
| 90-100 | 108 | 21 |
| 80-89 | 1 789 | 349 |
| 70-79 | 2 505 | 598 |
| 60-69 | 1 111 | 337 |
| 50-59 | 631 | 234 |
| 1-49 | 9 154 | 13 339 |
| 0 (écartées, doublons) | 2 009 | 2 429 |

| Seuil | Avant | Après | Cible du brief |
|---|---:|---:|---|
| 80 et plus | 1 897, soit 11,0 % | 370, soit 2,1 % | 5 % au plus |
| 70 et plus | 4 402, soit 25,4 % | 968, soit 5,6 % | |
| 80 et plus, espace Stages seul (8 044 offres non écartées) | 1 880, soit 23,4 % | 366, soit 4,5 % | |

Ce que le calcul a relevé dans la fenêtre :

| Relevé | Offres |
|---|---:|
| pays hors zone | 6 141 |
| pays avec visa | 4 617 |
| l'annonce dit ne pas sponsoriser | 457 |
| l'annonce dit sponsoriser | 64 |
| annonce dans une langue non parlée (écriture ou texte) | 1 385 |
| langue à vérifier (suggérée par le seul titre) | 457 |
| niveau demandé trop haut | 519 |
| niveau à vérifier | 46 |
| lieu non précisé | 133 |
| doublon caché | 424 |

## Doublons

461 lignes sont la copie d'une annonce gardée sous une autre source, dans 448 groupes ; 425 sont
dans la fenêtre, et 173 d'entre elles étaient à 80 ou plus. Rien n'est supprimé. Pour le compte
de test, 424 sont cachées : la dernière est suivie à son kanban et garde sa note.

- Amazon « 2027 Software Dev Engineer Intern - Germany », Berlin : 4 lignes (Amazon, Amazon.com,
  Amazon Web Services, Amazon Web Services (AWS)) → 1 visible.
- Microsoft « Software Engineer Internship Opportunities », Dublin : 2 → 1.
- Apple « Internship Computer Vision & Machine Learning Research », Zurich : la copie LinkedIn
  s'efface devant la ligne Indeed.
- 22 groupes contiennent deux annonces de la même page carrières : elles restent deux offres.

Qui s'efface devant qui : LinkedIn devant Indeed, 355 ; LinkedIn devant une autre ligne LinkedIn
(société écrite autrement), 53 ; LinkedIn ou Indeed devant la page carrières, 42 ; Indeed devant
Indeed, 7 ; Indeed devant LinkedIn, 4.

## Les 25 premières offres

### Avant

| # | Note | Offre | Société | Lieu |
|---:|---:|---|---|---|
| 1 | 96 | Software Engineering Intern | Meta | New York |
| 2 | 95 | Machine Learning Engineer Intern - Summer 2027 | IMC Trading | New York |
| 3 | 95 | Software Engineer Intern (Summer 2027) | Figma | New York |
| 4 | 95 | Data Scientist Intern - 2027 | Hudson River Trading | Londres ; New York |
| 5 | 95 | Stage : Distillation de modèles de conduite autonome | Stellantis | Poissy |
| 6 | 95 | Machine Learning Intern 2027 (Toronto) | Pinterest | Toronto |
| 7 | 95 | Software Engineer Intern (2027) - Austin, TX | Cloudflare | « In-Office » |
| 8 | 94 | Software Engineer | Jane Street | New York |
| 9 | 93 | Machine Learning Engineering Internship: Summer 2027 | Susquehanna | Hong Kong |
| 10 | 93 | Software Development Engineer Intern - Summer 2027 (CAN) | Amazon.com | Vancouver |
| 11 | 93 | Software Engineer, Internship | Palantir | Palo Alto |
| 12 | 92 | Software Engineering Intern | Microsoft | Londres |
| 13 | 92 | Machine Learning Engineer Intern - Summer 2027 | IMC Financial Markets | New York |
| 14 | 92 | Software Engineering Intern | Microsoft | Londres |
| 15 | 92 | Systems Development Engineer Intern, Canada 2027 | Amazon | Vancouver |
| 16 | 92 | Systems Development Engineer Intern, Canada 2027 | Amazon.com | Vancouver |
| 17 | 92 | Security Engineer Intern, 2027 Summer U.S. | Atlassian | Seattle |
| 18 | 92 | Data Engineer Intern, 2027 Summer U.S. | Atlassian | Seattle |
| 19 | 92 | Software Engineer Internship Opportunities | Microsoft | Dublin |
| 20 | 92 | Software Engineer, Data Center Compute Software Tools | NVIDIA | Taipei |
| 21 | 92 | Data Engineer Intern, Product Analytics (Summer 2027) | Meta | New York |
| 22 | 92 | AI Infra Development Intern - 2027 | NVIDIA | Shanghai |
| 23 | 92 | Data Scientist Intern, Product Analytics (Summer 2027) | Meta | New York |
| 24 | 92 | [NAVER Cloud] ML 엔지니어 (체험형 인턴) | NAVER Cloud | Séoul |
| 25 | 92 | Student Researcher, 2027 | Google | Tel-Aviv |

Une seule de ces 25 offres est dans un pays où le compte travaille sans visa (Stellantis), deux
en comptant Microsoft à Dublin, qui est ici la copie LinkedIn d'une annonce Indeed. Sept lignes
sur 25 sont la copie d'une annonce présente par une autre source (6, 13, 14, 15, 19, 21, 22).

### Après

| # | Note | Offre | Société | Lieu |
|---:|---:|---|---|---|
| 1 | 95 | Stage : Distillation de modèles de conduite autonome | Stellantis | Poissy |
| 2 | 92 | Machine Learning Intern 2027 (Dublin) | Pinterest | Dublin |
| 3 | 92 | Software Engineering Intern (2027 Start) - Amsterdam | Databricks | Amsterdam |
| 4 | 92 | Software Engineering Intern (2027 Start) - Berlin | Databricks | Berlin |
| 5 | 92 | Stage Simulation Numériques : algorithmes de Machine Learning | MBDA | Le Plessis-Robinson |
| 6 | 92 | 2027 Technology Internship - AI-Native Data Platform Engineering | TD | Dublin |
| 7 | 92 | Research Engineer, Cybersecurity RL | Anthropic | Zurich |
| 8 | 92 | Quantitative Systematic Trading Internship: Summer 2027 | Susquehanna | Dublin |
| 9 | 91 | STAGE 2027 - Scientific Machine Learning | Airbus Aircraft | Toulouse |
| 10 | 91 | Software Engineering, Site Reliability Engineering BS/MS Intern, 2027 | Google | Paris |
| 11 | 91 | Quantitative Research Internship (2027 Start) | Optiver | Amsterdam |
| 12 | 90 | IA Engineer Intern (x/f/m) - Paris | Doctolib | Paris |
| 13 | 90 | Software Engineer Intern - France, Paris | Dataiku | Paris |
| 14 | 90 | Software Engineer Internship Opportunities | Microsoft | Dublin |
| 15 | 90 | 2027 - Software Engineer Intern, Dublin - 6 Month Internship | MongoDB | Dublin |
| 16 | 90 | 2027 Software Dev Engineer Intern - Netherlands | Amazon | Amsterdam |
| 17 | 90 | 2027 Software Dev Engineer Intern - Germany | Amazon Web Services | Berlin |
| 18 | 90 | Software Engineering Intern 2027 (Dublin) | Pinterest | Dublin |
| 19 | 90 | Stage - 6 mois - Quantitative Algo Trading – Rates F/H | Natixis CIB | Paris |
| 20 | 90 | Data Scientist | Capital Fund Management | Paris |
| 21 | 90 | Software Engineering, Site Reliability Engineering BS/MS Intern, 2027 | Google | Varsovie |
| 22 | 89 | Stage Logiciel : plateforme d'apprentissage machine | MBDA | Le Plessis-Robinson |
| 23 | 89 | Software Dev Engineer Internship - Embedded Development (Linux) | Amazon Web Services | Berlin |
| 24 | 89 | Trading Production Engineer University Co-Op Placement 2027 | Susquehanna | Dublin |
| 25 | 89 | Quantitative Strategy Developer Internship: Summer 2027 (Dublin) | Susquehanna | Dublin |

Les 25 sont dans l'Union européenne ou en Suisse, aucune n'est en double. Les exemples attendus
par le brief y sont presque tous : Databricks Amsterdam et Berlin (3, 4), Pinterest Dublin (2, 18),
Amazon SDE Amsterdam et Berlin (16, 17), Microsoft Dublin (14), MongoDB Dublin (15), SIG Dublin
(8, 24, 25).

Deux exemples du brief n'y sont pas, et c'est le texte des annonces qui le dit :

- **Pinterest, Machine Learning Intern, Zurich** : 91 → 36. La page carrières écrit « Working
  towards a Master's or PhD degree in Computer Science, ML, NLP… ». Niveau master demandé à un
  bachelor. L'offre « Software Engineering Intern 2027 (Zurich) » de Pinterest, elle, reste à 80.
- **Murex, Software Engineer C++, Paris** : 79 → 67. Indeed écrit « Final-year student from an
  Engineering School or equivalent Master's degree ». Niveau signalé « à vérifier ». Sa copie
  LinkedIn, sans texte, avait 89 : c'est la ligne qui a son texte qui est gardée, avec sa propre
  note.

Même cause, effet inverse : « Machine Learning Intern 2027 (Dublin) » de Pinterest (2) n'existe
dans le catalogue que par LinkedIn, sans texte. Elle garde 92 alors que sa jumelle de Zurich
demande un master. À vérifier à la main avant de candidater.

Deux autres lignes restent discutables : Anthropic à Zurich (7) et CFM à Paris (20) ressemblent
à des postes salariés que l'IA a classés en stage. Le type de contrat est jugé par l'IA, pas par
ce chantier.

## Ce que deviennent les offres de l'ancienne tête

| Avant | Après | Offre | Raison écrite |
|---:|---:|---|---|
| 96 | 53 | Meta, New York | États-Unis : visa à obtenir · intérêt 96 — … |
| 95 | 52 | Hudson River Trading, Londres ; New York | Royaume-Uni : visa à obtenir · intérêt 95 — … |
| 95 | 52 | Cloudflare, « In-Office » (Austin dans le titre) | États-Unis : visa à obtenir · intérêt 95 — … |
| 93 | 19 | Susquehanna, Hong Kong | Hong Kong : hors de tes pays · intérêt 93 — … |
| 92 | 18 | Atlassian, Seattle | États-Unis : visa à obtenir, que l'annonce dit ne pas sponsoriser · intérêt 92 — … |
| 92 | 18 | NVIDIA, Taipei | Taïwan : hors de tes pays · intérêt 92 — … |
| 92 | 6 | NAVER Cloud, Séoul | Corée du Sud : hors de tes pays · annonce en coréen · intérêt 92 — … |
| 92 | 16 | Google « Student Researcher », Tel-Aviv | Israël : hors de tes pays · niveau à vérifier : master ? (« Student Researcher ») · intérêt 92 — … |
| 92 | 0 | Microsoft, Londres (copie LinkedIn) | [doublon] même annonce que « Software Engineering Intern » (Indeed) |
| 95 | 95 | Stellantis, Poissy | France : sans visa — … |

## Limites

- Une annonce LinkedIn n'a pas de texte : « Stage … » chez un industriel français garde sa note
  d'intérêt même si le poste est en réalité un stage de fin d'études. Sur les 519 niveaux trop
  hauts relevés, 207 viennent du seul titre d'une annonce LinkedIn, 312 du texte d'une annonce
  Indeed ou d'une page carrières.
- Deux copies de la même annonce n'ont pas la même note d'intérêt (Murex : 79 et 89). L'IA varie
  d'une dizaine de points selon ce qu'elle a sous les yeux. La ligne gardée est celle qui a son
  texte, avec sa note.
- Le lieu n'est pas lu pour 133 offres de la fenêtre (« Hybrid », « In-Office », salles de
  hackathon) : elles sont signalées et perdent 10 %.
- Les 370 offres à 80 ou plus se tassent sur quelques valeurs : 84 sont à 82, 67 à 85, 54 à 81,
  38 à 88. L'IA note par paliers. Départager davantage demanderait de refaire les notes d'intérêt
  avec un barème plus fin ; ce n'est pas fait ici.
