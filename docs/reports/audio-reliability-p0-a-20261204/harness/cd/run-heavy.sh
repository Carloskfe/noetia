#!/usr/bin/env bash
# NEM-027 C/D-1 — shared execution lock for heavy local work (PA-CD-06).
# usage: run-heavy.sh <label> <working-set-bytes> [--container NAME] -- <command…>
# - one heavy process at a time on this VM: exclusive flock on $CD_ROOT/.heavy.lock (waits, never parallel)
# - host gate before start: MemAvailable >= 1.5 GiB (2.5 GiB for browser runs), free disk >= 2W + 2 GiB
# - records elapsed, user/sys CPU, peak RSS (process tree via /usr/bin/time; container via docker stats
#   sampling when --container is given), and the disk delta of $CD_ROOT, as one JSON line in
#   $CD_RESOURCES (default: <report>/evidence/cd/resources.jsonl). Exit code = command's exit code.
set -uo pipefail
CD_ROOT="${CD_ROOT:-/home/carloskfe/nem027-cd}"
HERE="$(cd "$(dirname "$0")" && pwd)"
CD_RESOURCES="${CD_RESOURCES:-$HERE/../../evidence/cd/resources.jsonl}"
label="$1"; W="$2"; shift 2; container=""
if [ "${1:-}" = "--container" ]; then container="$2"; shift 2; fi
[ "${1:-}" = "--" ] && shift
mkdir -p "$CD_ROOT"
exec 9>"$CD_ROOT/.heavy.lock"
flock 9                                   # blocks until no other heavy job holds the lock
memavail=$(awk '/MemAvailable/ {print $2*1024}' /proc/meminfo)
need_mem=$((3 * 512 * 1024 * 1024)); [ -n "$container" ] && need_mem=$((5 * 512 * 1024 * 1024))
free_disk=$(df -B1 --output=avail "$CD_ROOT" | tail -1)
need_disk=$((2 * W + 2 * 1024 * 1024 * 1024))
if [ "$memavail" -lt "$need_mem" ] || [ "$free_disk" -lt "$need_disk" ]; then
  printf '{"label":"%s","status":"BLOCKED_HOST_GATE","memAvailable":%s,"needMem":%s,"freeDisk":%s,"needDisk":%s}\n' \
    "$label" "$memavail" "$need_mem" "$free_disk" "$need_disk" >> "$CD_RESOURCES"
  echo "HOST GATE FAILED for $label" >&2; exit 97
fi
du0=$(du -sb "$CD_ROOT" | cut -f1)
peakc=0; sampler=""
if [ -n "$container" ]; then
  ( while true; do v=$(docker stats --no-stream --format '{{.MemUsage}}' "$container" 2>/dev/null | awk '{print $1}');
      [ -n "$v" ] && echo "$v"; sleep 1; done ) > "$CD_ROOT/.mem-$label.txt" & sampler=$!
fi
tf=$(mktemp); start=$(date +%s.%N)
/usr/bin/time -f '%e %U %S %M' -o "$tf" "$@"; rc=$?
end=$(date +%s.%N)
[ -n "$sampler" ] && kill "$sampler" 2>/dev/null
if [ -n "$container" ] && [ -s "$CD_ROOT/.mem-$label.txt" ]; then
  peakc=$(python3 -I -c "import sys,re
m=0
for l in open(sys.argv[1]):
  x=re.match(r'([0-9.]+)([KMG]i?B)',l.strip())
  if x: m=max(m,float(x[1])*{'KiB':1/1024,'MiB':1,'GiB':1024,'kB':1/1000,'MB':1,'GB':1000}.get(x[2],1))
print(round(m,1))" "$CD_ROOT/.mem-$label.txt"); rm -f "$CD_ROOT/.mem-$label.txt"
fi
read el us sy rss < "$tf"; rm -f "$tf"
du1=$(du -sb "$CD_ROOT" | cut -f1)
printf '{"label":"%s","status":"rc=%s","elapsedS":%s,"userCpuS":%s,"sysCpuS":%s,"peakRssMiB_processTree":%s,"peakContainerMiB":%s,"workDirDeltaBytes":%s,"memAvailableAtStart":%s,"freeDiskAtStart":%s}\n' \
  "$label" "$rc" "$el" "$us" "$sy" "$(( rss / 1024 ))" "$peakc" "$((du1 - du0))" "$memavail" "$free_disk" >> "$CD_RESOURCES"
exit $rc
