# Classement des offres — intérêt, faisabilité, doublons

État au 13/10/2026 (branches `ranking-1210`, fusionnée, puis `ranking-2`). Mesures et tête du
classement avant / après : `docs/ranking-1210.md` (12/10) et § 10 (13/10). Ce document décrit le
calcul ; il remplace ce que disaient les notes d'avant sur « le score ».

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
`inbox_view`), les alertes partent sur `score` — la note corrigée, jamais une note brute
(`docs/EMAIL.md`, « Alertes d'offres »).

L'IA note l'intérêt, et seulement l'intérêt. Son prompt dit toujours « n'abaisse jamais une offre à
cause de son pays » : c'est voulu, la faisabilité est calculée à part, de façon déterministe.

Pour lire « la note d'une offre » dans le code (mémoire de scoring, recalcul, compte-rendu) :
`ranking.interest(lecture)`, jamais `score`.

## 2. Ce que le compte déclare

Colonnes de `profile` lues par le calcul (migration 090, plus `study_level` de la 030) :

| Colonne | Contenu | Vide = |
|---|---|---|
| `work_countries` | pays où le compte travaille sans visa : codes ISO-2, ou le groupe `EU` (UE + EEE) | la règle du lieu est éteinte |
| `visa_countries` | pays où il partirait avec un visa sponsorisé ; sert au badge, pas à baisser la note | les autres pays restent signalés « hors zone », sans pénalité |
| `languages` | langues parlées, codes ISO 639-1 | la règle de la langue est éteinte |
| `study_level` | `highschool`, `bsc`, `bsc_final`, `msc`, `phd` | la règle du niveau est éteinte |

Un champ vide éteint sa règle. Ces champs ne partent dans aucun prompt.

Trois points à savoir :

- **saisie** (13/10) : Réglages → « Faisabilité », pour tous les comptes, propriétaire compris,
  et l'accueil d'un nouveau compte (facultatif, vide par défaut). Les listes sont fermées : le
  groupe « Union européenne et EEE », 250 pays, 41 langues (`app/src/lib/feasibility.ts`,
  libellés générés par `app/scripts/gen-places.mjs`). L'app n'écrit que des codes du barème,
  et jamais le même pays dans les deux listes. Le vocabulaire de `study_level` écrit par l'app
  est mot pour mot celui de `feasibility.LEVELS` (un test de l'app lit le fichier Python) ;
- **un changement de profil recalcule le classement du compte** sans attendre le scan : l'app
  enfile un job `rerank` (§ 7). Un profil modifié en base sans passer par l'app est rattrapé
  par le recalcul planifié du lendemain ;
- **lieux souhaités** (`locations`) : ils restent lus par le prompt des comptes non propriétaires
  (« lieu hors des lieux souhaités » = 50-79). Le calcul de faisabilité ne les lit pas : la liste
  du propriétaire couvre le monde entier, et une seconde pénalité s'ajouterait à celle de l'IA.

## 3. Ce que l'annonce dit d'elle-même

`scraper/scoring/signals.py` lit chaque annonce une fois, sans le profil, et range le résultat
dans `opportunity.signals` (migration 091) — un fait de l'annonce, valable pour tous les comptes :

- `countries` : pays du poste, lus dans le libellé de lieu (`scoring/geo.py`). Sinon dans un lieu
  nommé en fin de titre, sinon dans la phrase « authorized to work in … » de la description.
  Une annonce à plusieurs lieux les donne tous : « London, Paris, Hong Kong, Tokyo » est une
  liste de villes, pas « ville, région, pays ». Une liste, c'est au moins deux villes connues
  de pays **différents** (Hong Kong, Singapour, Luxembourg et Monaco comptent comme des
  villes). Deux villes d'un même pays ressemblent trop à « ville, région » pour trancher :
  « Seattle, Washington, United States », « Winterthur, Zurich, Switzerland » et « Berlin,
  Munich, Germany » restent un seul lieu. Après une première ville, le nom d'un État
  américain est l'État (« Vancouver, Washington ») ;
- `no_text` : l'annonce d'un stage ou d'un emploi n'a pas de texte (reprise d'un agrégateur).
  Rien n'a pu être lu au-delà du titre. Jamais posé pour un programme, un événement ou une
  offre ajoutée à la main ;
- `level_open` : le titre dit que le bachelor suffit (« Bachelor Thesis », « Bac+3 »,
  « Bachelor/Master »). Aucune exigence à retenir, mais le niveau n'est pas inconnu ;
- `lang`, `lang_sure` : langue de l'annonce. Sûre quand l'écriture le montre (coréen, japonais,
  chinois, hébreu, arabe) ou le texte de la description. Pas sûre quand seuls des mots du titre
  la suggèrent (« (m/w/d) », « Stage », « Werkstudent ») : une telle annonce est souvent en
  anglais ;
- `level`, `level_sure`, `level_quote` : niveau minimal demandé (`msc`, `phd`, `bsc_final`).
  « Bachelor's or Master's », « BS/MS » = ouvert, rien n'est retenu. « Student Researcher »,
  « final year », un souhait (« preferred », « or equivalent experience ») = ambigu. Un diplôme
  équivalent (« Bac+5 ou équivalent ») reste le même niveau. Dans une description,
  seule une phrase qui parle du candidat compte (« currently pursuing… », « Students in
  their… », « Actuellement en Bac+5 », « Vous êtes étudiant·e… », « Vous suivez un cursus de
  niveau… », « Profil : M1 ou M2 ») : « our lab hosts PhD students » ne demande rien. Les puces
  et la mise en valeur du Markdown des agrégateurs sont défaites avant lecture ;
- **stage de six mois en France** (13/10) : sans autre indice, c'est le plus souvent le stage de
  fin d'études. `level` = `msc`, `level_sure` = faux, la citation est la durée lue (« 6 mois »).
  Jamais pour une fourchette (« 4 à 6 mois »), jamais hors de France (ailleurs, six mois est un
  placement de licence), jamais quand l'annonce dit son niveau ;
- `role` (13/10) : une annonce **rangée en stage** en est-elle un ? Le rangement vient de la
  recherche qui l'a trouvée (« internship » sur LinkedIn ou Indeed rend aussi des postes
  salariés), pas de l'annonce. `unmarked` : ni le titre ni le texte ne parlent de stage, de
  stagiaire, d'étudiant, d'alternance, de thèse… dans les langues du catalogue ; `senior` : le
  titre nomme un poste confirmé (Senior, Staff, Lead, Head of…), sauf si le texte dit que le
  poste est un stage, ou si le mot désigne quelqu'un d'autre (« Assistant to the Head of… »).
  Absent : rien à signaler, ou autre espace. Jamais pour une offre ajoutée à la main : c'est le
  compte qui l'a rangée, pas une recherche ;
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
| | pays dans `visa_countries` | × 1 | `geo:visa` |
| | … et l'annonce dit sponsoriser | × 1 | `visa:sponsorisé` |
| | … et l'annonce dit ne pas sponsoriser | × 0,2 | `visa:refusé` |
| | autre pays (« hors zone ») | × 1 | `geo:hors-zone` |
| | … sponsoring proposé | × 1 | `visa:sponsorisé` |
| | … sponsoring refusé | × 0,2 | `visa:refusé` |
| | lieu illisible (« In-Office », « Hybrid ») | × 0,9 | `geo:inconnu` |
| Niveau | demandé un cran au-dessus de celui du compte | × 0,7 | `niveau:trop-haut` |
| | deux crans (master demandé à un bachelor) | × 0,4 | `niveau:trop-haut` |
| | trois crans et plus (doctorat demandé à un bachelor) | × 0,2 | `niveau:trop-haut` |
| | formulation ambiguë | × 0,85 | `niveau:à-vérifier` |
| | annonce sans texte, aucun niveau lu dans le titre (`no_text`) | × 0,90 | `niveau:à-vérifier` |
| Langue | annonce dans une langue non déclarée | × 0,3 | `langue:non-parlée` |
| | langue seulement suggérée par le titre | × 0,85 | `langue:à-vérifier` |
| Contrat | annonce rangée en stage, sans mention de stage (`role` = `unmarked`) | × 0,5 | `type:à-vérifier` |
| | … dont le titre nomme un poste confirmé (`senior`) | × 0,3 | `type:poste-confirmé` |
| Entreprise cible (rank-v5, § 14 ; rank-v4 du § 13 remplacé) | stage ou programme d'une entreprise de la liste du compte, intérêt ≥ 70, rien ne ferme | rêve : écart à 100 réduit de 40 % ; cible : de 20 % | `entreprise:rêve`, `entreprise:cible` |
| | … pays « visa », l'annonce n'en dit rien (ou dit sponsoriser) | rêve : × 1 ; cible : × 0,75 — au lieu de 0,55 (0,85) | `geo:visa` |
| | … annonce sans texte | × 0,95 au lieu de 0,90 | `niveau:à-vérifier` |

Le principe : une pénalité forte demande une preuve lue dans l'annonce ; un indice est signalé et
ne retire presque rien.

La règle du contrat est la seule qui ne lit pas le profil : c'est l'annonce qui est mal rangée,
pour tous les comptes. La moitié, c'est sous le plafond des postes salariés du barème de l'IA
(`scoring/llm.JOB_CEILING`, 49) même pour la meilleure note. Elle ne joue que dans l'espace des
stages : un compte qui cherche un emploi garde ses notes dans l'espace des postes. Au 13/10,
3 750 lignes sans mention de stage viennent de LinkedIn et d'Indeed, 16 des pages carrières.

**Annonce sans texte** (décision de Ben du 13/10). Elle garde la note d'intérêt que l'IA a
donnée sur le titre seul, sans que ni le niveau ni le reste aient pu être vérifiés : elle
passe derrière les annonces lues, sans jamais être écartée. Raison affichée : « annonce sans
texte : niveau non vérifié ». La règle ne joue que pour un compte qui a déclaré son niveau
(champ vide = règle éteinte) et se tait dès que le titre dit un niveau : s'il en demande un
plus haut, c'est la règle du niveau qui juge, seule ; s'il dit que le bachelor suffit
(`level_open`), rien n'est retiré. Ce qu'une annonce sans texte n'a pas permis de lire ne se
paie qu'une fois : quand la langue n'est devinée que sur le titre (`langue:à-vérifier`), les
deux relevés s'affichent mais un seul facteur s'applique, le plus sévère des deux (× 0,85) :
la règle de la langue ne s'en trouve jamais adoucie.

La présélection des offres que l'IA lit sous quota (`scoring/account.py`) trie sur ce même
facteur : à note égale, une annonce sans texte passe après celles qui en ont un.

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
- **ville** : la ville du premier lieu sous un nom unique (`geo.city_key` : Zürich = Zurich,
  Warszawa = Warsaw, « Paris 1er » = Paris, « 上海市 » = Shanghai ; « Switzerland, Zurich », le
  pays d'abord comme l'écrit Workday, donne Zurich) ;
- **espace** : un stage et un poste salarié de même titre restent deux offres — sauf une copie
  d'agrégateur et la page carrière (20/10, plus bas).

Par clé, `dedupe.elect` garde une ligne : une ligne ouverte à tous les comptes d'abord (le
drapeau `owner_only` de la base fait foi, pas le nom de la source), puis celle qui a son texte,
puis la plus ancienne. Les autres reçoivent `duplicate_of` = la ligne gardée. Restent deux offres :
deux annonces de la même page carrières (un ATS liste chaque poste une fois), deux lignes dont le
pays diffère. C'est un fait du catalogue, le même pour tous.

**Annonce à plusieurs lieux** (13/10). Une page carrière écrit sur UNE ligne une annonce
ouverte dans plusieurs villes (« London, Paris, Hong Kong, Tokyo ») ; un agrégateur en fait une
ligne par ville, sans texte. `dedupe.gather` regroupe les lignes qui partagent la clé d'une
des villes de l'annonce (`dedupe.cluster_keys` : la clé enregistrée reste celle de la première
ville, rien ne change en base). Dans un tel groupe, `elect` garde l'annonce à plusieurs
lieux, et une ligne ne passe derrière elle que si elle en nomme **tous** les lieux, ville et
pays (« Cambridge, MA » n'est pas le Cambridge d'une liste anglaise). Jamais une ligne
ouverte à tous derrière une annonce réservée au propriétaire, ni une autre annonce de la
même page carrières. Tout le reste s'élit comme avant, clé par clé : sans page carrière deux
villes restent deux offres, et une ville que la liste ne nomme pas reste visible.

