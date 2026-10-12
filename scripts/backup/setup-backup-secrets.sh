#!/usr/bin/env bash
# Met en place les sauvegardes nocturnes (docs/BACKUP.md) en une fois. À lancer par Ben.
# Pré-requis : le mot de passe de la base Supabase dans le presse-papiers
# (Supabase → Project Settings → Database → Reset database password → copier).
# Fait : clé age (créée si absente, privée rangée dans le vault), variable GitHub
# BACKUP_AGE_RECIPIENT, secret GitHub SUPABASE_DB_URL (testé avant), premier run.
# Aucune valeur secrète n'est affichée.
set -uo pipefail
trap 'echo "✗ Arrêt à la ligne $LINENO (aucun secret affiché)."' ERR
export PATH="/opt/homebrew/bin:/opt/homebrew/opt/libpq/bin:$PATH"
cd "$(dirname "$0")/../.."
REPO=Benabens/kairo
KEY="$HOME/kairo-backup.key"
VAULT_NOTE="$HOME/Library/Mobile Documents/iCloud~md~obsidian/Documents/Brain/Comptes & accès (sensible).md"
POOLER_HOST=aws-0-eu-west-1.pooler.supabase.com
DB_USER=postgres.ealoldcwufvzytyhonpi

# 1. Clé de chiffrement
if [ ! -f "$KEY" ]; then
  age-keygen -o "$KEY" 2>/dev/null; chmod 600 "$KEY"
  echo "• Clé de chiffrement créée : $KEY"
fi
PUB=$(age-keygen -y "$KEY")
if [ -f "$VAULT_NOTE" ] && ! grep -qF "$PUB" "$VAULT_NOTE"; then
  { printf '\n## Kairo — clé de déchiffrement des sauvegardes (%s)\n' "$(date +%d/%m/%Y)"
    printf -- '- Fichier : `~/kairo-backup.key` — sans elle, aucune sauvegarde n'"'"'est lisible (docs/BACKUP.md)\n'
    printf -- '- Clé publique : `%s`\n- Clé privée :\n```\n' "$PUB"; cat "$KEY"; printf '```\n'; } >> "$VAULT_NOTE"
  echo "• Clé privée rangée dans le vault (Comptes & accès (sensible))"
fi
gh variable set BACKUP_AGE_RECIPIENT --repo "$REPO" --body "$PUB" >/dev/null
echo "• Variable GitHub BACKUP_AGE_RECIPIENT posée"

# 2. Adresse de la base (mot de passe pris dans le presse-papiers)
OK=""
for essai in 1 2 3; do
  echo
  read -r -s -p "Tape (ou colle) le mot de passe de la base Supabase, puis Entrée — rien ne s'affiche, c'est normal : " PW; echo
  ENC=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1],safe=""))' "$PW")
  URL="postgresql://$DB_USER:$ENC@$POOLER_HOST:5432/postgres"
  if psql "$URL" -Atc "select 1" >/dev/null 2>&1; then OK=1; echo "• Connexion à la base vérifiée"; break; fi
  echo "✗ Mot de passe refusé par la base (essai $essai/3)."
done
if [ -z "$OK" ]; then
  echo
  echo "Ce n'est pas le bon mot de passe. Fais-en un nouveau : Supabase → Database → Settings →"
  echo "« Reset database password » → « Generate a password » → copie-le, puis relance ce fichier."
  exit 1
fi
printf '%s' "$URL" | gh secret set SUPABASE_DB_URL --repo "$REPO" >/dev/null
echo "• Secret GitHub SUPABASE_DB_URL posé"
printf '' | pbcopy   # efface le mot de passe du presse-papiers

# 3. Premier run
gh workflow run backup.yml --repo "$REPO" >/dev/null
echo
echo "✓ Fini. Première sauvegarde lancée (≈ 3 min) : https://github.com/$REPO/actions/workflows/backup.yml"
echo "  Garde aussi ~/kairo-backup.key ailleurs que sur ce Mac (clé USB, gestionnaire de mots de passe)."
