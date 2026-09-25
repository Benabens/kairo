#!/usr/bin/env bash
# Re-génère tous les assets de la landing, prend les captures et fait passer les gates.
set -euo pipefail
cd "$(dirname "$0")"
uv run --quiet stele.py >/dev/null
uv run --quiet paper.py
uv run --quiet tear.py >/dev/null
node inline.mjs
node shoot.mjs
node check.mjs
uv run --quiet verify.py
