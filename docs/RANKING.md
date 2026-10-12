# Classement des offres — intérêt, faisabilité, doublons

État au 12/10/2026 (branche `ranking-1210`). Mesures et tête du classement avant / après :
`docs/ranking-1210.md`. Ce document décrit le calcul ; il remplace ce que disaient les notes
d'avant sur « le score ».

## 1. Deux notes par lecture

Une lecture (`opportunity_user`, une ligne par compte et par offre) porte deux notes :

| Colonne | Ce que c'est | Qui l'écrit |
|---|---|---|
| `base_score`, `base_reason` | la **note d'intérêt** : le rôle plaît-il à ce profil ? Donnée par l'IA (ou 0 quand les règles du profil écartent l'offre). C'est elle qu'on a payée. | les passes de notation |
| `score`, `score_reason` | la **note affichée et triée** : la note d'intérêt corrigée par la faisabilité pour ce compte. | le classement, à chaque écriture d'une note d'intérêt, puis `rerank.py` |
| `score_version` | empreinte de la note d'IA (prompt, modèle, profil de recherche). Dit quelles notes refaire par l'IA. Inchangée par ce chantier. | les passes de notation |
| `rank_version` | empreinte du barème de faisabilité et des champs du profil qu'il lit. Dit quelles lectures recalculer, sans IA. | le classement |
| `rank_flags` | ce que le calcul a relevé (voir § 4). | le classement |

L'app ne change pas : elle affiche et trie `score` / `score_reason` (`my_opportunity`,
`inbox_view`), les alertes partent sur `score`.

L'IA note l'intérêt, et seulement l'intérêt. Son prompt dit toujours « n'abaisse jamais une offre à
cause de son pays » : c'est voulu, la faisabilité est calculée à part, de façon déterministe.

Pour lire « la note d'une offre » dans le code (mémoire de scoring, recalcul, compte-rendu) :
`ranking.interest(lecture)`, jamais `score`.

## 2. Ce que le compte déclare

Colonnes de `profile` lues par le calcul (migration 090, plus `study_level` de la 030) :

| Colonne | Contenu | Vide = |
|---|---|---|
| `work_countries` | pays où le compte travaille sans visa : codes ISO-2, ou le groupe `EU` (UE + EEE) | la règle du lieu est éteinte |
| `visa_countries` | pays où il partirait avec un visa sponsorisé | tout pays hors `work_countries` est « hors zone » |
| `languages` | langues parlées, codes ISO 639-1 | la règle de la langue est éteinte |
| `study_level` | `highschool`, `bsc`, `bsc_final`, `msc`, `phd` | la règle du niveau est éteinte |

Profil vide = note inchangée. Ces champs ne partent dans aucun prompt.

Deux points à savoir :

- **aucun écran ne permet encore de les saisir** (§ 9). Au 12/10, aucun profil en prod ne les
  porte, celui du propriétaire compris (`study_level` y est vide) : tant qu'ils ne sont pas
  renseignés, seuls les doublons changent quelque chose ;
- **lieux souhaités** (`locations`) : ils restent lus par le prompt des comptes non propriétaires
  (« lieu hors des lieux souhaités » = 50-79). Le calcul de faisabilité ne les lit pas : la liste
  du propriétaire couvre le monde entier, et une seconde pénalité s'ajouterait à celle de l'IA.

## 3. Ce que l'annonce dit d'elle-même

`scraper/scoring/signals.py` lit chaque annonce une fois, sans le profil, et range le résultat
dans `opportunity.signals` (migration 091) — un fait de l'annonce, valable pour tous les comptes :

- `countries` : pays du poste, lus dans le libellé de lieu (`scoring/geo.py`). Sinon dans un lieu
  nommé en fin de titre, sinon dans la phrase « authorized to work in … » de la description ;
- `lang`, `lang_sure` : langue de l'annonce. Sûre quand l'écriture le montre (coréen, japonais,
  chinois, hébreu, arabe) ou le texte de la description. Pas sûre quand seuls des mots du titre
  la suggèrent (« (m/w/d) », « Stage », « Werkstudent ») : une telle annonce est souvent en
  anglais ;
