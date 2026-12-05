#!/usr/bin/env python3
"""NEM-027 E-1A-R2: targeted mutation check. Each mutant re-introduces ONE specific defect into a scratch copy of
the R2 models (argv[1] = scratch dir) and asserts that test_r2.py then FAILS.
usage: mutation_check_r2.py <scratch-dir>"""
import os, shutil, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__)); R2 = os.path.dirname(HERE); R1 = os.path.join(os.path.dirname(R2), 'r1')
W = sys.argv[1]

Q, B, C, P, N, K = 'qualification.py', 'bundle_relation.py', 'seek_controller_v3.py', 'position_model_v4.py', 'navigation_v3.py', 'compatibility_v3.py'
MUTANTS = {
    # PA-E1A-10
    'PA-E1A-10 source digest not verified': [(Q, "        if sha(impl.source) != ident['source_sha256']:\n            return 'source_digest'", "        if False:\n            return 'source_digest'"),
                                              (Q, "            if sha(src) != ident['source_sha256']:", "            if False:")],
    'PA-E1A-10 parameter digest not verified': [(Q, "            if sha(canonical(impl.params)) != ident['params_sha256'] or canonical(impl.params) != canonical(ident['params']):", "            if False:")],
    'PA-E1A-10 any approval authorizes any identity': [(Q, "        if d not in self.approved:", "        if not self.approved:")],
    'PA-E1A-10 correction bound not enforced': [(Q, "abs(y - x) <= ident['max_correction_s']", "True")],
    'PA-E1A-10 playback rate not enforced': [(Q, "        if rate not in ident['rates']:", "        if False:")],
    'PA-E1A-10 applicability scope not enforced': [(Q, "        if not (isinstance(sc, dict) and scope_key in sc.get('bundles', ())):", "        if False:")],
    # PA-E1A-11
    'PA-E1A-11 relation direction ignored': [(B, "r.get('from') == src and r.get('to') == current]", "((r.get('from') == src and r.get('to') == current) or (r.get('from') == current and r.get('to') == src))]")],
    'PA-E1A-11 destination not bound': [(B, "r.get('from') == src and r.get('to') == current]", "r.get('from') == src]")],
    'PA-E1A-11 relation digest/approval not verified': [(B, "    why = registry._verify(rel)", "    why = None")],
    'PA-E1A-11 same-timeline check removed': [(B, "        if (src['timeline_id'] is None or src['timeline_id'] != current['timeline_id'] or src['phrase_set'] != current['phrase_set']\n                or rel['mapping'] is not None):", "        if False:")],
    'PA-E1A-11 mapped target may be unmatched (0 s guess)': [(B, "not narrated(hit[0])", "not br_true()"), (B, "def narrated(p):", "def br_true():\n    return True\n\n\ndef narrated(p):")],
    # PA-E1A-12
    'PA-E1A-12 continuous playback needs a confirmed seek (R1 defect)': [(C, "        if self.origin is None or self.buffering or self.pending:\n            return\n        now, ct", "        if self.origin != 'confirmed_seek' or self.buffering or self.pending:\n            return\n        now, ct")],
    'PA-E1A-12 continuous observation confirms a pending seek': [(C, "            if p:\n                return self._drop('timeupdate_during_pending')",
                                                                 "            if p and abs(el.currentTime - p['cmd']) <= EPS:\n                p['seeking_seen'] = True; p['settle_from'] = p['settle_from'] or self.c.now; p['settle_at'] = el.currentTime; return\n            if p:\n                return self._drop('timeupdate_during_pending')")],
    'PA-E1A-12 phrase fabricated when sync unavailable': [(C, "        phrase = self.hl_index if self.sync_available() else None\n        pset = self.bundle['descriptor']['phrase_set'] if phrase is not None else None",
                                                         "        phrase = self.hl_index if self.sync_available() else 0\n        pset = self.bundle['descriptor']['phrase_set']")],
    'PA-E1A-12 progress requirement removed (initial 0 eligible)': [(C, "                and (self.origin == 'confirmed_seek' or self.progressed)", "                and True")],
    'PA-E1A-12 persistence during buffering': [(C, "                and not self.buffering and self.estimate is not None", "                and self.estimate is not None")],
    'PD-5 audio-only listening writes reading': [(C, "streams = ('audio',) if (self.mode == 'audio-only' or phrase is None) else ('reading', 'audio')", "streams = ('audio',) if (phrase is None) else ('reading', 'audio')")],
    # PA-E1A-13
    'PA-E1A-13 old element not stopped or released': [(C, "        if not el.disposed:\n            el.pause()\n            el.dispose()", "        if not el.disposed:\n            pass")],
    'PA-E1A-13 deferred callback without ownership check': [(C, "        if not self._owned(ep):\n            return self._drop('stale_resume')", "        if False:\n            return self._drop('stale_resume')")],
    'PA-E1A-13 old element keeps authority (listener + identity)': [(C, "        el.remove_listener(self._handler)", "        pass"),
                                                                  (C, "        if e.target is not self.el:\n            return self._drop('foreign_or_replaced_element')", "        if False:\n            return self._drop('foreign_or_replaced_element')")],
    'PA-E1A-13 destroy does not release the player': [(C, "    def destroy(self):\n        self._release(self.el)", "    def destroy(self):\n        pass")],
    # P-E
    'P-E incompatible intent retained': [(C, "        if self._intent_compatible(p, new_mode):", "        if True:")],
    'P-E compatible intent cancelled': [(C, "        if self._intent_compatible(p, new_mode):", "        if False:")],
    # DEP-1
    'DEP-1 range back to 2^53-1': [(P, "INT_MAX = 2 ** 31 - 1", "INT_MAX = 2 ** 53 - 1")],
    'DEP-1 generation wraps': [(P, "        if self.gen >= INT_MAX:\n            return 'GENERATION_EXHAUSTED'", "        if self.gen >= INT_MAX:\n            self.gen = -1")],
    'DEP-1 candidate id exhaustion missing': [(P, "            if self.next_candidate_id >= INT_MAX:\n                return 'CANDIDATE_ID_EXHAUSTED'", "            if False:\n                return 'CANDIDATE_ID_EXHAUSTED'")],
    'DEP-1 candidate revision exhaustion missing': [(P, "        if c['rev'] >= INT_MAX:\n            return 'CANDIDATE_REVISION_EXHAUSTED'", "        if False:\n            return 'CANDIDATE_REVISION_EXHAUSTED'")],
    'DEP-1 revision exhaustion missing': [(P, "            elif self.rev[s] >= INT_MAX:\n                outcome[s] = 'REVISION_EXHAUSTED'", "            elif False:\n                outcome[s] = 'REVISION_EXHAUSTED'")],
    'DEP-1 aggregated revision comparison': [(P, "        if any(observed_revs[s] != self.rev[s] for s in STREAMS):", "        if sum(observed_revs.values()) != sum(self.rev.values()):")],
    'payload-bound write idempotency removed': [(P, "outcome[s] = 'DUPLICATE' if lo[1] == dg[s] else 'REJECTED_PAYLOAD_MISMATCH'", "outcome[s] = 'DUPLICATE'")],
    # PD-6, navigation
    'PD-6 enforce without PO authorization': [(K, "        ok = type(po_enforcement_authorization) is str and po_enforcement_authorization.strip() != ''", "        ok = True")],
    'P-C resolves backward': [(N, "        nxt = [n for n, j in enumerate(o) if j > cur]\n        if not nxt:\n            return None, 'P-C:none-available'",
                               "        nxt = [n for n, j in enumerate(o) if j < cur][::-1]\n        if not nxt:\n            return None, 'P-C:none-available'")],
    'UX-7 highlight before the first narrated phrase': [(N, "    best = None\n    for j in order(ph):", "    best = 0\n    for j in order(ph):")],
}

