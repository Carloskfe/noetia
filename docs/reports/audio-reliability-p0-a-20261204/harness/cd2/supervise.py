#!/usr/bin/env python3
"""NEM-027 C/D-2 — enforced resource supervisor for heavy local work (PA-CD-09).

Replaces C/D-1 run-heavy.sh for new work (that script stays as historical evidence).
- One shared lock for C and D heavy work: exclusive flock on $CD_ROOT/.heavy.lock (same file as C/D-1).
- Host gate before start: MemAvailable >= --min-mem-mib; free disk >= 2W + 2 GiB.
- Runs the command in its own process group; polls every 0.2 s:
    * per-process RSS (max over individual processes),
    * aggregate RSS of the whole process tree (sum of simultaneous RSS of all descendants),
    * container memory via `docker stats` when --container is given (separate quantity),
    * working-directory bytes (walk of $CD_ROOT every 1 s; peak recorded, not only final delta).
- Enforces --max-elapsed-s, --max-proc-rss-mib, --max-tree-rss-mib, --max-container-mib,
  --max-workdir-bytes: on violation SIGTERM the group, then SIGKILL after 3 s; verifies no
  descendant survives; status VIOLATION_<kind>; exit 98. Timeout -> exit 124.
- Lock is released when this process exits (kernel flock on the fd), including on violation.
- Appends one JSON line per run to --log.
usage: supervise.py --label L --workset BYTES [limits] [--container NAME] --log FILE -- cmd ...
"""
import argparse, fcntl, json, os, signal, subprocess, sys, time

p = argparse.ArgumentParser()
p.add_argument('--label', required=True)
p.add_argument('--workset', type=int, default=0)
p.add_argument('--min-mem-mib', type=int, default=1536)
p.add_argument('--max-elapsed-s', type=float, default=3600)
p.add_argument('--max-proc-rss-mib', type=float, default=0)
p.add_argument('--max-tree-rss-mib', type=float, default=0)
p.add_argument('--max-container-mib', type=float, default=0)
p.add_argument('--max-workdir-bytes', type=int, default=8_000_000_000)
p.add_argument('--container', default='')
p.add_argument('--log', required=True)
p.add_argument('cmd', nargs=argparse.REMAINDER)
a = p.parse_args()
cmd = a.cmd[1:] if a.cmd and a.cmd[0] == '--' else a.cmd
ROOT = os.environ.get('CD_ROOT', '/home/carloskfe/nem027-cd')
os.makedirs(ROOT, exist_ok=True)
PAGE = os.sysconf('SC_PAGE_SIZE')


def log(rec):
    rec = dict(label=a.label, **rec)
    with open(a.log, 'a') as fh:
        fh.write(json.dumps(rec) + '\n')


def meminfo():
    for line in open('/proc/meminfo'):
        if line.startswith('MemAvailable'):
            return int(line.split()[1]) * 1024
    return 0


def workdir_bytes():
    tot = 0
    for d, _, fs in os.walk(ROOT):
        for f in fs:
            try:
                tot += os.lstat(os.path.join(d, f)).st_size
            except OSError:
                pass
    return tot


def descendants(pid):
    kids = {}
    for e in os.listdir('/proc'):
        if e.isdigit():
            try:
                with open(f'/proc/{e}/stat') as fh:
                    parts = fh.read().rsplit(')', 1)[1].split()
                kids.setdefault(int(parts[1]), []).append(int(e))
            except (OSError, IndexError):
                pass
    out, stack = [], [pid]
    while stack:
        q = stack.pop(); out.append(q); stack.extend(kids.get(q, []))
    return out


def rss(pid):
    try:
        with open(f'/proc/{pid}/statm') as fh:
            return int(fh.read().split()[1]) * PAGE
    except OSError:
        return 0


def container_mib(name):
    try:
        out = subprocess.run(['docker', 'stats', '--no-stream', '--format', '{{.MemUsage}}', name],
                             capture_output=True, text=True, timeout=5).stdout.split('/')[0].strip()
    except Exception:
        return 0.0
    units = {'KiB': 1 / 1024, 'MiB': 1, 'GiB': 1024, 'kB': 1 / 1048.576, 'MB': 1 / 1.048576, 'GB': 953.674, 'B': 1 / 1048576}
    for u in sorted(units, key=len, reverse=True):
        if out.endswith(u):
            try:
                return float(out[:-len(u)]) * units[u]
            except ValueError:
                return 0.0
    return 0.0


