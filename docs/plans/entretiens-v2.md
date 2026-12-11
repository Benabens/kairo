# Plan — Entretiens v2 + Veille compétences + moteur d'entraînement (16/11/2026)

Brief Cowork du 16/11 (session `kentr`, worktree `worktrees/entretiens-v2`). Orchestrateur : cette
session. Critère de fin vérifiable en bas.

## Objectif

1. **Trois espaces nets** dans l'entraînement : *Entretien technique*, *Entretien fit*, *Code*.
   Chaque question existante reclassée (migration de données) ; une règle range les nouvelles,
   quel que soit le chemin d'écriture (app, MCP, import). Préparation gardée, et éditable par le
   MCP sans jamais confondre « vérifié » et « non officiel ».
2. **Leviers › Veille compétences** : un post LinkedIn = une fiche (résumé, compétences citées,
   source, date) ; vue « les plus citées » ; ajout par le MCP ; import initial depuis le vault.
3. **Moteur d'entraînement** à répétition espacée, piloté depuis Claude (ou ChatGPT) par le MCP :
   `prochaine_question` → réponse orale dans la conversation → `noter_reponse` (1-4 + retour) →
   le moteur planifie le retour ; `ou_j_en_suis` + la même vue dans l'app.

## Décisions (tranchées ici)

- **FSRS-6, pas SM-2.** Raisons : (1) il modélise l'oubli réel (stabilité, difficulté,
  rappelabilité) et gère proprement une révision en retard ou en avance — Ben ne révisera pas tous
  les jours, SM-2 traite un retard de 3 semaines comme un retard d'un jour ; (2) pas d'« ease
  hell » (le facteur de facilité de SM-2 qui s'effondre après quelques échecs et bloque la carte
  en intervalles courts) ; (3) mêmes 4 notes que demandées (À revoir / Difficile / Bien / Facile) ;
  (4) sur le banc public d'open-spaced-repetition, FSRS prédit nettement mieux le rappel que SM-2,
  donc moins de révisions pour la même rétention. Paramètres par défaut de FSRS-6 (21 poids), sans
  optimisation par compte (il faut ~1 000 révisions) ; rétention visée 0,9 ; mode « long terme »
  (pas d'étapes en minutes : on révise en jours) ; intervalle maximal 365 j (horizon d'une saison
  de recrutement) ; pas de « fuzz » (déterministe, testable).
  **Implémentation maison, pure** (`app/src/lib/training/fsrs.ts`, ~120 lignes) plutôt que la
  dépendance `ts-fsrs` : la 6.0 exige Node ≥ 24 et le MCP tourne en Node 22. Parité prouvée par
  des vecteurs de référence générés depuis `ts-fsrs` 6.0.0 (tests).
- **Le jour, pas l'heure** : le moteur reçoit la date locale du compte (`AAAA-MM-JJ`) ; une
  question est « à revoir » quand son jour de retour est passé ou aujourd'hui.
- **Journal de passages, pas d'état mutable** : `training_review` (append-only) garde chaque
  note avec l'état FSRS qui en sort ; l'état courant d'une question = son dernier passage.
  Annuler une note = supprimer ce passage (l'état d'avant revient de lui-même).
- **Écritures d'entraînement « solo »** : `noter_reponse` ne demande jamais de confirmation
  (sinon une séance de 20 questions = 20 accords). Annulable 7 jours (`annuler`), privée au compte,
  ne touche rien d'autre. Marqueur explicite `solo` sur la définition de l'outil, avec sa raison
  écrite (comme `SANS_JETON`) ; le test du registre refuse un outil solo sans jeton d'annulation.
  Les autres écritures (veille, préparation) gardent la règle commune (confirmation, ou le réglage
  « sans confirmation » de la session `mcp-solo`, migration 220).
- **Espace = colonne posée par la base** (`interview_exercise.space`), règle SQL unique dans un
  déclencheur (couvre app, MCP, import) : code d'abord (matériau de code et format non oral), puis
  fit (règle « comportementale » déjà écrite dans `lib/questions/tags.ts`, portée en SQL), sinon
  technique. La personne peut déplacer une question (`space_by = 'person'`, jamais réécrit).
