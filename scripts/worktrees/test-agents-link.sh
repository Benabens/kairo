#!/bin/bash
# Tests de scripts/worktrees/agents-link.sh sur un dépôt JETABLE (créé sous /tmp,
# jamais le dépôt Kairo réel). Bash simple, dans le style du dépôt.
#
# Usage : bash scripts/worktrees/test-agents-link.sh

set -u
SELF_DIR="$(cd "$(dirname "$0")" && pwd)"
LINK_SH="$SELF_DIR/agents-link.sh"

PASS=0
FAIL=0
ok() { PASS=$((PASS + 1)); echo "  ok   - $1"; }
bad() { FAIL=$((FAIL + 1)); echo "  ÉCHEC - $1"; }

TMP="$(mktemp -d /tmp/kairo-agents-link-test.XXXXXX)"
TMP="$(cd "$TMP" && pwd -P)" # /tmp -> /private/tmp sur macOS, même idiome que agents-link.sh
export AGENTS_LINK_BACKUP_ROOT="$TMP/sauvegardes"
trap 'rm -rf "$TMP"' EXIT
OUT="$TMP/out" # toutes les sorties de commandes passent par là, nettoyées par le trap ci-dessus
mkdir -p "$OUT"

ROOT="$TMP/repo"
mkdir -p "$ROOT"
git -C "$ROOT" init -q -b main
git -C "$ROOT" config user.email test@example.com
git -C "$ROOT" config user.name "Test"
echo "# CLAUDE canonique" >"$ROOT/CLAUDE.md"
touch "$ROOT/README.md"
git -C "$ROOT" add README.md
git -C "$ROOT" commit -q -m "init"
ln -s CLAUDE.md "$ROOT/AGENTS.md"
CANONICAL="$ROOT/CLAUDE.md"

