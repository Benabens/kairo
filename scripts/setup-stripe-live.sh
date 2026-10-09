#!/usr/bin/env bash
# Met Stripe en place pour Kairo, en LIVE : produit « Kairo Pro », prix 9 €/mois et 79 €/an
# (lookup_key kairo_pro_monthly), portail client, webhook — puis pose les clés dans
# Vercel (production). À lancer par Ben, avec SES clés : saisie masquée, jamais
# écrites sur disque, jamais affichées, jamais dans un chat.
#
#   bash scripts/setup-stripe-live.sh --site https://app.kairocareer.app
#
# Options :
#   --dry-run          lectures seules : dit ce qui serait créé / modifié
#   --test             même chose sur la sandbox (clés *_test_), sans toucher à Vercel
#                      → recale la sandbox (12 €/mois, 96 €/an) à 9 €/mois et 79 €/an
#   --rotate-webhook   supprime et recrée le webhook (nouveau secret de signature)
#   --no-vercel        ne pousse rien dans Vercel
#
# Idempotent : relancé, il ne recrée rien. Doc : docs/BILLING.md § « Passer en live ».
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH"

MODE=live
for arg in "$@"; do [[ "$arg" == "--test" ]] && MODE=test; done
[[ " $* " == *" --site "* ]] || { echo "✗ --site manquant. Exemple : bash scripts/setup-stripe-live.sh --site https://app.kairocareer.app" >&2; exit 1; }
[[ -d "$ROOT/app/node_modules/stripe" ]] || { echo "✗ Dépendances absentes : cd app && npm ci" >&2; exit 1; }

ask() { # $1 = variable, $2 = invite
  local val=""
  printf '%s : ' "$2" >&2
  read -rs val; echo >&2
  printf -v "$1" '%s' "$val"
}

echo "== Kairo : Stripe $MODE =="
echo "Clé de MISE EN PLACE : écrit produits, prix, portail client et webhooks."
echo "  Dashboard → Developers → API keys. Clé restreinte (rk_${MODE}_…) avec Products, Prices,"
echo "  Customer portal et Webhook endpoints en écriture ; à révoquer une fois le script passé."
ask STRIPE_SETUP_KEY "Clé de mise en place"
[[ -n "$STRIPE_SETUP_KEY" ]] || { echo "✗ Aucune clé saisie." >&2; exit 1; }

STRIPE_RUNTIME_KEY=""
if [[ "$MODE" == live && " $* " != *" --dry-run "* && " $* " != *" --no-vercel "* ]]; then
  echo
  echo "Clé de L'APP : celle que Vercel utilisera. Clé restreinte (rk_live_…) limitée à :"
  echo "  Checkout Sessions (écriture), Customer portal (écriture), Customers (écriture),"
  echo "  Prices, Products, Subscriptions, Webhook endpoints (lecture)."
  echo "  Laisser vide pour ne pas toucher à STRIPE_SECRET_KEY dans Vercel."
  ask STRIPE_RUNTIME_KEY "Clé de l'app"
fi

cd "$ROOT/app"
STRIPE_SETUP_KEY="$STRIPE_SETUP_KEY" STRIPE_RUNTIME_KEY="$STRIPE_RUNTIME_KEY" npx --no-install tsx scripts/stripe-setup.mts "$@"
