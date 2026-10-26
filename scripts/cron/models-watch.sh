#!/usr/bin/env bash
# Veille des modèles Claude (docs/MODELS.md) — chaque lundi sur Railway (service
# kairo-models-watch, scripts/cron/Dockerfile.models-watch), à la main par le workflow
# models-watch.yml. Lancé à la racine d'un checkout du dépôt, avec uv, git et gh.
#
#   scripts/cron/models-watch.sh            # la veille
#   scripts/cron/models-watch.sh --renote   # la PR de bascule périme les notes de l'ancien modèle
#
# Demande la liste des modèles à l'API Anthropic et cherche, dans la ligne du modèle par
# défaut (scraper/scoring/models.py), un modèle plus récent :
#   - prix connu  → évaluation sur l'échantillon figé, puis une PR « Passer à <modèle> » ;
#   - prix inconnu → une issue « prix à renseigner », et rien d'autre.
# Déjà proposé (issue, PR ou branche models/<id>) : rien n'est rouvert. Jamais de bascule sans PR.
#
# Requis : ANTHROPIC_API_KEY (sans elle la veille sort en ERREUR : une veille qui ne tourne
# pas ne doit pas passer pour « rien de neuf ») ; GH_TOKEN (issues, PR) ; un `origin` où
# pousser une branche.
set -euo pipefail
cd "$(dirname "$0")/../.."

RENOTE=""
[[ "${1:-}" == "--renote" ]] && RENOTE="--renote"

OUT=$(mktemp)
trap 'rm -f "$OUT"' EXIT
(cd scraper && GITHUB_OUTPUT="$OUT" uv run --frozen python models_watch.py check)
get() { sed -n "s/^$1=//p" "$OUT" | tail -n 1; }
ACTION=$(get action)
TITLE=$(get title)
CANDIDATE=$(get candidate)
CURRENT=$(get current)

case "$ACTION" in
  issue)
    existing=$(gh issue list --state all --search "\"$TITLE\" in:title" --json number -q '.[0].number')
    if [[ -n "$existing" ]]; then
      echo "Déjà signalé : issue #$existing."
      exit 0
    fi
    gh issue create --title "$TITLE" --body "L'API Models d'Anthropic annonce \`$CANDIDATE\`, plus récent que \`$CURRENT\` (modèle par défaut de la notation), mais il n'a pas de prix dans \`scraper/scoring/models.py\`.

À faire : lire sa ligne sur https://platform.claude.com/docs/en/about-claude/pricing (entrée, sortie, cache, palier éventuel, sortie maximale), l'ajouter à la table \`MODELS\`, fusionner. La veille suivante lancera alors l'évaluation et ouvrira la PR de bascule.

Tant que ce n'est pas fait, rien ne change : un modèle sans prix connu est refusé par le code."
    ;;
  evaluate)
    BRANCH="models/$CANDIDATE"
    if [[ -n "$(gh pr list --head "$BRANCH" --state all --json number -q '.[0].number')" ]]; then
      echo "Déjà proposé : une PR existe pour $BRANCH."
      exit 0
    fi
    if git ls-remote --exit-code --heads origin "$BRANCH" >/dev/null 2>&1; then
      # Branche poussée par une veille précédente dont la PR n'a pas pu être créée : on la crée.
      gh pr create --base main --head "$BRANCH" --title "$TITLE" \
        --body "PR ouverte par la veille des modèles. Rapport : \`docs/model-evals/$CANDIDATE.md\` (dans cette branche). Rien ne bascule tant qu'elle n'est pas fusionnée."
      exit 0
    fi
    (cd scraper && uv run --frozen python models_watch.py evaluate --candidate "$CANDIDATE" $RENOTE)
    git checkout -b "$BRANCH"
    git add scraper/scoring/models.py "docs/model-evals/$CANDIDATE.md"
    git commit -m "$TITLE — évaluation sur l'échantillon figé (veille des modèles)"
    git push origin "$BRANCH"
    {
      echo "PR ouverte par la veille des modèles : \`$CANDIDATE\` est plus récent que \`$CURRENT\` dans la même ligne et son prix est connu. Elle change \`DEFAULT_MODEL\` et garde valables les notes de l'ancien modèle (\`NOTES_KEPT_FROM\`) : rien n'est renoté, sauf option « renote ». **Rien ne bascule tant qu'elle n'est pas fusionnée.**"
      echo ""
      if [[ -n "${GITHUB_ACTIONS:-}" ]]; then
        echo "La CI ne se lance pas toute seule sur une PR ouverte par une Action : pousser un commit vide ou fermer / rouvrir la PR."
        echo ""
      fi
      cat "docs/model-evals/$CANDIDATE.md"
    } >"$OUT"
    gh pr create --base main --head "$BRANCH" --title "$TITLE" --body-file "$OUT"
    ;;
  *)
    echo "Rien à proposer."
    ;;
esac
