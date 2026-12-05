#!/usr/bin/env python3
"""NEM-027 C/D-4 — independent validator v4 (PA-CD-23; PA-CD-21 scope enforcement). Independent of every aligner.

Changes from v3 (harness/cd3/d/validator_v3.py, unchanged):
  identity      RECURSIVE, type-strict comparison of every frozen field outside ALLOWED_CHANGE (top level only):
                exact types at every depth (bool is not int, int is not float), dict key presence AND order, list
                length and order, nested objects/arrays, chapter associations and any extra canonical field.
  navigation    reference implementation of the APPROVED rules D-1 and D-2 (b/07, d/README §3) plus clearly labelled
                PROPOSALS for behaviour the PO has not approved; verified against independently written known-answer
                vectors (navigation_vectors.json), never against its own output.
                  narrated(i)  type 'text', timed (finite 0 <= start < end), not exception, REACHABLE (M-7 resolver)
                  D-1 (approved)  selecting an unmatched text phrase -> nearest PRECEDING narrated phrase in canonical
                                  order, across chapters; no preceding narrated phrase -> no seek (never seek to 0)
                  D-2 (approved)  +-1 / +-2 narrated phrases in canonical order, skipping headings, separators and
                                  unmatched phrases, across chapters
                  P-NAV-1 (proposal)  selecting a heading/separator -> next narrated phrase (none -> no seek)
                  P-NAV-2 (proposal)  D-2 beyond the first/last narrated phrase -> clamp to first/last
                  P-NAV-3 (proposal)  D-2 from a non-narrated phrase (unmatched, heading, separator) is positional:
                                      +n -> n-th narrated phrase after it, -n -> n-th narrated phrase before it
                  P-NAV-4 (proposal)  a timed but unreachable (M-7 OBSCURED/SUB_RESOLUTION) phrase is treated as unmatched
  semantic      eligibility requires a PA-CD-21 scope bound to THIS asset (payload digest) and to the transcript identity
                the map was built from; VERIFIED_PROVENANCE -> whole-book semantic evaluation possible;
                VERIFIED_SAMPLED_REGIONS -> evaluation restricted to phrases inside the sampled ranges, verdict
                'SAMPLED REGIONS ONLY' (never QUALIFIED); UNVERIFIED / CONTRADICTED / unbound -> NOT ELIGIBLE.
Structural vs semantic verdicts stay separate; M-7 reachability retained (L_min 0.10 s proposal).
"""
import importlib.util, math, os

HERE = os.path.dirname(os.path.abspath(__file__))
_s = importlib.util.spec_from_file_location('seek_model', os.path.join(HERE, '..', '..', 'b1', 'seek_model.py'))
seek = importlib.util.module_from_spec(_s); _s.loader.exec_module(seek)
_g = importlib.util.spec_from_file_location('g4', os.path.join(HERE, 'identity_gate_v4.py'))
g4 = importlib.util.module_from_spec(_g); _g.loader.exec_module(g4)
ALLOWED_CHANGE = ('startTime', 'endTime', 'exception')
P95_MAX, MAX_MAX, COVERAGE_MIN = 0.5, 2.0, 0.90      # proposals, not approved tolerances


