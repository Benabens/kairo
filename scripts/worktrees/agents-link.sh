#!/bin/bash
# Source unique : CLAUDE.md du checkout principal. Dans chaque worktree, AGENTS.md
# devient un lien symbolique relatif vers ce fichier (Codex et agy le lisent depuis la
# racine git, qui est le worktree lui-même ; Claude Code trouve déjà CLAUDE.md en
# remontant les dossiers parents, vérifié le 11/12/2026). Une copie ordinaire périmée
# de CLAUDE.md ou AGENTS.md trouvée dans un worktree est sauvegardée puis remplacée par
# le même lien. Jamais sur un fichier suivi par git.
#
# Usage :
#   agents-link.sh ensure [<dossier>]     pose/corrige le lien pour UN worktree (défaut : $PWD)
#   agents-link.sh repair-all [--dry-run] pose/corrige le lien pour TOUS les worktrees
#   agents-link.sh check                  liste les worktrees non conformes (0 = rien à faire)
#   agents-link.sh root [<dossier>]       chemin du checkout principal (pour install-hooks.sh)
#
# Variable d'environnement : AGENTS_LINK_BACKUP_ROOT (défaut ~/.config/kairo/sauvegardes/agents-copies)

set -u

BACKUP_ROOT="${AGENTS_LINK_BACKUP_ROOT:-$HOME/.config/kairo/sauvegardes/agents-copies}"

log() { echo "$(date '+%F %T') $*"; }

# <dossier réel> -> son chemin absolu, sans '..' ni lien (idiome déjà utilisé par gc.sh / install-hooks.sh)
abspath_dir() { (cd "$1" 2>/dev/null && pwd -P); }