- `level`, `level_sure`, `level_quote` : niveau minimal demandé (`msc`, `phd`, `bsc_final`).
  « Bachelor's or Master's », « BS/MS » = ouvert, rien n'est retenu. « Student Researcher »,
  « final year », un souhait (« preferred », « or equivalent ») = ambigu. Dans une description,
  seule une phrase qui parle du candidat compte (« currently pursuing… », « Students in
  their… ») : « our lab hosts PhD students » ne demande rien ;
- `sponsor`, `sponsor_quote` : `refused` quand une négation précède le sponsoring dans la même
  proposition (« unable to sponsor », « without sponsorship », « must be authorized to work ») ;
  `offered` quand l'annonce le propose. Ni l'un ni l'autre pour une question du formulaire, un
  « pas pour tous les postes », un « not guaranteed ».

Une clé absente = l'annonce n'en dit rien. Les exigences extraites par l'IA avec citation vérifiée
(`opportunity.requirements`) priment, sauf quand leur propre citation dit le contraire.

Limite à connaître : LinkedIn ne donne aucune description (10 360 offres ouvertes sur 17 307 au
12/10). Pour ces lignes, seuls le titre et le lieu sont lus : le niveau et le sponsoring ne se
voient que s'ils sont dans le titre.

Quand le texte d'une annonce change (titre, description, lieu, exigences), la base remet
`signals` à NULL ; `rerank.py` relit l'annonce à la passe suivante.

## 4. Barème

`scraper/scoring/feasibility.py`. Les pénalités se multiplient ; la note finale est arrondie et ne
tombe jamais à 0 (palier réservé aux offres écartées).

| Règle | Cas | Facteur | Relevé |
|---|---|---:|---|
| Lieu | un des pays de l'annonce est dans `work_countries` | × 1 | |
| | pays dans `visa_countries` | × 0,55 | `geo:visa` |
| | … et l'annonce dit sponsoriser | × 0,85 | `visa:sponsorisé` |
| | … et l'annonce dit ne pas sponsoriser | × 0,2 | `visa:refusé` |
| | autre pays (« hors zone ») | × 0,2 | `geo:hors-zone` |
| | … sponsoring proposé | × 0,55 | `visa:sponsorisé` |
| | … sponsoring refusé | × 0,1 | `visa:refusé` |
| | lieu illisible (« In-Office », « Hybrid ») | × 0,9 | `geo:inconnu` |
| Niveau | demandé un cran au-dessus de celui du compte | × 0,7 | `niveau:trop-haut` |
| | deux crans (master demandé à un bachelor) | × 0,4 | `niveau:trop-haut` |
| | trois crans et plus (doctorat demandé à un bachelor) | × 0,2 | `niveau:trop-haut` |
| | formulation ambiguë | × 0,85 | `niveau:à-vérifier` |
| Langue | annonce dans une langue non déclarée | × 0,3 | `langue:non-parlée` |
| | langue seulement suggérée par le titre | × 0,85 | `langue:à-vérifier` |

Le principe : une pénalité forte demande une preuve lue dans l'annonce ; un indice est signalé et
ne retire presque rien.

Une annonce multi-lieux prend le meilleur de ses pays. Exemples réels : Meta à New York 96 → 53 ;
NVIDIA à Taipei 92 → 18 ; NAVER Cloud à Séoul, en coréen, 92 → 6 ; « stage de fin d'études » à
Paris 88 → 35 pour un bachelor.

La raison nomme les règles avant le texte de l'IA :
`États-Unis : visa à obtenir · intérêt 96 — Stage Software Engineering dans une firme prioritaire…`

Changer un facteur = incrémenter `RANK_VERSION` (toutes les lectures sont recalculées par
`rerank.py`). Changer la lecture d'une annonce = incrémenter `signals.VERSION` (toutes les annonces
sont relues).

## 5. Doublons entre sources

`dedupe_hash` reste la clé d'upsert de l'ingestion : rien n'y change (format, normalisation).
Par-dessus, `scraper/dedupe.py` calcule une clé de rapprochement, `opportunity.cluster_key` :

    société canonique | titre | ville | espace

- **société** : sans accents, sans parenthèse (« (AWS) »), sans suffixe de domaine (« .com »), sans
  forme juridique ni mot générique en fin de nom (Inc, GmbH, Technologies, Group…), puis une liste
  d'alias **explicite** (`_COMPANY_ALIASES` : Amazon Web Services → amazon, NVIDIA AI → nvidia…).
  Jamais de ressemblance approximative, jamais un sigle porté par deux entreprises (« SIG »). Deux
  sources nomment différemment le même employeur → on ajoute une ligne à la liste ;
