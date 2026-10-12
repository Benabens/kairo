#!/usr/bin/env bash
# Pose la clé Resend partout où Kairo envoie des e-mails. À lancer par Ben :
#   Vercel (projet app, Production) : RESEND_API_KEY — confirmation de commande, e-mails de l'app
#   GitHub (Benabens/kairo)         : secret RESEND_API_KEY — alertes d'offres, échec de sauvegarde
# La clé est demandée (saisie masquée), vérifiée auprès de Resend, rangée dans le vault.
# Les expéditeurs (KAIRO_MAIL_FROM, KAIRO_ALERT_FROM) et KAIRO_ALERT_TO sont déjà posés.
set -uo pipefail
export PATH="/opt/homebrew/bin:$PATH"
cd "$(dirname "$0")/.."
VAULT_NOTE="$HOME/Library/Mobile Documents/iCloud~md~obsidian/Documents/Brain/Comptes & accès (sensible).md"

KEY=""
for essai in 1 2 3; do
  echo
  read -r -s -p "Colle la clé Resend (commence par re_), puis Entrée — rien ne s'affiche, c'est normal : " KEY; echo
  KEY=$(printf '%s' "$KEY" | tr -d '[:space:]')
  body=$(curl -s -H "Authorization: Bearer $KEY" https://api.resend.com/domains)
  # Clé complète → liste des domaines ; clé « envoi seulement » → « restricted_api_key » : les deux conviennent.
  if [[ "$KEY" == re_* ]] && { [[ "$body" == *'"data"'* ]] || [[ "$body" == *restricted* ]]; }; then break; fi
  echo "✗ Clé refusée par Resend (essai $essai/3)."; KEY=""
done
[ -n "$KEY" ] || { echo "Clé non valide. Resend → API Keys → Create API Key, puis relance."; exit 1; }
echo "• Clé acceptée"

if [ -f "$VAULT_NOTE" ] && ! grep -qF "$KEY" "$VAULT_NOTE"; then
  printf '\n## Kairo — clé Resend (%s)\n- `RESEND_API_KEY` = `%s` (Vercel app + secret GitHub ; domaine kairocareer.app)\n' "$(date +%d/%m/%Y)" "$KEY" >> "$VAULT_NOTE"
  echo "• Clé rangée dans le vault (Comptes & accès (sensible))"
fi

printf '%s' "$KEY" | gh secret set RESEND_API_KEY --repo Benabens/kairo >/dev/null && echo "• Secret GitHub RESEND_API_KEY posé"
( cd app
  vercel env rm RESEND_API_KEY production --yes >/dev/null 2>&1 || true
  printf '%s' "$KEY" | vercel env add RESEND_API_KEY production --sensitive >/dev/null && echo "• Vercel RESEND_API_KEY posé" )

echo
echo "✓ Fini. L'app l'utilisera à son prochain déploiement (Cowork s'en charge)."
