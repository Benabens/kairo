#!/usr/bin/env bash
set -euo pipefail

# Compte de RELECTURE des annuaires d'apps (ChatGPT, Claude) — mcp/docs/annuaire-chatgpt.md § 5.
# Crée ou remet à neuf review@kairocareer.app : mot de passe neuf (rangé dans le trousseau macOS,
# affiché UNE fois sur un terminal), accès offert sans Stripe (migration 226), données fictives
# réalistes (app/scripts/review-account.mts). Rejouable. Mot de passe jamais en argument d'un
# processus, jamais dans un fichier, jamais dans une sortie redirigée.
#
#   scripts/review-account/setup.sh --dry                     # le plan, sans réseau ni clé
#   bwsr all -- scripts/review-account/setup.sh --yes         # mise en place (Cowork, migration 226 appliquée)
#   bwsr all -- scripts/review-account/setup.sh --revoke --yes  # fin de relecture
#
# Options : --email <adresse> · --days <1-90> (30) · --wait-min <minutes> (20).

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
EMAIL="review@kairocareer.app"
SERVICE="kairo-review"
DRY=0
REVOKE=0
YES=0
PASS_ARGS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry) DRY=1 ;;
    --revoke) REVOKE=1 ;;
    --yes) YES=1 ;;
    --email) EMAIL="${2:?--email <adresse>}"; shift ;;
    --days|--wait-min) PASS_ARGS+=("$1" "${2:?$1 <nombre>}"); shift ;;
    *) echo "Usage : scripts/review-account/setup.sh [--dry] [--revoke] [--yes] [--email <adresse>] [--days N] [--wait-min M]" >&2; exit 2 ;;
  esac
  shift
done
EMAIL="$(printf '%s' "$EMAIL" | tr '[:upper:]' '[:lower:]')"
[[ "$EMAIL" =~ ^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$ ]] || { echo "Adresse invalide." >&2; exit 2; }

SEED=(npx --no-install tsx scripts/review-account.mts --email "$EMAIL" "${PASS_ARGS[@]+"${PASS_ARGS[@]}"}")
[[ -d "$ROOT/app/node_modules" ]] || { echo "Dépendances de l'app absentes : (cd app && npm ci)." >&2; exit 1; }

if [[ $DRY -eq 1 ]]; then
  cd "$ROOT/app"
  if [[ $REVOKE -eq 1 ]]; then "${SEED[@]}" --dry --revoke; else "${SEED[@]}" --dry; fi
  echo "Trousseau : service « $SERVICE », compte « $EMAIL » (security add-generic-password -U)."
  exit 0
fi

for tool in security openssl npx; do
  command -v "$tool" >/dev/null || { echo "Outil requis absent : $tool" >&2; exit 1; }
done
for var in SUPABASE_SERVICE_ROLE_KEY; do
  [[ -n "${!var:-}" ]] || { echo "$var absente : lancer avec « bwsr all -- … »." >&2; exit 1; }
done
URL="${NEXT_PUBLIC_SUPABASE_URL:-${SUPABASE_URL:-}}"
[[ -n "$URL" ]] || { echo "NEXT_PUBLIC_SUPABASE_URL absente : lancer avec « bwsr all -- … »." >&2; exit 1; }
[[ -n "${NEXT_PUBLIC_SUPABASE_ANON_KEY:-${SUPABASE_ANON_KEY:-}}" ]] || { echo "NEXT_PUBLIC_SUPABASE_ANON_KEY absente." >&2; exit 1; }

# Garde-fou : une écriture réelle se demande explicitement, avec la base visée sous les yeux.
HOST="${URL#https://}"; HOST="${HOST%%/*}"
if [[ $YES -ne 1 ]]; then
  echo "Base visée : $HOST. Relancer avec --yes pour écrire (ou --dry pour voir le plan)." >&2
  exit 2
fi

cd "$ROOT/app"

if [[ $REVOKE -eq 1 ]]; then
  "${SEED[@]}" --revoke
  security delete-generic-password -s "$SERVICE" -a "$EMAIL" >/dev/null 2>&1 || true
  echo "Trousseau : entrée « $SERVICE » / « $EMAIL » retirée."
  exit 0
fi

# Mot de passe : 28 caractères alphanumériques en groupes de 4 (≈ 166 bits), facile à recopier.
# (`cut`, pas `head` : sous pipefail, un SIGPIPE de `tr` ferait échouer l'affectation.)
RAW="$(openssl rand -base64 96 | LC_ALL=C tr -dc 'A-Za-z0-9' | cut -c1-28)"
[[ ${#RAW} -eq 28 ]] || { echo "Génération du mot de passe ratée." >&2; exit 1; }
PASSWORD="$(printf '%s' "$RAW" | sed -E 's/(....)/\1-/g; s/-$//')"
unset RAW

# Trousseau D'ABORD (le mot de passe n'est jamais perdu), par l'entrée standard de `security -i` :
# il n'apparaît pas dans la liste des processus. -U : remplace l'entrée d'un passage précédent.
printf 'add-generic-password -U -s %s -a %s -l kairo-review-annuaires -w %s\n' "$SERVICE" "$EMAIL" "$PASSWORD" | security -i >/dev/null
[[ "$(security find-generic-password -s "$SERVICE" -a "$EMAIL" -w 2>/dev/null)" == "$PASSWORD" ]] \
  || { echo "Le trousseau n'a pas gardé le mot de passe : rien n'a été changé en ligne." >&2; exit 1; }
echo "Trousseau : mot de passe neuf rangé (service « $SERVICE », compte « $EMAIL »)."

if ! printf '%s\n' "$PASSWORD" | "${SEED[@]}"; then
  echo "Mise en place incomplète (voir ci-dessus). Le script est rejouable : le relancer remet un mot de passe neuf." >&2
  exit 1
fi

if [[ -t 1 ]]; then
  echo
  echo "Identifiants de relecture (affichés une seule fois ; ensuite : security find-generic-password -s $SERVICE -a $EMAIL -w) :"
  echo "  Page   : https://app.kairocareer.app/login/relecture"
  echo "  E-mail : $EMAIL"
  echo "  Mot de passe : $PASSWORD"
else
  echo "Sortie redirigée : mot de passe NON affiché. Le lire : security find-generic-password -s $SERVICE -a $EMAIL -w"
fi
unset PASSWORD
