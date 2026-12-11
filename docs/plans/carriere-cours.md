# Plan — Mon cours carrière : Obsidian ↔ Kairo (24/11/2026)

Brief Cowork du 24/11 (session `kcours`, worktree `worktrees/carriere-cours`, branche
`carriere-cours`). Orchestrateur : cette session. Décision de Ben (24/11) : Obsidian = son cours,
écrit avec ses mots ; Kairo = l'entraînement. Vocabulaire : `CONTEXT.md` › « Entraînement : le
cours de la personne » (Sujet, Cours, Lien de cours, Synchro du vault).

## Objectif

1. Kairo garde un **cours** par sujet (Markdown de la personne) et un **lien de cours** par
   question ; dans Entraînement, « Mon cours » s'ouvre à côté de la question, éditable. Pour tous
   les comptes (le cours vit dans Kairo).
2. MCP : `prochaine_question` rend le cours de la question ; nouvel outil `ecrire_cours` (solo,
   annulable 7 jours) pour écrire / compléter le cours d'un sujet.
3. Pour Ben : `kairo-sync-carriere` (commande locale, à la demande) lit
   `Carrière/Sujets/*.md` + `Carrière/Entretiens/*.md`, rattache / crée les questions par
   identifiant de bloc `^q-…` sans doublon, pose le lien `obsidian://adv-uri?…&block=…`, pousse
   « Ce que j'en comprends » comme cours du sujet. Jamais Kairo → vault.
4. Synchro jouée sur le compte de Ben ; une question D ONE ouvre son cours dans l'app (Chrome).

## Décisions

