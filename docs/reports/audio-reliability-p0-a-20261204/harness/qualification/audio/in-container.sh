#!/bin/sh
# NEM-027 A.1 — runs INSIDE the node:20-alpine qualification container (internal network,
# no internet). Starts the fake S3 server, then runs the diagnostic in several modes.
set -u
cd /app
node /q/fake-s3.js /fx 9900 /out/fake-s3-requests.jsonl & FS=$!
sleep 1
export MINIO_ENDPOINT=127.0.0.1 MINIO_PORT=9900 MINIO_ACCESS_KEY=qual-access-key-NOT-REAL MINIO_SECRET_KEY=qual-secret-SENTINEL-7f3a
export DB_HOST=pg DB_USER=postgres DB_PASS=db-password-SENTINEL-91c2 DB_NAME=audioq
T=/h/prod-readonly-audio-header-check.js
run() { name=$1; shift; echo "### $name: node - $*" >> /out/runs.log
  node --max-old-space-size=96 - "$@" < $T > /out/$name.json 2> /out/$name.stderr; echo "exit=$?" >> /out/runs.log; }
run R1-full --max-objects 50 --concurrency 2 --request-timeout-ms 2000 --deadline-ms 120000 --attempts 2
run R2-default-sample
run R3-deadline --book-id 20000000-0000-0000-0000-000000000017 --book-id 20000000-0000-0000-0000-000000000018 --book-id 20000000-0000-0000-0000-000000000019 --request-timeout-ms 5000 --deadline-ms 5000
run R4a-usage --max-objects 0
run R4b-usage --max-objects 501
run R4c-usage --bogus 1
run R4d-usage --book-id not-a-uuid
DB_HOST=pg-does-not-exist run R5a-db-unreachable --max-objects 1
DB_PASS=wrong-password-SENTINEL-55aa run R5b-db-bad-password --max-objects 1
MINIO_PORT=9 run R6-storage-unreachable --max-objects 2 --request-timeout-ms 2000
# original Checkpoint A tool, same fixtures, hard-killed after 45 s
echo "### R7-original (timeout 45 s)" >> /out/runs.log
timeout 45 node - < /h/checkpoint-a-original/prod-readonly-audio-header-check.js > /out/R7-original.json 2> /out/R7-original.stderr; echo "exit=$?" >> /out/runs.log
kill $FS