**Copie rangée dans un autre espace** (20/10). La recherche « internship » de LinkedIn rend aussi
des postes salariés : une copie peut être rangée « stage » quand la page carrière de la même
annonce (même société, titre, ville) dit « emploi ». Au 20/10, 48 copies (dont 35 sans texte)
restaient ainsi visibles à côté de leur annonce officielle (DRW « Quantitative Researcher
Equities » à Londres, IMC « Machine Learning Engineer »…). Une copie d'agrégateur rejoint
désormais la page carrière d'un autre espace (`dedupe.gather`, puis `elect`) : c'est la page
carrière qui dit ce qu'est l'annonce. Deux pages carrières ne se rejoignent jamais d'un espace à
l'autre (une copie qui les relie ne fait pas passer l'une derrière l'autre), ni deux copies sans
page carrière (`tests/test_duplicates.py`, `OtherSpaceTests`).

Rien n'est supprimé. La ligne cachée garde son URL. Ce que voit chaque compte se décide dans sa
lecture (`rerank.plan_readings`) :

- la copie passe à 0 avec la raison `[doublon] même annonce que « … » (Indeed)` — l'app la range
  sous « Écartées » — et la ligne gardée dit `(aussi sur LinkedIn, Indeed)` ;
- seulement si le compte voit la ligne gardée ;
- jamais une offre qu'il suit à son kanban : sa carte garde sa note ;
- tant que la ligne gardée n'a pas de note, la mieux notée de ses copies reste visible à sa
  place ;
