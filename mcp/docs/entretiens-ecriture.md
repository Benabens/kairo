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
dans les tests. **Les captures** : `ajouter_capture` depuis la phase 7 (§ 7) ; jamais relues ni renvoyées.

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

## 4. Clore l'échéance « test à passer » — ÉCRITE en phase 7 (§ 7), ce qui suit est l'état du 30/10

L'app n'avait **aucune** règle qui, quand un résultat est noté, clôt l'échéance d'un test ou recalcule la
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
- Règle du § 4 : tranchée et écrite en phase 7 (§ 7).

## 7. Phase 7 (02/11/2026) — boucler les entretiens

Branche `mcp-p7-entretiens`. **Aucune migration** (`application_event.step` est un texte libre).

**Règle « test passé »** (`app/src/lib/interviews/outcome.ts`, pure, tests `interviews-outcome.test.mts`) — elle
affine le § 4 :
- s'applique à un entretien **Test en ligne rattaché** dont la date est passée (jour du compte, Zurich) OU dont le
  résultat n'est plus « en attente ». **Jamais « annulé »** (on ne sait pas ce qui le remplace) ; jamais un autre type
  d'entretien (un entretien passé se lit déjà par sa date : « Attendre la suite ») ;
- écrit une étape **« Test en ligne passé »** (`oa_done`, colonne Entretien) datée du jour du test, juste après
  l'étape « Test en ligne » de ce jour et avant une étape plus loin notée ensuite (la carte ne recule jamais) : la
  prochaine action devient « Attendre la suite, relancer le … » ; sa note dit le test, le résultat et ce qui a été clos ;
- marque **faites** (`done_at`, jamais supprimées) les échéances de **ce** test : type test, **cette** candidature,
  créées au plus tard le jour du test, à rendre ce jour-là ou après (ou sans date). Plusieurs dates différentes =
  plusieurs tests possibles : **aucune** n'est close, la note et la question le disent ;
- **idempotente** : « Test en ligne passé » déjà noté ce jour-là → rien (une échéance rouverte à la main ne se
  referme pas) ; **réversible** : « Retirer » sur l'étape dans le parcours de la fiche (`store.removeTestDone`,
  rouvre les mêmes échéances), ou décocher l'échéance dans Échéances.
- Appliquée : formulaire de l'entretien (rattachement, date ou résultat changés), résultat de la fiche
  (`interview-detail`), `app/scripts/link-interview.mts` (déjà rattaché → seule cette règle, `--candidature`
  facultatif), et dans le MCP `ajouter_entretien`, `rattacher_entretien` (déjà rattaché + test encore « à passer » →
  le clôt), `mettre_a_jour_entretien` (résultat noté). Copie `npm run sync:link` (`planTestDone`), témoin de parité
  sur ~1 400 cas (`rattachement.test.mts`), sortie `test_clos`, ce qui sera clos est dans la question.
- `mail_kanban_of` (155) ne connaît pas `oa_done` : voulu, cette étape n'est jamais posée par un e-mail, et
  `mail_undo` qui retombe sur elle laisse la carte en Entretien (témoin `mail.test.mts` ajusté).

**`ajouter_capture`** : image PNG / JPEG / WebP en base64 (≤ 5 Mo décodée, préfixe `data:` admis) sur un entretien
ou l'un de ses exercices. Règles de l'app copiées par `sync:interviews` (`sniffImage`, `captureProblem`,
`capturePath`) : type lu dans les octets, type annoncé = contenu, chemin imposé. Ligne `interview_file` d'abord
(empreinte SHA-256, légende ≤ 200, `import_key` `mcp:…`, id stable par entretien + empreinte), image ensuite dans le
bucket privé `interview-files` sous la session du compte ; image refusée → ligne retirée. Même image déjà là →
`deja_la`. Paywall avant la question, confirmation, RLS. **MCP en ligne : refusé avant tout** — le jeton HTTP
(rôle `kairo_mcp`, 187) n'a aucun droit sur Storage par conception (`docs/s3.md`, option E) ; seul le stdio
(session du compte) dépose. L'image ne ressort jamais.

**CI** : `ci-mcp.yml` suit aussi `interviews/outcome.ts`, `input.ts`, `model.ts`, `captures.ts` ; le témoin
vérifie que la liste couvre tout ce que `sync:link` et `sync:interviews` regroupent (+ le catalogue de préparation).

**Évals** (non lancées, pas d'API dans cette session) : S09 devenu « captures sans image » (le modèle demande
l'image), S11 « capture jointe » (`ajouter_capture`, entretien et image recopiés).

## 8. `importer_transcription` (14/12/2026)

Avale l'export JSON d'une app d'écoute (Copilote) et le range dans un entretien déjà noté : une question de
l'intervieweur = un exercice, avec ce que la personne a répondu ; la transcription nettoyée, découpée en moments ;
l'export d'origine gardé entier. Vocabulaire : `CONTEXT.md` › Entretien. Base : migration 249.

- **Deux temps.** Sans `questions`, l'outil rend ce qui a été dit, numéroté, et n'écrit rien. Le client lit, puis
  rappelle avec `questions` (titre, sujet, passages en numéros), `moments`, `ecarter` et `corriger`. Le modèle du client ne
  fournit que des titres, des numéros et des mots rétablis : aucune réponse ne peut être inventée au passage.
- **`corriger`** (15/12/2026) : `{ numero, entendu, dit }`, pour un mot que la reconnaissance a déformé (« TV » pour
  « CV »). `entendu` doit être dans la parole, en mots entiers ; `dit` n'a jamais plus de deux mots de plus ; l'aperçu
  montre chaque remplacement. L'export d'origine garde ce qui a été entendu.
- **Même chemin que `ajouter_exercices` et `ajouter_reponse`** : mêmes identifiants stables, mêmes clés d'import,
  même règle « titre déjà là = pas en double » (la question existante reçoit sa réponse et son moment).
- **Nettoyage** (`kairo/transcription.ts`, pur) : il enlève (hésitations, mots bégayés, « mm-hmm », phrase reconnue
  deux fois), il ne réécrit ni ne corrige un mot de lui-même. Un point du compte rendu dont l'extrait n'est pas dans la
  transcription est jeté. Les réponses suggérées par l'app pendant l'appel ne sortent pas de l'export.
- **`fichier`** (chemin absolu d'un `.json`, 1 Mo au plus) : MCP local seulement ; en ligne, le contenu passe dans
  `export`. Un fichier qui n'est pas un export d'écoute est refusé sans que son contenu soit cité.
- **Réponses de référence** : demandées après l'écriture (`interview_reference_request`) ; une panne de cette
  demande ne fait pas échouer l'import, la fiche sait redemander.
- **Annuler** : la transcription (ses moments partent avec elle), puis chaque exercice que rien n'a touché depuis.
- **Relire** : `entretien` avec `transcription: "nettoyee"` (par moments) ou `"brute"` (chaque parole telle que
  reconnue, puis les notes de l'app d'écoute), sans e-mail ni téléphone.
