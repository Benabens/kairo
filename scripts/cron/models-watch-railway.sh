#!/usr/bin/env bash
# Démarrage du service cron Railway « kairo-models-watch » (lundi 05:23 UTC, docs/CRONS.md) :
# clone le dépôt à jour (main), puis lance la veille telle qu'elle est écrite DANS ce clone
# (scripts/cron/models-watch.sh) — l'image ne porte que les outils.
#
# Variables : ANTHROPIC_API_KEY ; GH_TOKEN (jeton GitHub à grain fin, dépôt Benabens/kairo seul :
# Contents, Issues, Pull requests en lecture-écriture) ; KAIRO_REPO (défaut Benabens/kairo) ;
# RESEND_API_KEY, KAIRO_ALERT_TO, KAIRO_OPS_FROM (alerte d'échec, texte seul : mode complet,
# hors service aujourd'hui — le mode sans jeton passe par le gabarit commun, models_watch_cron.py).
# Le jeton ne s'affiche jamais : git le reçoit par l'assistant d'identifiants de gh, pas par l'URL.
set -euo pipefail
REPO=${KAIRO_REPO:-Benabens/kairo}

# Une veille rouge prévient par e-mail (GitHub le faisait ; Railway non). Sans Resend : le journal.
alert() {
  [[ -n "${RESEND_API_KEY:-}" && -n "${KAIRO_ALERT_TO:-}" ]] || { echo "Pas de RESEND_API_KEY / KAIRO_ALERT_TO : échec dit dans le journal seulement." >&2; return 0; }
  curl -sS -o /dev/null -w 'Alerte d'"'"'échec : Resend %{http_code}\n' https://api.resend.com/emails \
    -H "Authorization: Bearer $RESEND_API_KEY" -H "Content-Type: application/json" \
    -d "{\"from\":\"${KAIRO_OPS_FROM:-${KAIRO_ALERT_FROM:-Kairo <onboarding@resend.dev>}}\",\"to\":[\"$KAIRO_ALERT_TO\"],\"subject\":\"Échec : veille des modèles\",\"text\":\"La veille des modèles du lundi n'a pas abouti. Journal : Railway, projet kairo, service kairo-models-watch (docs/MODELS.md).\"}" >&2 || true
}
WORK=$(mktemp -d)
trap 'status=$?; (( status == 0 )) || alert; rm -rf "$WORK"; exit $status' EXIT
trap 'exit 143' TERM INT

# Tests explicites, pas `: "${X:?}"` : bash en sortirait avec un statut que le piège lit comme 0.
[[ -n "${GH_TOKEN:-}" ]] || { echo "✗ GH_TOKEN absent (docs/CRONS.md)" >&2; exit 1; }
[[ -n "${ANTHROPIC_API_KEY:-}" ]] || { echo "✗ ANTHROPIC_API_KEY absente : veille impossible" >&2; exit 1; }
gh auth setup-git
git clone --quiet --depth 1 --branch main "https://github.com/$REPO.git" "$WORK/kairo"
cd "$WORK/kairo"
git config user.name "Kairo — veille des modèles"
git config user.email "models-watch@kairocareer.app"
scripts/cron/models-watch.sh
