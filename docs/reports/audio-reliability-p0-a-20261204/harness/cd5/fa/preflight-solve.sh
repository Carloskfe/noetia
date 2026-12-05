#!/usr/bin/env bash
# NEM-027 C/D-5 FA preflight step 1: dependency solve WITHOUT installing (micromamba --dry-run).
# Disposable container (python:3-alpine, already local), no host mounts except the FA workspace, no environment
# variables or credentials passed, runs as the invoking uid. Downloads: micromamba binary + conda-forge repodata only.
# Network bytes received are read from the container's own /proc/net/dev.
set -euo pipefail
FA=/home/carloskfe/nem027-cd/work/fa-cd5; OUT="$1"; NAME=nem027-cd5-fa-preflight
mkdir -p "$FA/dl" "$FA/mamba" "$OUT"
docker rm -f "$NAME" >/dev/null 2>&1 || true
# container 1 (python:3-alpine): download micromamba once (reused if the recorded SHA-256 matches) + copy the CA bundle
docker run --rm --name "$NAME-dl" --memory 512m --cpus 1 --user "$(id -u):$(id -g)" -e HOME=/fa/home -v "$FA":/fa -w /fa python:3-alpine sh -c '
set -e; mkdir -p /fa/home; cp /etc/ssl/certs/ca-certificates.crt /fa/dl/cacert.pem
python3 - <<PY
import hashlib, io, json, os, tarfile, urllib.request
if os.path.exists("/fa/dl/micromamba") and os.path.exists("/fa/dl/micromamba.json"):
    raise SystemExit(0)
u = "https://micro.mamba.pm/api/micromamba/linux-64/latest"
r = urllib.request.urlopen(u, timeout=120); data = r.read()
json.dump(dict(url=u, final_url=r.geturl(), bytes=len(data), sha256=hashlib.sha256(data).hexdigest()), open("/fa/dl/micromamba.json", "w"), indent=1)
t = tarfile.open(fileobj=io.BytesIO(data), mode="r:bz2")
open("/fa/dl/micromamba", "wb").write(t.extractfile(t.getmember("bin/micromamba")).read())
PY
chmod 700 /fa/dl/micromamba; cat /proc/net/dev > /fa/dl/netdev-container1.txt'
# container 2 (ubuntu:24.04, glibc): dry-run solve; repodata downloaded, no package downloaded
docker run --rm --name "$NAME" --memory 2g --cpus 2 --user "$(id -u):$(id -g)" -e HOME=/fa/home -v "$FA":/fa -w /fa ubuntu:24.04 sh -c '
set -e
export MAMBA_ROOT_PREFIX=/fa/mamba
/fa/dl/micromamba --version > /fa/dl/micromamba-version.txt
/fa/dl/micromamba create -y -n mfa --dry-run --json --override-channels -c conda-forge --ssl-verify /fa/dl/cacert.pem \
  "montreal-forced-aligner=3.4.5" > /fa/dl/dryrun.json
cat /proc/net/dev > /fa/dl/netdev-container2.txt'
cp "$FA/dl/micromamba.json" "$FA/dl/micromamba-version.txt" "$FA/dl/netdev-container1.txt" "$FA/dl/netdev-container2.txt" "$OUT/"
python3 -I - "$FA/dl/dryrun.json" "$OUT" <<'PY'
import json, sys, collections
d = json.load(open(sys.argv[1])); out = sys.argv[2]
link = d.get('actions', {}).get('LINK', []); fetch = d.get('actions', {}).get('FETCH', [])
rows = sorted([dict(name=p['name'], version=p['version'], build=p.get('build_string') or p.get('build'), channel=p.get('channel'),
                    license=p.get('license'), size=p.get('size'), sha256=p.get('sha256'), url=p.get('url')) for p in (fetch or link)], key=lambda r: r['name'])
json.dump(dict(packages=rows, count=len(rows), download_bytes=sum(r['size'] or 0 for r in rows)), open(out + '/dryrun-packages.json', 'w'), indent=1)
lic = collections.Counter(r['license'] for r in rows)
print(len(rows), 'packages; download', sum(r['size'] or 0 for r in rows) // 1_000_000, 'MB')
for k, v in lic.most_common(): print(f'  {v:3d}  {k}')
PY
