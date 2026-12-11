#!/usr/bin/env bash
# Signale les citations `PRELAUNCH-AUDIT-*.md` / `PROMPT-*.md` par nom nu (sans chemin)
# dans les fichiers suivis, quand le fichier existe réellement dans
# docs/audits/prelaunch/ ou docs/archive/prompts/ (donc plus à la racine).
# Ces deux dossiers ne sont pas versionnés : en CI, ils sont absents et le
# script ne signale rien (rouge seulement en local, avec les fichiers présents).
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

status=0

while IFS=: read -r file line match; do
  name=${match#\`}
  name=${name%\`}

  target=""
  if [[ "$name" == PRELAUNCH-AUDIT-*.md ]]; then
    target="docs/audits/prelaunch/$name"
  elif [[ "$name" == PROMPT-*.md ]]; then
    target="docs/archive/prompts/$name"
  fi

  if [[ -n "$target" && -f "$target" ]]; then
    echo "$file:$line cite \`$name\` (nom nu) alors que le fichier est maintenant dans $target"
    status=1
  fi
done < <(git grep -noE '`(PRELAUNCH-AUDIT-[^`/]+\.md|PROMPT-[A-Z][^`/]+\.md)`' -- . ':(exclude)scripts/docs/check-local-refs.sh')

exit "$status"
