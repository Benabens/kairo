#!/bin/zsh
# Re-scoring COMPLET par lots, jusqu'à épuisement — backend claude-cli
# (abonnement Claude Code, non facturé) UNIQUEMENT. Modèle : deadlines_all.sh.
#
#   nohup ./rescore_all.sh > /dev/null 2>&1 &            # survit à la fermeture du terminal
#   tail -f /tmp/kairo-rescore-all.log                   # suivre l'avancement
#   kill "$(cat /tmp/kairo-rescore-all.pid)"             # arrêter proprement (reprise au relancement)
#
# Chaque passe appelle `rescore.py --limit 0 --max-stale $MAX_STALE --confirm-mass-rescore`
# (offres sans score d'abord, puis « stale » les mieux notées d'abord). Une ligne
# notée reçoit la version courante et sort du backlog : une passe interrompue ne
# perd que le lot en cours. Passe en échec (CLI indisponible, limite de débit) :
# nouvelle tentative après un répit croissant (1 → 30 min), abandon après
# $MAX_CONSECUTIVE_FAILURES échecs d'affilée. Jamais de score inventé
# (garanties de rescore.py). Sous `caffeinate -i` : pas de veille d'inactivité
# (capot fermé = veille quand même, la boucle reprend au réveil).
#
# Variables : LOG, PIDFILE, MAX_STALE (offres « stale » par passe), WORKERS,
# MAX_RUNS, MAX_CONSECUTIVE_FAILURES, RESCORE_ARGS (options supplémentaires de
# rescore.py, ex. `--space job --exclude-intern-titles` pour ne renoter que les
# postes salariés sans toucher à la famille « Stage / intern »).
set -u
cd "$(dirname "$0")" || exit 1

LOG=${LOG:-/tmp/kairo-rescore-all.log}
PIDFILE=${PIDFILE:-/tmp/kairo-rescore-all.pid}
MAX_STALE=${MAX_STALE:-1500}
WORKERS=${WORKERS:-${KAIRO_LLM_MAX_CONCURRENCY:-2}}
MAX_RUNS=${MAX_RUNS:-60}
MAX_CONSECUTIVE_FAILURES=${MAX_CONSECUTIVE_FAILURES:-8}
RESCORE_ARGS=${RESCORE_ARGS:-}

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "$LOG"; }

if [[ -f "$PIDFILE" ]] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
  log "déjà en cours (pid $(cat "$PIDFILE")) — rien lancé"
  exit 1
fi
echo $$ > "$PIDFILE"
trap 'rm -f "$PIDFILE"' EXIT
command -v caffeinate >/dev/null && caffeinate -i -w $$ &

log "=== DÉMARRAGE — passes de $MAX_STALE offres stale, $WORKERS lots en parallèle, backend claude-cli (gratuit), pid $$${RESCORE_ARGS:+ · options : $RESCORE_ARGS}"
tot=0; fails=0; remaining="?"
backoffs=(60 120 300 600 900 1800)

for ((i = 1; i <= MAX_RUNS; i++)); do
  log "=== passe $i/$MAX_RUNS — stale avant la passe : $remaining"
  before=$(wc -l < "$LOG")
  uv run python rescore.py --limit 0 --max-stale "$MAX_STALE" \
    --confirm-mass-rescore --workers "$WORKERS" --show 5 ${=RESCORE_ARGS} >> "$LOG" 2>&1
  rc=$?
  chunk=$(tail -n +"$((before + 1))" "$LOG")

  header=$(printf '%s\n' "$chunk" | grep -E '^▸ rescore :' | tail -n 1)
  stale=$(printf '%s' "$header" | sed -nE 's/.*, ([0-9]+) à ancienne stratégie.*/\1/p')
  planned=$(printf '%s' "$header" | sed -nE 's/.*→ ([0-9]+) à noter.*/\1/p')
  scored=$(printf '%s\n' "$chunk" | sed -nE 's/^Terminé : ([0-9]+)\/[0-9]+ notée.*/\1/p' | tail -n 1)
  tot=$((tot + ${scored:-0}))
  [[ -n "$stale" ]] && remaining=$(( stale - ${scored:-0} ))
  (( remaining < 0 )) && remaining=0

  log "=== passe $i terminée (exit $rc) — cette passe : ${scored:-0}/${planned:-0} renotées · cumul : $tot · stale restantes ≈ $remaining"

  if printf '%s\n' "$chunk" | grep -qF 'interrupteur « ai_scoring » coupé'; then
    log "=== ARRÊT — notation IA coupée par l'interrupteur (docs/SWITCHES.md) : rien n'est noté"
    exit 0
  fi
  if printf '%s\n' "$chunk" | grep -qE 'Rien à noter'; then
    log "=== TERMINÉ — backlog épuisé après $i passe(s) : $tot offre(s) renotée(s)"
    exit 0
  fi
  if [[ $rc -eq 0 ]]; then
    fails=0
    sleep 5
    continue
  fi
  fails=$((fails + 1))
  if [[ $fails -ge $MAX_CONSECUTIVE_FAILURES ]]; then
    log "=== ABANDON après $fails passes en échec d'affilée (CLI indisponible ? limite de débit ?) — stale restantes ≈ $remaining · relance ./rescore_all.sh pour reprendre"
    exit 1
  fi
  idx=$(( fails < ${#backoffs[@]} ? fails : ${#backoffs[@]} ))
  wait_s=${backoffs[$idx]}
  log "=== passe en échec ($fails d'affilée) — nouvelle tentative dans $((wait_s / 60)) min"
  sleep "$wait_s"
done
log "=== ARRÊT après $MAX_RUNS passes — stale restantes ≈ $remaining · relance ./rescore_all.sh pour continuer"
exit 1
