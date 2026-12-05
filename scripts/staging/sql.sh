#!/bin/zsh
# Une requête SQL sur la base de STAGING (jamais la prod), par la CLI Supabase liée à staging dans un
# dossier hors du dépôt (~/.config/kairo/staging-link) : le lien prod du dépôt n'est jamais touché.
#   scripts/staging/sql.sh "select 1"          # texte
#   scripts/staging/sql.sh -f fichier.sql       # fichier
# Garde-fou : la référence est celle de staging ; la prod (ealoldcwufvzytyhonpi) est refusée.
set -eu
REF=${KAIRO_STAGING_REF:-zuhndkoyaukaycmezzir}
[[ "$REF" == "ealoldcwufvzytyhonpi" ]] && { echo "REFUS : c'est la prod" >&2; exit 2; }
LINK=${KAIRO_STAGING_LINK:-$HOME/.config/kairo/staging-link}
if [[ "$(cat "$LINK/supabase/.temp/project-ref" 2>/dev/null)" != "$REF" ]]; then
  mkdir -p "$LINK/supabase"
  supabase link --project-ref "$REF" --workdir "$LINK" < /dev/null > /dev/null
fi
[[ "$(cat "$LINK/supabase/.temp/project-ref")" == "$REF" ]] || { echo "lien staging introuvable" >&2; exit 2; }
if [[ "${1:-}" == "-f" ]]; then
  supabase db query --linked --workdir "$LINK" -f "$2"
else
  supabase db query --linked --workdir "$LINK" "$1"
fi