# <chemin absolu d'un lien symbolique> -> le chemin absolu qu'il vise réellement
target_of() {
  local link d
  link=$(readlink "$1") || return 1
  case "$link" in
    /*) : ;;
    *) link="$(dirname "$1")/$link" ;;
  esac
  d=$(dirname "$link")
  echo "$(cd "$d" 2>/dev/null && pwd -P)/$(basename "$link")"
}

echo "=== 1. Worktree neuf : AGENTS.md posé automatiquement ==="
git -C "$ROOT" worktree add -q -b feature-a "$TMP/worktrees/feature-a" >/dev/null 2>&1
WT="$TMP/worktrees/feature-a"
"$LINK_SH" ensure "$WT" >"$OUT/1.log" 2>&1
if [ -L "$WT/AGENTS.md" ]; then
  tgt=$(target_of "$WT/AGENTS.md")
  if [ "$tgt" = "$CANONICAL" ]; then
    ok "AGENTS.md du worktree neuf est un lien vers le CLAUDE.md canonique"
  else
    bad "AGENTS.md pointe vers $tgt au lieu de $CANONICAL"
  fi
else
  bad "AGENTS.md n'a pas été créé dans le worktree neuf"
fi
if [ -e "$WT/CLAUDE.md" ]; then
  bad "CLAUDE.md a été créé dans le worktree neuf alors qu'il doit rester absent"
else
  ok "CLAUDE.md reste absent du worktree neuf (Claude Code remonte aux parents)"
fi

echo "=== 2. Copie périmée : sauvegardée puis remplacée par le lien ==="
git -C "$ROOT" worktree add -q -b feature-b "$TMP/worktrees/feature-b" >/dev/null 2>&1
WT2="$TMP/worktrees/feature-b"
echo "vieux contenu AGENTS" >"$WT2/AGENTS.md"
echo "vieux contenu CLAUDE" >"$WT2/CLAUDE.md"
"$LINK_SH" ensure "$WT2" >"$OUT/2.log" 2>&1
if [ -f "$AGENTS_LINK_BACKUP_ROOT/feature-b/AGENTS.md" ] && grep -q "vieux contenu AGENTS" "$AGENTS_LINK_BACKUP_ROOT/feature-b/AGENTS.md"; then
  ok "copie périmée d'AGENTS.md sauvegardée avant remplacement"
else
  bad "pas de sauvegarde de l'ancien AGENTS.md"
fi
if [ -f "$AGENTS_LINK_BACKUP_ROOT/feature-b/CLAUDE.md" ] && grep -q "vieux contenu CLAUDE" "$AGENTS_LINK_BACKUP_ROOT/feature-b/CLAUDE.md"; then
  ok "copie périmée de CLAUDE.md sauvegardée avant remplacement"
else
  bad "pas de sauvegarde de l'ancien CLAUDE.md"
fi
if [ -L "$WT2/AGENTS.md" ] && [ "$(target_of "$WT2/AGENTS.md")" = "$CANONICAL" ]; then
  ok "AGENTS.md remplacé par le lien vers le canonique"
else
  bad "AGENTS.md n'est pas devenu un lien correct"
fi
if [ -L "$WT2/CLAUDE.md" ] && [ "$(target_of "$WT2/CLAUDE.md")" = "$CANONICAL" ]; then
  ok "CLAUDE.md remplacé par le lien vers le canonique"
else
  bad "CLAUDE.md n'est pas devenu un lien correct"
fi

echo "=== 3. Fichier suivi par git : jamais touché ==="
git -C "$ROOT" worktree add -q -b feature-c "$TMP/worktrees/feature-c" >/dev/null 2>&1
WT3="$TMP/worktrees/feature-c"
echo "contenu suivi, ne pas toucher" >"$WT3/AGENTS.md"
git -C "$WT3" add -f AGENTS.md # le gitignore global de Ben exclut AGENTS.md ; -f simule le cas limite d'un AGENTS.md suivi malgré tout
git -C "$WT3" commit -q -m "AGENTS.md suivi (cas de test)"
"$LINK_SH" ensure "$WT3" >"$OUT/3.log" 2>&1
if [ -f "$WT3/AGENTS.md" ] && [ ! -L "$WT3/AGENTS.md" ] && grep -q "contenu suivi" "$WT3/AGENTS.md"; then
  ok "AGENTS.md suivi par git reste intact (fichier ordinaire, contenu inchangé)"
else
  bad "AGENTS.md suivi par git a été modifié ou remplacé"
fi

echo "=== 4. check : 0 attendu après repair-all, non nul avant ==="
git -C "$ROOT" worktree add -q -b feature-d "$TMP/worktrees/feature-d" >/dev/null 2>&1
WT4="$TMP/worktrees/feature-d"
echo "copie périmée" >"$WT4/AGENTS.md"
(cd "$ROOT" && "$LINK_SH" check >"$OUT/check-before.log" 2>&1)
rc_before=$?
if [ "$rc_before" != 0 ] && grep -q "feature-d" "$OUT/check-before.log"; then
  ok "check détecte feature-d comme non conforme avant réparation"
else
  bad "check ne détecte pas feature-d comme non conforme (rc=$rc_before)"
fi
(cd "$ROOT" && "$LINK_SH" repair-all >"$OUT/repair.log" 2>&1)
(cd "$ROOT" && "$LINK_SH" check >"$OUT/check-after.log" 2>&1)
rc_after=$?
if [ "$rc_after" = 0 ]; then
  ok "check = 0 non conforme après repair-all"
else
  bad "check non nul après repair-all : $(cat "$OUT/check-after.log")"
fi

echo "=== 5. Hook post-checkout : lien posé SANS appel manuel à ensure ==="
# Le dépôt jetable reçoit sa propre copie COMMITÉE de scripts/worktrees/ (comme sur main
# après la fusion) : un worktree neuf n'a, dans son propre arbre de travail, que ce que son
# commit contient — une copie seulement posée dans le dossier de travail ne le suivrait pas.
mkdir -p "$ROOT/scripts/worktrees"
cp "$LINK_SH" "$SELF_DIR/post-checkout.hook.sh" "$SELF_DIR/install-hooks.sh" "$ROOT/scripts/worktrees/"
chmod +x "$ROOT"/scripts/worktrees/*.sh
git -C "$ROOT" add -A scripts/worktrees
git -C "$ROOT" commit -q -m "agents-link (fixture de test)"
bash "$ROOT/scripts/worktrees/install-hooks.sh" >"$OUT/install.log" 2>&1
git -C "$ROOT" worktree add -q -b feature-e "$TMP/worktrees/feature-e" >/dev/null 2>&1
WT5="$TMP/worktrees/feature-e"
if [ -L "$WT5/AGENTS.md" ] && [ "$(target_of "$WT5/AGENTS.md")" = "$CANONICAL" ]; then
  ok "le hook post-checkout pose seul le lien à la création du worktree"
else
  bad "le hook post-checkout n'a pas posé le lien"
fi

echo
echo "$PASS test(s) ok, $FAIL échec(s)."
[ "$FAIL" = 0 ]
