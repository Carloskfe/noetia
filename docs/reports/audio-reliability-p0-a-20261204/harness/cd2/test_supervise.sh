#!/usr/bin/env bash
# NEM-027 C/D-2 — supervisor self-tests (PA-CD-09). usage: test_supervise.sh <log.jsonl>
set -u
H="$(cd "$(dirname "$0")" && pwd)"; LOG="$1"; : > "$LOG"; S="python3 -I $H/supervise.py --log $LOG"
R=/home/carloskfe/nem027-cd; mkdir -p $R/tmp
expect() { if [ "$2" = "$3" ]; then echo "PASS $1 (rc=$3)"; else echo "FAIL $1 (expected rc=$2, got $3)"; fi; }
$S --label t1-normal -- python3 -c "print('ok')" >/dev/null; expect normal-run 0 $?
$S --label t2-proc-rss --max-proc-rss-mib 256 -- python3 -c "import time; b=bytearray(400*1024*1024); time.sleep(5)"; expect proc-rss-violation 98 $?
$S --label t3-tree-rss --max-proc-rss-mib 256 --max-tree-rss-mib 256 -- bash -c 'python3 -c "import time; b=bytearray(150*1024*1024); time.sleep(6)" & python3 -c "import time; b=bytearray(150*1024*1024); time.sleep(6)" & wait'; expect tree-rss-violation 98 $?
$S --label t4-timeout --max-elapsed-s 1 -- sleep 10; expect timeout 124 $?
$S --label t5-workdir --max-workdir-bytes 100000000 -- bash -c "head -c 300000000 /dev/zero > $R/tmp/grow.bin; sleep 3"; expect workdir-violation 98 $?; rm -f $R/tmp/grow.bin
PF=$R/tmp/t6.pids; rm -f $PF
$S --label t6-child-cleanup --max-elapsed-s 1 -- bash -c "sleep 300 & echo \$! >> $PF; sleep 300 & echo \$! >> $PF; wait"; rc=$?; sleep 0.5
alive=0; for pid in $(cat $PF); do [ -e /proc/$pid ] && alive=$((alive+1)) && kill -9 $pid; done
if [ $alive -eq 0 ]; then expect child-cleanup-no-survivors 124 $rc; else echo "FAIL child-cleanup ($alive grandchildren survived)"; fi
( $S --label t7-lock-a -- sleep 2 & sleep 0.3; $S --label t7-lock-b -- true; wait )
w=$(python3 -c "import json;print([json.loads(l)['lockWaitS'] for l in open('$LOG') if 't7-lock-b' in l][0])")
python3 -c "import sys; sys.exit(0 if $w > 1.0 else 1)" && echo "PASS lock-serialisation (second job waited ${w}s)" || echo "FAIL lock-serialisation (waited ${w}s)"
$S --label t8-host-gate --min-mem-mib 9999999 -- true 2>/dev/null; expect host-gate-blocks 97 $?
