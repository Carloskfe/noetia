#!/bin/sh
# NEM-027 C/D-5 — export r4 qualification (copy of harness/cd3/export/in-container.sh; tool path changed) INSIDE the container (internal network). umask 077.
set -u; umask 077; cd /app
node /x3/fake-s3-v3.js /fx,/fxrw,/lg 9920 /out/fake-s3-requests.jsonl & FS=$!; sleep 1
export MINIO_ENDPOINT=127.0.0.1 MINIO_PORT=9920 MINIO_USE_SSL=false MINIO_ACCESS_KEY=qual-key MINIO_SECRET_KEY=qual-secret-SENTINEL DB_HOST=pg DB_PORT=5432 DB_USER=postgres DB_PASS=pw-SENTINEL-ex DB_NAME=exq   # r4: every variable explicit
T=/x/prod-readonly-object-export-v4.js
E=70000000-0000-0000-0000-000000000001; M=70000000-0000-0000-0000-000000000002; J=70000000-0000-0000-0000-000000000003
R=70000000-0000-0000-0000-000000000004; N=70000000-0000-0000-0000-000000000005; S=70000000-0000-0000-0000-000000000006
C=70000000-0000-0000-0000-000000000007; X=70000000-0000-0000-0000-000000000008; G=70000000-0000-0000-0000-000000000009
dig() { printf '%s' "$1" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const l=s.split(" ").filter(Boolean).sort().join("\n");console.log(require("crypto").createHash("sha256").update(l).digest("hex"))})'; }
tok() { node -e 'const l=require("fs").readFileSync(process.argv[1],"utf8").split("\n").filter(x=>x.startsWith("{"));console.log(JSON.parse(l[l.length-1]).planToken||"")' "$1"; }
run() { n=$1; shift; echo "### $n: $*" >> /out/runs.log; node --max-old-space-size=96 - "$@" < $T > /work/$n.part 2> /out/$n.stderr; echo "exit=$?" >> /out/runs.log; }
ARGS() { L="$1"; D=$(dig "$L"); A=""; for e in $L; do A="$A --allow $e"; done; echo "$A --allowlist-sha256 $D"; }
AE=$(ARGS "$E:$SMALL $M:$LARGE $J:*")
run Y01-plan-unknown-size-james --plan $AE --book-id $J
run Y02-plan-small --plan $AE --book-id $E
run Y03-export-small --export $AE --book-id $E --expect-bytes $SMALL --plan-token $(tok /out/Y02-plan-small.stderr)
run Y04-plan-large --plan $AE --book-id $M
run Y05-export-large-636MB --export $AE --book-id $M --expect-bytes $LARGE --plan-token $(tok /out/Y04-plan-large.stderr)
run Y06-export-without-plan-token --export $AE --book-id $E --expect-bytes $SMALL
run Y07-export-star-entry-refused --export $AE --book-id $J --expect-bytes $SMALL --plan-token 0000000000000000000000000000000000000000000000000000000000000000
run Y08-wrong-plan-token --export $AE --book-id $E --expect-bytes $SMALL --plan-token 1111111111111111111111111111111111111111111111111111111111111111
AN=$(ARGS "$N:$SMALL"); run Y09-absent-etag --plan $AN --book-id $N
AR=$(ARGS "$R:$SMALL"); run Y10-plan-before-replacement --plan $AR --book-id $R
cp /fx/alt-same-size.mp3 /fxrw/replace-me.mp3; touch -d '2030-01-01' /fxrw/replace-me.mp3     # same-size, different content
run Y11-export-after-same-size-replacement --export $AR --book-id $R --expect-bytes $SMALL --plan-token $(tok /out/Y10-plan-before-replacement.stderr)
AC=$(ARGS "$C:$SMALL"); run Y12-plan-change-during --plan $AC --book-id $C
( sleep 2; cp /fx/alt-same-size.mp3 /fxrw/14-change-during.mp3; touch -d '2031-01-01' /fxrw/14-change-during.mp3 ) &
run Y13-object-changes-during-transfer --export $AC --book-id $C --expect-bytes $SMALL --chunk-bytes 1048576 --plan-token $(tok /out/Y12-plan-change-during.stderr)
mkfifo /work/stall.fifo; ( sleep 40 < /work/stall.fifo ) & HOLD=$!
echo "### Y14-stalled-stdout" >> /out/runs.log
node --max-old-space-size=96 - --export $AE --book-id $E --expect-bytes $SMALL --plan-token $(tok /out/Y02-plan-small.stderr) --stdout-stall-ms 3000 < $T > /work/stall.fifo 2> /out/Y14-stalled-stdout.stderr; echo "exit=$?" >> /out/runs.log
kill $HOLD 2>/dev/null; rm -f /work/stall.fifo
AS=$(ARGS "$S:$SMALL"); run Y15-plan-slow --plan $AS --book-id $S
run Y16-expired-deadline --export $AS --book-id $S --expect-bytes $SMALL --deadline-ms 4000 --plan-token $(tok /out/Y15-plan-slow.stderr)
AX=$(ARGS "$X:$SMALL"); run Y17-plan-interrupt --plan $AX --book-id $X
run Y18-interrupted-body --export $AX --book-id $X --expect-bytes $SMALL --chunk-bytes 1048576 --plan-token $(tok /out/Y17-plan-interrupt.stderr)
AG=$(ARGS "$G:$SMALL"); run Y19-title-not-allowlisted --plan $AG --book-id $G
run Y20-not-allowlisted --plan $AE --book-id $R
run Y21-digest-mismatch --plan --allow $E:$SMALL --allowlist-sha256 0000000000000000000000000000000000000000000000000000000000000000 --book-id $E
kill $FS
