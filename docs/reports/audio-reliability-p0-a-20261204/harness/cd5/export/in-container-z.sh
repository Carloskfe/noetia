#!/bin/sh
# NEM-027 C/D-5 — PA-CD-27 configuration refusals INSIDE the container (internal network). Every case must be refused
# (exit 2) before any database connection or S3 request. The fake S3 logs every request; the host counts PostgreSQL
# 'connection authorized' log lines before and after this container.
set -u; umask 077; cd /app
node /x/test_config.js /x/prod-readonly-object-export-v4.js > /out/z-unit.txt 2>&1; echo "unit exit=$?" >> /out/z-runs.log
node /x3/fake-s3-v3.js /fx 9921 /out/z-fake-s3-requests.jsonl & FS=$!; sleep 1
T=/x/prod-readonly-object-export-v4.js; E=70000000-0000-0000-0000-000000000001
D=$(printf '%s' "$E:$SMALL" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(require("crypto").createHash("sha256").update(s).digest("hex")))')
ARGS="--plan --allow $E:$SMALL --allowlist-sha256 $D --book-id $E"
V="DB_HOST=pg DB_PORT=5432 DB_USER=postgres DB_PASS=pw-SENTINEL-ex DB_NAME=exq MINIO_ENDPOINT=127.0.0.1 MINIO_PORT=9921 MINIO_ACCESS_KEY=qual-key MINIO_SECRET_KEY=qual-secret-SENTINEL MINIO_USE_SSL=false"
z() { n=$1; shift; echo "### $n" >> /out/z-runs.log; env -i PATH="$PATH" HOME=/tmp "$@" node --max-old-space-size=96 - $ARGS < $T > /dev/null 2> /out/$n.stderr; echo "exit=$?" >> /out/z-runs.log; }
without() { k=$1; shift; out=""; for kv in $V; do case "$kv" in "$k="*) ;; *) out="$out $kv";; esac; done; echo "$out"; }
z Z01-no-configuration
z Z02-storage-access-key-missing $(without MINIO_ACCESS_KEY)
z Z03-storage-secret-empty $(without MINIO_SECRET_KEY) MINIO_SECRET_KEY=
z Z04-storage-secret-whitespace $(without MINIO_SECRET_KEY) "MINIO_SECRET_KEY=   "
z Z05-db-password-missing $(without DB_PASS)
z Z06-db-host-missing $(without DB_HOST)
z Z07-db-name-empty $(without DB_NAME) DB_NAME=
z Z08-db-port-not-integer $(without DB_PORT) DB_PORT=54x2
z Z09-ssl-flag-missing $(without MINIO_USE_SSL)
z Z10-storage-default-credential $(without MINIO_SECRET_KEY) MINIO_SECRET_KEY=minioadmin
z Z11-storage-key-trailing-space $(without MINIO_ACCESS_KEY) "MINIO_ACCESS_KEY=qual-key "
z Z12-db-user-missing-and-bad-port $(without DB_USER | sed 's/MINIO_PORT=9921/MINIO_PORT=70000/')
kill $FS
