#!/bin/zsh
# Rattrapage quotidien LOCAL et GRATUIT — lancé par launchd (com.ben.kairo-nightly)
# chaque jour à 08:30 (heure du Mac, Zurich), et au réveil si le Mac dormait à
# cette heure-là (launchd rejoue un StartCalendarInterval manqué).
#
# Pourquoi : le cron GitHub Actions de 06:00 UTC ingère SANS scorer (pas de clé
# API en CI, choix assumé : tout le LLM reste sur l'abonnement Claude Code).
# Enchaînement, comme l'ancien /tmp/kairo-update.sh :
#   0. la file llm_job (llm_worker.py --backend claude-cli --once : jobs enfilés par l'app ou la CI) ;
#   1. rescore des offres sans score (rescore_all.sh, claude-cli, reprise) ;
#   2. exigences / éligibilité des stages à deadline < 60 j (requirements.py) — et, si
#      NIGHTLY_FIT_TOP est posé, des N offres en tête du classement ; puis le classement de
#      tous les comptes, sans IA (rerank.py --all --scheduled) ;
#   3. rapport docs/requirements-report.md (requirements_report.py) ;
#   4. dossiers « Candidater » préparés avec un ancien profil local : re-préparés
#      (apply_plan.py --refresh --no-llm ; les valeurs de Ben ne sont jamais écrasées).
#
# Garde-fous : verrou pid (jamais deux instances), caffeinate (pas de veille
# d'inactivité pendant le run), journal lisible ~/Library/Logs/kairo/nightly.log
# (+ stdout/stderr bruts de launchd dans launchd.out / launchd.err).
#
#   ./nightly_update.sh            # à la main (mêmes garde-fous)
#   tail -f ~/Library/Logs/kairo/nightly.log
#   launchctl kickstart gui/$(id -u)/com.ben.kairo-nightly   # forcer un run
set -u
export PATH="/opt/homebrew/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin"
cd "$(dirname "$0")" || exit 1

LOGDIR="$HOME/Library/Logs/kairo"
LOG="$LOGDIR/nightly.log"
PIDFILE="$LOGDIR/nightly.pid"
mkdir -p "$LOGDIR"

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "$LOG"; }

# Verrou : « déjà en cours » seulement si ce pid est VIVANT et que c'est bien
# nightly_update. Un run coupé par un redémarrage laisse son pid (le trap EXIT ne tourne
# pas) ; après le redémarrage, ce numéro peut appartenir à un autre programme et la nuit
# se croirait déjà lancée (02/10/2026).
if [[ -f "$PIDFILE" ]]; then
  old=$(cat "$PIDFILE" 2>/dev/null)
  if [[ -n "$old" ]] && kill -0 "$old" 2>/dev/null \
    && ps -p "$old" -o command= 2>/dev/null | grep -q "nightly_update"; then
    log "déjà en cours (pid $old) — rien lancé"
    exit 0
  fi
  log "pid périmé (${old:-vide}) ignoré : run précédent interrompu"
fi
echo $$ > "$PIDFILE"
trap 'rm -f "$PIDFILE"' EXIT
if [[ -n "${KAIRO_NIGHTLY_LOCK_TEST:-}" ]]; then
  log "verrou pris (test) — rien lancé"
  exit 0
fi
command -v caffeinate >/dev/null && caffeinate -i -w $$ &

started=$(date +%s)
log "=== DÉMARRAGE rattrapage quotidien (pid $$)"

# Réseau : au réveil de veille (08:30), le Wi-Fi n'est souvent pas encore là
# (29/09 : httpx.ConnectError « nodename nor servname » → tout le run en échec).
# On attend jusqu'à NIGHTLY_NET_WAIT secondes (défaut 600) que Supabase réponde.
SB_HOST=$(grep -E '^SUPABASE_URL=' .env 2>/dev/null | head -1 | sed -E 's#^SUPABASE_URL=["'"'"']?https?://([^/"'"'"']+).*#\1#')
NET_WAIT=${NIGHTLY_NET_WAIT:-600}; waited=0
until curl -sS -o /dev/null -m 5 "https://${SB_HOST:-supabase.com}" 2>/dev/null; do
  if (( waited >= NET_WAIT )); then
    log "--- réseau toujours absent après ${NET_WAIT}s : rattrapage reporté"
    exit 75
  fi
  (( waited == 0 )) && log "--- réseau absent (${SB_HOST:-supabase.com}) : attente jusqu'à ${NET_WAIT}s"
  sleep 15; waited=$((waited + 15))
