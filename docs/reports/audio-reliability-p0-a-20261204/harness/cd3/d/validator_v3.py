#!/usr/bin/env python3
"""NEM-027 C/D-3 — independent validator v3 (PA-CD-13, PA-CD-14). Independent of every aligner.

STRUCTURAL verdict (ACCEPT/REJECT), all hard gates:
  identity       every element keeps every field outside ALLOWED_CHANGE with identical presence, type and value
                 (index, type, text, chapter/section fields, any extra canonical field); same length and order
  times_valid    allowlisted fields are well-typed: startTime/endTime finite numbers >= 0; exception, if present,
                 a boolean; timed phrases have end > start and end <= asset duration (+0.05 s)
  markers        a narratable phrase is either a valid interval or a proper unmatched marker (exception true with
                 0/0 times, or 0/0); exception true with non-zero times is invalid
  chronology     zero start regressions among timed narratable phrases
  reachability   M-7 (shared reference resolver, L_min 0.10 s proposal)
  d1_d2          D-1 / D-2 vectors well-formed (approved rules)
  no_post_processing  stored map == aligner output (when supplied)
SEMANTIC verdict (QUALIFIED / NOT QUALIFIED / NOT ELIGIBLE), only for structurally accepted maps:
  NOT ELIGIBLE unless the recording-identity gate is VERIFIED **and** independent timing evidence (ground truth)
  is supplied. Then: start AND end errors p95 <= 0.5 s and max <= 2.0 s (proposal); no timed phrase the recording
  does not narrate; legitimate coverage of narrated phrases >= 0.90 (proposal) — a small, perfectly timed subset
  is NOT a qualified complete-book map. Containment is reported only; it never qualifies a map.
"""
import hashlib, importlib.util, json, math, os, statistics

_s = importlib.util.spec_from_file_location('seek_model', os.path.join(os.path.dirname(__file__), '..', '..', 'b1', 'seek_model.py'))
seek = importlib.util.module_from_spec(_s); _s.loader.exec_module(seek)
ALLOWED_CHANGE = {'startTime', 'endTime', 'exception'}
P95_MAX, MAX_MAX, COVERAGE_MIN = 0.5, 2.0, 0.90      # proposals (PO-B9 / PO-B1-06), not approved tolerances