- **titre** : sans accents, sans mention de genre (H/F, m/w/d). L'année, la saison et l'équipe
  restent : elles distinguent deux annonces ;
- **ville** : premier segment du lieu sous un nom unique (`geo.city_key` : Zürich = Zurich,
  Warszawa = Warsaw, « Paris 1er » = Paris, « 上海市 » = Shanghai) ;
- **espace** : un stage et un poste salarié de même titre restent deux offres.

Par clé, `dedupe.elect` garde une ligne : une ligne ouverte à tous les comptes d'abord (le
drapeau `owner_only` de la base fait foi, pas le nom de la source), puis celle qui a son texte,
puis la plus ancienne. Les autres reçoivent `duplicate_of` = la ligne gardée. Restent deux offres :
deux annonces de la même page carrières (un ATS liste chaque poste une fois), deux lignes dont le
pays diffère. C'est un fait du catalogue, le même pour tous.

Rien n'est supprimé. La ligne cachée garde son URL. Ce que voit chaque compte se décide dans sa
lecture (`rerank.plan_readings`) :

- la copie passe à 0 avec la raison `[doublon] même annonce que « … » (Indeed)` — l'app la range
  sous « Écartées » — et la ligne gardée dit `(aussi sur LinkedIn, Indeed)` ;
- seulement si le compte voit la ligne gardée ;
- jamais une offre qu'il suit à son kanban : sa carte garde sa note ;
- tant que la ligne gardée n'a pas de note, la mieux notée de ses copies reste visible à sa
  place, avec sa propre note. Aucune note n'est recopiée d'une ligne à l'autre.

Une copie n'est plus envoyée à l'IA (`personal.without_copies` : `rescore.py`,
`requirements.py` ; `account_score.py`).

L'ancien nettoyage `dedupe_cleanup.py --apply`, qui supprime, n'est plus utile pour ces cas.

## 6. Qui écrit quoi

- **Notation** (`rescore.py`, `account_score.py`, `ingest.py`) : chaque note d'intérêt part avec sa
  correction (`scoring/ranking.py`, `Ranker.reading`).
- **Scan du jour** (`score.py` puis `ingest.py`) : la mémoire de scoring rend la note d'intérêt.
  Quand le scan rapporte la même note que celle en base, le classement en base reste : il a été
  calculé avec ce que le scan ne sait pas (doublons, exigences lues depuis), et une copie cachée
  doit le rester.
- **`personal.write`** : une note écrite seule, par un script qui ne connaît pas le classement, est
  gardée comme note d'intérêt et la lecture marquée à recalculer (`rank_version` vide).
- **Présélection des comptes non propriétaires** (`scoring/account.py`) : l'IA lit d'abord ce qui
  est faisable pour le compte (sans visa, puis avec visa, puis le reste). Rien n'est exclu : le
  quota du compte borne ce qu'elle lit.
- **`rerank.py`** : rejoue tout, sans IA. Trois passes : faits des annonces à (re)lire, doublons,
  lectures de chaque compte. Chaque passe n'écrit que ce qui diffère : une seconde exécution
  n'écrit rien.

## 7. Exploitation

    cd scraper
    uv run python rerank.py --all --dry-run --report 25   # ce qui changerait, rien d'écrit
    uv run python rerank.py --all                         # tous les comptes
    uv run python rerank.py --user quelquun@exemple.com   # un compte