- **une note par annonce** (13/10) : la même annonce lue sur deux sources reçoit de l'IA des
  notes à dix points d'écart (444 annonces, 7 points en moyenne, 124 à dix points ou plus). La
  ligne visible porte la **médiane** des vraies lectures de l'annonce pour ce compte (la sienne
  et celles des copies cachées derrière elle) ; sa raison le dit : `(aussi sur LinkedIn ; note
  médiane de 2 lectures)`. Une note de repli (`[heuristique]`) ou une offre écartée par les
  règles n'entre jamais dans la médiane. Aucune note d'intérêt n'est recopiée d'une ligne à
  l'autre : `base_score` reste celle de chaque ligne.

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
  n'écrit rien. Si le profil d'un compte change pendant que sa passe écrit, elle est rejouée.
- **Le job `rerank`** (migration 100) : un changement de profil dans l'app, ou la fin de
  l'accueil, enfile ce job (`llm_job`, backend `none` : aucune IA). Le worker toujours allumé
  (Railway) le prend pour tous les comptes, propriétaire compris, avant les jobs d'IA, et lance
  `rerank.py --user-id <compte> --stale-facts`. Ni routage, ni quota, ni plafond : rien n'est
  payé. Un seul job ouvert par compte ; au plus 20 par heure et par compte, borné en base
  (`rate_limit_rule`, action `rerank`) ; ce que le compte écrit dans le payload est jeté. Si le
  profil change encore pendant que le job tourne, la RPC le marque « à refaire » : le worker ne
  le dit terminé que si ce drapeau est absent, sinon il le relance aussitôt. Une relance compte
  dans la même cadence qu'un job neuf.

## 7. Exploitation

    cd scraper
    uv run python rerank.py --all --dry-run --report 25   # ce qui changerait, rien d'écrit
    uv run python rerank.py --all                         # tous les comptes
    uv run python rerank.py --user quelquun@exemple.com   # un compte
    uv run python rerank.py --user-id <uuid> --stale-facts   # ce que lance le job `rerank`

Le **premier** recalcul se lance à la main : il réécrit toutes les lectures (fait en prod le
12/10). Les lancements planifiés (scan quotidien `cron.py daily` après l'ingestion, `nightly_update.sh` en fin de
nuit) passent `--scheduled` : ils ne font rien tant qu'aucune annonce n'a ses faits.

Qui recalcule quoi, et quand :

| Déclencheur | Où | Portée |
|---|---|---|
| changement de profil dans l'app, fin de l'accueil | job `rerank`, worker Railway (en quelques secondes) | le compte |
| exigences lues pour un compte public (§ 8) | job `rerank` enfilé par le worker | le compte |
| scan quotidien, 06:00 UTC | `cron.py daily` (service cron Railway `kairo-scan`), `rerank.py --all --scheduled`, même si une étape d'avant a échoué | tous les comptes qui ont un profil |
| nuit du Mac | `nightly_update.sh` | tous les comptes (redondant, sans effet si tout est à jour) |

