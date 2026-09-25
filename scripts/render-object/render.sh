#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
npm --prefix "$SCRIPT_DIR" ci --include=dev --no-audit --no-fund
npm --prefix "$SCRIPT_DIR" run render
