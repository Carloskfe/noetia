#!/usr/bin/env bash
# The smoke test, with the Playwright image already on this computer. Start the demonstration first. One engine at a time.
# The container uses this computer's network to reach localhost; every request the pages make is recorded and checked.
# usage: run-smoke.sh <chromium|firefox|webkit> <out dir> [id regex]
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; OUT="$(mkdir -p "$2" && cd "$2" && pwd)"; PW="${PLAYWRIGHT_CORE:-$HOME/Noetia-e1ai1/node_modules/.pnpm/playwright-core@1.59.1/node_modules/playwright-core}"
TMP="$(mktemp -d)"; PIDS=""; trap 'kill $PIDS 2>/dev/null || true; rm -rf "$TMP"' EXIT; SINK=()
if [ "$1" = firefox ]; then
  PIDS="$("$HERE/../../nem027-e1a-r2-20261210/harness/null-audio.sh" "$TMP/private")"
  SINK=(-v "$TMP/private/run":/xdg -e XDG_RUNTIME_DIR=/xdg -e PULSE_SERVER=unix:/xdg/pulse/native)
fi
REC="${NOETIA_UAT_HOME:-$HOME/noetia-uat}/evidence"; [ ! -e "$REC/uat-record.json" ] || { echo "There is a test record. The smoke test does not run beside it."; exit 1; }
timeout 1200 docker run "${SINK[@]}" --rm --network host --ipc=host --memory 2g --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$HERE":/h:ro -v "$PW":/pw:ro -v "$OUT":/out \
  mcr.microsoft.com/playwright:v1.59.1-noble node /h/smoke.mjs /pw "$1" /out "${3:-}" || R=$?
# What the smoke test typed into the form is not a record of a person.
grep -q "SMOKE TEST" "$REC/uat-record.json" 2>/dev/null && rm -f "$REC/uat-record.json" "$REC/uat-record.md"
exit "${R:-0}"