`--stale-facts` (le job d'un compte) : les annonces que la base marque à relire le sont d'abord,
les doublons ne sont réélus que si l'une d'elles l'a été. Une base à jour coûte une requête.

À relancer à la main (`rerank.py --all`) après : un changement de barème ou de lecture des
annonces (les lancements planifiés le font aussi, au scan suivant), l'ajout d'un alias de société.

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

L'enchaîner chaque nuit est une décision, parce que c'est le quota d'abonnement du
propriétaire : la nuit du Mac ne le fait que si `NIGHTLY_FIT_TOP` est posé dans le LaunchAgent.
Décision de Ben du 12/10 : oui, `NIGHTLY_FIT_TOP=50`.

### Les autres comptes (13/10)

Le worker Railway (`sdk`, Haiku) lit les exigences de la tête du classement de chaque compte
public. Le compte ne peut pas le demander lui-même (la RPC `llm_job_enqueue` le refuse
toujours) : c'est le worker qui crée le job, et qui en décide le budget.

    notation du compte (job `rescore`, chaque jour pour un compte actif, et à l'accueil)
      → job `requirements` : `requirements.py --top 50 --limit <reste du quota du jour> --kind all`
      → job `rerank` : les exigences lues (niveau, sponsoring) repartent dans son classement

- **quota vérifié avant l'appel** (`routing.extraction_budget`) : le reste du quota du jour
  `deadline_extractions_per_day` du plan (5 en gratuit, 50 en Pro), au plus les 50 premières
  offres. Quota épuisé : le job attend le lendemain, aucun appel ;
- **plafonds de dépense vérifiés avant l'appel** (`routing.check_quota`) : `KAIRO_SPEND_CAP_USD`
  pour tous les comptes ensemble, puis le plafond du mois du compte (0,50 $ en gratuit, 4 $ en
  Pro), sur le coût estimé de ces lectures. Atteint : le job attend, aucun appel ;
- **profil du compte, jamais celui du propriétaire** : `requirements.profile_for` rend `me.yaml`
  au propriétaire et, à tout autre compte, ce qu'il a déclaré dans l'app (`fit.me_from_profile` :
  niveau, début au plus tôt, durée maximale, pays sans visa, langues). Ce qu'il n'a pas déclaré
  est inconnu, jamais supposé : pas de niveau « bachelor » par défaut, pas de durée maximale de
  six mois, pas de compétences « manquantes » pour quelqu'un dont on ne sait rien, et ni
  l'inscription à l'université ni le temps partiel — que l'app ne demande pas — ne sont jugés ;
- **jamais une offre qu'il a ajoutée à la main** : son texte ne part ni vers le modèle ni dans
  le journal du worker (`docs/TENANCY.md` § 9) ;
- **une annonce déjà lue ne coûte rien au compte suivant** : les exigences sont un fait du
  catalogue ; son verdict est calculé sans appel, avec son profil (`requirements.judge_head`), et
  refait à la passe suivante quand son profil a changé ;
- appels directs (pas de lot) : la passe finit dans la minute et n'a rien à reprendre ;
- **un interrupteur** : `KAIRO_ELIGIBILITY_TOP` sur le service Railway règle la taille de la tête
  (défaut 50) ; à 0, la chaîne est coupée — la notation n'enfile plus rien, un job resté en file
  attend, aucun appel de ce type ne part. Sans lui, fusionner suffit à la mettre en route : les
  services Railway suivent main. Décision de Ben (13/10) : la chaîne part à la fusion,
  l'interrupteur reste à son défaut.

Deux écarts avec la proposition du 12/10, à savoir : un compte gratuit lit 5 annonces par jour
(son quota), pas 50 à la première passe ; et les exigences lues pour un compte public vont au
catalogue commun, alors que la décision sur ce point reste ouverte (`docs/TENANCY.md` § 9).

Coût, d'après la grille de `scoring/models.py` (`claude-haiku-5-5`) et les tokens de
`scoring/plans.py` (600 en entrée, 340 en sortie par annonce) : 0,0003 $ par annonce, plutôt
0,0005 $ sur une description moyenne de 5 800 caractères. Compte gratuit : au plus 5 annonces par
jour, soit 0,0025 $ par jour et 0,08 $ par mois s'il épuise son quota chaque jour. Compte Pro :
au plus 0,025 $ le premier jour (50 annonces), puis les seules nouvelles entrées de sa tête de
classement. Ce sont des estimations : aucun appel n'a été fait pour les établir.

Le verdict (`fit_verdict`) est écrit dans la lecture du compte, et la fiche de l'offre
l'affiche (bloc « Éligibilité » : le verdict, ce qui se discute avec la phrase de l'annonce,
puis les points sans difficulté, repliés ; lecture `app/src/lib/eligibility.ts`, chargée à
l'ouverture de la fiche). Purement indicatif : rien n'est écarté. Une annonce jamais lue n'a
pas de bloc — pas de verdict inventé.

Reste ouvert : la décision sur les exigences communes à tous les comptes (`docs/TENANCY.md` § 9).

## 9. Ce qui reste ouvert

- **Offres sans description** : le défaut qui pèse le plus. Une annonce LinkedIn « Stage … » ne
  dit ni son niveau ni sa langue de travail, et `requirements.py --top` ne peut pas la lire. Au
  13/10, 31 des 50 premiers stages du compte de test propriétaire n'ont pas de texte (Stellantis,
  MBDA, Airbus, CEA, EDF…) : ils gardent leur note d'intérêt, alors que les annonces des mêmes
  employeurs qui ont leur texte demandent presque toutes un Bac+5. Ce texte n'est pas à portée
  d'une collecte : voir § 11 (mesure, et ce qui le débloque).
- **Notes tassées** : les notes de l'IA se regroupent sur quelques valeurs (82, 85, 88). La
  médiane entre copies (§ 5) stabilise une annonce lue plusieurs fois ; resserrer l'échelle
  demanderait de refaire les notes avec un barème plus fin, donc de renoter.
- **Type de contrat à la source** : la règle du contrat (§ 4) fait descendre une annonce mal
  rangée, elle ne la range pas dans l'espace des postes. Corriger l'espace au catalogue est une
  autre décision (le scan du lendemain la rangerait de nouveau en stage).
- **Alias de sociétés** : la liste part des doublons observés le 12/10 ; elle s'étend à la main.

## 10. Mesure du 13/10 (étape B)

Hors ligne, par le vrai code du job, sur un export en lecture seule (23 897 offres ouvertes non
cachées, lectures du compte de test propriétaire, même profil simulé que `docs/ranking-1210.md`).
« Avant » = ce qui est en prod après le recalcul du 12/10.

| | Avant | Après |
|---|---:|---:|
| 90 et plus | 22 | 15 |
| 80 et plus | 473 | 330 |
| 70 et plus | 1 382 | 815 |
| `type:à-vérifier` (poste salarié probable) | 0 | 2 720 |
| `type:poste-confirmé` | 0 | 6 |
| `niveau:trop-haut` | 645 | 701 |
| `niveau:à-vérifier` | 56 | 155 |

Ce qui arrive aux 470 stages à 80 et plus : 309 ne bougent pas, 108 étaient des postes salariés
(« Research Engineer » chez Anthropic à Zurich 92 → 46, « Data Scientist » chez CFM 90 → 45),
32 demandent un niveau au-dessus (Natixis « Stage - 6 mois » 90 → 77, Doctolib « final year of a
degree » 90 → 77), 20 prennent la médiane de leurs copies, 1 est un poste confirmé. 330 annonces
portent une médiane ; 3 passent au-dessus de 80, 9 en dessous. Une seconde passe n'écrit rien.

## 11. Le texte des offres de tête (mesure du 13/10)

Lecture seule de la prod, compte de test propriétaire. La question : peut-on aller chercher le
texte des offres de tête sur des sources publiques, robots.txt respecté, sans jamais lire
LinkedIn ?

| | |
|---|---:|
| Reprises LinkedIn visibles sans texte, dans tout le catalogue | 12 582 |
| … dont notées 70 et plus | 644 |
| … dont la même annonce existe ailleurs au catalogue avec son texte | 8 |
| Offres sans texte parmi les 100 premiers stages | 58 |
| … toutes des reprises LinkedIn | 58 |
| … chez un employeur qui a déjà une source directe | 10 |

Une offre sans texte est une reprise LinkedIn : la liste que rend LinkedIn ne porte pas le
texte, et le lire demande d'ouvrir la page de chaque annonce (`linkedin_fetch_description`,
laissé éteint ; consigne du 13/10 : jamais LinkedIn). Hors LinkedIn, ce texte n'existe
que sur la page carrière de l'employeur. Or 48 des 58 offres viennent d'employeurs dont Kairo
ne lit aucune page carrière (MBDA, Dassault Systèmes, CEA, Airbus, Stellantis, EDF, Sopra
Steria, Framatome…), et pour les dix autres l'annonce n'est pas sur la page de l'employeur, ou
y figure sous un autre lieu : une annonce à plusieurs lieux (« London, Paris, Zurich ») est
une seule ligne côté employeur et une ligne par ville côté LinkedIn.

