#!/usr/bin/env bash
# Pose les secrets des services Railway de Kairo (kairo-llm-worker, kairo-apply) et la clé de
# profil candidat dans Vercel. À lancer par Ben, une fois :  bash scripts/setup-railway-secrets.sh
# Les valeurs sont lues dans les fichiers locaux gitignorés (scraper/.env, app/.env.local) ;
# seule la clé Claude est demandée (saisie masquée). Aucune valeur n'est affichée.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
PROJECT=048a0378-e586-4674-bb07-f25b156f9c88   # projet Railway « kairo » (créé le 07/10)
ENVIRONMENT=production

val() { { grep -E "^$1=" "$2" 2>/dev/null || true; } | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
trap 'echo "✗ Arrêt à la ligne $LINENO (aucune clé affichée)."' ERR

SERVICE_ROLE=$(val SUPABASE_SERVICE_ROLE_KEY scraper/.env)
[ -n "$SERVICE_ROLE" ] || SERVICE_ROLE=$(val SUPABASE_SERVICE_ROLE_KEY app/.env.local)
[ -n "$SERVICE_ROLE" ] || { echo "✗ SUPABASE_SERVICE_ROLE_KEY introuvable dans scraper/.env"; exit 1; }

PROFILE_KEY=$(val KAIRO_APPLY_PROFILE_KEY app/.env.local)
if [ -z "$PROFILE_KEY" ]; then
  PROFILE_KEY=$(openssl rand -base64 32)
  printf '\nKAIRO_APPLY_PROFILE_KEY=%s\n' "$PROFILE_KEY" >> app/.env.local
  echo "• Clé de profil candidat générée et gardée dans app/.env.local"
fi

ANTHROPIC=$(val ANTHROPIC_API_KEY scraper/.env)
CLIP=$(pbpaste 2>/dev/null | tr -d '[:space:]' || true)
if [ -z "$ANTHROPIC" ] && [[ "$CLIP" == sk-ant-* ]]; then
  ANTHROPIC="$CLIP"; echo "• Clé Claude prise dans le presse-papiers"
fi
if [ -z "$ANTHROPIC" ]; then
  read -r -s -p "Colle ta clé API Claude (console.anthropic.com → API Keys), puis Entrée : " ANTHROPIC; echo
fi
[ -n "$ANTHROPIC" ] || { echo "✗ clé Claude vide"; exit 1; }
VAULT_NOTE="$HOME/Library/Mobile Documents/iCloud~md~obsidian/Documents/Brain/Comptes & accès (sensible).md"
if [ -f "$VAULT_NOTE" ] && ! grep -qF "$ANTHROPIC" "$VAULT_NOTE"; then
  printf '\n## Kairo — clé API Claude du worker Railway (%s)\n- `ANTHROPIC_API_KEY` = `%s` (Railway kairo-llm-worker ; compte Claude Console pro, clé « kairo-worker »)\n' "$(date +%d/%m/%Y)" "$ANTHROPIC" >> "$VAULT_NOTE"
  echo "• Clé Claude gardée dans le vault (Comptes & accès (sensible))"
fi

CAP=${KAIRO_CAP:-50}   # budget IA mensuel tous comptes : 50 $ déjà posé dans Railway, changé seulement si KAIRO_CAP est donné

TMP=$(mktemp -d); cd "$TMP"
railway link --project "$PROJECT" --environment "$ENVIRONMENT" >/dev/null

setvar() { # service clé valeur — la valeur passe par stdin, jamais en argument
  printf '%s' "$3" | railway variable set "$2" --stdin --service "$1" --environment "$ENVIRONMENT" --skip-deploys >/dev/null
}
echo "• kairo-apply…"
setvar kairo-apply SUPABASE_SERVICE_ROLE_KEY "$SERVICE_ROLE"
setvar kairo-apply KAIRO_APPLY_PROFILE_KEY "$PROFILE_KEY"
echo "• kairo-llm-worker…"
setvar kairo-llm-worker SUPABASE_SERVICE_ROLE_KEY "$SERVICE_ROLE"
setvar kairo-llm-worker ANTHROPIC_API_KEY "$ANTHROPIC"
[ -n "${KAIRO_CAP:-}" ] && setvar kairo-llm-worker KAIRO_SPEND_CAP_USD "$CAP"   # sinon le plafond déjà posé (50 $) est gardé
railway redeploy --service kairo-apply --yes >/dev/null
railway redeploy --service kairo-llm-worker --yes >/dev/null
cd "$ROOT"; rm -rf "$TMP"

echo "• Vercel (projet app, Production)…"
cd app
vercel env rm KAIRO_APPLY_PROFILE_KEY production --yes >/dev/null 2>&1 || true
printf '%s' "$PROFILE_KEY" | vercel env add KAIRO_APPLY_PROFILE_KEY production --sensitive >/dev/null
cd "$ROOT"

echo
echo "✓ Fini. Railway redémarre les deux services ; Vercel prendra la clé au prochain déploiement."
echo "  Dernière étape (30 s) : console.anthropic.com → Settings → Limits → même plafond mensuel : ${CAP} \$."
