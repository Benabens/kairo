#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
node fonts.mjs
node build-stele3d.mjs
node poster.mjs
uv run --quiet poster.py
node shoot.mjs
node check.mjs
