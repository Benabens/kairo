# Publications et recherche — le copilote répond depuis le profil (26/10/2026)

Brief de Cowork du 26/10 : Jump Trading, d'autres sociétés quant, des labos et des programmes de
recherche demandent « publications », « lien arXiv », « research experience », « papers /
posters ». Le copilote n'avait aucune donnée pour y répondre. Vaut pour tous les comptes ; rien
n'est propre à une personne.

## 1. La donnée : `research`, sans migration

Une liste dans le profil candidat, à la même place et sous la même forme que les autres faits
(`apply_profile.data`, jsonb, migration 050) — comme `skills` ou `role_preference` avant elle.
**Aucune migration** : le brief en demandait une, la donnée n'en a pas besoin (le profil est un
objet jsonb libre, borné à 32 Ko). La liste est bornée (15 travaux, 9 000 octets) pour que le
profil le plus long possible tienne dans la contrainte (test du pire cas, caractères de 3 octets
compris : `apply-profile-research.test.mts`).

Un travail : `kind` (`paper` | `preprint` | `workshop` | `poster` | `report` | `thesis`),
`title`, `authors` (dans l'ordre), `position` (sa place, 1 = premier·e), `venue`, `date`
(AAAA ou AAAA-MM), `status` (`published` — ou en ligne — | `accepted` | `submitted` |
`in_preparation`, vide = non dit), `link` (adresse web seulement), `supervisor`. Un type inconnu
ou un titre vide : ignoré, jamais réparé ; un statut, un rang, une date, un lien hors de leur
forme : tus.

- Comptes publics : Réglages › Profil candidat › **Recherche et publications**
  (`components/settings/research-list.tsx`) ; le worker la lit du profil en base
  (`cloud.PLAIN_SECTIONS`).
- Propriétaire : `apply/profile.yaml`, section `research` (documentée dans
  `apply/profile.example.yaml`, qui est la liste blanche). Sa page Réglages lui dit où écrire.

## 2. Le copilote (`scraper/apply/research.py`, sans modèle)

Aiguillé dans `planner.field_for` AVANT la banque de réponses et le rédacteur : une question de
recherche n'est jamais rédigée par un modèle, et aucun modèle ne lit la liste (ni prompt, ni
jugement). Seul le libellé décide (l'aide d'un champ cite volontiers des exemples).

| Question | Réponse |
|---|---|
| liste vide, quelle que soit la question | **à toi** — rien d'écrit, ni « N/A » ni « en cours » ; raison + « Ajouter une publication » (lien Réglages) ; sur un champ de texte obligatoire, « Répondre « N/A » » d'un clic, avec la formule que le formulaire demande d'écrire s'il en donne une (« Write None if… », « If none, write N/A ») |
| « Publications », « Papers / posters », « Peer-reviewed publications » | articles, prépublications, workshops, posters — jamais un rapport ni un mémoire —, une ligne chacun (titre — auteurs, « first author » — lieu, date — statut — encadrant·e — lien), **à vérifier** ; un poster signalé si la question ne demande pas de posters |
| un travail soumis, en préparation, accepté, ou sans statut | cité avec SON statut (« submitted », « in preparation »), jamais un autre ; sans statut, aucun n'est écrit ; la raison le dit |
| « Have you published…? », « Do you have any publications? » (oui / non, la question NUE) | **Yes sûr** : un article paru ; **Yes à vérifier** : un article accepté, une prépublication en ligne ; **à toi** : posters / rapports seuls, ou articles pas encore parus — jamais « No » (sa liste n'est peut-être pas complète) |
| oui / non qui précise (« …a first-author paper at NeurIPS? », « …in the last 2 years? », « Do any of your publications involve…? ») | à toi, avec ce que sa liste cite : elle ne dit ni le rang exigé, ni la période, ni le contenu |
| « How many publications…? » | à toi (un nombre ne se déduit pas de sa liste), la raison dit ce qu'elle cite |
| « arXiv link », « Link to your paper », tout libellé de recherche qui attend un lien | le lien, tel qu'elle l'a écrit ; un champ arXiv ne reçoit qu'un lien arXiv ; plusieurs liens possibles : à toi (« titre — lien » n'est pas un lien) ; une vidéo attendue : la règle des vidéos |
| « Google Scholar », ORCID, ResearchGate… | à toi : un profil de chercheur n'est pas dans sa liste. Un libellé qui nomme aussi GitHub, LinkedIn, un site ou un portfolio (« Personal website or Google Scholar ») reste aux règles des liens |
| « Research experience », « Research projects » | tous ses travaux, à vérifier (« écris autour » si la question appelle un texte) ; oui / non nu (« Do you have any prior research experience? ») : Yes à vérifier. Un projet que SA banque raconte (un bloc existe) garde ses mots ; sans bloc, sa liste — jamais un texte rédigé par un modèle |
| « Title of your Master's thesis » | le titre de son mémoire, à vérifier (un type ne dit pas le niveau ; la raison dit son statut s'il n'est pas fini) ; sans mémoire : à toi |
| formulaire inconnu (mode générique) | à toi : son périmètre réduit (identité, liens, études, CV — 12/10, `COPILOT-PLATFORMS.md`) n'inclut pas la liste, comme il n'inclut pas les langages. L'y ajouter : une ligne (`_GENERIC_SOURCES`), décision de Ben |

Détection : 2 115 libellés réels des fixtures (schémas Greenhouse, relevés, banc Greenhouse /
Lever / Ashby, options comprises) balayés — seuls « Google Scholar » (Mistral, Ashby) et une
option « Master's thesis » (Datadog, jamais lue comme question) sont pris ; aucun faux positif. Cas du banc : le bloc de liens de Mistral (Twitter, GitHub, Google Scholar, Design
Portfolio) lu dans le DOM enregistré.

