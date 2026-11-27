# Plan — « Mes compétences » (26/11/2026)

Brief Cowork du 26/11 (session `kcomp`, worktree `worktrees/competences`, branche `competences`).
Orchestrateur : cette session. Feature PRODUIT pour tous les abonnés ; la synchro du vault reste le
cas de Ben. Vocabulaire : `CONTEXT.md` › « Entraînement : le cours de la personne ».

## Objectif

1. Une page (nom à valider, ux-copy) : la liste des **sujets** de la personne — **compétences**
   (RAG, TypeScript, Fit / comportemental…) et **projets** (Kairo, Biosynex : ce qu'on en dit en
   entretien). Une page par sujet : son cours (Markdown, éditable en place) + ses **ajouts datés**,
   les questions qui le touchent (état de répétition espacée), les entretiens où il est tombé, les
   lignes de CV liées. Le volet « Mon cours » de l'Entraînement mène à cette page.
2. Les questions portent leur compétence : les 11 de D ONE (7 RAG, 4 Fit / comportemental) sur le
   compte de Ben en prod ; la synchro du vault pose la compétence d'après le sujet de la note.
3. MCP : créer un sujet, le relier à des questions (`ajouter_exercices` accepte des compétences),
   ajouter au cours un ajout daté (solo, annulable) ; `prochaine_question` / `ou_j_en_suis` lisent
   ces sujets (libellés de la personne, filtre par compétence, ajouts dans `contexte.cours`).
4. Synchro du vault : `CV/* — prépa entretien.md` → sujets de type projet.

**Critère de fin** : PR fusionnée, CI verte, migration en prod (Cowork), MCP redéployé, app
déployée, compétences posées sur les 11 questions D ONE, synchro jouée, page ouverte dans Chrome.

## Décisions (modèle de domaine)

- **Sujet = une clé de compétence** (forme `interview_tag.tag`), comme en 224. Deux sortes :
  `skill` (compétence) et `project` (projet). Les sujets d'une question = ses compétences
  (`interview_tag` + propositions des règles) ; un projet se relie à une question de la même façon.
  La liste de la page = les sujets écrits (`subject_course`) ∪ les compétences de ses questions.
- **Cours** = le texte principal (un par sujet, `subject_course.body`), éditable en place ; la
  synchro du vault n'écrit que lui (règle `synced_hash` inchangée).
- **Ajout au cours** (nouveau, table `subject_course_entry`) : un morceau daté qui s'ajoute après
  coup (app ou Claude), jamais réécrit par la synchro, jamais fondu dans le cours. Pas « note »
  (réservé à la Note d'un passage et aux notes d'une question).
- **Ligne liée** (table `subject_cv_line`) : une ligne de Mon CV que la personne relie à un sujet.
  Jamais déduite.
- **Entretiens d'un sujet** : déduits (entretiens qui contiennent une de ses questions).
- **Fit** : « Fit & motivation » devient un autre nom de `behavioral` (« Fit / comportemental ») ;
  la 227 renomme la clé `fit-motivation` → `behavioral` partout où elle existe (cours, liens de
  cours, compétences), sans toucher au titre écrit par la personne.
- Libellé d'un sujet : celui de la personne (cours ou compétence créée) d'abord, sinon le
  vocabulaire. Même règle app et MCP.

## Étapes et exécutants

