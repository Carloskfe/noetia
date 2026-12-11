#!/usr/bin/env bash
# The integrated reader in one real engine: production build, existing Playwright image, no network. One at a time.
# Build first, with the API on the page's own origin as in production:
#   (cd services/web && NEXT_PUBLIC_API_URL=http://localhost:3000/api NEXT_TELEMETRY_DISABLED=1 npx next build)
# usage: run-reader.sh <chromium|firefox|webkit> <out dir> [scenario regex]
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../../../.." && pwd)"; OUT="$(mkdir -p "$2" && cd "$2" && pwd)"
PNPM="$ROOT/node_modules/.pnpm"; WEB="$ROOT/services/web"; TMP="$(mktemp -d)"; PIDS=""; trap 'kill $PIDS 2>/dev/null || true; rm -rf "$TMP"' EXIT
tone() { ffmpeg -v error -f lavfi -i "sine=frequency=440:sample_rate=44100:duration=$1" -ac 1 "${@:3}" "$TMP/$2"; }
tone 60 tone60.mp3 -b:a 64k; tone 6 tone6.mp3 -b:a 64k; tone 60 tone60.wav; chmod -R a+rX "$TMP"
# The standalone server expects its static files beside it; `next build` leaves that copy to the deployment.
SA="$WEB/.next/standalone/services/web"; mkdir -p "$SA/.next/static" "$SA/public"
SINK=()
if [ "$1" = firefox ]; then
  PIDS="$("$HERE/null-audio.sh" "$TMP/private")"
  SINK=(-v "$TMP/private/run":/xdg -e XDG_RUNTIME_DIR=/xdg -e PULSE_SERVER=unix:/xdg/pulse/native)
fi
SEEN="$(cat "$HERE/seen.json")"
timeout 1500 docker run "${SINK[@]}" --rm --network none --ipc=host --memory 2g --user "$(id -u):$(id -g)" -e HOME=/tmp -e ONLY="${3:-}" -e SEEN="$SEEN" \
  -v "$HERE":/h:ro -v "$PNPM/playwright-core@1.59.1/node_modules/playwright-core":/pw:ro -v "$PNPM/typescript@5.9.3/node_modules/typescript":/ts:ro \
  -v "$WEB":/web:ro -v "$WEB/.next/static":/web/.next/standalone/services/web/.next/static:ro -v "$WEB/public":/web/.next/standalone/services/web/public:ro \
  -v "$TMP":/audio:ro -v "$OUT":/out \
  mcr.microsoft.com/playwright:v1.59.1-noble node /h/reader-qualify.mjs /pw /ts /web /audio "$1" "/out/$1.json"