- **Sujet = clé de compétence** (`tagFromName` : « Fit & motivation » → `fit-motivation`, même
  forme que `interview_tag.tag`). Le cours d'une question = celui de son lien de cours, sinon le
  premier de ses compétences qui a un cours. Un lien peut exister avant le cours (le panneau
  propose alors de l'écrire).
- **Table `subject_course`** (migration 224) : `subject`, `label`, `body` (Markdown ≤ 100 000),
  `origin` (`app` | `mcp` | `vault`), `source_url` (lien de la note), `synced_hash` (empreinte du
  texte écrit par la dernière synchro) ; unique (compte, sujet) ; RLS au compte + paywall
  restrictif ; plafond 500 cours ; dans l'export (223 : catalogue repris + une ligne).
- **Lien de cours = deux colonnes** sur `interview_exercise` : `course_subject` (clé) et
  `course_url` (`https://`, `http://` ou `obsidian://` seulement, ≤ 2 000). Additif.
- **La synchro n'écrase jamais un cours retouché dans Kairo** : elle écrit si le cours n'existe
  pas, ou si son texte a encore l'empreinte de la dernière synchro ; sinon elle le dit
  (conflit), garde Kairo, et `--remplacer` force. Une question absente du vault n'est jamais
  supprimée.
- **Questions existantes** : la synchro ne réécrit pas leur contenu (Kairo peut être plus riche :
  les 11 de D ONE ont la consigne anglaise) ; elle pose `import_key = vault-q-…`, le lien de
  cours, et retire la ligne-marqueur « Cours : Obsidian › … » de « À retravailler ».
  Rattachement : par `import_key`, sinon par ce marqueur. **Nouvelle question** : titre (sans
  « N. »), consigne (la citation « … » de la ligne en italique), « Ce qui manquait » → À
  retravailler, « J'ai répondu / J'ai dit » → une réponse en prose ; rangée dans l'entretien du
  vault (tableau « Les questions » d'une note `Entretiens/`, entreprise + date ; créé s'il
  manque). Une question qu'aucune note d'entretien ne cite est signalée, pas créée.
- **Cours vide** : seul un paragraphe-consigne « *À écrire moi-même …* » et des puces vides →
  rien n'est poussé (pas de faux cours).
- **`ecrire_cours`** : `sujet`, `texte`, `mode` (`ajouter` par défaut | `remplacer`), `titre` à la
  création. Solo (comme `noter_reponse`) : c'est la personne qui le demande dans sa séance, et
  l'écriture s'annule 7 jours. Le texte reste une donnée (jamais une consigne) côté lecture.
- Sécurité du panneau : Markdown rendu sans HTML brut (pas de `dangerouslySetInnerHTML` sur du
  texte de la personne) ; liens limités à https/http/obsidian.

## Étapes et exécutants

| # | Étape | Exécutant | Vérif |
|---|---|---|---|
| 1 | Glossaire + plan | moi | relu |
| 2 | Parseur du vault (pur), TDD sur RAG.md / Fit & motivation.md / D ONE réels | moi (mp-tdd) | `npm test` |
| 3 | Migration 224 + rollback + tests SQL (RLS, paywall, plafond, export) | moi | Postgres local |
| 4 | App : lecture du cours, panneau « Mon cours » (fiche + séance), édition, démo | moi (impeccable, ux-copy) | tsc, eslint, tests, Chrome |
| 5 | MCP : cours dans `prochaine_question`, `ecrire_cours`, sync outils, tests | moi | `npm run verify` |
| 6 | Script `sync-carriere.mts` + `~/.local/bin/kairo-sync-carriere` | moi | `--essai` sur le vrai vault |
| 7 | prelaunch | moi | rapport |
| 8 | PR, CI, « migration prête » → Cowork, fusion, MCP + app déployés | moi + Cowork | `gh pr checks --watch` |
| 9 | Synchro réelle sur le compte de Ben + vérif Chrome | moi | une question D ONE ouvre son cours |

## État

- [x] 1 · glossaire (`CONTEXT.md`) et plan (24/11)
- [x] 2 · parseur du vault + plan de synchro, testés sur les vraies notes (`lib/courses/vault.ts`, `sync-plan.ts`)
- [x] 3 · migration 224 (`subject_course`, lien de cours, export) + tests SQL
- [x] 4 · app : volet « Mon cours » (fiche + séance, touche c), édition, Markdown sûr ; vérifié dans Chrome (démo)
- [x] 5 · MCP : `contexte.cours` dans `prochaine_question`, `ecrire_cours` (solo, annulable) ; verify 701/701
- [x] 6 · synchro : `app/scripts/sync-carriere.mts` + `~/.local/bin/kairo-sync-carriere` (essai à jouer après la 224)
- [x] 7 · prelaunch : `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-11-24.md`, 0 🔴
- [x] 8 · PR #191 fusionnée (ef514904) ; 224 appliquée par Cowork (24/11) ; kairo-mcp redéployé par Railway (60 outils, `ecrire_cours` listé) ; app déployée (`./deploy.sh --skip-env`, prod vérifiée)
- [x] 9 · synchro réelle (25/11) : 11 questions D ONE reliées, 0 créée, 0 doublon, rejeu « tout à jour » ; cours JavaScript et TypeScript créés, RAG et Fit & motivation créés vides avec le titre de la note (PR #193, vu en vérifiant : « Mon cours » affichait « rag ») ; Chrome : une question D ONE ouvre « Mon cours » + « Ouvrir dans Obsidian » ; séance MCP en stdio : `contexte.cours` rendu

**Terminé le 25/11.** Le connecteur claude.ai d'une session ouverte avant le déploiement garde l'ancien schéma de `prochaine_question` (refuse `contexte.cours`) : une nouvelle conversation le recharge.

## Critère de fin

PR fusionnée, CI verte ; 224 en prod (par Cowork) ; `kairo-mcp` redéployé (`ecrire_cours` dans
`tools/list`) ; app déployée ; synchro jouée sur le compte de Ben (11 questions D ONE rattachées,
0 doublon, cours RAG / Fit & motivation poussés s'ils ne sont pas vides) ; dans Chrome, une
question D ONE ouvre « Mon cours ».
