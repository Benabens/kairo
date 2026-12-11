# Audit du harnais — 11/12/2026

Chantier « audit du harnais » (même jour que Cortex). Point de départ : 24 worktrees (9 sans
`AGENTS.md`/`CLAUDE.md`, 15 avec copies périmées), `main` non protégée, adresse perso de Ben dans
20 fichiers suivis, CI · App/Scraper/Bout en bout désactivées à la main depuis le 08/11. Quatre PR
déjà fusionnées avant ce rapport : #249 (ci-minutes-flaky), #251 (agents-source-unique), #252
(repo-securite), #253 (racine-rangement). Détail de chacune : `gh pr view <n>`.

## Constats, par gravité

Fuite de secret réelle : 0, vérifié par cette session (gitleaks sur HEAD, détail § Corrigé) — pas
un point faible, retiré du tableau.

| Constat | Gravité | État | PR |
|---|---|---|---|
| Push direct sur `main` possible (aucun garde-fou) | Haute | **Partiel** : ruleset GitHub actif (corrigé) ; garde locale réparée par cette PR mais **toujours posée à la main** (voir § Reste) | #252, cette PR |
| Adresse perso de Ben dans 20 fichiers suivis (HEAD) | Haute | **Corrigé en HEAD** ; **reste dans l'historique git** (3 030 occurrences, vérifié) | #252 |
| CI · App / Scraper / Bout en bout éteintes à la main | Moyenne | **Reste** : décision de Ben (voir § Reste) | — |
| `scripts/git-hooks/install.sh` échoue depuis la racine du dépôt principal | Moyenne | **Corrigé par cette PR** (test rouge → vert) | cette PR |
| Bypass admin du ruleset « Protection main » | Moyenne | **Reste**, assumé (voir § Reste) | #252 |
| Worktrees : `AGENTS.md` périmé ou absent | Moyenne | **Corrigé**, 0 worktree non conforme (vérifié) | #251 |
| `codex exec` : lecture réelle d'`AGENTS.md` non vérifiée en conditions réelles | Basse | **Reste** (catalogue de modèles indisponible côté compte le 11/12) | #251 |
| Racine du checkout principal polluée (66 fichiers non suivis) | Basse | **Corrigé**, 0 fichier restant (vérifié) | #253 |
| CI · MCP : trou de `paths` (12 fichiers non couverts) | Basse | **Corrigé**, témoin ajouté | #249 |
| Worktrees anciens non fusionnés | Info | Listés, **rien supprimé** (hors périmètre de cette tâche) | — |

## Corrigé — preuve vérifiée par cette session

- **Gitleaks sur HEAD** (`gitleaks detect --redact --no-banner -v`) : `2455 commits scanned` …
  `no leaks found`.
