#!/usr/bin/env bash
# Colle les secrets Stripe / Anthropic dans Vercel (projet app) SANS qu'ils passent par un chat.
# Usage : bash ~/Projects/kairo/scripts/setup-vercel-billing.sh
# Saisie masquée ; laisse vide pour sauter une clé. Les clés ne sont jamais écrites sur disque.
set -euo pipefail
cd "$(dirname "$0")/../app"
export PATH="/opt/homebrew/bin:$HOME/.local/bin:$PATH"

put() { # nom, description
  local name="$1" desc="$2" val=""
  printf '\n%s\n%s : ' "$desc" "$name"
  read -rs val; echo
  if [ -z "$val" ]; then echo "  → sauté"; return; fi
  for env in production preview; do
    vercel env rm "$name" "$env" -y >/dev/null 2>&1 || true
    printf %s "$val" | vercel env add "$name" "$env" >/dev/null
  done
  echo "  → $name enregistré (production + preview)"
  unset val
}

echo "== Kairo : secrets de paiement dans Vercel =="
echo "Stripe (mode TEST) : dashboard.stripe.com/test/apikeys"
put STRIPE_SECRET_KEY        "Clé secrète Stripe (sk_test_…)"
put NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY "Clé publiable Stripe (pk_test_…)"
put STRIPE_WEBHOOK_SECRET    "Secret du webhook Kairo (whsec_…) — laisse vide s'il n'existe pas encore"
put ANTHROPIC_API_KEY        "Clé API Anthropic (sk-ant-…) — laisse vide tant que pas de lancement public"

echo
vercel env ls production | grep -E "STRIPE|ANTHROPIC" || true
echo
echo "Fini. Dis « go » à Claude pour redéployer (via ./deploy.sh depuis un worktree propre)."