res = []
for name, edits in MUTANTS.items():
    root = os.path.join(W, 'm'); shutil.rmtree(root, ignore_errors=True)
    ign = shutil.ignore_patterns('__pycache__')
    shutil.copytree(os.path.join(R1, 'harness'), os.path.join(root, 'r1', 'harness'), ignore=ign)
    shutil.copytree(HERE, os.path.join(root, 'r2', 'harness'), ignore=ign)
    shutil.copytree(os.path.join(R2, 'vectors'), os.path.join(root, 'r2', 'vectors'), ignore=ign)
    for f, a, b in edits:
        p = os.path.join(root, 'r2', 'harness', f); s = open(p).read()
        assert s.count(a) == 1, (name, f, 'pattern not unique', s.count(a))
        open(p, 'w').write(s.replace(a, b))
    r = subprocess.run([sys.executable, '-I', os.path.join(root, 'r2', 'harness', 'test_r2.py')], capture_output=True, text=True, timeout=600)
    killed = r.returncode != 0
    fails = sorted({l.split(' ')[1] for l in r.stderr.splitlines() if l.startswith(('FAIL:', 'ERROR:'))})
    res.append((name, killed))
    print(f"{'KILLED  ' if killed else 'SURVIVED'}  {name}  ({len(fails)} failing tests: {', '.join(fails[:3])}{' …' if len(fails) > 3 else ''})", flush=True)
shutil.rmtree(os.path.join(W, 'm'), ignore_errors=True)
print(f"{sum(1 for _, k in res if k)}/{len(res)} mutants killed")
sys.exit(0 if all(k for _, k in res) else 1)