- **Adresse perso retirée de HEAD, pas de l'historique** : les fichiers suivis actuels ne la
  contiennent plus (#252) ; `git log --all -p | grep -c "<adresse perso de Ben>"` → **3 030**
  occurrences dans l'historique. Réécrire l'historique (filter-repo/BFG) est une action
  irréversible pour tout clone existant : décision de Ben, non faite.
- **Worktrees conformes** : `./scripts/worktrees/agents-link.sh check` → `0 worktree non
  conforme.`
- **Racine rangée** : `scripts/docs/check-local-refs.sh` → aucune sortie (rien à signaler).
- **Dépôt privé** : `gh api repos/Benabens/kairo -q '.private'` → `true`.
- **Ruleset GitHub actif** : `gh api repos/Benabens/kairo/rulesets` → un ruleset « Protection
  main », `enforcement: active`, règles `deletion` + `non_fast_forward` + `pull_request`.

## Corrigé par cette PR : `scripts/git-hooks/install.sh`

Bug confirmé en conditions réelles : lancé depuis la racine du checkout principal (pas depuis un
worktree), `git -C "$HERE" rev-parse --git-path hooks` rend un chemin **relatif** à `$HERE`
(`../../.git/hooks`) dès que le dépôt a au moins un worktree lié — `install` le résout alors contre
le `cwd` de l'appelant (la racine), pas contre `$HERE`, et échoue (`No such file or directory`).
Depuis un worktree, la même commande rend déjà un chemin absolu : le bug ne touchait que le
checkout principal.

Correction : résoudre `HOOKS_DIR` en absolu (`cd` dans le résultat de `rev-parse --git-path hooks`
puis `pwd`), quel que soit le `cwd` de l'appelant.

Test (`scripts/git-hooks/test-install.sh`, TDD, dépôt jetable sous `mktemp -d`, jamais le dépôt
réel) : crée un dépôt + un worktree, lance `install.sh` depuis la racine PUIS depuis le worktree,
vérifie que `pre-push.local` est posé dans le dossier hooks **commun** dans les deux cas, et que ce
hook refuse `refs/heads/main` (stdin simulé) tout en laissant passer une autre branche.
- **Rouge** (avant correction) : `ÉCHEC : install.sh a échoué depuis la racine du dépôt
  principal`.
- **Vert** (après correction) : `OK : install.sh pose pre-push.local depuis la racine et depuis un
  worktree, le hook refuse main`.
- Rejoué en conditions réelles depuis `~/Projects/kairo` (checkout principal, pas le dépôt
  jetable) : succès, `HOOKS_DIR` résolu en `/Users/.../kairo/.git/hooks`, fichier déjà présent
  identique (idempotent, aucune mutation de contenu).

## Reste — qui décide

- **Garde anti-push locale toujours manuelle** : `scripts/git-hooks/install.sh` fonctionne
  maintenant depuis la racine ET depuis un worktree (corrigé par cette PR), mais rien ne l'appelle
  automatiquement — `scripts/worktrees/post-checkout.hook.sh` (posé par `install-hooks.sh`) ne pose
  que le lien `AGENTS.md` → `CLAUDE.md`, jamais `pre-push.local` (vérifié : aucun script, hook ou CI
  n'appelle `scripts/git-hooks/install.sh`, hors les fichiers de ce chantier). Un worktree ou un
  clone neuf n'a donc le garde-fou local que si quelqu'un lance `install.sh` à la main. Le filet
  réel contre un push direct sur `main` reste le ruleset GitHub (corrigé, actif) — sans lui, ce
  trou serait complet. Câbler `install.sh` dans `post-checkout.hook.sh` est un changement de
  comportement partagé par tous les worktrees : **décision de la boucle**, pas faite par cette
  session pour rester dans le périmètre du brief (corriger le bug, pas câbler l'automatisation).
- **CI · App (≈ 400 min/mois), Scraper (≈ 140), Bout en bout (≈ 200)** désactivées à la main depuis
  le 08/11 : total avec l'existant ≈ 880 min/mois si rallumées, sous le quota gratuit (2 000
  min/mois) d'après la mesure de #249 — **décision de Ben**, pas prise par cette session.
  « E2E · parcours payant » est techniquement `active` dans GitHub mais chaque run termine en 6-9 s
  sans jouer le parcours réel (`gh run list --workflow="E2E · parcours payant"`) : il attend la clé
  Stripe de test de Kairo (`docs/plans/analytics-hygiene.md`), pas un vrai test de bout en bout.
- **Adresse perso de Ben dans l'historique git** (3 030 occurrences) : réécrire l'historique casse
  tout clone existant (Mac de Ben, autres worktrees) — décision de Ben.
- **Bypass admin du ruleset « Protection main »** : `bypass_actors` autorise le rôle admin du dépôt
  à passer outre (`gh pr merge --admin` reste possible). C'est voulu (évite un blocage en cas
  d'urgence) et documenté dans #252 ; laissé tel quel, pas un oubli.
- **`codex exec` et la lecture réelle d'`AGENTS.md`** : non vérifiée en conditions réelles (erreur
  de catalogue de modèles côté compte au moment de #251, plusieurs tentatives puis abandon). Le
  comportement documenté reste une hypothèse plausible (vérification par nom de fichier), pas une
  preuve empirique.
- **Worktrees anciens non fusionnés** : `git worktree list` en compte 28 au 11/12. Aucun n'a été
  touché ni supprimé par cette tâche (hors périmètre, risque de perdre le travail d'une autre
  session).

## Skills

- `mp-tdd` : invoquée avant d'écrire le test de `install.sh` — rouge (`ÉCHEC : install.sh a échoué
  depuis la racine du dépôt principal`) avant la correction, vert après.
- `mp-code-review` : invoquée sur le diff avant de pousser.
- `security-review` : invoquée avant de pousser (diff limité à un script shell + de la doc, pas de
  surface applicative nouvelle).
