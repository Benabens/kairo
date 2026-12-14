# Entretien complet dans la fiche (transcription, compte rendu, réponses suggérées)

Chantier ouvert le 11/12/2026 (brief Cowork `cl-20261211-183021-6149`). Branche `entretien-transcription`, worktree `worktrees/entretien-transcription`.

## Objectif

Qu'un entretien entier vive dans sa fiche (`/entretiens/<id>`) et s'y lise bien : la transcription horodatée par locuteur, les trous signalés, le compte rendu (points clés avec leur extrait, la suite, les questions restées ouvertes), les questions posées par l'intervieweur et les réponses suggérées pendant l'appel, sans les confondre avec ce que Ben a vraiment dit. Aujourd'hui tout est collé en texte brut dans Notes (entretien Infosys du 09/12, `eec56379-…`) ; or Notes plafonne à 20 000 caractères (`interview_notes_check`), et l'export Copilote rendu en Markdown en fait 28 264 : la fiche ne peut même pas tout garder.

## Étape 1 — labo (FAIT le 11/12, en attente du choix de Ben)

- Labo : `~/Documents/Claude/Projects/_labo/kairo-entretien-transcription/lab/entretien.html`, servi par `python3 -m http.server 8897 --bind 127.0.0.1` depuis `_labo/kairo-entretien-transcription/` → http://127.0.0.1:8897/lab/entretien.html
- La page jugée : la vraie fiche rendue par le build local (mode démo, sans base), copiée dans `snap/` (HTML + CSS compilé + polices), remplie avec l'export Infosys réel (`snap/data.js`, construit depuis `~/Documents/Infosys-interview-2026-12-09/`). Les options sont rendues par `snap/lab.js` / `snap/lab.css` dans les classes et tokens de l'app (`.dcard`, `--ink-*`, `--accent`), jamais dans le dépôt.
- Une page seule par combinaison : `snap/index.html?tr=qa&cr=head&sg=fold&gap=line&who=toi&find=jump&conf=line` (sans paramètre = la fiche actuelle, texte brut dans Notes).
- 8 décisions : lecture (fil / script / question → réponse / deux colonnes), bruit de la reconnaissance, place du compte rendu, réponses suggérées, trou de 20 min, noms des locuteurs, recherche, mention « transcription automatique ».
- Vérifié en Playwright headless (1440 et 390) : 0 erreur console, pas de défilement horizontal, chaque option produit une page différente (8/8 décisions), ⤢ ouvre l'option en grand dans un nouvel onglet.
- Moteur du gabarit retouché sur un point : « Actuel » peut porter sa propre simulation (`now` / `nowDesc`), parce qu'ici la fiche actuelle (texte brut) et la base des autres décisions (transcription nettoyée) ne sont pas la même page.

### Retour de Ben (11/12, soir) sur la décision 1 → option E, recommandée

Aucune des options A–D telle quelle : il veut **le même modèle que l'entretien Infosys du 27/10** (`65df8123-…`, 15 exercices) — chaque question de l'intervieweur devient un **exercice** de la fiche, comme les autres entretiens de la page Entretiens. Ajouté au labo comme **1·E « Une question = un exercice »** (`?tr=ex`), rendu avec le vrai balisage d'exercice de la fiche (`.iv-ex`, `exercise-item.tsx`) :
- 3 exercices pour Infosys du 09/12 : *How do you measure throughput?* · *Inference parameters (temperature, top-p)* · *Do you have any questions for us?* (la relance « Anything else, Benjamin? » de 13:02 rejoint ce dernier : une relance n'ouvre pas d'exercice).
- Résumé de l'exercice : « Question orale · <sujet> · Posée à HH:MM », bouton « Réviser » (question orale → `/entrainement/questions/<id>`).
- **Consigne** = la question citée telle que reconnue (« Question 1 sur 3 · posée à 12:52 par Infosys. Telle que reconnue : « … » », puis les relances).
- **Mes réponses** = « Ta réponse · 12:52 → 12:54 · transcription automatique, nettoyée » : tes répliques du moment, fusionnées, hésitations retirées ; dessous, repliées, les **répliques brutes** horodatées à la seconde, des deux côtés, telles que Copilote les a reconnues.
- **À retravailler** = la réponse suggérée, en une ligne « **À dire — suggérée par Copilote à 12:54, pas ce que tu as dit :** … », exactement là où l'entretien du 27/10 range sa réponse type (« À dire (réponse type rédigée après coup …, pas ce que tu as dit) »). Pas de suggestion = pas de ligne (exercice 1 : Copilote n'a rien soufflé).
- Hors exercices, dans une carte « Le reste de l'entretien » **sous** les exercices : avant l'entretien (réglage du son), le trou de 20 min, la présentation du poste par Infosys (avec ses réponses suggérées, selon la décision 4), la fin de l'appel ; chaque question y reste à sa place dans le temps sous forme d'un renvoi « Question 1 · … → Exercice 1 ». Le compte rendu suit la décision 3.
- Avec E, l'option 4·D (« devenues des exercices ») est comprise ; la décision 4 ne règle plus que les réponses soufflées pendant la présentation du poste.
- Vérifié en Playwright headless 1440 et 390 (page seule `snap/index.html?tr=ex&cr=head&sg=fold&gap=line&who=toi&find=jump&conf=line&noise=fold` + le labo + ⤢ `?solo=0:e`) : 0 erreur console, pas de défilement horizontal, 3 exercices, renvoi du fil → exercice OK.

