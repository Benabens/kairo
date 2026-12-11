#!/bin/sh
# Test de scripts/git-hooks/install.sh sur un dépôt jetable (mktemp -d, git init,
# git worktree add) : lancé depuis la racine du dépôt principal OU depuis un
# worktree, il doit poser pre-push.local dans le dossier hooks COMMUN (partagé
# entre tous les worktrees), et ce hook doit refuser refs/heads/main.
#
#   ./scripts/git-hooks/test-install.sh
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

fail() { printf 'ÉCHEC : %s\n' "$1" >&2; exit 1; }

REPO="$TMP/repo"
mkdir -p "$REPO/scripts/git-hooks"
cp "$HERE/install.sh" "$HERE/pre-push-no-main.sh" "$REPO/scripts/git-hooks/"
git -C "$REPO" init -q -b main
git -C "$REPO" -c user.email=t@t -c user.name=t commit -q --allow-empty -m init
git -C "$REPO" worktree add -q -b feature "$TMP/wt-feature" >/dev/null

COMMON_HOOKS_DIR="$(git -C "$REPO" rev-parse --git-path hooks)"
case "$COMMON_HOOKS_DIR" in
  /*) : ;;
  *) COMMON_HOOKS_DIR="$REPO/$COMMON_HOOKS_DIR" ;;
esac

# Cas 1 : lancé depuis la racine du dépôt principal (c'est ce chemin qui
# échouait : git -C "$HERE" rev-parse --git-path hooks rend un chemin relatif
# à $HERE une fois qu'un worktree existe, `install` le résout alors contre le
# cwd de l'appelant, pas contre $HERE).
rm -f "$COMMON_HOOKS_DIR/pre-push.local"
(cd "$REPO" && sh scripts/git-hooks/install.sh) >/dev/null 2>&1 \
  || fail "install.sh a échoué depuis la racine du dépôt principal"
[ -f "$COMMON_HOOKS_DIR/pre-push.local" ] \
  || fail "cas racine : pre-push.local absent de $COMMON_HOOKS_DIR"

# Cas 2 : lancé depuis un worktree
rm -f "$COMMON_HOOKS_DIR/pre-push.local"
(cd "$TMP/wt-feature" && sh "$REPO/scripts/git-hooks/install.sh") >/dev/null 2>&1 \
  || fail "install.sh a échoué depuis un worktree"
[ -f "$COMMON_HOOKS_DIR/pre-push.local" ] \
  || fail "cas worktree : pre-push.local absent de $COMMON_HOOKS_DIR"

# Le hook posé refuse bien un push vers refs/heads/main (stdin simulé)
if printf 'refs/heads/feature abc123 refs/heads/main def456\n' \
    | "$COMMON_HOOKS_DIR/pre-push.local" >/dev/null 2>&1; then
  fail "pre-push.local n'a pas refusé refs/heads/main"
fi

# ... et laisse passer une autre branche
printf 'refs/heads/feature abc123 refs/heads/feature def456\n' \
  | "$COMMON_HOOKS_DIR/pre-push.local" >/dev/null 2>&1 \
  || fail "pre-push.local a refusé une branche qui n'est pas main"

echo "OK : install.sh pose pre-push.local depuis la racine et depuis un worktree, le hook refuse main"