# <lien symbolique> -> le chemin absolu résolu qu'il vise (une seule indirection, comme
# nos liens ; pas besoin de résoudre une chaîne de liens).
resolved_target() {
  local p="$1" link d b
  link=$(readlink "$p") || return 1
  case "$link" in
    /*) : ;;
    *) link="$(dirname "$p")/$link" ;;
  esac
  d=$(dirname "$link") b=$(basename "$link")
  d=$(abspath_dir "$d") || return 1
  echo "$d/$b"
}

# Chemin absolu du dossier qui contient le CLAUDE.md canonique (le checkout principal),
# calculé depuis git-common-dir : jamais en dur, marche depuis n'importe quel worktree.
common_root() {
  local dir="$1" gcd
  gcd=$(git -C "$dir" rev-parse --git-common-dir 2>/dev/null) || return 1
  case "$gcd" in
    /*) : ;;
    *) gcd="$dir/$gcd" ;;
  esac
  abspath_dir "$(dirname "$gcd")"
}

list_worktrees() {
  git -C "$1" worktree list --porcelain | awk '/^worktree /{print substr($0,10)}'
}

# <from_dir_abs> <to_path_abs> -> chemin de to_path_abs relatif à from_dir_abs
relpath() {
  local from="$1" to="$2"
  local -a fp tp
  IFS='/' read -ra fp <<<"$from"
  IFS='/' read -ra tp <<<"$to"
  local i=0
  while [ "$i" -lt "${#fp[@]}" ] && [ "$i" -lt "${#tp[@]}" ] && [ "${fp[$i]}" = "${tp[$i]}" ]; do
    i=$((i + 1))
  done
  local up="" rest="" j
  for ((j = i; j < ${#fp[@]}; j++)); do up="../$up"; done
  for ((j = i; j < ${#tp[@]}; j++)); do rest="$rest/${tp[$j]}"; done
  rest="${rest#/}"
  echo "${up}${rest}"
}

# <dir> <nom> <canonique> <dry> <mode: create|fix-if-present> -> 0 si (ré)écrit, 1 si rien à faire
fix_one_file() {
  local dir="$1" name="$2" canonical="$3" dry="$4" mode="$5"
  local p="$dir/$name"

  if git -C "$dir" ls-files --error-unmatch "$name" >/dev/null 2>&1; then
    return 1 # suivi par git : jamais touché
  fi

  if [ -L "$p" ]; then
    [ "$(resolved_target "$p" 2>/dev/null)" = "$canonical" ] && return 1 # déjà conforme
  elif [ ! -e "$p" ]; then
    [ "$mode" = "create" ] || return 1 # absent : rien à faire sauf en mode "create"
  else
    local wtname bakdir
    wtname=$(basename "$dir")
    bakdir="$BACKUP_ROOT/$wtname"
    if [ "$dry" = 1 ]; then
      log "  (à blanc) sauvegarde $p -> $bakdir/$name"
    else
      mkdir -p "$bakdir"
      cp -p "$p" "$bakdir/$name"
    fi
  fi

  local rel
  rel=$(relpath "$dir" "$canonical")
  if [ "$dry" = 1 ]; then
    log "  (à blanc) lien $p -> $rel"
  else
    rm -f "$p"
    ln -s "$rel" "$p"
  fi
  return 0
}

# <dir> <dry> -> 0 conforme, 2 corrigé/à corriger, 1 erreur
ensure_one() {
  local dir dry root canonical changed=0
  dir=$(abspath_dir "$1") || { log "introuvable: $1"; return 1; }
  dry="$2"
  root=$(common_root "$dir") || { log "pas un dépôt git: $dir"; return 1; }
  canonical="$root/CLAUDE.md"
  [ -f "$canonical" ] || { log "CLAUDE.md canonique absent: $canonical"; return 1; }

  fix_one_file "$dir" "AGENTS.md" "$canonical" "$dry" create && changed=1
  # CLAUDE.md n'est jamais créé (Claude Code le trouve en remontant les dossiers
  # parents) ; seule une copie déjà présente et incorrecte est corrigée. Jamais dans
  # le dossier du canonique lui-même.
  if [ "$dir" != "$root" ]; then
    fix_one_file "$dir" "CLAUDE.md" "$canonical" "$dry" fix-if-present && changed=1
  fi
  [ "$changed" = 1 ] && return 2 || return 0
}

repair_all() {
  local dry="$1" root d name rc
  root=$(common_root "$PWD") || { log "pas un dépôt git"; return 1; }
  while IFS= read -r d; do
    [ -d "$d" ] || continue
    ensure_one "$d" "$dry"
    rc=$?
    name=$(basename "$d")
    case "$rc" in
      0) log "conforme  $name" ;;
      2) log "$([ "$dry" = 1 ] && echo "à corriger" || echo "corrigé   ") $name" ;;
      *) log "erreur    $name" ;;
    esac
  done <<<"$(list_worktrees "$root")"
}

check_all() {
  local root d name rc bad=0
  root=$(common_root "$PWD") || { log "pas un dépôt git"; return 1; }
  while IFS= read -r d; do
    [ -d "$d" ] || continue
    ensure_one "$d" 1 >/dev/null 2>&1
    rc=$?
    name=$(basename "$d")
    if [ "$rc" = 2 ]; then
      echo "NON CONFORME: $name ($d)"
      bad=1
    elif [ "$rc" != 0 ]; then
      echo "ERREUR: $name ($d)"
      bad=1
    fi
  done <<<"$(list_worktrees "$root")"
  [ "$bad" = 0 ] && echo "0 worktree non conforme."
  return "$bad"
}

main() {
  case "${1:-}" in
    ensure)
      ensure_one "${2:-$PWD}" 0
      local rc=$?
      [ "$rc" = 2 ] && rc=0
      return $rc
      ;;
    repair-all)
      local dry=0
      [ "${2:-}" = "--dry-run" ] && dry=1
      repair_all "$dry"
      ;;
    check)
      check_all
      ;;
    root)
      common_root "${2:-$PWD}"
      ;;
    *)
      echo "usage: agents-link.sh ensure [<dossier>] | repair-all [--dry-run] | check" >&2
      return 64
      ;;
  esac
}

main "$@"
