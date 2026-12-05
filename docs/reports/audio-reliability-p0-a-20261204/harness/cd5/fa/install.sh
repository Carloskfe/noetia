#!/usr/bin/env bash
# NEM-027 C/D-5 FA setup (authorized test-only download, <= 1.5 GB). Disposable ubuntu:24.04 container, FA workspace
# only, no credentials or environment passed. Installs EXACTLY the reviewed dry-run package set (explicit URL#sha256
# lock) and downloads the three Spanish MFA models with size checks against the GitHub release metadata.
set -euo pipefail
FA=/home/carloskfe/nem027-cd/work/fa-cd5; OUT="$1"; NAME=nem027-cd5-fa-install
python3 -I - "$OUT/dryrun-packages.json" "$FA/dl/explicit.txt" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
open(sys.argv[2], 'w').write('@EXPLICIT\n' + ''.join(f"{p['url']}#{p['sha256']}\n" for p in d['packages']))
PY
cat > "$FA/dl/models.json" <<'J'
[["acoustic", "https://github.com/MontrealCorpusTools/mfa-models/releases/download/acoustic-spanish_mfa-v2.0.0a/spanish_mfa.zip", 91852979, "spanish_mfa_acoustic_v2.0.0a.zip"],
 ["dictionary", "https://github.com/MontrealCorpusTools/mfa-models/releases/download/dictionary-spanish_mfa-v2.0.0a/spanish_mfa.dict", 4643544, "spanish_mfa_v2.0.0a.dict"],
 ["g2p", "https://github.com/MontrealCorpusTools/mfa-models/releases/download/g2p-spanish_latin_america_mfa-v2.0.0a/spanish_latin_america_mfa.zip", 5667099, "spanish_latin_america_mfa_g2p_v2.0.0a.zip"]]
J
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run --rm --name "$NAME" --memory 2g --cpus 2 --user "$(id -u):$(id -g)" -e HOME=/fa/home -v "$FA":/fa -w /fa ubuntu:24.04 sh -c '
set -e
export MAMBA_ROOT_PREFIX=/fa/mamba
cat /proc/net/dev > /fa/dl/netdev-install-start.txt
/fa/dl/micromamba create -y -n mfa --ssl-verify /fa/dl/cacert.pem -f /fa/dl/explicit.txt > /fa/dl/install.log 2>&1
P=/fa/mamba/envs/mfa/bin
mkdir -p /fa/models
SSL_CERT_FILE=/fa/dl/cacert.pem $P/python -I - <<PY
import hashlib, json, urllib.request
res = []
for kind, url, size, name in json.load(open("/fa/dl/models.json")):
    data = urllib.request.urlopen(url, timeout=300).read()
    assert len(data) == size, (name, len(data), size)
    open("/fa/models/" + name, "wb").write(data)
    res.append(dict(kind=kind, url=url, bytes=len(data), expected_bytes=size, sha256=hashlib.sha256(data).hexdigest(), file=name))
json.dump(res, open("/fa/dl/models-downloaded.json", "w"), indent=1)
PY
cat /proc/net/dev > /fa/dl/netdev-install-end.txt
MFA_ROOT_DIR=/fa/mfa_root $P/mfa version > /fa/dl/mfa-version.txt 2>&1 || true
$P/python --version >> /fa/dl/mfa-version.txt 2>&1
'
cp "$FA/dl/explicit.txt" "$FA/dl/models-downloaded.json" "$FA/dl/mfa-version.txt" "$FA/dl/netdev-install-start.txt" "$FA/dl/netdev-install-end.txt" "$OUT/"
tail -5 "$FA/dl/install.log" > "$OUT/install-log-tail.txt"
du -sb "$FA/mamba/envs/mfa" "$FA/mamba/pkgs" "$FA/models" "$FA" > "$OUT/installed-footprint.txt"
cat "$OUT/installed-footprint.txt" "$OUT/mfa-version.txt"
