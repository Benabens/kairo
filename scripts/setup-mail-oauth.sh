#!/usr/bin/env bash
# « Connecter Gmail » (migration 177, docs/MAIL-CONNECT.md) : pose le client OAuth WEB du projet
# Google « Kairo Gmail » et la clé de scellement des jetons là où ils servent :
#   - Vercel (app)                  GOOGLE_MAIL_CLIENT_ID, GOOGLE_MAIL_CLIENT_SECRET,
#                                   KAIRO_MAIL_TOKEN_KEY, NEXT_PUBLIC_KAIRO_MAIL_GMAIL=1 ;
#   - Railway (kairo-llm-worker)    les trois premières : il lit les boîtes des comptes ;
#   - le Mac (scraper/.env)         les trois premières : le propriétaire est lu par son Mac.
# À lancer par Ben, une fois, depuis n'importe quel worktree de Kairo :
#   bash scripts/setup-mail-oauth.sh ~/Downloads/client_secret_XXXX.json
# Aucune valeur n'est affichée ni passée en argument (stdin seulement) ; le fichier JSON n'est ni
# copié ni gardé (supprime-le ensuite : il se retélécharge depuis la console Google). La clé des
# jetons est gardée dans le vault (Comptes & accès (sensible)) : la perdre oblige chaque compte à
# reconnecter Gmail, rien d'autre.
set -euo pipefail
JSON=${1:?usage : bash scripts/setup-mail-oauth.sh <fichier client JSON téléchargé de la console Google>}
[ -f "$JSON" ] || { echo "✗ fichier introuvable : $JSON"; exit 1; }
JSON=$(cd "$(dirname "$JSON")" && pwd)/$(basename "$JSON")
cd "$(dirname "$0")/.."
ROOT=$(pwd)
PROJECT=048a0378-e586-4674-bb07-f25b156f9c88   # projet Railway « kairo » (créé le 07/10)
ENVIRONMENT=production
REDIRECT=https://app.kairocareer.app/api/mail/google/callback
MAC_ENV=${KAIRO_MAC_ENV:-$HOME/Projects/kairo/scraper/.env}
VAULT_NOTE=${KAIRO_VAULT_NOTE:-"$HOME/Library/Mobile Documents/iCloud~md~obsidian/Documents/Brain/Comptes & accès (sensible).md"}
trap 'echo "✗ Arrêt à la ligne $LINENO (aucune valeur affichée)."' ERR

# Le client : une « Application Web » (clé `web`), avec l'URI de redirection de Kairo.
field() {
  python3 - "$JSON" "$1" <<'PY'
import json, sys
web = json.load(open(sys.argv[1])).get("web") or {}
value = web.get(sys.argv[2], "")
print(value if isinstance(value, str) else "", end="")
PY
}
CLIENT_ID=$(field client_id)
CLIENT_SECRET=$(field client_secret)
[ -n "$CLIENT_ID" ] && [ -n "$CLIENT_SECRET" ] || {
  echo "✗ ce fichier n'est pas un client « Application Web » (clé « web » absente) — docs/MAIL-CONNECT.md § 3"; exit 1; }
python3 - "$JSON" "$REDIRECT" <<'PY' || { echo "✗ l'URI de redirection $REDIRECT manque dans le client — docs/MAIL-CONNECT.md § 3"; exit 1; }
import json, sys
web = json.load(open(sys.argv[1])).get("web") or {}
sys.exit(0 if sys.argv[2] in (web.get("redirect_uris") or []) else 1)
PY