**À signaler à Ben** : la fiche d'entretien n'a pas de champ « solution / réponse attendue ». Les deux places existantes : (1) **À retravailler** avec le préfixe « À dire … », comme l'entretien du 27/10 → retenu ; (2) **Réponse modèle** de la fiche Entraînement (`interview_review.model_answer`) → écartée, son texte d'aide dit « Ce que tu répondrais aujourd'hui » : c'est la réponse de Ben, l'import n'y écrit jamais.

## Modèle de données proposé (à implémenter après le choix de Ben) — révisé pour 1·E

Principe : **une question posée = un exercice**, écrit par le même chemin que `ajouter_exercices` (`parseExercise`, `titleKey`, `insertExercise`, `mcpImportKey`, annulation `ENFANTS_EXERCICE` de `mcp/src/kairo/saisie.ts` / `annulation.ts`), et sa réponse par le même chemin que `ajouter_reponse` (langage `text`). Les fragments de reconnaissance sont gardés tels quels et **rattachés à l'exercice** ; tout ce qui se lit mieux (tours, bruit, trous) se calcule à l'affichage par des règles écrites et testées. Rien n'est écrit dans Notes : la limite des 20 000 caractères ne joue plus (Infosys : 28 264 caractères d'export répartis entre 3 exercices, leurs réponses et les répliques).

### Ce que l'import écrit, par question

| Champ (table existante) | Valeur | Borne |
|---|---|---|
| `interview_exercise.title` | la question en clair, dans la langue de l'entretien (« How do you measure throughput? ») | 200 |
| `.format` | « Question orale · <sujet> » (comme le 27/10) | 80 |
| `.statement` | « Question N sur M · posée à HH:MM par <entreprise>. » + « Telle que reconnue : « … » » + une ligne par relance | 50 000 |
| `.to_practice[]` | une ligne par réponse suggérée gardée (la dernière version par déclencheur) : « À dire — suggérée par Copilote à HH:MM, pas ce que tu as dit : » + le Markdown aplati en une ligne | 2 000 / ligne, 60 lignes |
| `.space` | déduit par la règle existante (fit pour « Do you have any questions? », technique sinon) | — |
| `interview_answer` (`language = 'text'`, `label = 'Ta réponse'`) | tes répliques du moment, fusionnées et nettoyées (hésitations « uh / um / euh » retirées, mot bégayé dit une fois, ponctuation vide resserrée — aucun mot de fond touché) ; `recorded_at` = heure de la 1re réplique ; `note` = « HH:MM → HH:MM · transcription automatique, nettoyée » | 100 000 / 2 000 |
| `interview_utterance.exercise_id` (nouveau) | rattache chaque réplique brute du moment (les deux locuteurs, bruit compris) à l'exercice → le repli « Répliques brutes » | — |

Pas d'`interview_review.model_answer` (c'est la réponse de Ben), pas de `notes` / `takeaways` (texte de Ben), pas de résumé « Ce que l'échange montre » (aucune source dans l'export Copilote : rien d'inventé).

### Tables nouvelles (une migration additive ; `user_id`, RLS `(select auth.uid())`, RESTRICTIVE `paywall`, `import_key` unique par compte, test à deux comptes)

