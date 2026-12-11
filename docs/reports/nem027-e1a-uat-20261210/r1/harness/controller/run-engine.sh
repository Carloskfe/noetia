#!/usr/bin/env bash
# One real engine, in the already-present Playwright image, with no network. Run one at a time.
# usage: run-engine.sh <chromium|firefox|webkit> <out dir> [scenario regex]
# Firefox fails every element with OnMediaSinkAudioError when there is no audio output, so it gets null-audio.sh.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../../../../../.." && pwd)"; OUT="$(mkdir -p "$2" && cd "$2" && pwd)"
PNPM="$ROOT/node_modules/.pnpm"; AUDIO="$(mktemp -d)"; PIDS=""; trap 'kill $PIDS 2>/dev/null || true; rm -rf "$AUDIO"' EXIT
tone() { ffmpeg -v error -f lavfi -i "sine=frequency=440:sample_rate=44100:duration=$1" -ac 1 "${@:3}" "$AUDIO/$2"; }
tone 60 tone60.mp3 -b:a 64k; tone 6 tone6.mp3 -b:a 64k; tone 60 tone60.wav; chmod -R a+rX "$AUDIO"
SINK=()
if [ "$1" = firefox ]; then
  PIDS="$("$HERE/null-audio.sh" "$AUDIO/private")"
  SINK=(-v "$AUDIO/private/run":/xdg -e XDG_RUNTIME_DIR=/xdg -e PULSE_SERVER=unix:/xdg/pulse/native)
fi
timeout 900 docker run "${SINK[@]}" --rm --network none --ipc=host --memory 2g --user "$(id -u):$(id -g)" -e HOME=/tmp -e ONLY="${3:-}" \
  -v "$HERE":/h:ro -v "$PNPM/playwright-core@1.59.1/node_modules/playwright-core":/pw:ro \
  -v "$PNPM/typescript@5.9.3/node_modules/typescript":/ts:ro -v "$ROOT/services/web/lib":/lib27:ro \
  -v "$AUDIO":/audio:ro -v "$OUT":/out \
  mcr.microsoft.com/playwright:v1.59.1-noble node /h/engine-qualify.mjs /pw /ts /lib27/playback /audio "$1" "/out/$1.json"
