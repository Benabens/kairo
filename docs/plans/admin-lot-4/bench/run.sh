#!/bin/zsh
# Banc de l'admin, lot 4 (Santé et palette ⌘K) — base LOCALE, rien ne sort de la machine.
# Postgres local (embedded.sh) + PostgREST (rest.sh) + faux Supabase Auth (scripts/opening/sim_gateway.mjs),
# données inventées (scripts/opening/seed.sql puis seed-health.sql), l'app compilée, puis check.py
# (Playwright SANS fenêtre, 1440 et 390). Pas de clé Stripe, aucune API payante.
#
#   POSTGREST_BIN=/chemin/postgrest docs/plans/admin-lot-4/bench/run.sh
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../../.." && pwd)"
export LC_ALL=en_US.UTF-8
export KAIRO_PG_DIR=${KAIRO_PG_DIR:-/tmp/kairo-pg-lot4}
export KAIRO_PG_SOCK=${KAIRO_PG_SOCK:-/tmp/kpg-l4}
export KAIRO_PG_PORT=${KAIRO_PG_PORT:-54371}
export KAIRO_REST_PORT=${KAIRO_REST_PORT:-54372}
export KAIRO_POSTGREST_PORT=${KAIRO_POSTGREST_PORT:-54373}
export KAIRO_SIM_PORT=${KAIRO_SIM_PORT:-54374}
export KAIRO_TEST_JWT_SECRET=${KAIRO_TEST_JWT_SECRET:-kairo-local-test-secret-not-a-real-key-0123456789}
export KAIRO_TEST_REST_DB_URL="postgresql://postgres@127.0.0.1:$KAIRO_PG_PORT/kairo_rest"
APP_PORT=${KAIRO_BENCH_APP_PORT:-3144}
SIM_URL="http://127.0.0.1:$KAIRO_SIM_PORT"
LOGS="$KAIRO_PG_DIR/bench-logs"
PIDS=()
cleanup() {
  for pid in $PIDS; do kill "$pid" 2>/dev/null || true; done
  "$ROOT/scraper/tests/pg/rest.sh" down || true
}
trap cleanup EXIT INT TERM
for port in $KAIRO_SIM_PORT $APP_PORT; do
  if lsof -nP -iTCP:$port -sTCP:LISTEN >/dev/null 2>&1; then echo "ÉCHEC : le port $port est pris" >&2; exit 1; fi
done

echo "▸ base locale + PostgREST + données"
"$ROOT/scraper/tests/pg/embedded.sh" up "$KAIRO_PG_DIR" >/dev/null 2>&1
"$ROOT/scraper/tests/pg/rest.sh" up >/dev/null
mkdir -p "$LOGS"
psql -X -q "$KAIRO_TEST_REST_DB_URL" -v ON_ERROR_STOP=1 -f "$ROOT/scripts/opening/seed.sql" >/dev/null
psql -X -q "$KAIRO_TEST_REST_DB_URL" -v ON_ERROR_STOP=1 -f "$HERE/seed-health.sql" >/dev/null
export KAIRO_OWNER_EMAIL=$(psql -X -qAt "$KAIRO_TEST_REST_DB_URL" -c "select email from auth.users where id = public.kairo_owner_id()")

echo "▸ faux Supabase Auth ($SIM_URL)"
node "$ROOT/scripts/opening/sim_gateway.mjs" >"$LOGS/gateway.log" 2>&1 &
PIDS+=($!)
ANON_KEY=$(node -e '
  const { createHmac } = require("node:crypto");
  const b = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const body = b({ alg: "HS256", typ: "JWT" }) + "." + b({ role: "anon", iss: "kairo-sim", exp: Math.floor(Date.now() / 1000) + 86400 });
  console.log(body + "." + createHmac("sha256", process.env.KAIRO_TEST_JWT_SECRET).update(body).digest("base64url"));')

echo "▸ compilation et service de l'app"
cd "$ROOT/app"
APP_ENV=(env -u NODE_ENV -u DEV_SKIP_AUTH -u STRIPE_SECRET_KEY -u KAIRO_SPEND_CAP_USD KAIRO_SIGNUP_OPEN=1
  NEXT_PUBLIC_SUPABASE_URL="$SIM_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$ANON_KEY" ALLOWED_EMAIL="$KAIRO_OWNER_EMAIL")
[[ -n "${KAIRO_BENCH_SKIP_BUILD:-}" && -f .next/BUILD_ID ]] || $APP_ENV npx next build --turbopack >"$LOGS/build.log" 2>&1 \
  || { tail -30 "$LOGS/build.log" >&2; exit 1; }
$APP_ENV npx next start -p "$APP_PORT" >"$LOGS/app.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 1 80); do curl -sf -o /dev/null "http://localhost:$APP_PORT/login" && break; sleep 0.25; done

echo "▸ vérifications (Playwright sans fenêtre)"
cd "$ROOT/scraper"
KAIRO_SIM_URL="$SIM_URL" KAIRO_BENCH_APP="http://localhost:$APP_PORT" KAIRO_BENCH_OUT="$HERE/.." \
  uv run python "$HERE/check.py"
