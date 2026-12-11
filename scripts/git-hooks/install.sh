#!/bin/sh
# Installe la garde anti-push-sur-main (scripts/git-hooks/pre-push-no-main.sh) comme
# .git/hooks/pre-push.local — le pre-push existant (gabarit global) l'enchaîne déjà.
# À lancer une fois par checkout (le dossier hooks n'est pas versionné, il est
# partagé entre tous les worktrees d'un même dépôt).
#
#   ./scripts/git-hooks/install.sh
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
# `git rev-parse --git-path hooks` rend parfois un chemin RELATIF à $HERE (dès
# qu'un worktree est lié à ce dépôt) : `cd` deux fois puis `pwd` le force en
# absolu, pour que `install` le résolve correctement quel que soit le cwd
# depuis lequel ce script est lancé (racine du dépôt ou worktree).
HOOKS_DIR="$(cd "$HERE" && cd "$(git rev-parse --git-path hooks)" && pwd)"
install -m 0755 "$HERE/pre-push-no-main.sh" "$HOOKS_DIR/pre-push.local"
echo "Posée : $HOOKS_DIR/pre-push.local"
