#!/usr/bin/env bash
# NEM-027 C/D-1 — L-4 synthetic large object: the local Filipenses object concatenated 80 times
# (636,436,480 B; ~22 h at 64 kb/s; 320 inner chapters). Run only via run-heavy.sh.
set -euo pipefail
ROOT="$1"; IN="$ROOT/inputs"; mkdir -p "$IN/L4"; chmod u+w "$IN/L4"
out="$IN/L4/L4-filipenses-x80.mp3"; rm -f "$out"
for i in $(seq 1 80); do cat "$IN/L1/filipenses-localdev.mp3"; done > "$out"
chmod 0444 "$out"; chmod 0555 "$IN/L4"; stat -c '%s %n' "$out"
