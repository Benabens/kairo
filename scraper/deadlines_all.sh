#!/bin/zsh
# Relecture LLM de TOUT le backlog deadlines, par lots, jusqu'à épuisement —
# backend claude-cli (abonnement Claude Code, non facturé) UNIQUEMENT.
#
#   nohup ./deadlines_all.sh > /dev/null 2>&1 &        # survit à la fermeture du terminal
#   tail -f /tmp/kairo-deadlines-all.log               # suivre l'avancement
#   kill "$(cat /tmp/kairo-deadlines-all.pid)"         # arrêter proprement (reprise au relancement)
#
# Chaque passe appelle `deadlines_llm.py --limit $LIMIT --workers $WORKERS` ; la
# reprise vient de la colonne deadline_llm_checked_at (une annonce relue ne l'est
# jamais deux fois), donc une passe interrompue ne perd que le lot en cours.
# Une passe en échec (CLI indisponible, limite de débit : exit 1 ou 2) est
# retentée après un répit croissant (1 → 30 min) ; abandon après
# $MAX_CONSECUTIVE_FAILURES échecs d'affilée. Toutes les garanties de
# deadlines_llm.py restent (citation vérifiée, aucune date inventée).
#
# Variables : LOG, PIDFILE, LIMIT (annonces par passe), WORKERS (lots en
# parallèle), MAX_RUNS, MAX_CONSECUTIVE_FAILURES.
set -u
cd "$(dirname "$0")" || exit 1

LOG=${LOG:-/tmp/kairo-deadlines-all.log}
PIDFILE=${PIDFILE:-/tmp/kairo-deadlines-all.pid}
LIMIT=${LIMIT:-300}
WORKERS=${WORKERS:-${KAIRO_LLM_MAX_CONCURRENCY:-2}}
MAX_RUNS=${MAX_RUNS:-80}
MAX_CONSECUTIVE_FAILURES=${MAX_CONSECUTIVE_FAILURES:-8}

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*" >> "$LOG"; }

if [[ -f "$PIDFILE" ]] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; then
  log "déjà en cours (pid $(cat "$PIDFILE")) — rien lancé"
  exit 1
fi
echo $$ > "$PIDFILE"
trap 'rm -f "$PIDFILE"' EXIT
# Pas de veille « inactivité » tant que ça tourne (capot fermé = veille quand même).
command -v caffeinate >/dev/null && caffeinate -i -w $$ &

log "=== DÉMARRAGE — passes de $LIMIT annonces, $WORKERS lots en parallèle, backend claude-cli (gratuit), pid $$"
tot_checked=0; tot_found=0; tot_rejected=0; fails=0; remaining="?"
backoffs=(60 120 300 600 900 1800)

for ((i = 1; i <= MAX_RUNS; i++)); do
  log "=== passe $i/$MAX_RUNS — reste avant la passe : $remaining"
  before=$(wc -l < "$LOG")
  uv run python deadlines_llm.py --limit "$LIMIT" --workers "$WORKERS" --show 5 >> "$LOG" 2>&1
  rc=$?
  chunk=$(tail -n +"$((before + 1))" "$LOG")

  # Bilan de la passe (lignes imprimées par deadlines_llm.py).
  summary=$(printf '%s\n' "$chunk" | grep -E '^Terminé :' | tail -n 1)
  found=$(printf '%s' "$summary" | sed -nE 's/^Terminé : ([0-9]+) deadline.*/\1/p')
  checked=$(printf '%s' "$summary" | sed -nE 's/.* sur ([0-9]+) annonce.*/\1/p')
  rejected=$(printf '%s' "$summary" | sed -nE 's/.* · ([0-9]+) proposition.*/\1/p')
  rest=$(printf '%s\n' "$chunk" | sed -nE 's/^Reste en base : ([0-9]+) annonce.*/\1/p' | tail -n 1)
  tot_found=$((tot_found + ${found:-0}))
  tot_checked=$((tot_checked + ${checked:-0}))
  tot_rejected=$((tot_rejected + ${rejected:-0}))
  [[ -n "$rest" ]] && remaining=$rest

  log "=== passe $i terminée (exit $rc) — cette passe : ${checked:-0} relues, ${found:-0} deadlines gagnées, ${rejected:-0} refus · cumul : $tot_checked relues, $tot_found deadlines, $tot_rejected refus · reste : $remaining"

  if printf '%s\n' "$chunk" | grep -qE 'backlog à jour'; then
    log "=== TERMINÉ — backlog épuisé après $i passe(s) : $tot_checked relues, $tot_found deadlines gagnées, $tot_rejected refus"
    exit 0
  fi
  if [[ $rc -eq 0 ]]; then
    fails=0
    sleep 5
    continue
  fi
  fails=$((fails + 1))
  if [[ $fails -ge $MAX_CONSECUTIVE_FAILURES ]]; then
    log "=== ABANDON après $fails passes en échec d'affilée (CLI indisponible ? limite de débit ?) — reste : $remaining · relance ./deadlines_all.sh pour reprendre"
    exit 1
  fi
  idx=$(( fails < ${#backoffs[@]} ? fails : ${#backoffs[@]} ))
  wait_s=${backoffs[$idx]}
  log "=== passe en échec ($fails d'affilée) — nouvelle tentative dans $((wait_s / 60)) min"
  sleep "$wait_s"
done
log "=== ARRÊT après $MAX_RUNS passes — reste : $remaining · relance ./deadlines_all.sh pour continuer"
exit 1