| Table | Rôle | Colonnes clés |
|---|---|---|
| `interview_session` | une **séance retranscrite** (un passage d'écoute de Copilote) | `interview_id`, `source` (`copilote` \| `manual`), `source_ref`, `kind` (`interview` \| `setup`), `started_at`, `duration_seconds`, `audio boolean default false`, `ended_note` |
| `interview_utterance` | une **réplique** = un fragment de reconnaissance | `session_id`, `position`, `start_ms`, `end_ms`, `speaker` (`me` \| `them` \| `unknown`), `text` (≤ 4 000), `noise` (`filler` \| `backchannel` \| `duplicate` \| null), `duplicate_of`, **`exercise_id`** (FK composite `(exercise_id, interview_id, user_id)` comme `interview_resource`, `on delete set null` : supprimer l'exercice rend ses répliques au « reste de l'entretien ») |
| `interview_moment` | ce qui **n'est pas** une question : présentation du poste, échange libre, fin de l'appel | `kind` (`pitch` \| `small_talk` \| `close`), `title` (≤ 120), `from_utterance`, `to_utterance`, `position` |
| `interview_summary_item` | un **point du compte rendu** | `kind`, `text`, `owner`, `evidence`, `evidence_utterance`, `source`, `position` |
| `interview_suggestion` | une réponse suggérée **hors question** (soufflée pendant la présentation du poste) | `trigger_utterance`, `moment_id`, `kind`, `body_md` (≤ 8 000), `source` |

Calculé, pas stocké : **tours** (même locuteur, même moment, < 25 s ; silence > 3 s = paragraphe), **trou** (> 60 s entre deux séances, avec le `ended_note`), **bruit** (Infosys : 39 / 24 / 4 sur 242), le **fil** du « reste de l'entretien » (moments + renvois vers les exercices, triés par heure).

Invariants :
- Une réponse suggérée n'est **jamais** une `interview_answer` ; dans un exercice elle n'existe que comme ligne « À dire — suggérée par Copilote … pas ce que tu as dit ».
- Une suggestion est rangée à **un seul** endroit : sur l'exercice si son déclencheur tombe dans une question, sinon dans `interview_suggestion`.
- La consigne cite la question telle que reconnue ; seul le titre est en mots propres.
- Un point du compte rendu dont l'extrait n'est pas retrouvé dans la transcription est **jeté** à l'import, raison dans l'aperçu.
- Le brouillon d'e-mail de suivi de Copilote n'est pas importé en v1.

## Outil MCP d'import (à implémenter)

`importer_transcription` (écriture confirmée par `confirmer()`, une seule unité d'annulation 7 jours, qui défait aussi les exercices créés via `ENFANTS_EXERCICE`) :
- Entrée : `entretien_id` (ou les champs d'`ajouter_entretien`), `export` = le JSON Copilote tel quel (ou `fichier` en stdio), et **`questions`** = le découpage question par question proposé par le client (Claude lit la transcription) : `[{titre, sujet, replique_question[], de_replique, a_replique, relances[]}]` + `moments` pour le reste (`pitch` / `close` / `small_talk`). L'export Copilote ne découpe pas lui-même : chaque indice est vérifié (il existe, les plages ne se chevauchent pas, une question cite au moins une réplique de l'intervieweur), sinon refus avec la raison.
- Le plan est **pur** (`lib/interviews/transcript-import.ts`) : il produit, pour chaque question, exactement l'entrée d'`ajouter_exercices` (`ExerciseFields` + espace) et celle d'`ajouter_reponse`, puis les répliques avec leur `exercise_id` ; l'écriture passe par `insertExercise` / l'insertion de réponse existantes. Partagé app ↔ MCP par un `sync:` à empreinte.
- Aperçu (rien d'écrit) : « 3 séances, 242 répliques (67 masquées comme bruit), un trou de 20 min (12:31 → 12:52), **3 exercices** (*How do you measure throughput?* — sans suggestion ; *Inference parameters…* — 1 suggestion ; *Do you have any questions for us?* — 1 relance, 2 suggestions), 2 moments hors questions, 5 suggestions hors questions, 7 points clés (7 extraits retrouvés) ». Puis `confirme: true`.
- Rejouable : `import_key` = id de session Copilote + position (répliques) / + `titleKey` (exercices) ; un exercice au même titre déjà présent n'est pas recréé (règle d'`ajouter_exercices`), ses répliques y sont rattachées.
- Lecture : `entretien` rend déjà les exercices ; il rendra en plus le compte rendu et les moments ; `transcription_entretien(id, exercice?, chercher?)` rend les répliques brutes par page.
- Côté app : « Importer une transcription » sur la fiche (dépôt du JSON), même plan, même aperçu ; les exercices apparaissent aussitôt dans Entraînement (espaces technique / fit), comme ceux du 27/10.

## Glossaire à reporter dans `CONTEXT.md` une fois les choix faits

Transcription · Séance retranscrite · Réplique (≠ Tour, qui est une vue) · Répliques brutes (celles d'un exercice) · Question posée (= un exercice « Question orale » d'un entretien ; une relance n'en ouvre pas un autre) · Moment (ce qui n'est pas une question) · Trou · Point du compte rendu · Extrait · Réponse suggérée (≠ Réponse, ≠ Réponse modèle). Conflit à trancher : « copilote » désigne déjà dans `CONTEXT.md` le copilote de candidature de Kairo (retiré le 03/12) ; ici Copilote est l'app d'écoute, une source externe. À l'écran on écrit « Copilote » comme nom propre de source ; dans le code, `source = 'copilote'` n'a rien à voir avec `lib/copilot*` (supprimé).

## Étapes suivantes

1. Ben choisit dans le labo (1·E recommandée après son retour du 11/12), colle l'export Markdown → consigner ici.
2. Migration + tests SQL (Postgres local, deux comptes, paywall) → Cowork l'applique.
3. Plan d'import pur + tests (fixture = l'export Infosys anonymisé) → outil MCP + bouton d'import.
4. Fiche : rendu choisi (composants dans `components/interviews/`), Playwright 1440/390, puis import réel de l'entretien Infosys.

Critère de fin : l'entretien Infosys importé en prod par l'outil MCP, affiché selon les choix de Ben, Notes rendues à leur usage ; CI MCP verte, vérif locale App (tsc, eslint, tests, build) écrite dans la PR.
