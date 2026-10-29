# Phase 6 — écrire dans Entretiens depuis n'importe quel Claude (29-30/10/2026)

> Branche `mcp-entretiens-ecriture`. Le cas qui a motivé la demande (29/10) : Ben avait un HTML avec les
> 4 énoncés de son test CodeSignal Susquehanna, et Cowork a dû bricoler un `database.json` plus les scripts
> d'import et de rattachement. Maintenant, « ajoute ce test à mes entretiens » (avec un fichier, un collage
> ou des captures décrites) passe par le MCP. **Aucune migration** : `interview`, `interview_exercise`,
> `interview_answer` (142), `application_event`, `application`, `echeance` (160), sous le jeton du compte.

## 1. Les quatre outils

| Outil | Ce qu'il fait | Annotations (ro / destr. / idem.) | Confirmation |
|---|---|---|---|
| `ajouter_entretien` | le formulaire « Ajouter » de la page Entretiens, plus le bouton « Rattacher » de l'app quand une candidature est choisie | non / non / oui | oui (+ choix de la candidature) |
| `ajouter_exercices` | 1 à 20 exercices, à la suite des exercices existants | non / non / oui | oui |
| `ajouter_reponse` | le code d'une réponse, ou une réponse orale (`text`), sur un exercice | non / non / oui | oui |
| `mettre_a_jour_entretien` | résultat, plateforme, langage, durée, poste ; notes et « ce que j'en retiens » **ajoutés à la suite** | non / **oui** / non | oui |

Règles communes : le paywall est vérifié avant la question (`kairo_has_access`). Aucune écriture n'a lieu
avant la dernière élicitation. Refus ou annulation : rien n'est écrit. Les erreurs de la base sont dites
dans les mots de l'écran (`saisieError`, repris de `interviews/db.ts`). Le journal ne reçoit que l'action
et des compteurs, jamais un contenu.

**Rattachement (`ajouter_entretien`)**
- `candidature_id` donné : cette candidature est utilisée.
- Sinon, Kairo cherche les candidatures suivies de la même entreprise (nom normalisé ou alias explicite du
  Réseau, comme `entretiens_a_rattacher`). Il les **propose** dans un formulaire (liste + « Ne pas
  rattacher ») et la personne choisit. Il y a une seule candidature ? Elle est quand même proposée,
  jamais choisie d'office. Le modèle ne choisit jamais (évals S01, S03).
- Le calcul est celui de l'app : `planLinkFor` / `writeLink` de `kairo/rattachement.ts` (copie `sync:link`
  de `planLink`). L'entretien est créé avec son lien, comme le formulaire de l'app. Viennent ensuite la
  carte (UPDATE étroit), l'échéance et l'étape, avec le même id stable que `rattacher_entretien` : un
  rattachement relancé ne double rien.
- La carte dépend d'un dossier en préparation ? L'entretien est noté **sans** rattachement, et la question
  le dit avant d'écrire.

**Doublon** : même entreprise (clé ou alias explicite) + même jour + même intitulé (clé : casse, accents,
ponctuation). Si l'un des deux n'a pas d'intitulé, le même type suffit. Dans ce cas : `deja_note`, aucune
question, rien d'écrit. L'outil dit ce qui reste à faire (exercices, étape manquante →
`rattacher_entretien`). Côté base, l'idempotence tient par un id stable (`stableUuid`) et une clé
`import_key` `mcp:<empreinte>`, unique par compte comme pour l'import.

**Rien d'inventé** : les descriptions demandent de ne remplir que ce que la personne donne. Un champ absent
reste `null` (testé champ par champ). Les exemples d'un énoncé sont ajoutés à la fin de l'énoncé
(« Exemple 1 : … »), car la base n'a pas de colonne pour eux. Les règles et limites vont dans `rules`. Un
énoncé est recopié, jamais tronqué en silence : au-delà de 50 000 caractères, la demande est refusée.

**Ce qui ne ressort jamais** (comme en lecture, `capacites.md` § 2) : les notes (lues seulement pour être
complétées) et le code des réponses (lu seulement pour éviter un doublon). Des sentinelles le prouvent
dans les tests. **Les captures** restent hors du MCP : les descriptions et les messages renvoient vers l'app.

## 2. Une seule règle : celle de l'app

Les règles de saisie sont copiées de l'app : `parseInterviewInput`, `parseExerciseInput`,
`parseAnswerInput` et `prose` (`app/src/lib/interviews/input.ts`), avec les valeurs du modèle (types,
résultats, difficultés, libellés). La copie est faite par `npm run sync:interviews` (esbuild, comme
`sync:link`) dans `src/kairo/generated/interview-input.ts`, qui est versionné et porte son empreinte.
Témoin `src/kairo/saisie.test.mts` :
- l'empreinte doit correspondre au code actuel de l'app ;
- la copie doit rendre exactement ce que rendent les fonctions de l'app sur une grille de saisies ;
- les valeurs de lecture du MCP (`entretiens.ts`) doivent être celles de l'app.

