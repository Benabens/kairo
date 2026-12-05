#!/bin/zsh
# Pose la configuration auth de STAGING (adresse du site, redirections ; pas de gabarit d'e-mail : voir config.toml)
# par la CLI Supabase, depuis le dossier de lien hors dépôt. Jamais la prod.
#   scripts/staging/auth.sh
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
REF=${KAIRO_STAGING_REF:-zuhndkoyaukaycmezzir}
[[ "$REF" == "ealoldcwufvzytyhonpi" ]] && { echo "REFUS : c'est la prod" >&2; exit 2; }
LINK=${KAIRO_STAGING_LINK:-$HOME/.config/kairo/staging-link}
"$HERE/sql.sh" "select 1" > /dev/null   # crée / vérifie le lien staging
cp "$HERE/config.toml" "$LINK/supabase/config.toml"
cd "$LINK" && supabase config push --project-ref "$REF" --workdir "$LINK" < /dev/null