**Conséquence : aucune collecte n'a été écrite** — elle n'aurait rien eu à lire. À la place :

- `scraper/head_text.py` (lecture seule) dit, pour la tête d'un compte, chez quels employeurs
  le texte manque et s'ils ont une source directe : c'est la liste des pages carrières à
  ajouter au registre, la plus utile d'abord (`docs/SOURCES.md` : une source n'entre qu'après
  lecture de ses conditions d'utilisation et décision) ;
- la fiche montre l'éligibilité quand l'annonce a pu être lue (§ 8), et rien quand elle ne l'a
  pas été : une offre sans texte n'a pas de verdict.

Ce qui débloque le reste, par ordre d'effet :

1. les pages carrières de la vingtaine d'employeurs qui tiennent la tête : confié à la
   session sources (décision de Ben du 13/10) ;
2. **fait le 13/10** — la règle du barème « annonce sans texte, niveau non vérifié » (§ 4) :
   les annonces lues passent devant celles qui ne le sont pas ;
3. **fait le 13/10** — les annonces à plusieurs lieux dans l'élection des doublons (§ 5), et
   leur lecture : une telle annonce était lue comme un seul pays, parfois le mauvais (§ 3).

## 12. Mesure du 13/10 (lecture v3, barème rank-v3)

Hors ligne, par le vrai code du job, sur un export en lecture seule (25 267 annonces, lectures
du compte de test propriétaire, même profil simulé qu'au § 10). Avant = ce qui est en prod
(lecture v2, rank-v2). Une seconde passe n'écrit rien.

| Espace Stages | Avant | Après |
|---|---:|---:|
| 90 et plus | 19 | 12 |
| 80 et plus | 340 | 106 |
| 70 et plus | 820 | 550 |
| Offres sans texte parmi les 25 premières | 8 | 0 |
| … parmi les 50 premières | 27 | 2 |
| … parmi les 100 premières | 58 | 8 |
| `niveau:à-vérifier` (toutes offres) | 159 | 11 175 |

- **Annonce sans texte** : 12 719 offres de stage ou d'emploi n'ont pas de texte. Les
  premières d'hier descendent derrière les annonces lues (Stellantis 95 → 86, MBDA 92 → 83,
  Airbus 91 → 82) et gardent leur palier, avec leur raison. Les 25 premières sont toutes des
  annonces lues ; il reste 2 sans-texte parmi les 50 premières.