def finite(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def timed(p):
    return p.get('type', 'text') == 'text' and p.get('exception') is not True and finite(p.get('startTime')) and finite(p.get('endTime')) \
        and 0 <= p['startTime'] < p['endTime']


# ───────────────────────── PA-CD-23 recursive identity ─────────────────────────
def strict_diff(a, b, path):
    """First difference between a and b (exact type, dict key order, list order, recursive), or None."""
    if type(a) is not type(b):
        return f'{path}: type {type(a).__name__} -> {type(b).__name__}'
    if isinstance(a, dict):
        if list(a.keys()) != list(b.keys()):
            return f'{path}: keys/order {list(a.keys())} -> {list(b.keys())}'
        for k in a:
            d = strict_diff(a[k], b[k], f'{path}.{k}')
            if d:
                return d
        return None
    if isinstance(a, list):
        if len(a) != len(b):
            return f'{path}: length {len(a)} -> {len(b)}'
        for i, (x, y) in enumerate(zip(a, b)):
            d = strict_diff(x, y, f'{path}[{i}]')
            if d:
                return d
        return None
    if isinstance(a, float) and (math.isnan(a) or math.isnan(b)):
        return None if (math.isnan(a) and math.isnan(b)) else f'{path}: value'
    return None if a == b else f'{path}: value {a!r} -> {b!r}'


def identity_ok(frozen, cand):
    if not isinstance(cand, list) or len(frozen) != len(cand):
        return False, 'length'
    for i, (f, c) in enumerate(zip(frozen, cand)):
        if not isinstance(c, dict):
            return False, f'[{i}]: not an object'
        fo = {k: v for k, v in f.items() if k not in ALLOWED_CHANGE}
        co = {k: v for k, v in c.items() if k not in ALLOWED_CHANGE}
        d = strict_diff(fo, co, f'[{i}]')
        if d:
            return False, d
    return True, None


# ───────────────────────── navigation reference (D-1, D-2 + proposals) ─────────────────────────
class Navigator:
    def __init__(self, cand):
        self.cand = cand
        els = [dict(pos=i, type=p.get('type', 'text'), s=p.get('startTime') if timed(p) else None, e=p.get('endTime') if timed(p) else None, x=not timed(p))
               for i, p in enumerate(cand)]
        self.idx = seek.Index(els)
        self.narrated = [i for i, p in enumerate(cand) if timed(p) and self.idx.classify(i) == 'REACHABLE']   # P-NAV-4
        self.nset = set(self.narrated)

    def kind(self, i):
        p = self.cand[i]
        if p.get('type', 'text') != 'text':
            return 'structural'            # heading, separator, ...
        return 'narrated' if i in self.nset else 'unmatched'

    def select(self, i):
        """Phrase position the player seeks to when phrase i is selected (None = no seek), rule label."""
        k = self.kind(i)
        if k == 'narrated':
            return i, 'self'
        if k == 'unmatched':
            prev = [j for j in self.narrated if j < i]
            return (prev[-1], 'D-1') if prev else (None, 'D-1:no-preceding')
        nxt = [j for j in self.narrated if j > i]
        return (nxt[0], 'P-NAV-1') if nxt else (None, 'P-NAV-1:none')

    def step(self, cur, n):
        """D-2 navigation by n narrated phrases (n in -2, -1, +1, +2) from phrase cur."""
        if not self.narrated:
            return None, 'none'
        if self.kind(cur) == 'narrated':
            t, rule = self.narrated.index(cur) + n, 'D-2'
        else:                                   # P-NAV-3: positional from a non-narrated phrase
            after = [k for k, j in enumerate(self.narrated) if j > cur]
            before = [k for k, j in enumerate(self.narrated) if j < cur]
            rule = 'P-NAV-3'
            if n > 0:
                t = (after[0] + n - 1) if after else len(self.narrated)
            else:
                t = (before[-1] + n + 1) if before else -1
        if t < 0 or t >= len(self.narrated):
            return self.narrated[max(0, min(t, len(self.narrated) - 1))], 'P-NAV-2'
        return self.narrated[t], rule

    def seek_time(self, pos):
        return None if pos is None else self.idx.seek_target(pos)


def validate(frozen, cand, asset_duration, scope=None, binding=None, gt=None, transcript_words=None, aligner_output=None):
    """binding = {asset_payload_sha256, transcript_canonical_sha256: [per segment]} the map was built against."""
    rep = dict(structural={}, metrics={}, proposals_used=set())
    ok, why = identity_ok(frozen, cand)
    rep['structural']['identity'] = ok
    if why:
        rep['metrics']['identity_failure'] = why
    if not ok:
        rep['structural_verdict'] = 'REJECT'; rep['failed_structural'] = ['identity']
        rep['semantic_verdict'] = 'NOT QUALIFIED (structural reject)'; rep['proposals_used'] = []
        return rep
    bad_types, bad_eof, bad_markers = [], [], []
    for i, p in enumerate(cand):
        for k in ('startTime', 'endTime'):
            if k in p and not (finite(p[k]) and p[k] >= 0):
                bad_types.append(i)
        if 'exception' in p and not isinstance(p['exception'], bool):
            bad_types.append(i)
        if p.get('type', 'text') == 'text':
            if p.get('exception') is True and not (p.get('startTime') == 0 and p.get('endTime') == 0):
                bad_markers.append(i)
            elif not timed(p) and not (p.get('startTime') == 0 and p.get('endTime') == 0) and p.get('exception') is not True:
                bad_markers.append(i)
            if timed(p) and p['endTime'] > asset_duration + 0.05:
                bad_eof.append(i)
    rep['structural']['times_valid'] = not bad_types and not bad_eof
    rep['structural']['markers'] = not bad_markers
    rep['metrics'].update(bad_types=bad_types[:5], beyond_eof=bad_eof[:5], bad_markers=bad_markers[:5])
    T = [p for p in cand if timed(p)]
    reg = sum(1 for a, b in zip(T, T[1:]) if b['startTime'] < a['startTime'])
    rep['metrics']['regressions'] = reg
    rep['structural']['chronology'] = reg == 0
    try:
        els = [dict(pos=i, type=p.get('type', 'text'), s=p.get('startTime') if timed(p) else 0, e=p.get('endTime') if timed(p) else 0, x=not timed(p)) for i, p in enumerate(cand)]
        m = seek.measure(els)
        rep['metrics']['M7'] = m['classes']
        rep['structural']['reachability'] = m['classes']['OBSCURED'] == 0 and m['classes']['SUB_RESOLUTION'] == 0
    except Exception as e:
        rep['structural']['reachability'] = False; rep['metrics']['M7_error'] = str(e)[:80]
    # navigation properties over every position (the reference itself is verified by known-answer vectors)
    nav = Navigator(cand); nav_bad = []
    for i in range(len(cand)):
        tgt, rule = nav.select(i)
        if rule.startswith('P-'):
            rep['proposals_used'].add(rule.split(':')[0])
        if tgt is not None and (tgt not in nav.nset or (rule == 'D-1' and tgt >= i)):
            nav_bad.append(('select', i))
        for n in (-2, -1, 1, 2):
            t2, r2 = nav.step(i, n)
            if r2.startswith('P-'):
                rep['proposals_used'].add(r2.split(':')[0])
            if t2 is not None and t2 not in nav.nset:
                nav_bad.append(('step', i, n))
    rep['structural']['d1_d2'] = bool(nav.narrated) and not nav_bad
    rep['metrics']['navigation_violations'] = nav_bad[:5]
    if aligner_output is not None:
        rep['structural']['no_post_processing'] = [(p.get('startTime'), p.get('endTime'), p.get('exception')) for p in cand] == \
                                                  [(p.get('startTime'), p.get('endTime'), p.get('exception')) for p in aligner_output]
    narr = [p for p in cand if p.get('type', 'text') == 'text']
    rep['metrics']['timed_fraction'] = round(len(T) / len(narr), 4) if narr else None
    rep['structural_verdict'] = 'ACCEPT' if all(rep['structural'].values()) else 'REJECT'
    rep['failed_structural'] = [k for k, v in rep['structural'].items() if not v]
    rep['proposals_used'] = sorted(rep['proposals_used'])
    # ── semantic (PA-CD-21 scope enforcement) ──
    if rep['structural_verdict'] != 'ACCEPT':
        rep['semantic_verdict'] = 'NOT QUALIFIED (structural reject)'; return rep
    state = (scope or {}).get('state', 'UNVERIFIED')
    bound = bool(scope and binding and scope.get('asset', {}).get('payload_sha256') == binding.get('asset_payload_sha256')
                 and [(s.get('transcript') or {}).get('canonical_sha256') for s in scope.get('segments', [])] == binding.get('transcript_canonical_sha256'))
    rep['metrics']['scope_state'] = state; rep['metrics']['scope_bound_to_map'] = bound
    if state not in ('VERIFIED_PROVENANCE', 'VERIFIED_SAMPLED_REGIONS'):
        rep['semantic_verdict'] = f'NOT ELIGIBLE (recording identity {state})'; return rep
    if not bound:
        rep['semantic_verdict'] = 'NOT ELIGIBLE (identity evidence not bound to this asset / transcript)'; return rep
    if gt is None:
        rep['semantic_verdict'] = 'NOT ELIGIBLE (no independent timing evidence)'; return rep
    in_scope = (lambda i: True) if state == 'VERIFIED_PROVENANCE' else (lambda i: i in gt and g4.scope_covers(scope, gt[i][0], gt[i][1]))
    es, ee, false_timed = [], [], 0
    for p in T:
        i = p['index']
        if not in_scope(i):
            continue
        g = gt.get(i)
        if g is None:
            false_timed += 1; continue
        es.append(abs(p['startTime'] - g[0])); ee.append(abs(p['endTime'] - g[1]))
    narrated_gt = [i for i in gt if in_scope(i)]
    covered = sum(1 for p in T if p['index'] in gt and in_scope(p['index']))
    q = lambda v: sorted(v)[int(0.95 * (len(v) - 1))] if v else None
    rep['metrics'].update(evaluated_phrases=len(es), start_p95=round(q(es), 4) if es else None, start_max=round(max(es), 4) if es else None,
                          end_p95=round(q(ee), 4) if ee else None, end_max=round(max(ee), 4) if ee else None, false_timed=false_timed,
                          legitimate_coverage=round(covered / len(narrated_gt), 4) if narrated_gt else None)
    reasons = []
    if not es or q(es) > P95_MAX or max(es) > MAX_MAX:
        reasons.append('start accuracy')
    if not ee or q(ee) > P95_MAX or max(ee) > MAX_MAX:
        reasons.append('end accuracy')
    if false_timed:
        reasons.append('timed non-narrated phrases')
    if not narrated_gt or covered / len(narrated_gt) < COVERAGE_MIN:
        reasons.append('legitimate coverage below proposal')
    if state == 'VERIFIED_SAMPLED_REGIONS':
        rep['semantic_verdict'] = f'SAMPLED REGIONS ONLY ({len(es)} phrases; ' + ('within proposals' if not reasons else 'fails: ' + ', '.join(reasons)) + \
                                  '; whole-book semantic qualification NOT ELIGIBLE)'
    else:
        rep['semantic_verdict'] = 'QUALIFIED' if not reasons else 'NOT QUALIFIED (' + ', '.join(reasons) + ')'
    return rep
