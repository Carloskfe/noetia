#!/usr/bin/env python3
"""NEM-027 C/D-5 — checks for the PA-CD-27 configuration refusals. usage: check_z.py <logs-dir> <pg-connections-before> <pg-connections-after>"""
import json, os, re, sys
logs, before, after = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
runs = open(os.path.join(logs, 'z-runs.log')).read()
ex = dict(re.findall(r'### (\S+)\nexit=(\d+)', runs))
EXPECT = {'Z01-no-configuration': ['DB_HOST', 'MINIO_SECRET_KEY', 'MINIO_USE_SSL'], 'Z02-storage-access-key-missing': ['missing MINIO_ACCESS_KEY'],
          'Z03-storage-secret-empty': ['missing MINIO_SECRET_KEY'], 'Z04-storage-secret-whitespace': ['missing MINIO_SECRET_KEY'],
          'Z05-db-password-missing': ['missing DB_PASS'], 'Z06-db-host-missing': ['missing DB_HOST'], 'Z07-db-name-empty': ['missing DB_NAME'],
          'Z08-db-port-not-integer': ['invalid DB_PORT'], 'Z09-ssl-flag-missing': ['missing MINIO_USE_SSL'],
          'Z10-storage-default-credential': ['MINIO_SECRET_KEY(known default)'], 'Z11-storage-key-trailing-space': ['invalid MINIO_ACCESS_KEY'],
          'Z12-db-user-missing-and-bad-port': ['missing DB_USER', 'invalid MINIO_PORT']}
P, F = 0, []
def ok(c, m):
    global P
    if c: P += 1
    else: F.append(m)
ok('unit exit=0' in runs and 'passed' in open(os.path.join(logs, 'z-unit.txt')).read(), 'requireConfig unit tests')
for n, want in EXPECT.items():
    txt = open(os.path.join(logs, n + '.stderr')).read()
    j = json.loads([l for l in txt.splitlines() if l.startswith('{')][-1])
    ok(ex.get(n) == '2' and j.get('status') == 'refused' and all(w in j.get('reason', '') for w in want), f'{n}: refused naming {want} ({j.get("reason")})')
    ok(j.get('durationMs', 1e9) < 200, f'{n}: refused before any I/O ({j.get("durationMs")} ms)')
    ok(not re.search(r'SENTINEL|qual-key|qual-secret|minioadmin|127\.0\.0\.1|books/', txt), f'{n}: no value leaked')
req = open(os.path.join(logs, 'z-fake-s3-requests.jsonl')).read().strip()
ok(req == '', f'no S3 request during refusals ({len(req.splitlines())} logged)')
ok(after == before, f'no PostgreSQL connection during refusals ({before} -> {after})')
print(f'PASS {P}  FAIL {len(F)}')
for f in F:
    print('FAIL', f)
