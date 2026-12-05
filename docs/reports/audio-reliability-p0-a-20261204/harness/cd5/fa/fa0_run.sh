#!/usr/bin/env bash
# NEM-027 C/D-5 FA-0 wrapper: offline (--network none) disposable ubuntu:24.04 container, FA workspace rw, the asset
# read-only, 2 GiB / 2 CPUs (aligner limits: 2 GiB, 2 workers). No credentials, no environment passed.
set -euo pipefail
FA=/home/carloskfe/nem027-cd/work/fa-cd5; NAME=nem027-cd5-fa0
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run --rm --name "$NAME" --network none --memory 2g --memory-swap 2g --cpus 2 --user "$(id -u):$(id -g)" -e HOME=/fa/home \
  -e PATH=/fa/mamba/envs/mfa/bin:/usr/bin:/bin -v "$FA":/fa -v /home/carloskfe/nem027-cd/inputs/L1/filipenses-localdev.mp3:/in/asset.mp3:ro \
  -v "$(cd "$(dirname "$0")" && pwd)":/h:ro -w /fa ubuntu:24.04 /fa/mamba/envs/mfa/bin/python -I /h/fa0_build_align.py /fa/fa0 /in/asset.mp3 /fa/models
