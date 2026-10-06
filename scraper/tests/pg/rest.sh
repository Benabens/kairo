#!/bin/zsh
# PostgREST LOCAL devant la base de répétition (jamais la prod) : les tests de bout en bout
# parlent à la base comme l'app et le scraper lui parlent en vrai — mêmes clients, mêmes
# filtres, mêmes rôles (jeton signé → `set role` + claims, comme Supabase).
#
#   ./tests/pg/embedded.sh reset            # la base (voir embedded.sh)
#   ./tests/pg/rest.sh up                   # PostgREST + passerelle /rest/v1, /auth/v1/user
#   ./tests/pg/rest.sh down
#
#   KAIRO_TEST_REST_URL=http://127.0.0.1:54380 uv run pytest tests/test_tenancy_rest.py -q
#   cd ../app && KAIRO_TEST_REST_URL=http://127.0.0.1:54380 npx tsx --test src/lib/__tests__/tenancy-rest.test.mts
#
# Binaire : PostgREST n'est pas dans Homebrew par défaut — POSTGREST_BIN=/chemin/postgrest
# (archive de https://github.com/PostgREST/postgrest/releases), ou `postgrest` dans le PATH.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
CMD=${1:-up}
DIR=${KAIRO_PG_DIR:-${TMPDIR:-/tmp}/kairo-pg}
PG_PORT=${KAIRO_PG_PORT:-54329}
export KAIRO_REST_PORT=${KAIRO_REST_PORT:-54380}
export KAIRO_POSTGREST_PORT=${KAIRO_POSTGREST_PORT:-54381}
# Secret de TEST, public : il ne signe que des jetons pour la base de répétition.
export KAIRO_TEST_JWT_SECRET=${KAIRO_TEST_JWT_SECRET:-kairo-local-test-secret-not-a-real-key-0123456789}
BIN=${POSTGREST_BIN:-$(command -v postgrest || true)}

stop() {
  for f in "$DIR/postgrest.pid" "$DIR/gateway.pid"; do
    [[ -f "$f" ]] && kill "$(cat "$f")" 2>/dev/null || true
    rm -f "$f"
  done
}

case "$CMD" in
  down) stop; exit 0 ;;
  up) ;;
  *) echo "usage : $0 up|down" >&2; exit 2 ;;
esac

[[ -x "$BIN" ]] || { echo "PostgREST introuvable : POSTGREST_BIN=/chemin/postgrest" >&2; exit 1; }
mkdir -p "$DIR"
stop
for port in $KAIRO_REST_PORT $KAIRO_POSTGREST_PORT; do
  if lsof -nP -iTCP:$port -sTCP:LISTEN >/dev/null 2>&1; then
    echo "ÉCHEC : le port $port est pris — choisis KAIRO_REST_PORT / KAIRO_POSTGREST_PORT" >&2
    exit 1
  fi
done

PGRST_DB_URI="postgresql://postgres@127.0.0.1:$PG_PORT/postgres" \
PGRST_DB_SCHEMAS="public,reseau" \
PGRST_DB_ANON_ROLE="anon" \
PGRST_JWT_SECRET="$KAIRO_TEST_JWT_SECRET" \
PGRST_SERVER_HOST="127.0.0.1" \
PGRST_SERVER_PORT="$KAIRO_POSTGREST_PORT" \
PGRST_DB_MAX_ROWS=1000 \
  "$BIN" >"$DIR/postgrest.log" 2>&1 &
echo $! >"$DIR/postgrest.pid"
node "$HERE/rest_gateway.mjs" >"$DIR/gateway.log" 2>&1 &
echo $! >"$DIR/gateway.pid"

for _ in $(seq 1 40); do
  curl -sf -o /dev/null "http://127.0.0.1:$KAIRO_REST_PORT/rest/v1/" && break
  sleep 0.25
done
curl -sf -o /dev/null "http://127.0.0.1:$KAIRO_REST_PORT/rest/v1/" || {
  echo "ÉCHEC : PostgREST ne répond pas — voir $DIR/postgrest.log" >&2
  tail -5 "$DIR/postgrest.log" >&2
  exit 1
}
echo "KAIRO_TEST_REST_URL=http://127.0.0.1:$KAIRO_REST_PORT"
echo "KAIRO_TEST_JWT_SECRET=$KAIRO_TEST_JWT_SECRET"
