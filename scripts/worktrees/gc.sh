#!/bin/bash
# Ménage des worktrees Kairo, deux fois par jour (LaunchAgent com.ben.kairo-worktrees-gc).
#
# Avant le ménage : scripts/worktrees/agents-link.sh repair-all pose/corrige, dans CHAQUE
# worktree (actif compris), le lien AGENTS.md -> CLAUDE.md ; toute copie ordinaire périmée
# est sauvegardée d'abord (~/.config/kairo/sauvegardes/agents-copies/<worktree>/).
#
# Règles, dans l'ordre, pour chaque worktree sauf le checkout principal et `deploy` :
#   1. ACTIF (un processus y a son dossier courant, un pane tmux y est, ou un
#      fichier hors dépendances modifié depuis moins de 6 h) → on n'y touche pas.
#   2. FUSIONNÉ (son commit est dans origin/main, ou sa PR est MERGED sur ce
#      commit) ET propre (aucun fichier modifié ni nouveau) → supprimé.
#      Le code est dans main ; la branche locale est retirée si git la sait fusionnée.
#   3. Pas sous `worktrees/` → déplacé dans `~/Projects/kairo/worktrees/<nom>`.
#   4. Inactif depuis 3 jours → ses dépendances (node_modules, .next, .venv)
#      sont effacées : elles se réinstallent, le travail reste.
# Rien de non fusionné ou de modifié n'est jamais supprimé.
#
# Usage : scripts/worktrees/gc.sh [--dry-run]

set -u
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
ROOT="$HOME/Projects/kairo"
WT="$ROOT/worktrees"
DRY=0; [ "${1:-}" = "--dry-run" ] && DRY=1
log() { echo "$(date '+%F %T') $*"; }
run() { if [ $DRY = 1 ]; then log "  (à blanc) $*"; else "$@"; fi; }

cd "$ROOT" || exit 1
mkdir -p "$WT"
grep -qx '/worktrees/' .git/info/exclude 2>/dev/null || echo '/worktrees/' >> .git/info/exclude
export GH_TOKEN="${GH_TOKEN:-$(gh auth token -u Benabens 2>/dev/null)}"
git fetch -q --prune origin 2>/dev/null || log "fetch impossible (réseau) : fusions lues par la seule PR"

if [ -x "$ROOT/scripts/worktrees/agents-link.sh" ]; then
  "$ROOT/scripts/worktrees/agents-link.sh" repair-all $([ $DRY = 1 ] && echo --dry-run) \
    || log "agents-link.sh repair-all a échoué (code $?) : liens AGENTS.md non vérifiés ce passage"
fi

free_before=$(df -g / | awk 'NR==2{print $4}')
cwds=$(lsof -a -d cwd -F n 2>/dev/null | sed -n 's/^n//p')
panes=$(tmux list-panes -a -F '#{pane_current_path}' 2>/dev/null)

is_active() {
  local d="$1"
  printf '%s\n%s\n' "$cwds" "$panes" | grep -q -e "^$d\$" -e "^$d/" && return 0
  [ -n "$(find "$d" \( -name node_modules -o -name .next -o -name .venv -o -name .git \) -prune -o -type f -mmin -360 -print -quit 2>/dev/null)" ] && return 0
  return 1
}

drop_deps() {
  local d="$1"
  find "$d" -maxdepth 3 -type d \( -name node_modules -o -name .next -o -name .venv \) -prune -print 2>/dev/null |
    while read -r x; do run rm -rf "$x"; done
}

git worktree list --porcelain | awk '
  /^worktree /{p=substr($0,10); b=""}
  /^branch /{b=substr($0,8); sub("refs/heads/","",b)}
  /^detached/{b="-"}
  /^$/{if(p!="") print p "\t" b; p=""}
  END{if(p!="") print p "\t" b}' |
while IFS=$'\t' read -r d b; do
  [ "$d" = "$ROOT" ] && continue
  [ "$d" = "$WT/deploy" ] && continue
  [ -d "$d" ] || continue
  name=$(basename "$d"); name=${name#kairo-}
  if is_active "$d"; then log "actif     $name ($b)"; continue; fi

  clean=0; [ -z "$(git -C "$d" status --porcelain 2>/dev/null)" ] && clean=1
  merged=0
  head=$(git -C "$d" rev-parse HEAD 2>/dev/null)
  git merge-base --is-ancestor "$head" origin/main 2>/dev/null && merged=1
  if [ $merged = 0 ] && [ "$b" != "-" ] && [ -n "$GH_TOKEN" ]; then
    st=$(gh pr list --state merged --head "$b" --json headRefOid --jq '.[0].headRefOid' 2>/dev/null)
    [ -n "$st" ] && [ "$st" = "$head" ] && merged=1
  fi

  # Branche neuve sans aucun commit (une session vient de partir de main) : jamais « fusionnée ».
  if [ $merged = 1 ] && [ "$b" != "-" ] && [ "$(git reflog show --format=%H "refs/heads/$b" 2>/dev/null | wc -l | tr -d ' ')" -le 1 ]; then
    merged=0
  fi
  # Le worktree de déploiement (détaché) n'est jamais touché, où qu'il soit.
  case "$name" in deploy) log "gardé     deploy"; continue;; esac

  if [ $merged = 1 ] && [ $clean = 1 ]; then
    log "supprimé  $name ($b, fusionné)"
    drop_deps "$d"
    run git worktree remove --force "$d"
    [ "$b" != "-" ] && run git branch -d "$b" >/dev/null 2>&1
    continue
  fi

  if [ "${d#"$WT"/}" = "$d" ]; then
    dest="$WT/$name"; [ -e "$dest" ] && dest="$WT/$name-$(date +%s)"
    log "rangé     $name → worktrees/$(basename "$dest")"
    if [ $DRY = 0 ]; then git worktree move "$d" "$dest" && d="$dest"; fi
  fi

  if [ -z "$(find "$d" \( -name node_modules -o -name .next -o -name .venv -o -name .git \) -prune -o -type f -mtime -3 -print -quit 2>/dev/null)" ]; then
    log "allégé    $name (inactif 3 j : dépendances effacées)"
    drop_deps "$d"
  else
    log "gardé     $name ($b, $( [ $clean = 1 ] && echo propre || echo modifié ), non fusionné)"
  fi
done

[ $DRY = 0 ] && git worktree prune
free_after=$(df -g / | awk 'NR==2{print $4}')
log "espace libre : ${free_before} Go → ${free_after} Go"