## 3. Le panneau : régler d'un clic une question « à toi »

`app/src/lib/copilot.ts` : un champ « à toi » faute de réponse reçoit maintenant les solutions
que le cerveau propose (jusqu'ici : les champs « à vérifier » seulement) ; sur un champ SANS
liste, la seule réponse qu'un clic écrit est une façon de dire « rien » (`N/A`, `None`, `Not
applicable`) — jamais un texte. `advice.add` → lien « Ajouter une publication » (liste blanche
`ADD_LINKS`). Effet de bord voulu : les égalités de préférence de rôle (`planner._role`),
qui portaient déjà leurs options, les montrent désormais en boutons. Extension **0.4.5**
(`youOffers`, aucune autorisation nouvelle).

## 4. Écart au brief, et pourquoi

« Liste vide → champ laissé vide (ou « N/A » seulement si obligatoire et convention du
formulaire), marqué « à vérifier » » : ici le champ reste vide et **à toi**, et « N/A » n'est
jamais écrit d'office, même quand le formulaire en donne la convention — il est proposé d'un clic.
Raison : CLAUDE.md (« un fait sur la personne n'est jamais deviné » ; « PAS d'école dans le
profil ne dit pas non ») — une liste vide ne dit pas qu'elle n'a rien publié. Et dans ce code un
champ vide est « à toi » par construction (l'état se déduit du dossier). « Laisser vide » est
l'état par défaut ; la raison le dit sur un champ facultatif.

## 5. Tests

| Où | Quoi |
|---|---|
| `scraper/tests/test_copilot_research.py` | 40 tests et 52 sous-cas : liste vide, publié, soumis, en préparation, sans statut, poster, rapport, prépublication, oui / non, combien, liens, arXiv, Scholar, recherche, mémoire, banque, saisie de la personne, détection (+ / −), cloud, liste blanche, cas réel Mistral |
| `app/src/lib/__tests__/apply-profile-research.test.mts` | nettoyage, bornes, pire cas sous 32 Ko |
| `app/src/lib/__tests__/copilot.test.mts` | solutions sur un champ « à toi », liste blanche « rien », lien Réglages |
| `extension/src/panel/view.test.mts`, `extension/tests/e2e/research.spec.ts` | `youOffers` ; la vraie extension : rien d'écrit, « N/A » d'un clic, lien vers Réglages (contrôle de mutation fait) |

Section Réglages vérifiée à l'écran sur un banc construit du vrai composant et de la vraie
feuille (1440 et 390 px, sombre et clair, vide, édition au double-clic, erreurs, retrait et
« Annuler », aucun défilement horizontal).

## 5 bis. Relecture en deux axes (avant la PR)

Deux relecteurs séparés (standards du dépôt ; conformité au brief). Chaque constat retenu a été
reproduit par un test rouge avant d'être corrigé.

| Constat | Suite |
|---|---|
| « Yes » sûr à un oui / non qui précise (premier auteur, conférence, période, contenu) | corrigé : seule la question nue ; sinon à toi |
| « If none, write N/A » proposait « none » | corrigé : la formule à ÉCRIRE, pas le mot après « if » |
| « Which team do you prefer: Research or Trading? », « Links to your GitHub, portfolio or publications », « Personal website or Google Scholar » volés à leurs règles | corrigé (préférence de rôle, GitHub, site rendus à leurs règles) |
| « Have you authored any papers? », « Have you been published? », « Describe any research you have conducted », « Have you worked in a research lab? » non reconnus | corrigé |
| Sans bloc « project » dans la banque, « Tell us about a research project… » partait au rédacteur (modèle) | corrigé : présence d'un bloc, pas le sens du libellé |
| Le sujet « recherche » passait devant la garde lien / vidéo ; « titre — lien » refusé ensuite | corrigé |
| « Annuler » un retrait rejouait un profil figé (saisies d'entre-temps perdues) | corrigé, vérifié sur le banc |
| `position: true` (YAML) lu comme rang 1 ; lien du fichier local non vérifié | corrigé (miroir de `webLink`) ; témoin types / statuts / maximum Python ↔ TS |
| Titre d'un mémoire en préparation sans statut | la raison le dit ; la valeur reste le titre (le champ demande un titre) |
| Un article sans statut se lit comme paru | gardé : aucun statut n'est écrit (rien d'inventé), la raison le dit |
| Cinq tables parallèles par type / statut en Python | gardé : deux langues, deux usages ; un témoin tient les types et statuts alignés avec l'app |

## 6. Gestes pour Cowork

1. Fusion (sur signal) puis déploiement de l'app : Réglages gagne la section ; aucune migration.
2. Workers : Railway suit main. Le Mac : mettre à jour le checkout qui sert le worker du
   copilote, relancer `com.ben.kairo-copilot-worker` ; **ensuite seulement**, Ben peut ajouter
   `research:` à son `apply/profile.yaml` (avant, la liste blanche refuserait la clé et le worker
   du Mac s'arrêterait sur chaque tâche).
3. Extension 0.4.5 : `cd extension && npm ci && npm run build`, puis **recharger** dans Chrome ;
   paquet Web Store à publier par Ben (étiquette `extension-v0.4.5`).

## 7. Ce que Ben doit tester

1. Réglages (compte de test) : ajouter un article, le rouvrir au double-clic, le retirer puis
   « Annuler ».
2. Sur un formulaire qui demande « Publications » avec une liste vide : la question est « à toi »,
   « Répondre « N/A » » l'écrit, « Ajouter une publication » ouvre Réglages à la bonne section.
3. Avec un travail « soumis » : il est cité avec « submitted », et « à vérifier ».
