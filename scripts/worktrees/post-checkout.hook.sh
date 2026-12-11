#!/bin/bash
# Source versionnée du hook post-checkout (installé par install-hooks.sh). Partagé par
# tous les worktrees (le dossier hooks est commun au dépôt). Quand un worktree NEUF vient
# d'être créé (ancien HEAD = 0000…), pose le lien AGENTS.md -> CLAUDE.md pour ce worktree,
# via la copie de scripts/worktrees/agents-link.sh QUE CE WORKTREE a lui-même (il résout
# seul le checkout principal). Jamais d'échec bloquant pour le checkout.
set -u
prev="${1:-}"
zero="0000000000000000000000000000000000000000"

if [ "$prev" = "$zero" ]; then
  wt=$(git rev-parse --show-toplevel 2>/dev/null)
  link="$wt/scripts/worktrees/agents-link.sh"
  [ -n "$wt" ] && [ -x "$link" ] && "$link" ensure "$wt" >/dev/null 2>&1
fi

d=$(dirname "$0")
if [ -x "$d/post-checkout.local" ]; then
  exec "$d/post-checkout.local" "$@"
fi
exit 0
