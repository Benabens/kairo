#!/bin/zsh
# Déploie une preview Vercel (projet `app`, variables « Preview » = base de STAGING) d'une révision,
# puis la pointe sur https://kairocareer-staging.vercel.app (derrière la protection SSO de Vercel).
# Jamais --prod : la production reste à ./deploy.sh.
#   scripts/staging/preview.sh                 # origin/main
#   scripts/staging/preview.sh <branche|sha>
set -eu
REV=${1:-origin/main}
ALIAS=${KAIRO_STAGING_ALIAS:-kairocareer-staging.vercel.app}
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
TMP="$(mktemp -d)"; trap 'git -C "$ROOT" worktree remove --force "$TMP/src" 2>/dev/null; rm -rf "$TMP"' EXIT
git -C "$ROOT" fetch -q origin
git -C "$ROOT" worktree add -q --detach "$TMP/src" "$REV"
cd "$TMP/src/app"
vercel link --project app --yes > /dev/null 2>&1
URL="$(vercel deploy --yes --target preview 2> "$TMP/log" | tail -1)"
[[ "$URL" == https://* ]] || { tail -20 "$TMP/log"; exit 1; }
vercel alias set "$URL" "$ALIAS" > /dev/null
echo "preview $URL → https://$ALIAS ($(git rev-parse --short HEAD))"
