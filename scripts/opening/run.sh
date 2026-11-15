#!/bin/zsh
# SIMULATION D'OUVERTURE DES INSCRIPTIONS — de bout en bout, sur une base LOCALE.
# Rien ne sort de la machine : pas de Supabase, pas de courriel, pas d'appel payant.
#
#   POSTGREST_BIN=/chemin/postgrest scripts/opening/run.sh [dossier de sortie]
#
# Monte, dans l'ordre : Postgres local + toutes les migrations (scraper/tests/pg/embedded.sh),
# PostgREST (rest.sh), les données de Ben (seed.sql), le faux Supabase Auth + faux modèle
# (sim_gateway.mjs), l'app compilée (`next build`) servie DEUX fois — une instance
# « inscriptions fermées » (KAIRO_SIGNUP_OPEN absent : la prod d'aujourd'hui), une
# « ouvertes » — puis déroule simulate.py (navigateur + vrai worker `sdk`).
# Sortie : rapport.md, rapport.json, captures. Code de sortie ≠ 0 si une étape échoue.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT=${1:-$ROOT/docs/opening-simulation}
export LC_ALL=C
export KAIRO_PG_DIR=${KAIRO_PG_DIR:-${TMPDIR:-/tmp}/kairo-opening-pg}
export KAIRO_PG_SOCK=${KAIRO_PG_SOCK:-/tmp/kairo-opening-sock}
export KAIRO_PG_PORT=${KAIRO_PG_PORT:-54377}
export KAIRO_REST_PORT=${KAIRO_REST_PORT:-54390}
export KAIRO_POSTGREST_PORT=${KAIRO_POSTGREST_PORT:-54391}
export KAIRO_SIM_PORT=${KAIRO_SIM_PORT:-54392}
export KAIRO_TEST_JWT_SECRET=${KAIRO_TEST_JWT_SECRET:-kairo-local-test-secret-not-a-real-key-0123456789}
export KAIRO_TEST_REST_DB_URL="postgresql://postgres@127.0.0.1:$KAIRO_PG_PORT/kairo_rest"
CLOSED_PORT=${KAIRO_SIM_APP_CLOSED:-3111}
OPEN_PORT=${KAIRO_SIM_APP_OPEN:-3112}
SIM_URL="http://127.0.0.1:$KAIRO_SIM_PORT"
mkdir -p "$OUT"
LOGS="$KAIRO_PG_DIR/sim-logs"

jwt() {  # jeton de la base de répétition (rôle donné), signé avec le secret de TEST
  node -e '
    const { createHmac } = require("node:crypto");
    const b = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
    const body = b({ alg: "HS256", typ: "JWT" }) + "." + b({ role: process.argv[1], iss: "kairo-sim", exp: Math.floor(Date.now() / 1000) + 86400 });
    console.log(body + "." + createHmac("sha256", process.env.KAIRO_TEST_JWT_SECRET).update(body).digest("base64url"));
  ' "$1"
}
PIDS=()
cleanup() {
  for pid in $PIDS; do kill "$pid" 2>/dev/null || true; done
  "$ROOT/scraper/tests/pg/rest.sh" down || true
}
trap cleanup EXIT INT TERM

for port in $KAIRO_SIM_PORT $CLOSED_PORT $OPEN_PORT; do
  if lsof -nP -iTCP:$port -sTCP:LISTEN >/dev/null 2>&1; then
    echo "ÉCHEC : le port $port est pris" >&2; exit 1
  fi
done

echo "▸ base locale + migrations"
"$ROOT/scraper/tests/pg/embedded.sh" up >/dev/null 2>&1
"$ROOT/scraper/tests/pg/rest.sh" up >/dev/null
mkdir -p "$LOGS"
psql -X -q "$KAIRO_TEST_REST_DB_URL" -v ON_ERROR_STOP=1 -f "$HERE/seed.sql"
OWNER_EMAIL=$(psql -X -qAt "$KAIRO_TEST_REST_DB_URL" -v ON_ERROR_STOP=1 \
  -c "select email from auth.users where id = public.kairo_owner_id()")
export KAIRO_OWNER_EMAIL="$OWNER_EMAIL"

echo "▸ faux Supabase Auth + faux modèle ($SIM_URL)"
node "$HERE/sim_gateway.mjs" >"$LOGS/gateway.log" 2>&1 &
PIDS+=($!)

export ANON_KEY="$(jwt anon)"
export SERVICE_KEY="$(jwt service_role)"

echo "▸ compilation de l'app contre la base locale"
cd "$ROOT/app"
# Une compilation, deux services : seules les variables SERVEUR changent d'une instance à l'autre.
# KAIRO_SIM_SKIP_BUILD=1 : reprend la compilation d'un passage précédent (mêmes ports, même code).
[[ -n "${KAIRO_SIM_SKIP_BUILD:-}" && -f .next/BUILD_ID ]] || env -u NODE_ENV -u KAIRO_SIGNUP_OPEN -u DEV_SKIP_AUTH \
  NEXT_PUBLIC_SUPABASE_URL="$SIM_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$ANON_KEY" \
  ALLOWED_EMAIL="$OWNER_EMAIL" npx next build --turbopack >"$LOGS/build.log" 2>&1 \
  || { tail -30 "$LOGS/build.log" >&2; exit 1; }

serve() {  # port, puis les variables serveur propres à l'instance
  local port=$1; shift
  env -u NODE_ENV -u DEV_SKIP_AUTH -u KAIRO_SIGNUP_OPEN \
    NEXT_PUBLIC_SUPABASE_URL="$SIM_URL" NEXT_PUBLIC_SUPABASE_ANON_KEY="$ANON_KEY" \
    ALLOWED_EMAIL="$OWNER_EMAIL" "$@" npx next start -p "$port" >"$LOGS/app-$port.log" 2>&1 &
  PIDS+=($!)
}
serve "$CLOSED_PORT"                      # la prod d'aujourd'hui : KAIRO_SIGNUP_OPEN absent
# Le jour de l'ouverture — avec une fausse clé Stripe de TEST : le paiement doit rester fermé
# (une clé de test avec les inscriptions ouvertes donnerait le Pro à tous, carte 4242).
serve "$OPEN_PORT" KAIRO_SIGNUP_OPEN=1 STRIPE_SECRET_KEY=sk_test_simulation_pas_une_cle
for port in $CLOSED_PORT $OPEN_PORT; do
  for _ in $(seq 1 80); do
    curl -sf -o /dev/null "http://localhost:$port/login" && break
    sleep 0.25
  done
done

echo "▸ scénario"
cd "$ROOT/scraper"
KAIRO_SIM_URL="$SIM_URL" KAIRO_SIM_OUT="$OUT" KAIRO_SIM_LOGS="$LOGS" \
  KAIRO_SIM_APP_CLOSED="http://localhost:$CLOSED_PORT" KAIRO_SIM_APP_OPEN="http://localhost:$OPEN_PORT" \
  uv run python "$HERE/simulate.py"
