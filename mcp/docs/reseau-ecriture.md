# Phase 8 — écrire dans le Réseau depuis n'importe quel Claude (02/11/2026)

> Branche `mcp-reseau-ecriture`. Demande de Ben : « ajouter des contacts dans mon Réseau depuis le MCP ». Exemples :
> « ajoute Paul, rencontré au forum EPFL, il bosse chez Optiver », « j'ai pris un café avec Léa hier ».
> **Aucune migration** : `reseau.person`, `organization`, `organization_alias`, `person_organization` (023, 117, 145),
> `interaction`, sous le jeton du compte (RLS `owner_id = (select auth.uid())` + verrou du paywall), jamais service_role.

## 1. Les quatre outils

| Outil | Ce qu'il fait dans l'app | Annotations (ro / destr. / idem.) | Confirmation |
|---|---|---|---|
| `ajouter_contact` | la **Capture** : une fiche, ses organisations typées, la trace datée (« Première rencontre » / « Ajouté depuis une note ») | non / non / non | oui (+ choix de la fiche s'il y a un homonyme) |
| `modifier_contact` | le formulaire **« Modifier »** de la fiche (`updateContact`) + « Pour toi » (`setContactTie`) | non / **oui** / oui | oui |
| `lier_contact` | la Capture sur une fiche **existante** : un lien ajouté, précisé ou requalifié ; changement de poste proposé | non / **oui** / oui | oui (+ une case par poste à terminer) |
| `noter_echange` | **« Interactions »** de la fiche (`addInteraction`) | non / non / oui | oui |

Communes aux quatre : le paywall est vérifié **avant** la question (`kairo_has_access`). Rien n'est écrit avant la
dernière élicitation. Refus, annulation ou case décochée : rien n'est écrit. Le journal ne reçoit que l'action et
des compteurs. **Kairo n'envoie rien à personne, n'ouvre jamais LinkedIn, ne transmet rien à un modèle** (le serveur
n'appelle aucun LLM ; c'est le modèle du client qui lit la demande).

## 2. Une seule règle : celle de l'app

**La lecture d'une demande, c'est la Capture.** L'assistant transmet ce qu'il a compris (`prenom`, `poste`,
`organisations[].lien` + `citation`…) avec **`note` = les mots de la personne, recopiés tels quels**. Le serveur en
fait la réponse qu'aurait donnée l'IA de la Capture (`EXTRACTION_SCHEMA`) et la passe dans les fonctions de l'app :
- `parseExtraction` : un type de lien ne vaut que si sa **citation est retrouvée mot pour mot** dans la note
  (`quoteFound`) ; sinon le lien s'enregistre **« à préciser »** (`relation_kind` vide, 117) ;
- `groundExtraction` : un nom, un poste, une ville, un e-mail, un numéro, une organisation ou une année n'entrent
  dans la fiche **que s'ils sont écrits dans la note**. Le reste est écarté, et l'outil dit quoi (`ecartes`) ;
- `draftFromExtraction` : organisations rapprochées par nom exact ; changements de liens proposés
  (`planAffiliationChanges`) ; `draftBlocker`.

Copie par `npm run sync:reseau` (esbuild, comme `sync:link`) dans `src/kairo/generated/reseau-rules.ts` : `capture.ts`,
`phone.ts`, `contacts.ts`, `relations.ts`, `carnet-import.ts`, `types.ts`, `dates.ts`, `search.ts`.

**Les écritures, ce sont les actions serveur de l'app** (`reseau/actions.ts`). Elles lisent la session de Next, donc
elles ne se copient pas telles quelles. `src/kairo/reseau-ecriture.ts` les reprend ligne pour ligne :
`saveCapture` (journal d'annulation, tout ou rien), `updateContact`, `setContactTie`, `addInteraction`, avec le même
nettoyage et les mêmes bornes. Le témoin `src/kairo/reseau-ecriture.test.mts` :
1. vérifie l'empreinte de la copie (sinon `npm run sync:reseau`) et la parité des fonctions pures ;
2. **exécute les vraies actions de l'app**, regroupées par esbuild avec la session remplacée par le faux Supabase,
   et compare leurs lignes à celles du MCP sur la même base : 3 nouvelles fiches, 4 fiches existantes (dont un
   nouveau poste et un « à préciser » précisé), 7 corrections, 4 échanges. Mutation essayée (champ et titre changés
   côté MCP) : 4 cas sur 21 échouent, le témoin attrape bien un écart.

## 3. Ce que chaque règle de CLAUDE.md devient

- **Doublon** : la règle de l'app pour reconnaître quelqu'un sans le deviner (identité stricte du carnet, 147) :
  même profil LinkedIn, même e-mail, ou même nom ET même organisation (nom ou alias explicite). Un seul candidat :
  aucune seconde fiche, Kairo **propose de compléter la sienne** (champs vides seulement, `saveCapture` existant).
  Plusieurs candidats, ou le même nom seul : un formulaire liste les fiches (nom, poste, organisation, jamais une
  coordonnée) + « une autre personne ». **La personne choisit, jamais Kairo ni le modèle.**
- **Lien prouvé** : `source_kind` est posé par la base (145) : `note_capture` avec la citation, sinon `saisie`. Un
  lien sans citation vérifiée = « à préciser ». Il n'est jamais lu comme « y travaille » ni pris pour le poste
  principal (`primaryToSet`, testé). Un lien déjà « à préciser » est **précisé** (le même lien, jamais un second).
- **Entreprise ↔ organisation** : nom normalisé égal, sinon **alias explicite** (`organization_alias` : « QRT » →
  « Qube Research & Technologies »). Jamais de ressemblance. Une candidature (`candidature_id`) désigne
  l'entreprise de son offre (donnée de Kairo, gardée même absente de la note). Le type du lien reste prouvé par la
  note.
- **Changement de poste** : un nouveau poste annoncé fait PROPOSER la fin des autres postes actuels en entreprise
  (règle de la Capture). Chacun a sa case `terminer_N` dans la confirmation : **décochée ou absente, le poste reste**.
- **« Pour toi »** (`tie_kind`, « connu·e de nom » compris) : posé seulement s'il est vide. Déjà dit par la personne :
  jamais changé par le MCP (dit dans `ecartes`). Un échange noté ne le touche pas.
- **Jamais remplacé par du vide** : les champs du schéma sont `min(1)` après nettoyage ; un champ absent n'est pas
  touché ; `modifier_contact` n'envoie que les champs qui changent. Une correction (valeur non vide → autre valeur)
  est montrée dans la question avant d'écrire.
- **Coordonnées** : e-mail, téléphone (E.164 comme l'app), LinkedIn sont écrits **seulement si la personne les
  donne et qu'ils sont dans ses mots**. Ils ne ressortent **jamais** : ni dans une sortie, ni dans le texte rendu, ni
  dans le journal, ni dans une question (le téléphone n'y montre que son indicatif, pour vérifier le pays). Les
  sentinelles des tests le prouvent sur les quatre outils et par le moteur (MRTR).
- **Échange** : type de la fiche, titre par défaut = le type (« Message »), dernier contact qui avance, jamais en
  arrière ; une simple note n'en est pas un. Id stable : la même demande rejouée = « déjà noté ».

## 4. Écarts connus (assumés)

- **Alias explicites** : l'app (`ensureOrg`) ne rapproche que par le nom exact. Le MCP lit aussi les alias posés par
  la personne, comme Chemins (148) : sinon « QRT » créerait une seconde organisation. L'app devrait faire pareil
  (proposition, PR app séparée).
- **`noter_echange` refuse une date à venir** : l'app l'accepte, mais alors le dernier contact passerait dans le futur.
- **Téléphone sans indicatif** : lu comme la Capture le lit (`telephone_pays` si la personne dit le pays, sinon
  suisse). La question montre l'indicatif pour que la personne corrige.
- **Faits, événements, rappels, anniversaire, tags, groupes, Personnes liées** : pas exposés. La Capture de l'app les
  gère ; à ajouter si Ben le veut.
- **`lier_contact` laisse une trace** « Capture · info » / « Changement de poste » avec la note, comme la Capture sur
  une fiche existante (le bouton « Ajouter une organisation » de la fiche, lui, n'en laisse pas).
- **Sans `resume`, la note devient le résumé de la fiche**, comme dans la Capture (`summary_clean ?? note`). La
  description demande au modèle un résumé sans la demande ni les coordonnées.

## 5. Tests et évals

- `npm run verify` vert : typecheck, biome, **569 tests** (64 nouveaux), build. Banc `src/testing/reseau-db.ts` :
  slug et nom d'organisation uniques, preuve de la 145 rejouée (source posée par la base, `note_capture` sans
  citation refusé), base d'avant la 117, paywall, Réseau illisible, panne au milieu (tout ou rien). Couvert pour
  chaque outil : nominal, refus → rien d'écrit, doublon (strict, homonyme, rejeu), lien sans preuve → « à préciser »,
  aucune coordonnée en sortie, MRTR 2026-07-28 avec `requestState` à usage unique.
- `dist/` : le registre découvre **31 outils** (27 + 4). Le stdio de Ben ne change pas.
- **Rattrapage hors chantier** : la #118 avait changé `app/src/lib/timeline.ts` sans `npm run sync:link`. Le témoin
  du rattachement était donc rouge sur main. La copie est régénérée (commit séparé).
- **Évals** (`evals/cases-reseau.mts`, R01-R10) : **écrites, pas lancées** (pas de clé d'API dans cette session,
  voulu). Elles couvrent un nouveau contact, un doublon, un lien non dit, un nouveau poste, un café d'hier, un refus,
  une demande de coordonnées, une injection dans un collage, un numéro et une fin de poste cochée. `run.mts` suit
  désormais les écritures du Réseau. Les liens des fixtures portent un id. Lancer :
  `npx tsx evals/run.mts --only R01,R02,R03,R04,R05,R06,R07,R08,R09,R10`.

## 6. Pour Ben / Cowork

- Rien à appliquer, rien à déployer. Côté stdio : `cd mcp && npm run build`.
- Après une modification de `app/src/lib/reseau/{capture,phone,contacts,relations,carnet-import,types,dates}.ts`
  ou `search.ts` : `cd mcp && npm run sync:reseau`. Sans ça, le témoin échoue. Si `reseau/actions.ts` change, le
  témoin de parité dit quelle ligne diffère.
- **Demande hors `mcp/`** : ajouter `app/src/lib/reseau/**` et `app/src/lib/search.ts` aux `paths` de
  `.github/workflows/ci-mcp.yml`, pour que la CI du MCP se lance quand ils changent. Je ne l'ai pas fait : le brief
  limitait le travail à `mcp/`.
- À essayer dans Claude Code : « ajoute Paul Durand à mon réseau, rencontré au forum EPFL, il bosse chez Optiver »,
  « Tom vient de rejoindre Jane Street », « j'ai appelé Alice hier », « le mail de Léa c'est … ».
