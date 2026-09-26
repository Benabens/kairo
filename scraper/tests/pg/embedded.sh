#!/bin/zsh
# Postgres LOCAL de répétition (jamais la prod) : stub `auth` + migrations 001→N.
#
#   ./tests/pg/embedded.sh up   [DIR]   # initdb si besoin, démarre, applique stub + migrations
#   ./tests/pg/embedded.sh down [DIR]   # arrête
#   ./tests/pg/embedded.sh reset [DIR]  # efface et recommence
#   KAIRO_TEST_DB_URL=postgresql://postgres@127.0.0.1:54329/postgres uv run pytest tests/test_*_db.py -q
#
# Binaires : Homebrew postgresql (initdb, pg_ctl, psql dans le PATH). Port 54329,
# superutilisateur `postgres` en `trust` sur localhost (aucun mot de passe).
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
CMD=${1:-up}
DIR=${2:-${KAIRO_PG_DIR:-${TMPDIR:-/tmp}/kairo-pg}}
PORT=${KAIRO_PG_PORT:-54329}
DATA="$DIR/data"
# Socket Unix : chemin court obligatoire (macOS : 103 octets max) — jamais le dossier de données.
SOCK=${KAIRO_PG_SOCK:-/tmp/kairo-pg-sock}
URL="postgresql://postgres@127.0.0.1:$PORT/postgres"

case "$CMD" in
  down)
    [[ -d "$DATA" ]] && pg_ctl -D "$DATA" stop -m fast >/dev/null 2>&1 || true
    exit 0 ;;
  reset)
    [[ -d "$DATA" ]] && pg_ctl -D "$DATA" stop -m fast >/dev/null 2>&1 || true
    rm -rf "$DIR"
    ;;
  up) ;;
  *) echo "usage : $0 up|down|reset [DIR]" >&2; exit 2 ;;
esac

mkdir -p "$DIR" "$SOCK"
if [[ ! -f "$DATA/PG_VERSION" ]]; then
  initdb -D "$DATA" -U postgres --auth=trust --encoding=UTF8 --locale=C >"$DIR/initdb.log" 2>&1
fi
if ! pg_ctl -D "$DATA" status >/dev/null 2>&1; then
  pg_ctl -D "$DATA" -o "-p $PORT -k $SOCK -c listen_addresses=127.0.0.1" -l "$DIR/pg.log" start >/dev/null
fi
for _ in $(seq 1 30); do
  psql "$URL" -c 'select 1' >/dev/null 2>&1 && break
  sleep 0.3
done
psql -q -v ON_ERROR_STOP=1 "$URL" -f "$HERE/auth_stub.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do
  psql -q -v ON_ERROR_STOP=1 "$URL" -f "$f" >/dev/null || { echo "ÉCHEC : $f" >&2; exit 1; }
done
echo "KAIRO_TEST_DB_URL=$URL"