- **Annonces à plusieurs lieux** : 573 au catalogue, dont 561 viennent de pages carrières.
  106 lignes par ville passent derrière l'annonce de la page carrière ; aucune ligne cachée
  ne redevient visible. 32 annonces remontent parce que leurs pays sont enfin lus : « Intern
  Quant Researcher » chez Squarepoint (« London, Paris, New York… ») était lue hors zone et
  notée 18 ; elle est à 88.

Le facteur de la règle « sans texte » se règle en une constante (`_NO_TEXT_FACTOR`). Sur le
même export, pour les stages :

| Facteur | 80 et plus | 70 et plus | Sans texte dans les 50 / 100 premières |
|---|---:|---:|---|
| aucun (aujourd'hui) | 340 | 820 | 27 / 58 |
| × 0,95 | 210 | 696 | 6 / 35 |
| **× 0,90 (retenu)** | 106 | 550 | 2 / 8 |
| × 0,85 | 98 | 406 | 1 / 3 |

Décision de Ben du 13/10 : 0,90. Presque la même tête qu'à 0,85, en retirant deux fois moins
d'offres du palier 70.

## 13. Firmes de tête (rank-v4, 20/10)

> Remplacé le 21/10 par le § 14 : les firmes d'un compte sont désormais SA liste (migration
> 175), jamais posée d'office ; la règle ci-dessous est celle du niveau 1 « rêve ».

Demande de Ben (20/10, via Cowork) : une offre éligible chez une firme de ce rang — Citadel,
Jane Street, Optiver… — doit sortir en tête, même reprise d'un agrégateur sans texte. Constat
du jour : la copie LinkedIn « Quantitative Research Analyst – Intern (US) » de Citadel
Securities avait 92 d'intérêt et tombait à 46 (visa américain × 0,55, sans texte × 0,90).

**Qui est une firme de tête.** `scraper/top_firms.yaml` : 42 firmes en cinq catégories
(trading quantitatif, fonds, grandes entreprises tech, laboratoires d'IA, banques), chacune avec
les noms EXACTS sous lesquels le catalogue l'écrit (comparés sans casse ni ponctuation, jamais
par ressemblance : « Apple Bank » n'est pas Apple, « MAN SE » n'est pas Man Group). Pour un
compte (`scoring/top_firms.for_account`) : sa liste (`priority_companies`, aujourd'hui celle du
propriétaire dans `profile.yaml`) plus les firmes du catalogue des catégories qu'elle touche ;
sans liste, tout le catalogue. Ben nomme Jane Street, Citadel, Google, OpenAI… : trading,
fonds, tech et IA entrent ; les banques non. Le catalogue et la liste entrent dans la version
du classement : changer l'un rejoue `rerank.py`, sans IA.

