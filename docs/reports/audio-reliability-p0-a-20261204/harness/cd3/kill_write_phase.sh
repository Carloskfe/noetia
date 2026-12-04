#!/bin/bash
# NEM-027 C/D-3 — A2 rev b: SIGTERM delivered DURING the write phase (once <out>.tmp exists); no .tmp or output may survive.
set -u
H=/home/carloskfe/Noetia-arp0/docs/reports/audio-reliability-p0-a-20261204/harness; B=/home/carloskfe/nem027-cd/work/bench-l4
IN=/home/carloskfe/nem027-cd/inputs/L4/L4-filipenses-x80.mp3; OUT=$B/a2.killed.mp3
mkdir -p "$B"; python3 -I $H/cd3/a2_repack.py "$IN" "$OUT" > /dev/null & PID=$!
for i in $(seq 1 600); do [ -f "$OUT.tmp" ] && break; sleep 0.1; done
sleep 3; SZ=$(stat -c %s "$OUT.tmp" 2>/dev/null || echo 0); kill -TERM $PID; wait $PID; RC=$?
echo "{\"tmpBytesAtKill\": $SZ, \"exitCode\": $RC, \"tmpSurvived\": $([ -e "$OUT.tmp" ] && echo true || echo false), \"outputSurvived\": $([ -e "$OUT" ] && echo true || echo false), \"listing\": \"$(ls -A $B | tr '\n' ' ')\"}"