done
(( waited > 0 && waited < NET_WAIT )) && log "--- réseau revenu après ${waited}s"

# Les scripts historiques attendent une adresse, mais sa source de vérité est la base :
# kairo_owner_id() puis kairo_users. Elle ne vit que dans l'environnement de ce run.
KAIRO_USER_EMAIL=$(uv run python owner_identity.py)
export KAIRO_USER_EMAIL

# 0/4 : la file llm_job (jobs enfilés par l'app — Réglages modifiés — ou par la CI
# après l'ingestion). Chaque job tourne par passes bornées ; un échec le remet en
# attente avec un répit (jamais de bascule vers l'API payante). Journal : llm-worker.log.
log "--- 0/4 file llm_job (llm_worker.py --backend claude-cli --once, journal $LOGDIR/llm-worker.log)"
uv run python llm_worker.py --backend claude-cli --once >> "$LOGDIR/llm-worker.log" 2>&1
rc0=$?
log "--- 0/4 terminé (exit $rc0) · $(tail -n 1 "$LOGDIR/llm-worker.log" 2>/dev/null)"

# Rescore borné : 2 passes en échec d'affilée (CLI indisponible, limite d'usage
# de l'abonnement…) suffisent pour passer à la suite — les offres restent
# NULL et seront reprises demain. Jamais plus de 10 passes. Un échec ici ne
# bloque NI les exigences NI le rapport. (Le plus souvent la file a déjà tout
# noté : la passe s'arrête aussitôt sur « Rien à noter ».)
log "--- 1/4 rescore des offres sans score (rescore_all.sh, journal /tmp/kairo-rescore-all.log)"
LOG=/tmp/kairo-rescore-all.log PIDFILE=/tmp/kairo-rescore-all.pid \
  MAX_CONSECUTIVE_FAILURES=${NIGHTLY_MAX_FAILURES:-2} MAX_RUNS=${NIGHTLY_MAX_RUNS:-10} ./rescore_all.sh
rc1=$?
log "--- 1/4 terminé (exit $rc1) · $(grep -E '^\[.*=== (TERMINÉ|ABANDON|ARRÊT)' /tmp/kairo-rescore-all.log | tail -n 1 | cut -c22-)"
[[ $rc1 -ne 0 ]] && log "--- 1/4 en échec : on passe aux exigences quand même (les offres sans score seront reprises demain)"

log "--- 2/4 exigences des stages à deadline < 60 j (requirements.py)"
uv run python requirements.py --days 60 --limit 0 >> "$LOG" 2>&1
rc2=$?
# Sur décision de Ben seulement (NIGHTLY_FIT_TOP=50 dans le LaunchAgent) : l'éligibilité des
# N offres en tête du classement, quelle que soit leur échéance (docs/RANKING.md § 8).
if (( ${NIGHTLY_FIT_TOP:-0} > 0 )); then
  uv run python requirements.py --top "$NIGHTLY_FIT_TOP" >> "$LOG" 2>&1
  rc2b=$?
  (( rc2 == 0 )) && rc2=$rc2b
fi
log "--- 2/4 terminé (exit $rc2)"

# Le classement de tous les comptes, sans IA (quelques secondes) : il reprend les exigences
# qui viennent d'être lues (niveau demandé, sponsoring) et les doublons du scan du jour.
# --scheduled : ne fait rien tant que le premier recalcul n'a pas été lancé à la main.
log "--- classement (rerank.py --all --scheduled, sans IA)"
uv run python rerank.py --all --scheduled >> "$LOG" 2>&1
log "--- classement terminé (exit $?)"

log "--- 3/4 rapport (requirements_report.py)"
uv run python requirements_report.py >> "$LOG" 2>&1
rc3=$?
log "--- 3/4 terminé (exit $rc3)"

log "--- 4/4 dossiers de candidature périmés (apply_plan.py --refresh)"
uv run python apply_plan.py --refresh --no-llm >> "$LOG" 2>&1
rc4=$?
log "--- 4/4 terminé (exit $rc4)"

log "=== FINI en $(( ($(date +%s) - started) / 60 )) min — rescore $rc1 · exigences $rc2 · rapport $rc3 · dossiers $rc4"
[[ $rc1 -eq 0 && $rc2 -eq 0 && $rc3 -eq 0 && $rc4 -eq 0 ]]
