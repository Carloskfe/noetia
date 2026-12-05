#!/usr/bin/env python3
"""NEM-027 E-1A-R1 — mutation check: re-introduces each targeted defect into a COPY of the reference models (in a
scratch directory given as argv[1]) and asserts that test_r1.py then FAILS. Shows the tests can detect the defects.
usage: mutation_check.py <scratch-dir>"""
import os, shutil, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); W = sys.argv[1]
MUTANTS = {
    'PA-E1A-01 older event replaces newer candidate': ('position_model_v3.py', "if key is not None and c['key'] is not None and key <= c['key']:", "if False:"),
    'PA-E1A-01 reading write clears audio candidate': ('position_model_v3.py', "                c = self.cands.get((device, s))\n", "                [self.cands.pop(k) for k in list(self.cands) if k[0] == device]; c = None\n"),
    'PA-E1A-02 changed payload accepted as duplicate': ('position_model_v3.py', "return ('DUPLICATE', prev) if prev_digest == digest else", "return ('DUPLICATE', prev) if True else"),
    'PA-E1A-02 offline applies without ownership': ('position_model_v3.py', "owned = req['base_gen'] == self.gen and self.owner == (d, inst)", "owned = True"),
    'PA-E1A-03 bool accepted as integer': ('position_model_v3.py', "return type(x) is int and lo <= x <= INT_MAX", "return isinstance(x, (int, float)) and lo <= x"),
    'PA-E1A-04 candidate id reused': ('position_model_v3.py', "self.next_candidate_id += 1", "self.next_candidate_id = 1 + len(self.cands)"),
    'PA-E1A-05 ttl drain treated as safe': ('compatibility_v2.py', "            if now < t + 37 * 3600:\n                return n, None, False\n            return n, n, False",
                                            "            return o, o, False"),
    'PA-E1A-06 element identity ignored': ('seek_controller_v2.py', "if e.target is not self.el:", "if False:"),
    'PA-E1A-07 canonical reused without relation': ('seek_controller_v2.py', "            return None, 'reconciliation_required'\n", "            t = r.get('canonical')\n"),
    'PA-E1A-08 estimate kept across source change': ('seek_controller_v2.py', "self.pending = None; self.confirmed = None; self.estimate = None\n        self.highlight_ok = False",
                                                     "self.pending = None\n        self.highlight_ok = True"),
    'PA-E1A-09 evidence binding ignored': ('seek_controller_v2.py', "if m.get('kind') != kind or m.get('evidence_sha256') not in self.reviewed:", "if m.get('kind') != kind:"),
    'U-1 unmatched before first narrated seeks to 0': ('navigation_v2.py', "return (prev[-1], 'D-1') if prev else (None, 'U-1:no-seek')", "return (prev[-1], 'D-1') if prev else (0, 'U-1:no-seek')"),
}
res = []
for name, (f, a, b) in MUTANTS.items():
    d = os.path.join(W, 'm'); shutil.rmtree(d, ignore_errors=True); shutil.copytree(HERE, d, ignore=shutil.ignore_patterns('__pycache__'))
    p = os.path.join(d, f); s = open(p).read()
    assert s.count(a) == 1, (name, 'pattern not unique')
    open(p, 'w').write(s.replace(a, b))
    r = subprocess.run([sys.executable, '-I', os.path.join(d, 'test_r1.py')], capture_output=True, text=True, timeout=600)
    killed = r.returncode != 0
    fails = [l for l in r.stderr.splitlines() if l.startswith(('FAIL:', 'ERROR:'))]
    res.append((name, 'KILLED' if killed else 'SURVIVED', len(fails)))
    print(f"{'KILLED ' if killed else 'SURVIVED'}  {name}  ({len(fails)} failing tests)", flush=True)
shutil.rmtree(os.path.join(W, 'm'), ignore_errors=True)
print(f"{sum(1 for _, k, _ in res if k == 'KILLED')}/{len(res)} mutants killed")
sys.exit(0 if all(k == 'KILLED' for _, k, _ in res) else 1)
