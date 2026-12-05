#!/bin/sh
# NEM-027 C/D-2 — runs INSIDE the qualification container (internal network). umask 077 like the operator.
set -u; umask 077; cd /app
node /x/fake-s3-export.js /fx,/lg 9910 /out/fake-s3-requests.jsonl & FS=$!; sleep 1
export MINIO_ENDPOINT=127.0.0.1 MINIO_PORT=9910 MINIO_ACCESS_KEY=qual-key MINIO_SECRET_KEY=qual-secret-SENTINEL DB_HOST=pg DB_USER=postgres DB_PASS=pw-SENTINEL-ex DB_NAME=exq
T=/x/prod-readonly-object-export.js
E=60000000-0000-0000-0000-000000000001; M=60000000-0000-0000-0000-000000000002
dig() { printf '%s' "$1" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const l=s.split(" ").filter(Boolean).sort().join("\n");console.log(require("crypto").createHash("sha256").update(l).digest("hex"))})'; }
D=$(dig "$E:$SMALL_BYTES $M:$LARGE_BYTES"); A="--allow $E:$SMALL_BYTES --allow $M:$LARGE_BYTES --allowlist-sha256 $D"
run() { n=$1; shift; echo "### $n: $*" >> /out/runs.log; node --max-old-space-size=96 - "$@" < $T > /out/$n.part 2> /out/$n.stderr; echo "exit=$?" >> /out/runs.log; }
jrun() { n=$1; id=$2; shift 2; d=$(dig "$id:$SMALL_BYTES"); run $n --allow $id:$SMALL_BYTES --allowlist-sha256 $d --book-id $id "$@"; }
run X01-plan --plan $A --book-id $E
run X02-export-small --export $A --book-id $E --expect-bytes $SMALL_BYTES
run X03-export-large-636MB --export $A --book-id $M --expect-bytes $LARGE_BYTES --chunk-bytes 8388608
run X04-not-allowlisted --plan $A --book-id 60000000-0000-0000-0000-000000000003
run X05-digest-mismatch --plan --allow $E:$SMALL_BYTES --allowlist-sha256 0000000000000000000000000000000000000000000000000000000000000000 --book-id $E
run X06-expect-bytes-mismatch --export $A --book-id $E --expect-bytes 123
jrun X07-title-not-allowlisted 60000000-0000-0000-0000-000000000008 --plan
jrun X08-etag-changes 60000000-0000-0000-0000-000000000003 --export --expect-bytes $SMALL_BYTES --chunk-bytes 1048576
jrun X09-size-changes 60000000-0000-0000-0000-000000000004 --export --expect-bytes $SMALL_BYTES --chunk-bytes 1048576
jrun X10-short-read 60000000-0000-0000-0000-000000000005 --export --expect-bytes $SMALL_BYTES --chunk-bytes 1048576
jrun X11-hang-timeout 60000000-0000-0000-0000-000000000006 --export --expect-bytes $SMALL_BYTES --request-timeout-ms 2000
jrun X12-range-ignored 60000000-0000-0000-0000-000000000007 --export --expect-bytes $SMALL_BYTES
run X13-max-requests-too-low --export $A --book-id $E --expect-bytes $SMALL_BYTES --chunk-bytes 1048576 --max-requests 3
d9=$(dig "60000000-0000-0000-0000-000000000009:$SMALL_BYTES"); run X14-http-key --plan --allow 60000000-0000-0000-0000-000000000009:$SMALL_BYTES --allowlist-sha256 $d9 --book-id 60000000-0000-0000-0000-000000000009
jrun X15-missing-object 60000000-0000-0000-0000-000000000010 --export --expect-bytes $SMALL_BYTES
DB_HOST=nope run X16-db-unreachable --plan $A --book-id $E
MINIO_PORT=9 run X17-storage-unreachable --export $A --book-id $E --expect-bytes $SMALL_BYTES --connect-timeout-ms 1000
kill $FS
