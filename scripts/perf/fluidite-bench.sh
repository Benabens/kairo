#!/bin/zsh
# Banc « fluidité » (24/11/2026) : l'app en BUILD DE PRODUCTION (`next start`, jamais `next dev`) contre la base
# LOCALE du banc d'ouverture (Postgres + PostgREST + faux Supabase Auth, scripts/opening). Rien ne sort de la machine.
#
#   scripts/perf/fluidite-bench.sh up      # base + données + faux Auth + compilation + `next start` (port 3121)
#   scripts/perf/fluidite-bench.sh serve   # relance `next start` seul (après une recompilation)
#   scripts/perf/fluidite-bench.sh build   # recompile l'app contre le banc
#   scripts/perf/fluidite-bench.sh down
#
#   KAIRO_BENCH_VOLUME=1 scripts/perf/fluidite-bench.sh up   # + un gros compte (interactions-volume.sql)
#
# Puis : node scripts/perf/fluidite-clicks.mjs http://localhost:3121 (connexion par le lien du faux Auth).
# Le faux Auth journalise chaque requête PostgREST dans $KAIRO_PG_DIR/sim-logs/gateway.log quand
# KAIRO_SIM_TRACE=1 : c'est ce qui compte les requêtes par clic.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
export LC_ALL=C
export KAIRO_PG_DIR=${KAIRO_PG_DIR:-${TMPDIR:-/tmp}/kairo-fluidite-pg}
export KAIRO_PG_SOCK=${KAIRO_PG_SOCK:-/tmp/kairo-fluidite-sock}
export KAIRO_PG_PORT=${KAIRO_PG_PORT:-54477}
export KAIRO_REST_PORT=${KAIRO_REST_PORT:-54480}
export KAIRO_POSTGREST_PORT=${KAIRO_POSTGREST_PORT:-54481}
export KAIRO_SIM_PORT=${KAIRO_SIM_PORT:-54482}
export KAIRO_TEST_JWT_SECRET=${KAIRO_TEST_JWT_SECRET:-kairo-local-test-secret-not-a-real-key-0123456789}
export KAIRO_TEST_REST_DB_URL="postgresql://postgres@127.0.0.1:$KAIRO_PG_PORT/kairo_rest"
export KAIRO_SIM_TRACE=1
export KAIRO_SIM_LATENCY_MS=${KAIRO_SIM_LATENCY_MS:-120}
APP_PORT=${KAIRO_FLUIDITE_PORT:-3121}
SIM_URL="http://127.0.0.1:$KAIRO_SIM_PORT"
LOGS="$KAIRO_PG_DIR/sim-logs"

jwt() {
  node -e '
    const { createHmac } = require("node:crypto");
    const b = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const body = b({ alg: "HS256", typ: "JWT" }) + "." + b({ role: process.argv[1], iss: "kairo-sim", exp: Math.floor(Date.now() / 1000) + 86400 * 30 });
    console.log(body + "." + createHmac("sha256", process.env.KAIRO_TEST_JWT_SECRET).update(body).digest("base64url"));
  ' "$1"
}
owner_email() {
  psql -X -qAt "$KAIRO_TEST_REST_DB_URL" -v ON_ERROR_STOP=1 -c "select email from auth.users where id = public.kairo_owner_id()"
}
stop_pid() { [[ -f "$1" ]] && kill "$(cat "$1")" 2>/dev/null || true; rm -f "$1"; }

build() {
  cd "$ROOT/app"
  env -u NODE_ENV -u KAIRO_SIGNUP_OPEN -u DEV_SKIP_AUTH \
    NEXT_PUBLIC_SUPABASE_URL="$SIM_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$(jwt anon)" \
    ALLOWED_EMAIL="$(owner_email)" npx next build --turbopack >"$LOGS/build.log" 2>&1 \
    || { tail -30 "$LOGS/build.log" >&2; exit 1; }
}
serve() {
  stop_pid "$KAIRO_PG_DIR/app.pid"
  cd "$ROOT/app"
  env -u NODE_ENV -u DEV_SKIP_AUTH -u KAIRO_SIGNUP_OPEN \
    NEXT_PUBLIC_SUPABASE_URL="$SIM_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$(jwt anon)" \
    ALLOWED_EMAIL="$(owner_email)" nohup npx next start -p "$APP_PORT" >"$LOGS/app.log" 2>&1 &
  echo $! >"$KAIRO_PG_DIR/app.pid"
  for _ in $(seq 1 80); do curl -sf -o /dev/null "http://localhost:$APP_PORT/login" && break; sleep 0.25; done
  echo "app : http://localhost:$APP_PORT (compte : $(owner_email), lien de connexion dans $SIM_URL/__mailbox)"
}

case ${1:-up} in
  up)
    "$ROOT/scraper/tests/pg/embedded.sh" up >/dev/null 2>&1
    "$ROOT/scraper/tests/pg/rest.sh" up >/dev/null
    mkdir -p "$LOGS"
    psql -X -q "$KAIRO_TEST_REST_DB_URL" -v ON_ERROR_STOP=1 -f "$ROOT/scripts/opening/seed.sql"
    psql -X -q "$KAIRO_TEST_REST_DB_URL" -v ON_ERROR_STOP=1 -f "$HERE/fluidite-seed.sql"
    # Un gros compte (2 400 offres, 160 candidatures, 400 contacts) : le banc « interactions » (27/11).
    [[ -n "${KAIRO_BENCH_VOLUME:-}" ]] && psql -X -q "$KAIRO_TEST_REST_DB_URL" -v ON_ERROR_STOP=1 -f "$HERE/interactions-volume.sql"
    stop_pid "$KAIRO_PG_DIR/sim.pid"
    nohup node "$ROOT/scripts/opening/sim_gateway.mjs" >"$LOGS/gateway.log" 2>&1 &
    echo $! >"$KAIRO_PG_DIR/sim.pid"
    [[ -n "${KAIRO_FLUIDITE_SKIP_BUILD:-}" && -f "$ROOT/app/.next/BUILD_ID" ]] || build
    serve
    ;;
  build) build ;;
  serve) serve ;;
  down)
    stop_pid "$KAIRO_PG_DIR/app.pid"
    stop_pid "$KAIRO_PG_DIR/sim.pid"
    "$ROOT/scraper/tests/pg/rest.sh" down || true
    ;;
  *) echo "usage : $0 up|build|serve|down" >&2; exit 2 ;;
esac