def finite(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def timed(p):
    return p.get('type', 'text') == 'text' and p.get('exception') is not True and finite(p.get('startTime')) and finite(p.get('endTime')) \
        and 0 <= p['startTime'] < p['endTime']


def identity_ok(frozen, cand):
    if len(frozen) != len(cand):
        return False, 'length'
    for i, (f, c) in enumerate(zip(frozen, cand)):
        fk, ck = set(f) - ALLOWED_CHANGE, set(c) - ALLOWED_CHANGE
        if fk != ck:
            return False, f'field set changed at {i}: {sorted(fk ^ ck)}'
        for k in fk:
            if type(f[k]) is not type(c[k]) or f[k] != c[k]:
                return False, f'field {k!r} changed at {i}'
    return True, None


def validate(frozen, cand, asset_duration, gate_state='UNVERIFIED', gt=None, gt_end=None, transcript_words=None, aligner_output=None):
    rep = dict(structural={}, metrics={})
    ok, why = identity_ok(frozen, cand)
    rep['structural']['identity'] = ok
    if why:
        rep['metrics']['identity_failure'] = why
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
        els = [dict(pos=i, type=p.get('type', 'text'), s=p.get('startTime') if timed(p) else 0, e=p.get('endTime') if timed(p) else 0,
                    x=not timed(p)) for i, p in enumerate(cand)]
        m = seek.measure(els)
        rep['metrics']['M7'] = m['classes']
        rep['structural']['reachability'] = m['classes']['OBSCURED'] == 0 and m['classes']['SUB_RESOLUTION'] == 0
    except Exception as e:
        rep['structural']['reachability'] = False; rep['metrics']['M7_error'] = str(e)[:80]
    pos_timed = [i for i, p in enumerate(cand) if timed(p)]
    d1 = {i: ([j for j in pos_timed if j < i] or [None])[-1] for i, p in enumerate(cand) if p.get('type', 'text') == 'text' and not timed(p)}
    d1_ok = all(v is not None for v in d1.values()) or (pos_timed and all(v is not None or k < pos_timed[0] for k, v in d1.items()))
    d2_ok = all(cand[pos_timed[max(0, k - 2)]].get('type', 'text') == 'text' and cand[pos_timed[min(len(pos_timed) - 1, k + 2)]].get('type', 'text') == 'text'
                for k in range(len(pos_timed)))
    rep['structural']['d1_d2'] = bool(pos_timed) and bool(d1_ok) and d2_ok
    if aligner_output is not None:
        rep['structural']['no_post_processing'] = [(p.get('startTime'), p.get('endTime'), p.get('exception')) for p in cand] == \
                                                  [(p.get('startTime'), p.get('endTime'), p.get('exception')) for p in aligner_output]
    narr = [p for p in cand if p.get('type', 'text') == 'text']
    rep['metrics']['timed_fraction'] = round(len(T) / len(narr), 4) if narr else None
    if transcript_words is not None:
        W = sorted(((w['start'] + w['end']) / 2, w['word'].lower().strip('.,;:')) for w in transcript_words)
        cont = []
        for p in T:
            toks = [x.lower().strip('.,;:') for x in p['text'].split()]
            if len(toks) >= 3:
                inside = {w for (t, w) in W if p['startTime'] - 0.25 <= t <= p['endTime'] + 0.25}
                cont.append(sum(1 for x in toks if x in inside) / len(toks))
        rep['metrics']['containment_median_reported_only'] = round(statistics.median(cont), 3) if cont else None
    rep['structural_verdict'] = 'ACCEPT' if all(rep['structural'].values()) else 'REJECT'
    rep['failed_structural'] = [k for k, v in rep['structural'].items() if not v]
    # semantic
    if rep['structural_verdict'] != 'ACCEPT':
        rep['semantic_verdict'] = 'NOT QUALIFIED (structural reject)'
    elif gate_state != 'VERIFIED' or gt is None:
        rep['semantic_verdict'] = f'NOT ELIGIBLE (recording identity {gate_state}' + ('' if gt is not None else '; no independent timing evidence') + ')'
    else:
        es, ee, false_timed = [], [], 0
        for p in T:
            g = gt.get(p['index'])
            if g is None:
                false_timed += 1; continue
            es.append(abs(p['startTime'] - g[0])); ee.append(abs(p['endTime'] - g[1]))
        narrated = len(gt); covered = sum(1 for p in T if p['index'] in gt)
        q = lambda v: sorted(v)[int(0.95 * (len(v) - 1))] if v else None
        rep['metrics'].update(start_p95=round(q(es), 4) if es else None, start_max=round(max(es), 4) if es else None,
                              end_p95=round(q(ee), 4) if ee else None, end_max=round(max(ee), 4) if ee else None,
                              false_timed=false_timed, legitimate_coverage=round(covered / narrated, 4) if narrated else None,
                              false_matches_gt_err_gt_2s=sum(1 for x in es if x > 2.0))
        reasons = []
        if not es or q(es) > P95_MAX or max(es) > MAX_MAX:
            reasons.append('start accuracy')
        if not ee or q(ee) > P95_MAX or max(ee) > MAX_MAX:
            reasons.append('end accuracy')
        if false_timed:
            reasons.append('timed non-narrated phrases')
        if not narrated or covered / narrated < COVERAGE_MIN:
            reasons.append('legitimate coverage below proposal')
        rep['semantic_verdict'] = 'QUALIFIED' if not reasons else 'NOT QUALIFIED (' + ', '.join(reasons) + ')'
    return rep