# La clé de scellement : celle du Mac si elle existe déjà (les jetons déjà scellés restent
# lisibles), sinon une nouvelle.
val() { { grep -E "^$1=" "$2" 2>/dev/null || true; } | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
KEY=$(val KAIRO_MAIL_TOKEN_KEY "$MAC_ENV")
if [ -z "$KEY" ]; then
  KEY=$(openssl rand -base64 32)
  echo "• Clé de scellement des jetons Gmail générée"
fi

# 1. Vercel (app) — un worktree neuf n'est pas lié : le lien du checkout principal, sinon `vercel link`.
( cd app
  if [ ! -f .vercel/project.json ]; then
    if [ -f "$HOME/Projects/kairo/app/.vercel/project.json" ]; then
      mkdir -p .vercel && cp "$HOME/Projects/kairo/app/.vercel/project.json" .vercel/project.json
    else
      vercel link --yes >/dev/null
    fi
  fi
  for name in GOOGLE_MAIL_CLIENT_ID GOOGLE_MAIL_CLIENT_SECRET KAIRO_MAIL_TOKEN_KEY NEXT_PUBLIC_KAIRO_MAIL_GMAIL; do
    vercel env rm "$name" production --yes >/dev/null 2>&1 || true
  done
  printf '%s' "$CLIENT_ID" | vercel env add GOOGLE_MAIL_CLIENT_ID production >/dev/null
  printf '%s' "$CLIENT_SECRET" | vercel env add GOOGLE_MAIL_CLIENT_SECRET production --sensitive >/dev/null
  printf '%s' "$KEY" | vercel env add KAIRO_MAIL_TOKEN_KEY production --sensitive >/dev/null
  printf '1' | vercel env add NEXT_PUBLIC_KAIRO_MAIL_GMAIL production >/dev/null )
echo "• Vercel : client Google, clé des jetons, lien « Courrier » pour tous (au prochain déploiement)"

# 2. Railway (kairo-llm-worker)
TMP=$(mktemp -d); cd "$TMP"
railway link --project "$PROJECT" --environment "$ENVIRONMENT" >/dev/null
setvar() { # service clé valeur — la valeur passe par stdin, jamais en argument
  printf '%s' "$3" | railway variable set "$2" --stdin --service "$1" --environment "$ENVIRONMENT" --skip-deploys >/dev/null
}
setvar kairo-llm-worker GOOGLE_MAIL_CLIENT_ID "$CLIENT_ID"
setvar kairo-llm-worker GOOGLE_MAIL_CLIENT_SECRET "$CLIENT_SECRET"
setvar kairo-llm-worker KAIRO_MAIL_TOKEN_KEY "$KEY"
railway redeploy --service kairo-llm-worker --yes >/dev/null
cd "$ROOT"; rm -rf "$TMP"
echo "• Railway : kairo-llm-worker redéployé avec le client et la clé"

# 3. Le Mac (scraper/.env du checkout qui sert les LaunchAgents), 0600.
mkdir -p "$(dirname "$MAC_ENV")"; touch "$MAC_ENV"; chmod 600 "$MAC_ENV"
CLIENT_ID="$CLIENT_ID" CLIENT_SECRET="$CLIENT_SECRET" KEY="$KEY" python3 - "$MAC_ENV" <<'PY'
import os, sys
path = sys.argv[1]
want = {
    "GOOGLE_MAIL_CLIENT_ID": os.environ["CLIENT_ID"],
    "GOOGLE_MAIL_CLIENT_SECRET": os.environ["CLIENT_SECRET"],
    "KAIRO_MAIL_TOKEN_KEY": os.environ["KEY"],
}
lines = [l for l in open(path).read().splitlines() if l.split("=", 1)[0] not in want]
lines += [f"{k}={v}" for k, v in want.items()]
open(path, "w").write("\n".join(lines) + "\n")
PY
echo "• Mac : $MAC_ENV à jour (lisible par toi seul)"

# 4. La clé dans le vault, pour ne jamais la perdre.
# (la clé est cherchée par python, lue dans l'environnement : jamais en argument, donc jamais dans `ps`)
if [ -f "$VAULT_NOTE" ] && ! KEY="$KEY" python3 -c 'import os,sys; sys.exit(0 if os.environ["KEY"] in open(sys.argv[1]).read() else 1)' "$VAULT_NOTE"; then
  printf '\n## Kairo — clé des jetons Gmail (%s)\n- `KAIRO_MAIL_TOKEN_KEY` = `%s` (Vercel app, Railway kairo-llm-worker, Mac scraper/.env ; la perdre = chaque compte reconnecte Gmail)\n- Client OAuth : projet Google « Kairo Gmail », `GOOGLE_MAIL_CLIENT_ID` = `%s` (le secret se retélécharge depuis la console)\n' \
    "$(date +%d/%m/%Y)" "$KEY" "$CLIENT_ID" >> "$VAULT_NOTE"
  echo "• Clé gardée dans le vault (Comptes & accès (sensible))"
fi

echo
echo "✓ Fini. Reste : la migration 177 (Cowork), le déploiement de l'app (Cowork, ./deploy.sh), puis"
echo "  redémarrer le worker du Mac : launchctl kickstart -k gui/\$(id -u)/com.ben.kairo-llm-worker"
echo "  Tu peux supprimer $JSON."