| # | Étape | Exécutant | Vérif |
|---|---|---|---|
| 1 | Plan + glossaire | moi (mp-domain-modeling) | relu |
| 2 | Labo UX 3 directions (vraies données de Ben), ouvert dans Chrome → « labo prêt » | moi (labo-ux, redesign-existing-projects, design-taste-frontend, impeccable, ux-copy) | captures |
| 3 | Migration 227 + rollback + tests SQL (RLS, paywall, plafonds, export, renommage fit) | moi | Postgres local |
| 4 | Modèle pur `lib/subjects/` (liste, page d'un sujet) TDD | moi (mp-tdd) | `npm test` |
| 5 | MCP : `creer_sujet`, `relier_sujet`, `ajouter_au_cours`, compétences dans `ajouter_exercices`, libellés/filtre dans `prochaine_question`/`ou_j_en_suis` | moi (mp-tdd) | `npm run verify` |
| 6 | Synchro : compétences posées + fiches projet `CV/* — prépa entretien.md` | moi (mp-tdd) | `--essai` sur le vrai vault |
| 7 | Page (direction choisie par Ben) + raccourci depuis « Mon cours » + sidebar | moi (impeccable) | tsc, eslint, tests, build, Chrome 1440/390 |
| 8 | prelaunch | moi | rapport |
| 9 | PR, CI, « migration prête » → Cowork ; fusion, MCP + app déployés | moi + Cowork | `gh pr checks --watch` |
| 10 | Prod : synchro réelle, compétences D ONE vérifiées, page ouverte dans Chrome | moi | requête + Chrome |

## État

- [x] 1 · plan + glossaire (26/11)
- [x] 2 · labo prêt (26/11) : `~/Documents/Claude/Projects/_labo/kairo-competences/lab/competences.html`
  (servi par `python3 -m http.server 8814` depuis `_labo/kairo-competences`). Reco envoyée : 1A + 2B +
  « Mes compétences » + fil daté. Choix de Ben (26/11 23h52) : **1A Carnet** (liste à gauche, sujet à droite), **2C Onglets** (en-tête
  avec l'état de répétition + S'entraîner, onglets Cours · Questions · Entretiens · Mon CV), nom
  **« Mes compétences »** (rubriques Compétences / Projets), ajouts en **fil daté** sous le cours.
- [x] 3 · migration 227 + rollback + tests SQL (45 verts, Postgres local, rejouée après retour arrière)
- [x] « Fit & motivation » = alias de `behavioral` (tags.ts, sync:training)
- [x] 5 · MCP : `ajouter_au_cours` (solo), `creer_sujet`, `relier_sujet`, `competences` dans `ajouter_exercices`,
  filtre `competence` + titres de la personne dans `prochaine_question` / `ou_j_en_suis`, ajouts dans
  `contexte.cours` ; `npm run verify` vert (727 tests). Guide /mcp, consentement, paquet OpenAI à jour.
- [x] 6 · synchro : compétences depuis la note, fiches `CV/* — prépa entretien.md` = projets ; essai à blanc réel :
  11 compétences à poser (7 rag, 4 behavioral), 3 projets à créer (Kairo, Biosynex, NanoSynex).
- [x] 7 · page `/competences` (carnet + onglets, fil daté, lignes de CV, nouveau projet), 1 487 tests app, build vert.
- [x] 8 · prelaunch : 0 🔴 (rapport local `PRELAUNCH-AUDIT-2026-11-27.md`, ignoré par git). PR #196, CI MCP verte
  (CI App / Scraper désactivées à la main depuis le 26/10 : équivalent lancé en local, vert).

**EN PROD le 27/11** : 227 appliquée par Cowork (11h27), #196 fusionnée (`6031f0af`), kairo-mcp redéployé
(63 outils), app déployée (`./deploy.sh --skip-env`, vérifications OK), synchro jouée : 11 questions D ONE = 7 rag +
4 behavioral, 0 `fit-motivation`, projets Kairo / Biosynex / NanoSynex créés, rejeu à vide. Page vérifiée dans Chrome
(/competences, /competences/rag, /competences/kairo, 0 erreur console).

~~migration prête : supabase/migrations/227_subjects.sql~~ (27/11) — à appliquer par Cowork. Ensuite : fusion #196,
MCP (Railway auto) + app (`./deploy.sh`), PUIS synchro réelle (jamais avant la 227 : `fit-motivation` resterait en double).

Seams des tests (mp-tdd, fixés par l'orchestrateur) : outils MCP par le monde factice
(`testing/training-db.ts`) ; fonctions pures `lib/subjects/`, `lib/courses/vault.ts`, `sync-plan.ts` ;
vocabulaire `tags.ts`.