- **Questions vues en vrai** (catalogue public, dans le dépôt) : problèmes que des candidats
  disent avoir eus chez une firme, chacun avec source, date de lecture et citation ≤ 25 mots ;
  lien vers la plateforme ; résumé dans nos mots (jamais l'énoncé copié). Validé comme le
  catalogue de préparation. Ordre du mode code : mes exercices à revoir → mes exercices jamais
  travaillés → catalogue de la firme visée.
- **Préparation par le MCP** = couche PRIVÉE par compte (`prep_entry`), jamais le catalogue
  public. « Officiel » seulement si la source est sur un domaine officiel déjà connu de la fiche
  de l'entreprise ; sinon rangé « D'après des retours de candidats », et l'outil le dit.
- **Veille** : `skill_post` par compte ; compétences normalisées avec le vocabulaire des
  questions (`normalizeTag`) pour relier « les plus citées » à « tes questions sur ce sujet ».
- Navigation : une seule sous-navigation pour Entretiens et Entraînement (Mes entretiens |
  Où j'en suis · Entretien technique · Entretien fit · Code · Préparation) ; adresses
  `/entrainement/{technique,fit,code}` ; `/entrainement` = Où j'en suis ; la liste de toutes les
  questions passe à `/entrainement/questions`.
- **Les notes 1-4 remplacent les trois marques manuelles** (À revoir / En cours / Maîtrisée de la
  195) dès qu'une question a un passage : l'état vient du moteur (dû ou fragile → à revoir,
  en apprentissage → en cours, stable → maîtrisée). Sans passage, la marque manuelle reste.

## Étapes et exécutants

| # | Étape | Exécutant | Vérif |
|---|---|---|---|
| 1 | Glossaire (`CONTEXT.md`) | moi | relu |
| 2 | Moteur FSRS + choix de la prochaine question, tests d'abord (mp-tdd) | moi | `npm test` |
| 3 | Migration 221 (espace + règle + rattrapage, `training_review`, `skill_post`, `prep_entry`, RLS, paywall, plafonds) | moi | Postgres local (`embedded.sh`) + tests SQL |
| 4 | Catalogue « vues en vrai » (recherche sourcée) | sous-agent Sonnet + Exa | citations re-vérifiées par moi (script) |
| 5 | Inventaire des posts LinkedIn du vault | sous-agent Sonnet | relu |
| 6 | App : données + pages (espaces, Où j'en suis, notes 1-4, Veille, ajouts de préparation) | moi (skills UI) | tsc, eslint, tests, build, Chrome 1440/390 |
| 7 | MCP : 6 outils + copies générées + tests + docs | moi (+ codex pour tests mécaniques si utile) | `npm run verify` |
| 8 | Aide Claude (`/aide/claude`) : outils + exemple de séance | moi | navigateur |
| 9 | Import du vault + note `ressources/` | moi | lecture en prod |
| 10 | prelaunch | moi | rapport `docs/audits/prelaunch/PRELAUNCH-AUDIT-2026-11-16-entretiens-v2.md` |
| 11 | PR, CI, migration en prod, déploiement app, redéploiement MCP, vérif navigateur | moi | `gh pr checks`, prod |

Attentes (CI, déploiement) dans la session (`gh pr checks --watch`) ; pas de réveil interne
(règle du 16/11 : Cowork relance). État tenu à jour ci-dessous pour une reprise.

## État

- [x] Plan, glossaire
- [x] Moteur (TDD, 17 tests, parité ts-fsrs) · [x] 221 écrite + testée en local (11 tests + garde-fous paywall/safeupdate 63 verts)
- [x] Catalogue vu en vrai : 52 questions sourcées (6/6 sources revérifiées, citations mot pour mot)
- [x] MCP : 6 outils + `mes_ajouts` + `espace` d'`ajouter_exercices`, marqueur `solo`, `sync:training`, ci-mcp chemins, `npm run verify` 661/661 (16/11)
- [x] app (16/11) : espaces, Où j'en suis, séance notée 1-4 + annuler, vues en vrai, fiche (note + espace), Veille, « Tes ajouts » en préparation ; tsc/eslint verts, 1395 tests ; Chrome 1440 + Playwright 390 (démo en mémoire : séance de 10 jouée, veille ajout/filtre/retrait/annuler)
- [x] aide (`/mcp#entrainement` après le rebase du 17/11 : `/aide/claude` remplacée par `/mcp` dans main, #177) · [x] build + verify MCP final (664/664) · [x] note du vault · [x] prelaunch (0 🔴, confidentialité corrigée)
- [x] PR #178 : CI · MCP verte ; rejoué en local : app 1395/1395 + build, base 892 (toutes migrations depuis zéro), ruff vert, scraper 3543 (3 échecs `test_registry` déjà sur main)
- [x] **221 en prod** (17/11 ~11 h, appliquée par Cowork, version `221` au registre) : revérifié — 3 tables avec RLS + `paywall` restrictif, colonne `space`, déclencheur `interview_exercise_space`, 37 exercices rangés 16 code / 2 fit / 19 technique. La 220 y est aussi, sous la version `20261116192251`.
- [x] **Rebase sur main** (#176, #177, #179) : `core/confirmation.ts` et `engine.ts` fusionnés (le réglage « sans confirmation » de main + le marqueur `solo` : une écriture solo ne passe ni par `confirme` ni par le mode `aucune`, test ajouté) ; `/aide/claude` supprimée dans main → section « S'entraîner avec ton assistant » portée dans `/mcp` (`lib/mcp/guide.ts`, aussi dans `/mcp.md`), consentement (`MCP_CAN`) complété ; `sync:mcp-tools` (56 outils HTTP). Rejoué : verify MCP 679/679, app 1414/1415 (1 sauté) + build, tests SQL 221 + paywall + safeupdate sur toutes les migrations depuis zéro.
- [x] **Fusion** : PR #178 squashée (`07d812d1`), CI · MCP verte.
- [x] **`kairo-mcp`** redéployé par Railway depuis main (SUCCESS 10:20 UTC) : le serveur HTTP démarre avec **57 outils** (51 avant).
- [x] **App** : `./deploy.sh --skip-env` depuis un worktree propre sur `07d812d1` ; contrôles du script verts (redirections, légal, webhook, dub1).
- [x] **Import du vault** : 6 fiches `skill_post` (origine `vault`, clé `note#^bloc`) sur le compte du propriétaire ; 5 posts écartés selon les règles de la note (sans compétence, gouvernance, rôles, un cours, une offre d'outil). Note du vault : section « 📥 Déjà dans Kairo » remplie.
- [x] **Vérifié en prod** : Chrome sur `/entrainement` (Où j'en suis), `/entrainement/{technique,fit,code}` (19 / 2 / 16), `/leviers/veille` (6 fiches, 50 compétences, filtre « évals » → 2), `/mcp#entrainement` ; console sans erreur. **Séance MCP réelle** (serveur construit sur main, transport stdio, compte réel) : `tools/list` avec les 6 outils → `prochaine_question` (une vraie question de code) → `noter_reponse` 3 « Bien » → revient le 20/11 → `ou_j_en_suis` (code : 1 en cours) = même chiffre dans l'app → `annuler` → état d'avant revenu (0 passage en base).

**Chantier terminé le 17/11.** Suites (hors chantier) : export des données à jour de toutes les tables par compte (🟠 2 du prelaunch, antérieur) ; « éval » et « évals » comptent à part dans « les plus citées » (pas de singulier dans `normalizeTag`) ; vues en vrai à enrichir au fil des firmes visées ; CheckVibe / `impeccable detect` sur l'URL de prod par Ben.

## Critère de fin

- PR(s) fusionnées, CI verte (`gh pr checks --watch`) ;
- 221 appliquée en prod (`supabase migration list --linked`), les 37 exercices de prod rangés
  (16 code, 2 fit, 19 technique attendus) ;
- `kairo-mcp` redéployé, `tools/list` en prod contient les nouveaux outils ;
- app déployée : `/entrainement/technique|fit|code`, Où j'en suis, Leviers › Veille vus dans
  Chrome ; une séance réelle `prochaine_question` → `noter_reponse` → `ou_j_en_suis` jouée ;
- fiches de veille importées du vault visibles en prod.

## Risques

- Sessions parallèles : `mcp-solo` (220, `core/confirmation.ts`) et `mcp-page` (`/mcp`, liste
  d'outils générée) touchent les mêmes fichiers → rebase sur main juste avant de pousser,
  `npm run sync:mcp-tools` si leur script est fusionné.
- Fusion bloquée par le classifieur (vécu le 20/10 et le 02/11) → préparer, puis rendre la
  commande exacte.
