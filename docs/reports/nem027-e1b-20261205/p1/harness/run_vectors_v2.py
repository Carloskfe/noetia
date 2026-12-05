#!/usr/bin/env python3
"""NEM-027 E-1B-P1: re-runs the PRESERVED E-1B-P0 concurrency vectors (../../harness/concurrency_vectors.json,
unchanged) in both serial orders against:
  - R1 position_model_v3 at 95e1c8d (historical baseline: reproduces the preserved 18/18 evidence);
  - E-1A-R2 position_model_v4 at 38191ec (the corrected contract; pending PA).
Both models are loaded READ-ONLY via `git show <commit>:<path>`; nothing is merged.
The only adaptation for v4 is the resolve view: v3 captured an aggregate total_rev(); v4 requires per-stream observed
revisions (contracts-v4 C-2). In-memory only, no database.
usage: run_vectors_v2.py <repo-dir> <scratch-dir>"""
import importlib.util, json, os, subprocess, sys

repo, scratch = sys.argv[1:3]
TARGETS = [('R1 v3', '95e1c8d044daefcd1b9fdcfafb914e6a5dd01004', 'docs/reports/nem027-e1a-20261204/r1/harness/position_model_v3.py'),
           ('R2 v4', '38191ec6511ecc9e7fbb959b7b8bce4ccb0b89df', 'docs/reports/nem027-e1a-20261204/r2/harness/position_model_v4.py')]
U = 'user-1'
V = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'harness', 'concurrency_vectors.json')))


def load(label, commit, path):
    src = subprocess.run(['git', '-C', repo, 'show', f'{commit}:{path}'], capture_output=True, check=True).stdout
    os.makedirs(scratch, exist_ok=True); p = os.path.join(scratch, os.path.basename(path).replace('.py', f'_{commit[:7]}.py'))
    open(p, 'wb').write(src)
    s = importlib.util.spec_from_file_location('pm_' + commit[:7], p); m = importlib.util.module_from_spec(s); s.loader.exec_module(m)
    return m


def pos(spec):
    out = {}
    for k, v in spec.items():
        out[k] = dict(phraseIndex=v[1], phraseSet='P1') if v[0] == 'R' else dict(phraseIndex=v[1], phraseSet='P1', seconds=float(v[2]), bundle='B1')
    return out


def do(r, o, ctx):
    k = o['op']
    if k == 'claim':
        return r.claim(U, o['device'], o['instance'], o['observed'])
    if k == 'write':
        return r.write(U, o['device'], o['instance'], o['gen'], o['kind'], pos(o['pos']), o['seq'], o['opid'])
    if k == 'reconcile':
        st, res = r.reconcile(U, dict(device=o['device'], instance=o['instance'], offline_session=o['session'], ordinal=o['ordinal'],
                                      base_gen=o['base_gen'], base=o['base'], final=pos(o['final'])))
        return st + (':' + ','.join(f'{a}={b}' for a, b in sorted(res.items())) if st == 'DONE' else '')
    if k == 'legacy':
        return r.legacy_write(U, o['index'])
    if k == 'view':
        c = r.cands[(o['device'], o['stream'])]
        ctx['view'] = (c['id'], c['rev'], r.revs() if hasattr(r, 'revs') else r.total_rev()); return 'VIEW'
    if k == 'resolve':
        return r.resolve(U, o['device'], o['stream'], o['choice'], *ctx['view'])
    raise ValueError(k)


total_bad = 0
for label, commit, path in TARGETS:
    pm = load(label, commit, path); ok = 0
    for v in V['vectors']:
        for order in ('AB', 'BA'):
            r = pm.Record(U, 'book-1', 'P1', 200, {'B1': 900.0}, legacy_reading=dict(phraseIndex=40, phraseSet='P1')); ctx = {}
            for o in v['setup']:
                do(r, o, ctx)
            first, second = (v['A'], v['B']) if order == 'AB' else (v['B'], v['A'])
            o1, o2 = do(r, first, ctx), do(r, second, ctx)
            got = [[o1], [o2]] if order == 'AB' else [[o2], [o1]]
            good = got == v[order]
            fc = v.get('final_candidate_phrase')
            if good and fc:
                for key, want in fc.items():
                    d, st = key.split('/'); good = good and r.cands[(d, st)]['position']['phraseIndex'] == want
            r.invariants(); ok += good
            print(f"[{label}] {'PASS' if good else 'FAIL'}  {v['id']}  order {order}: A={got[0][0]}  B={got[1][0]}")
    n = 2 * len(V['vectors']); total_bad += n - ok
    print(f'[{label} @ {commit[:7]}] {ok}/{n} vector orders as specified')
sys.exit(0 if total_bad == 0 else 1)