Les lignes écrites sont celles de `interviews/db.ts` et `import-write.ts`. Le langage d'une réponse est
toujours posé, comme à l'import.

## 3. Écarts connus (assumés)

- L'app propose, à la création d'un entretien « en attente », de noter l'entreprise « en process »
  (migration 126). Le MCP ne le fait pas. À ajouter si Ben le veut (une case dans la question).
- Le tour du catalogue de préparation (`prep_round_key`, 143) n'est pas posé : il se choisit dans l'app.
- `mettre_a_jour_entretien` ne change ni l'intitulé, ni le type, ni la date : ce sont eux qui identifient
  l'entretien et son étape dans le parcours. Ces trois champs se modifient dans l'app.
- `ajouter_reponse` désigne un exercice par son id ou par « entretien + rang ». L'outil de lecture
  `entretien` ne montre pas l'id des exercices (fichier partagé non modifié).

## 4. Clore l'échéance « test à passer » : règle proposée, PAS écrite

L'app n'a **aucune** règle qui, quand un résultat est noté, clôt l'échéance d'un test ou recalcule la
prochaine action. `patchInterviewAction` n'écrit que l'entretien. `settledReason` (`agenda/settled.ts`)
ne regarde que la colonne de la carte et les étapes suivantes. Le brief disait : « propose-la plutôt que
d'écrire à la main ». Donc `mettre_a_jour_entretien` **n'y touche pas**. Il rend `suite_candidature` :
- la prochaine action affichée et sa date ;
- les échéances test / entretien encore ouvertes à partir d'aujourd'hui ;
- une phrase qui dit quoi faire dans l'app (cocher « faite » dans Échéances ; ajouter l'étape suivante
  depuis la fiche).

**Règle proposée pour l'app** (PR app séparée, puis `npm run sync:link` côté MCP) : quand le résultat d'un
entretien rattaché passe de « en attente » à réussi / refusé / annulé, `store.noteOutcome` fait deux choses :
1. il marque faite (`done_at`) l'échéance `event:<id de son étape>` de la candidature, si elle est encore
   ouverte ;
2. il relance `syncDerived` : la prochaine action est recalculée depuis la timeline, comme après une étape.

Ce serait une fonction pure à côté de `planLink` (`lib/interviews/outcome.ts`), testée dans l'app et
copiée par le MCP. Réussi ne crée **aucune** étape (on ne devine pas le tour suivant). Refusé ne passe
pas la carte en Refusé (un test raté n'est pas toujours la fin du processus) : c'est la personne qui le
dit (`changer_etape`).

## 5. Tests et évals

- `npm run verify` vert : typecheck, biome, **492 tests** (34 nouveaux), build. Banc :
  `src/testing/saisie-db.ts` (base du rattachement, seconde candidature Millennium pour l'ambiguïté,
  clé d'import unique). Couvert : refus de confirmation ou du choix → rien d'écrit, doublon (casse,
  accents, sans intitulé), rejeu, rattachement ambigu, candidature mise de côté ou inconnue, dossier en
  préparation, paywall, base sans la 142, conflit `updated_at`, ajout trop long, MRTR 2026-07-28 sur trois
  tours (choix, confirmation, écriture) avec `requestState` à usage unique, sentinelles.
- `dist/` : le registre découvre 26 outils (22 + 4). Le stdio de Ben ne change pas
  (`node --env-file=mcp/.env mcp/dist/server.js`).
- Évals (`evals/cases-saisie.mts`, 10 demandes, `evals/RAPPORT.md` § 7) : Sonnet 5.5 **10/10** sur les
  nouvelles, **67/68 (99 %)** sur la suite complète.

## 6. Pour Ben / Cowork

- Rien à appliquer, rien à déployer (le service MCP HTTP n'est pas en ligne). Côté stdio : `cd mcp && npm run build`.
- Après une modification de `app/src/lib/interviews/input.ts` ou `model.ts` : lancer `cd mcp && npm run sync:interviews`,
  sinon le témoin échoue. **Demande hors `mcp/`** : ajouter ces deux fichiers aux `paths` de
  `.github/workflows/ci-mcp.yml`, pour que la CI du MCP se lance quand ils changent (je ne l'ai pas fait :
  le brief limitait le travail à `mcp/`).
- À essayer dans Claude Code : « ajoute mon test Susquehanna d'hier avec ces 4 exercices : … », « j'ai
  réussi l'OA Optiver », « garde ma réponse pour l'exo 2 : … ».
- Règle du § 4 à trancher : l'écrire dans l'app (oui / non).