**La règle.** Seulement pour un STAGE (espace `internship`), une note d'intérêt d'au moins 70
(l'IA voit le rôle dans les domaines du compte), et aucune règle qui ferme : niveau trop haut,
poste salarié ou confirmé (`type:*`), langue non parlée, visa refusé, pays hors de portée.
Alors : la pénalité d'un pays « visa » dont l'annonce ne dit rien devient 0,90 (un refus écrit
reste un refus), celle d'une annonce sans texte 0,95, et la note se rapproche de 100 :
`100 − (100 − note corrigée) × 0,6`. La raison commence par « firme de tête (Citadel
Securities) » ; le visa et le texte manquant restent dits.

**Cas réels** (`tests/test_top_firm_ranking.py`, compte UE + Suisse, visa US / Canada / R.-U.,
bachelor) :

| Offre | Avant | Après |
|---|---:|---:|
| Citadel Securities, Quantitative Trading – Intern (Europe), Amsterdam / Londres / Paris, texte lu | 92 | 95 |
| Citadel Securities, Software Engineer – Intern (Europe), Londres, texte lu | 51 | 90 |
| Citadel Securities, Quantitative Research Analyst – Intern (US), copie LinkedIn sans texte | 46 | 87 |
| Citadel, Quantitative Researcher – PhD Intern (Europe) | 9 | 9 |
| un poste confirmé, un métier hors sujet (intérêt < 70), un autre employeur | — | inchangés |

**Mesure** (compte du propriétaire, 20/10, simulation SQL en lecture seule sur ses lectures en
prod, espace Stages) : 392 stages éligibles. Un multiplicateur × 1,10 a d'abord été essayé :
dix offres à 100 (plus d'ordre entre elles) et 116 à 90+. Retenu, l'écart réduit :

| Variante | 90 et plus | 95 et plus | à 100 | Firmes de tête dans les 50 premières | dont visa |
|---|---:|---:|---:|---:|---:|
| avant (rank-v3) | 14 | 0 | 0 | 38 | 0 |
| × 1,10, visa 0,90 | 116 | — | 10 | 50 | 7 |
| **écart × 0,6, visa 0,90 (retenu)** | 83 | 10 | 0 | 50 | 7 |
| écart × 0,6, visa 0,85 | 51 | 10 | 0 | 49 | 0 |

Avec 0,85, « Software Engineer – Intern (Europe) » (Londres) finit à 87, sous la tête que le
brief demande : 0,90 est retenu, à confirmer par Ben. Les sept stages « visa » des 50 premiers
sont chez Jane Street (New York, Londres), HRT (Londres), IMC (New York), Meta (New York),
Cloudflare (Austin).

À confirmer par Ben : 0,90 pour le visa, le seuil d'intérêt 70, l'écart × 0,6, et les banques
hors de ses firmes de tête (sa liste n'en nomme aucune).

### Rank-v5 (21/10) : décisions de Ben

- **Visa non dit sans effet chez une firme de tête** (× 1 au lieu de 0,90 ; depuis le § 14 : au
  niveau « rêve »). Un refus écrit
  (`visa:refusé`) ferme toujours. Citadel Securities « Software Engineer – Intern (Europe) »
  (Londres) 90 → 95, comme le stage QT Europe ; la copie LinkedIn « QR Analyst – Intern (US) »
  sans texte 87 → 92.
- **Banques** dans les firmes de tête du propriétaire : clé `top_firms` de `scraper/profile.yaml`
  (remplacée le jour même par la liste du compte, § 14 : clé retirée, Ben coche ses banques
  dans Réglages › Entreprises cibles)
  — Goldman Sachs, JPMorgan, Morgan Stanley, Jefferies ; la catégorie banque entrait en entier.
  Pas dans `priority_companies` : cette liste entre dans la version des notes de l'IA
  (`scoring/version.py`), l'éditer aurait périmé les ≈ 27 000 notes de Ben et relancé leur
  notation complète ; `top_firms` n'est lue que par le classement.
- **Une région à la place d'un lieu** (`signals` v4, fait `region`) : le sitemap de Citadel ne
  donne que « Europe », « Asia », « United States ». « Europe » (UE / EEE, Royaume-Uni, Suisse)
  se juge par les pays qu'elle couvre, sans jamais en nommer un : toute dans les pays sans visa du
  compte = rien ; aucun de ses pays à portée = hors zone (« Asie » pour Ben : × 0,2) ; mixte
  (sans visa ou avec visa selon le bureau) = « bureau non précisé », × 0,9 — sans effet pour
  une firme de tête, où le visa ne pèse plus. Avant : « Europe » valait « lieu non précisé »
  (× 0,9) et passait derrière « United States », gratuit pour une firme de tête depuis rank-v5.
  Stages Europe de Citadel dans le Pipeline de Ben : 76-88 → 80-93.

## 14. Entreprises cibles (rank-v5, 21/10)

Brief de Ben (21/10, via Cowork) : « Goldman Sachs etc., c'est mes meilleurs : il faut que ça,
et tous les trucs similaires, soit tout en haut. » Constat : une offre Goldman Sachs Paris notée
84 avait été présumée retirée (reprise Indeed de 63 jours, `docs/offers-health/RAPPORT.md`), les
offres de Goldman Sachs Londres tombaient de 91 à 50 (visa) et aucune banque n'était « firme de
tête » pour Ben : rank-v4 (§ 13) déduisait ses firmes de sa liste `profile.yaml`, qui n'en nomme
aucune, et posait tout le catalogue d'office aux autres comptes.

**La liste du compte** (migration 175, `company_target`). Chaque compte dit lui-même les
entreprises qu'il vise, en deux niveaux — 1 « rêve », 2 « cible » — dans son ordre (Réglages ›
Entreprises cibles, et à l'accueil). Kairo propose les familles du catalogue
(`scraper/top_firms.yaml`, copié pour l'app dans `app/src/lib/fixtures/top-firms.json`, tenu par
le témoin `tests/test_top_firms.py`) : banques d'investissement, trading quantitatif, fonds, big
tech, laboratoires d'IA. **Rien n'est posé d'office** : liste vide = aucune prime, pour Ben
comme pour les autres. Une entreprise se reconnaît par ses noms exacts — celui que la personne a
écrit, ceux que le catalogue écrit pour la même firme (« JPMorgan » couvre « JPMorganChase »),
les alias de son organisation dans le Réseau — jamais par ressemblance. Le catalogue garde ses
autres rôles (noms exacts, garde-fou de couverture du propriétaire, § 13).

**La règle** (`scoring/feasibility.py`). Celle du § 13 (avec ses décisions du 21/10 : visa non
dit sans effet au niveau « rêve », régions jugées par leurs pays), par niveau, pour toute offre (le barème
de l'IA plafonne un poste salarié à 49 : le seuil d'intérêt de 70 ne laisse passer qu'un stage,
un programme, ou un vrai stage rangé en poste) et aucune règle qui ferme (niveau trop haut, non
vérifiable ou ambigu au-dessus du sien — « Student Researcher » —, `type:*`, langue non parlée,
visa refusé, hors zone) :

| Niveau | Visa non dit | Sans texte | Écart à 100 qui reste | Exemple : 83 → |
|---|---:|---:|---:|---:|
| 1, rêve | 1 | 0,95 | × 0,6 | 90 |
| 2, cible | 0,75 | 0,92 | × 0,8 | 86 |

La raison commence par « entreprise de rêve (Goldman Sachs) » ou « entreprise cible (…) » ;
quand une règle ferme la porte, elle le dit aussi : « entreprise de rêve (Citadel), sans bonus ».
Drapeaux : `entreprise:rêve`, `entreprise:cible` (prime appliquée seulement). Les noms reconnus
et les niveaux (pas l'ordre dans un niveau) entrent dans `rank_version` : un changement enfile un
job `rerank` (app), rejoué sans IA. **Le prompt de notation ne lit pas la liste** : l'y mettre
ferait entrer chaque modification dans `score_version`, donc renoter par l'IA toutes les offres
du compte. Le bonus « firmes prioritaires » du prompt du propriétaire (`profile.yaml`) reste tel
quel ; c'est la liste qui décide du classement.

**Offres mortes.** Une reprise LinkedIn / Indeed d'une entreprise cible (d'un compte au moins :
l'expiration est un fait du catalogue) dont Kairo ne lit aucune page carrière — ou que le
catalogue dit lue en partie (`partial` : Morgan Stanley, dont le campus n'est pas lu) — n'est plus
présumée retirée par son âge : verdict « inconnu » ; une copie directe retirée reste une preuve.
Les offres fermées pour ce seul motif (`aggregator_age`) sont rouvertes à la passe de tête
(`offers_health.py`, `Unread`). Toute reprise de plus de 60 jours restée ouverte porte « À
vérifier » dans l'Inbox et la fiche (lien de l'annonce), quel que soit le compte qui regarde.

**Mesure** (faite avec le visa non dit à 0,90 au niveau rêve, avant la fusion avec les
décisions du § 13 ; depuis, une offre « visa » d'un rêve finit plus haut — Goldman Sachs
Londres 89 → 95, la copie Citadel Securities (US) 87 → 92 — rangs à remesurer avec la vraie
liste de Ben) (compte du propriétaire, 21/10, extraits SQL en lecture seule de ses lectures en prod,
recalculés avec le code de la branche ; avec la règle de rank-v4, la reconstruction retrouve les
506 notes actuelles, sans écart ; avec rank-v5, 14 offres au niveau ambigu perdent la prime qu'elles
avaient d'office). Avant = prod au 21/10 (rank-v4, primes d'office). Rang dans l'Inbox Stages, ex aequo
compris :

| Offre | Avant | S1 : tout en rêve | S2 : rêve / cible choisis |
|---|---|---|---|
| Goldman Sachs, Londres, Core Quantitative Strats, Summer Analyst (91, visa) | 50, rang > 1 400 | 89, rang 57-98 | 89, rang 12-18 |
| JPMorgan, Software Engineer Immersion Program (visa) | 48, rang > 1 400 | 88, rang 99-167 | 88, rang 19-36 |
| Goldman Sachs, Paris, Core Quantitative Strats, Off-Cycle (84, rouverte) | retirée | 90, rang 22-56 | 90, rang 6-11 |
| Jane Street, Quantitative Researcher (Summer Internship) | 91, rang 12-21 | 91, rang 12-21 | 91, rang 3-5 |
| Citadel Securities, Quantitative Research Analyst – Intern (US), copie sans texte | 87, rang 166-190 | 87 | 87, rang 37-44 |

S1 : Ben coche en rêve toutes les firmes que rank-v4 lui donnait d'office, plus Goldman Sachs,
Morgan Stanley et JPMorgan ; ~56 offres sont déjà à 90 ou plus, la banque reste juste hors des 50
premières. S2 : rêve = Goldman Sachs, Morgan Stanley, JPMorgan, Jane Street, Citadel, Citadel
Securities, HRT, Jump, Optiver ; cible = IMC, SIG, Millennium, QRT, Two Sigma, D. E. Shaw,
G-Research, XTX ; le reste non coché (Amazon, NVIDIA, Palantir… perdent la prime d'office). Offres
de ces entreprises dans les 50 premières : 6 sûres (13 au mieux) avant, 32 (39) après. Une liste
où tout est « rêve » ne distingue plus rien : le niveau 2 sert à garder la tête pour les rêves.
Aucune offre de Morgan Stanley n'est éligible (Tokyo, hors zone, reste à 16). À refaire avec la
vraie liste de Ben : `rerank.py --user-id <id> --dry-run --report 50` avant le recalcul.

Catalogue (21/10) : onze banques ajoutées à la famille « Banques d'investissement » (Société
Générale, BNP Paribas, Natixis, Crédit Agricole CIB, Barclays, Deutsche Bank, UBS, Citi, Bank of
America, Nomura, HSBC), sous les noms relevés au catalogue des offres.

À confirmer par Ben : les valeurs du niveau 2 (0,75 / 0,92 / × 0,8).

## 15. Visa et zones (rank-v7, 06/11)

Le visa à obtenir et un pays absent des listes ne baissent plus la note d'intérêt. Ils restent
lisibles (`geo:visa`, `geo:hors-zone`) dans l'Inbox et la fiche. « Partout dans le monde » fait
considérer tout pays hors `work_countries` comme un visa à obtenir. Seule une phrase explicite de
refus de sponsoring garde × 0,2 ; pour une entreprise cible, le résultat ne descend pas sous 70.
Changer ces champs enfile le job `rerank`, sans changer `score_version` ni appeler l'IA.

Mesure à blanc du 07/11 sur le propriétaire : Meta Software Engineering Intern, Bellevue,
51 → 92 ; offres ≥ 70, 907 → 3 740. `rerank.py --all` applique le nouveau barème après fusion.

## 16. Programmes de recherche (rank-v6, 26/10)

Un programme de recherche (`kind = research_program`, `docs/recherche/RAPPORT.md`) reçoit sa note
d'intérêt de l'IA comme toute offre. La faisabilité y ajoute son **éligibilité** pour le compte
(`scoring/eligibility.py`, sans modèle) : ses conditions citées sur la page officielle (école, pays
d'inscription, nationalité ou résidence, année, niveau) confrontées au profil (`profile.school`,
`school_country`, `citizenships`, `study_year`, `study_level` ; migration 192).

| Verdict | Facteur | Raison |
|---|---|---|
| éligible | × 1 | — (drapeau `eligibilite:ok`) |
| à vérifier | × 0,9 | « éligibilité à vérifier » |
| non éligible | × 0,3 | « non éligible : <exigence> » |

Non éligible seulement quand une condition citée et le profil se contredisent ; jamais à 0, jamais caché.
Une entreprise cible ne relève pas un programme non éligible (`eligibilite:non` ferme la prime). Le visa
reste à la règle du lieu. `version()` couvre l'établissement reconnu, le pays d'inscription, les
nationalités et l'année : un changement enfile `rerank` (app). L'éligibilité est aussi écrite dans la
lecture du compte (`fit_verdict` / `fit_gaps`) par la passe du compte de `rerank.py` (`plan_eligibility`).
