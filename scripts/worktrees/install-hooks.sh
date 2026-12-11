#!/bin/bash
# Installe le hook post-checkout (lien symbolique vers la source versionnée, donc toujours
# à jour après un `git pull`). Un seul dossier hooks pour tous les worktrees (git-common-dir) :
# ce script marche qu'on le lance depuis le checkout principal ou depuis un worktree.
#   bash scripts/worktrees/install-hooks.sh
set -eu
SELF_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$("$SELF_DIR/agents-link.sh" root "$SELF_DIR")"
HOOKS="$ROOT/.git/hooks" # le checkout principal n'est jamais lui-même un worktree
mkdir -p "$HOOKS"
# $ROOT est TOUJOURS le checkout principal, même lancé depuis un worktree ; si cette
# branche n'y est pas encore fusionnée, les scripts n'y existent pas encore : le lien
# sera dormant (le hook se tait, cf. post-checkout.hook.sh) jusqu'à la fusion.
[ -f "$ROOT/scripts/worktrees/post-checkout.hook.sh" ] && chmod +x "$ROOT/scripts/worktrees/post-checkout.hook.sh"
[ -f "$ROOT/scripts/worktrees/agents-link.sh" ] && chmod +x "$ROOT/scripts/worktrees/agents-link.sh"
ln -sf "$ROOT/scripts/worktrees/post-checkout.hook.sh" "$HOOKS/post-checkout"
echo "post-checkout -> $ROOT/scripts/worktrees/post-checkout.hook.sh"
