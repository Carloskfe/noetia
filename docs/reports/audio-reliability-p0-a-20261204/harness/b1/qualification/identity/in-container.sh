#!/bin/sh
# NEM-027 B.1 — runs INSIDE the qualification container (internal network, no internet).
set -u
cd /app
node /q/fake-s3.js /fx 9900 /out/fake-s3-requests.jsonl & FS=$!
sleep 1
export MINIO_ENDPOINT=127.0.0.1 MINIO_PORT=9900 MINIO_ACCESS_KEY=qual-access-key-NOT-REAL MINIO_SECRET_KEY=qual-secret-SENTINEL-b1
export DB_HOST=pg DB_USER=postgres DB_PASS=db-password-SENTINEL-b1 DB_NAME=idq
T=/b1/prod-readonly-audio-identity.js
id() { grep "|$1\$" /out/book-ids.txt | cut -d'|' -f1; }
run() { name=$1; shift; echo "### $name: node - $*" >> /out/runs.log
  node --max-old-space-size=96 - "$@" < $T > /out/$name.json 2> /out/$name.stderr; echo "exit=$?" >> /out/runs.log; }
run W1-identity --book-id $(id A-concat) --book-id $(id B-same-audio-other-tags) --book-id $(id C-other-audio-same-durations) --book-id $(id D-id3v1-trailers) --chunk-bytes 262144
run W2-structure --book-id $(id E-mixed-sample-rates) --book-id $(id F-junk-between) --book-id $(id G-large-id3) --book-id $(id H-truncated-tail) --book-id $(id I-single-file) --chunk-bytes 262144
run W3-real-and-shared --book-id $(id R-filipenses-localdev) --book-id $(id A-concat) --book-id $(id A-shared-key-twin)
run W4-max-chapters --book-id $(id R-filipenses-localdev) --max-chapters 2
run W5-max-bytes-object --book-id $(id R-filipenses-localdev) --max-bytes-per-object 1048576
run W6-max-bytes-total --book-id $(id R-filipenses-localdev) --book-id $(id A-concat) --max-bytes-total 1048576
run W7-ineligible --book-id $(id "zz http key") --book-id $(id "zz no key")
echo "### W8-emit" >> /out/runs.log
node --max-old-space-size=96 - --emit --book-id $(id R-filipenses-localdev) --start-byte 2242048 --length 240000 < $T > /out/W8-emit.bin 2> /out/W8-emit.stderr; echo "exit=$?" >> /out/runs.log

run W9a-usage-emit-too-long --emit --book-id $(id R-filipenses-localdev) --start-byte 0 --length 524289
run W9b-usage-no-book
run W9c-usage-seven --book-id $(id A-concat) --book-id $(id A-concat) --book-id $(id A-concat) --book-id $(id A-concat) --book-id $(id A-concat) --book-id $(id A-concat) --book-id $(id A-concat)
run W9d-usage-range-without-emit --book-id $(id A-concat) --start-byte 0
run W9e-usage-unknown --book-id $(id A-concat) --bogus 1
DB_HOST=pg-does-not-exist run W10-db-unreachable --book-id $(id A-concat)
MINIO_PORT=9 run W11-storage-unreachable --book-id $(id A-concat) --request-timeout-ms 2000
run W12-deadline --book-id $(id R-filipenses-localdev) --deadline-ms 5000 --request-timeout-ms 1000 --chunk-bytes 262144
kill $FS
