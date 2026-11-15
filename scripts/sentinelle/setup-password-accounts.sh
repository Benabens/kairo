#!/usr/bin/env bash
set -euo pipefail

# Crée/rafraîchit les deux comptes Auth internes sans envoyer d'e-mail, applique la RPC de la
# migration 213, puis pose leurs secrets sur le service Railway. Aucun secret ne va sur stdout,
# dans un fichier temporaire ou dans les arguments de processus (Railway reçoit chaque valeur par stdin).

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ENV_FILE="$ROOT/scraper/.env"
DRY_RUN=0
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=1
elif [[ $# -ne 0 ]]; then
  echo "Usage: scripts/sentinelle/setup-password-accounts.sh [--dry-run]" >&2
  exit 2
fi

read_env() {
  local key="$1" line
  [[ -f "$ENV_FILE" ]] || return 0
  line="$(grep -E "^${key}=" "$ENV_FILE" | tail -n 1 || true)"
  printf '%s' "${line#*=}"
}

SUPABASE_URL="${SUPABASE_URL:-$(read_env SUPABASE_URL)}"
SUPABASE_URL="${SUPABASE_URL:-https://ealoldcwufvzytyhonpi.supabase.co}"
SERVICE_KEY="${SUPABASE_SERVICE_ROLE_KEY:-$(read_env SUPABASE_SERVICE_ROLE_KEY)}"
LIBRE_EMAIL="sentinelle-libre@kairocareer.app"
ABONNE_EMAIL="sentinelle-abonne@kairocareer.app"
RAILWAY_PROJECT="048a0378-e586-4674-bb07-f25b156f9c88"
RAILWAY_SERVICE="kairo-sentinelle"
RAILWAY_ENV="production"

if [[ $DRY_RUN -eq 1 ]]; then
  echo "DRY-RUN — créer ou retrouver deux comptes internes confirmés, sans e-mail."
  echo "DRY-RUN — faire tourner leurs mots de passe et le jeton RPC, puis appliquer la configuration interne en base."
  echo "DRY-RUN — poser cinq variables masquées sur Railway / kairo-sentinelle (production)."
  exit 0
fi

for tool in curl jq openssl railway; do
  command -v "$tool" >/dev/null || { echo "Outil requis absent: $tool" >&2; exit 1; }
done
[[ -n "$SERVICE_KEY" ]] || { echo "SUPABASE_SERVICE_ROLE_KEY absente de scraper/.env." >&2; exit 1; }

LIBRE_PASSWORD="$(openssl rand -base64 36 | tr -d '\n')"
ABONNE_PASSWORD="$(openssl rand -base64 36 | tr -d '\n')"
RPC_SECRET="$(openssl rand -hex 32)"

auth_request() {
  local method="$1" path="$2" body="${3:-}"
  if [[ -n "$body" ]]; then
    printf '%s' "$body" | curl --silent --show-error --fail \
      --request "$method" "$SUPABASE_URL/auth/v1/$path" \
      --config <(curl_auth_config) \
      --header "Content-Type: application/json" --data-binary @-
  else
    curl --silent --show-error --fail --request "$method" "$SUPABASE_URL/auth/v1/$path" \
      --config <(curl_auth_config)
  fi
}

curl_auth_config() {
  printf 'header = "apikey: %s"\nheader = "Authorization: Bearer %s"\n' "$SERVICE_KEY" "$SERVICE_KEY"
}

ensure_user() {
  local email="$1" password="$2" id body
  id="$(auth_request GET "admin/users?page=1&per_page=1000" | jq -r --arg email "$email" '.users[] | select((.email // "" | ascii_downcase) == ($email | ascii_downcase)) | .id' | head -n 1)"
  body="$(SENTINELLE_SETUP_EMAIL="$email" SENTINELLE_SETUP_PASSWORD="$password" \
    jq -cn '{email:env.SENTINELLE_SETUP_EMAIL,password:env.SENTINELLE_SETUP_PASSWORD,email_confirm:true}')"
  if [[ -n "$id" ]]; then
    auth_request PUT "admin/users/$id" "$body" >/dev/null
  else
    id="$(auth_request POST "admin/users" "$body" | jq -r '.id')"
  fi
  [[ "$id" =~ ^[0-9a-f-]{36}$ ]] || { echo "Identifiant Auth invalide pour un compte sentinelle." >&2; exit 1; }
  printf '%s' "$id"
}

echo "Comptes Auth internes: création ou rotation en cours (aucun e-mail envoyé)."
LIBRE_ID="$(ensure_user "$LIBRE_EMAIL" "$LIBRE_PASSWORD")"
ABONNE_ID="$(ensure_user "$ABONNE_EMAIL" "$ABONNE_PASSWORD")"

echo "Configuration interne: budget IA nul, accès Pro sans Stripe et accueil abonné."
SENTINELLE_SETUP_SECRET="$RPC_SECRET" SENTINELLE_SETUP_LIBRE="$LIBRE_ID" SENTINELLE_SETUP_ABONNE="$ABONNE_ID" \
  jq -cn '{p_secret:env.SENTINELLE_SETUP_SECRET,p_libre:env.SENTINELLE_SETUP_LIBRE,p_abonne:env.SENTINELLE_SETUP_ABONNE}' | \
  curl --silent --show-error --fail --request POST "$SUPABASE_URL/rest/v1/rpc/sentinel_setup_password_accounts" \
    --config <(curl_auth_config) \
    --header "Content-Type: application/json" --data-binary @- >/dev/null

railway_secret() {
  local key="$1" value="$2"
  printf '%s' "$value" | railway variable set "$key" --stdin \
    --project "$RAILWAY_PROJECT" --service "$RAILWAY_SERVICE" --environment "$RAILWAY_ENV" \
    --skip-deploys >/dev/null
}

echo "Railway: mise à jour rejouable des variables du service (valeurs masquées)."
railway_secret SENTINELLE_LIBRE_EMAIL "$LIBRE_EMAIL"
railway_secret SENTINELLE_ABONNE_EMAIL "$ABONNE_EMAIL"
railway_secret SENTINELLE_LIBRE_PASSWORD "$LIBRE_PASSWORD"
railway_secret SENTINELLE_ABONNE_PASSWORD "$ABONNE_PASSWORD"
railway_secret SENTINELLE_RPC_SECRET "$RPC_SECRET"
echo "Mise en service préparée. Relancer kairo-sentinelle après application de la migration 213."