lockfd = os.open(os.path.join(ROOT, '.heavy.lock'), os.O_CREAT | os.O_RDWR)
t_wait = time.time()
fcntl.flock(lockfd, fcntl.LOCK_EX)
waited = round(time.time() - t_wait, 3)
memavail = meminfo()
st = os.statvfs(ROOT); free = st.f_bavail * st.f_frsize
need_disk = 2 * a.workset + 2 * 1024 ** 3
if memavail < a.min_mem_mib * 1048576 or free < need_disk:
    log(dict(status='BLOCKED_HOST_GATE', memAvailable=memavail, freeDisk=free, needDisk=need_disk, lockWaitS=waited))
    print('HOST GATE FAILED', file=sys.stderr); sys.exit(97)
wd0 = workdir_bytes()
t0 = time.time()
proc = subprocess.Popen(cmd, start_new_session=True)
peak_proc = peak_tree = peak_cont = 0.0
peak_wd = wd0
status, last_wd, last_cont = None, 0.0, 0.0
cpu0 = os.times()
while True:
    rc = proc.poll()
    pids = descendants(proc.pid) if rc is None else []
    vals = [rss(x) for x in pids]
    if vals:
        peak_proc = max(peak_proc, max(vals) / 1048576)
        peak_tree = max(peak_tree, sum(vals) / 1048576)
    now = time.time()
    if a.container and now - last_cont >= 1.0:
        peak_cont = max(peak_cont, container_mib(a.container)); last_cont = now
    if now - last_wd >= 1.0:
        peak_wd = max(peak_wd, workdir_bytes()); last_wd = now
    if rc is not None:
        break
    viol = None
    if now - t0 > a.max_elapsed_s:
        viol = 'TIMEOUT'
    elif a.max_proc_rss_mib and peak_proc > a.max_proc_rss_mib:
        viol = 'VIOLATION_PROC_RSS'
    elif a.max_tree_rss_mib and peak_tree > a.max_tree_rss_mib:
        viol = 'VIOLATION_TREE_RSS'
    elif a.max_container_mib and peak_cont > a.max_container_mib:
        viol = 'VIOLATION_CONTAINER_MEM'
    elif peak_wd - wd0 > a.max_workdir_bytes:
        viol = 'VIOLATION_WORKDIR'
    if viol:
        status = viol
        group = descendants(proc.pid)
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        if a.container:
            subprocess.run(['docker', 'rm', '-f', a.container], capture_output=True)
        for _ in range(30):
            if proc.poll() is not None:
                break
            time.sleep(0.1)
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        proc.wait()
        time.sleep(0.2)
        survivors = [x for x in group if os.path.exists(f'/proc/{x}') and x != os.getpid()]
        rc = proc.returncode
        break
    time.sleep(0.2)
el = time.time() - t0
cpu = os.times()
wd1 = workdir_bytes()
rec = dict(status=status or f'rc={rc}', rc=rc, elapsedS=round(el, 3),
           childUserCpuS=round(cpu.children_user - cpu0.children_user, 3), childSysCpuS=round(cpu.children_system - cpu0.children_system, 3),
           peakSingleProcessRssMiB=round(peak_proc, 1), peakAggregateTreeRssMiB=round(peak_tree, 1),
           peakContainerMiB=round(peak_cont, 1) if a.container else None,
           peakWorkdirGrowthBytes=peak_wd - wd0, finalWorkdirDeltaBytes=wd1 - wd0,
           memAvailableAtStart=memavail, freeDiskAtStart=free, lockWaitS=waited,
           limits=dict(maxElapsedS=a.max_elapsed_s, maxProcRssMiB=a.max_proc_rss_mib, maxTreeRssMiB=a.max_tree_rss_mib,
                       maxContainerMiB=a.max_container_mib, maxWorkdirBytes=a.max_workdir_bytes),
           note='RSS sampled every 0.2 s from /proc; peaks between samples can be missed; aggregate = sum of simultaneous RSS (shared pages counted per process)')
if status:
    rec['survivingDescendants'] = survivors
log(rec)
if status == 'TIMEOUT':
    sys.exit(124)
if status:
    sys.exit(98)
sys.exit(rc)
