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
echo "Stripe en mode TEST (sandbox) seulement : dashboard.stripe.com/test/apikeys"
echo "Pour le LIVE : bash scripts/setup-stripe-live.sh --site https://… (crée produit, prix, portail, webhook et pose les clés)."
put STRIPE_SECRET_KEY        "Clé Stripe de test (rk_test_… restreinte de préférence, ou sk_test_…)"
put STRIPE_WEBHOOK_SECRET    "Secret du webhook Kairo (whsec_…) — laisse vide s'il n'existe pas encore"
put ANTHROPIC_API_KEY        "Clé API Anthropic (sk-ant-…) — laisse vide tant que pas de lancement public"
put RESEND_API_KEY           "Clé API Resend (re_…) — e-mail de confirmation de commande ; laisse vide si pas encore de domaine vérifié"

echo
vercel env ls production | grep -E "STRIPE|ANTHROPIC|RESEND" || true
echo
echo "Fini. Dis « go » à Claude pour redéployer (via ./deploy.sh depuis un worktree propre)."