Le **premier** recalcul se lance à la main : il réécrit toutes les lectures. Les lancements
planifiés (`scrape.yml` après l'ingestion, `nightly_update.sh` en fin de nuit) passent
`--scheduled` : ils ne font rien tant qu'aucune annonce n'a ses faits, c'est-à-dire tant que ce
premier recalcul n'a pas eu lieu. Ensuite ils tournent seuls.

À relancer à la main après : un changement de barème, un profil modifié en base, l'ajout d'un
alias de société.

Ordre de mise en service :

1. appliquer les migrations 090, 091, 092 (Cowork). Elles sont additives : le code en service
   continue de marcher ;
2. fusionner et déployer le code (le scraper lit les nouvelles colonnes de `my_opportunity` : il
   échoue sans la 092). Mettre à jour le checkout du Mac, dont les LaunchAgents tournent sur
   l'ancien code tant qu'il n'est pas tiré ;
3. renseigner le profil des comptes concernés (§ 2) ;
4. `rerank.py --all --dry-run --report 25`, puis sans `--dry-run`.

Premier passage en prod : environ 23 500 annonces à lire (80 Mo de descriptions, quelques minutes)
et autant de lectures à écrire pour le propriétaire. Ensuite, quelques centaines par jour.

Retour arrière : remettre le code d'avant, puis `supabase/rollback/092…`, `091…`, `090…` dans cet
ordre. La 092 rend à `score` la note d'intérêt ; rien n'est perdu.

## 8. Éligibilité fine (`fit_verdict`) : la tête du classement d'abord

Constat : `requirements.py` ne lit que les stages dont l'échéance tombe dans les 60 jours.
Presque aucune offre n'a d'échéance connue : 63 annonces analysées sur 17 307.

Ce qui est livré : `requirements.py --top 50` analyse les 50 offres ouvertes les mieux classées
qui ont leur texte, quelle que soit leur échéance. À chaque passe, seules les offres entrées dans
la tête depuis la dernière coûtent un appel. Les exigences lues (niveau, sponsoring) repartent
dans le classement au `rerank.py` qui suit.

Ce qui attend une décision de Ben : l'enchaîner chaque nuit. C'est gratuit pour le propriétaire
(abonnement), mais c'est son quota : la nuit du Mac ne le fait que si `NIGHTLY_FIT_TOP=50` est
posé dans le LaunchAgent.

Pour les autres comptes, rien n'est ouvert : `requirements` reste réservé au propriétaire
(`llm_worker.OWNER_ONLY_KINDS`) et `fit.py` lit `me.yaml`, fichier local. Proposition :

- même sélection, la tête du classement du compte après les filtres de faisabilité ;
- 50 offres à la première passe, puis les nouvelles entrées (de l'ordre de 5 par jour) ;
- les exigences sont un fait de l'annonce : une annonce déjà lue pour un compte ne coûte rien pour
  le suivant.

Estimation, d'après la grille de `scoring/models.py` (`claude-haiku-5-5`) et les tokens de
`scoring/plans.py` (600 en entrée, 340 en sortie par annonce) : 0,0003 $ par annonce. Sur une
description moyenne de 5 800 caractères l'entrée réelle est plutôt de 1 600 tokens, soit 0,0005 $.
Par compte : 0,015 à 0,025 $ le premier jour, puis 0,0015 à 0,0025 $ par jour, 0,05 à 0,08 $ par
mois. Le plafond mensuel d'un compte gratuit est de 0,50 $. Ce sont des estimations : aucun appel
n'a été fait pour les établir.

Ce qu'il faut avant d'ouvrir : un profil d'éligibilité par compte (aujourd'hui `me.yaml`), un quota
(`deadline_extractions_per_day` existe : 5 en gratuit, 50 en Pro), et la décision en attente sur
les exigences communes à tous les comptes (`docs/TENANCY.md` § 9).

## 9. Ce qui reste ouvert

- **Saisie du profil** : `work_countries`, `visa_countries`, `languages` n'ont pas d'écran. Tant
  qu'un compte ne les a pas, ses règles de lieu et de langue sont éteintes ; la règle du niveau
  joue dès que `study_level` est renseigné (demandé à l'accueil des nouveaux comptes). Un
  changement de profil doit aussi déclencher `rerank.py --user` (aujourd'hui : au scan suivant).
- **Offres sans description** : une annonce LinkedIn « Stage … » ne dit ni son niveau ni sa langue
  de travail. Elle garde sa note d'intérêt.
- **Notes d'intérêt inégales** : deux copies de la même annonce reçoivent de l'IA des notes à dix
  points d'écart, et les notes se tassent sur quelques valeurs (82, 85, 88). Resserrer demanderait
  de refaire les notes avec un barème plus fin.
- **Type corrigé par l'IA** : quelques postes salariés restent classés en stage.
- **Alias de sociétés** : la liste part des doublons observés le 12/10 ; elle s'étend à la main.
