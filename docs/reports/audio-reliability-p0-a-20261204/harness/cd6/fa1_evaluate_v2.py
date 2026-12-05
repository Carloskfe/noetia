#!/usr/bin/env python3
"""NEM-027 C/D-6 — FA-1 evaluator v2 (supersedes harness/cd5/fa/fa1_evaluate.py, which stays unchanged as history).
Run ONLY on a real operator submission (nem027-fa1-reference.json). Defects corrected after review (C/D-6 §6):
  D1 package identity: form version, the 16-phrase list and the files must equal cd5/fa1-package/package-manifest.json;
  D2 validation: both passes present and complete; 'narrated' rows need finite 0 <= start < end <= file duration and a
     non-negative uncertainty; anything else -> REFUSED with reasons (never silently dropped);
  D3 identical-phrase comparison: metrics for A, B1, B2 are ALSO computed on the intersection of phrases that all three
     timed (besides each method's own coverage);
  D4 announcement-absorption assessment: errors are tabulated against the sealed FA-0 runtime quality flags
     (speech log-likelihood < -50 or > 5 % words < 60 ms), per method, to test whether the flags identify bad estimates;
  D5 'recovered previously unmatched' uses |error| <= max(0.5 s proposal, reference uncertainty) at start AND end, and
     reports the threshold used.
Reference: mean of the two passes; measured uncertainty |p1 - p2| / 2 (max over start/end); reported uncertainty =
max(stated, measured). Situation disagreement between passes or 'ambiguous'/'outside_excerpt' -> excluded (listed).
16 phrases never support a whole-book p95; the distribution-free bound is NOT ESTIMABLE (n < 59).
usage: fa1_evaluate_v2.py <operator.json> <out.json>"""
import importlib.util, json, math, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); R = os.path.join(HERE, '..', '..')
_s = importlib.util.spec_from_file_location('gt5', os.path.join(HERE, '..', 'cd5', 'd', 'ground_truth.py')); gt = importlib.util.module_from_spec(_s); _s.loader.exec_module(gt)
MANIFEST = os.path.join(R, 'cd5', 'fa1-package', 'package-manifest.json')
SPEC = os.path.join(R, 'evidence', 'cd5', 'fa', 'fa0', 'sealed', 'fa0-spec.SEALED-until-FA1.json')
RES = os.path.join(R, 'evidence', 'cd5', 'fa', 'fa0', 'sealed', 'fa0-results.SEALED-until-FA1.json')
FILE_S = 45.0
PROPOSAL = 0.5


def fin(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def validate(op, man):
    errs = []
    if op.get('form') != 'NEM-027 FA-1 v1':
        errs.append('form version')
    want = {(p['phrase'], p['file']) for p in man['phrases']}
    for k in ('pass1', 'pass2'):
        rows = (op.get(k) or {}).get('rows')
        if not isinstance(rows, list):
            errs.append(f'{k} missing'); continue
        if {(r.get('phrase'), r.get('file')) for r in rows} != want or len(rows) != len(want):
            errs.append(f'{k} phrase list differs from the package')
        for r in rows:
            if r.get('situation') not in ('narrated', 'narrated_differently', 'not_narrated', 'ambiguous', 'outside_excerpt'):
                errs.append(f'{k} phrase {r.get("phrase")}: unknown situation')
            elif r['situation'] == 'narrated':
                s, e, u = r.get('start_s'), r.get('end_s'), r.get('uncertainty_s')
                if not (fin(s) and fin(e) and fin(u) and 0 <= s < e <= FILE_S and u >= 0):
                    errs.append(f'{k} phrase {r["phrase"]}: invalid timing range')
    return errs


def evaluate(op):
    man, spec, res = json.load(open(MANIFEST)), json.load(open(SPEC)), json.load(open(RES))
    errs = validate(op, man)
    if errs:
        return dict(status='REFUSED', reasons=errs)
    region = {e['id']: e['region'][0] for e in spec['excerpts']}
    exc_of = {f['file']: f['excerpt'] for f in man['files']}
    p1 = {r['phrase']: r for r in op['pass1']['rows']}; p2 = {r['phrase']: r for r in op['pass2']['rows']}
    ref, excluded = {}, {}
    for i in sorted(p1):
        a, b = p1[i], p2[i]
        if a['situation'] != b['situation']:
            excluded[i] = 'situation differs between passes'; continue
        if a['situation'] in ('ambiguous', 'outside_excerpt'):
            excluded[i] = a['situation']; continue
        if a['situation'] != 'narrated':
            ref[i] = dict(situation=a['situation']); continue
        off = region[exc_of[a['file']]]
        meas = max(abs(a['start_s'] - b['start_s']), abs(a['end_s'] - b['end_s'])) / 2
        ref[i] = dict(situation='narrated', start=off + (a['start_s'] + b['start_s']) / 2, end=off + (a['end_s'] + b['end_s']) / 2,
                      measured_uncertainty_s=round(meas, 4), uncertainty_s=round(max(meas, a['uncertainty_s'], b['uncertainty_s']), 4))
    T = {'A': {int(k): tuple(v) for k, v in spec['method_A'].items()}}
    Q = {'A': {}}
    for B in ('B1', 'B2'):
        T[B], Q[B] = {}, {}
        for k, v in res['strategies'][B]['phrases'].items():
            ests = v.get('estimates', [])
            Q[B][int(k)] = any((e.get('speech_ll', 0) < -50) or (e.get('compressed_share', 0) > 0.05) for e in ests)
            if v.get('start') is not None:
                T[B][int(k)] = (v['start'], v['end'])
    narrated = [i for i, r in ref.items() if r['situation'] == 'narrated']

    def metrics(m, subset):
        es = [abs(T[m][i][0] - ref[i]['start']) for i in subset]; ee = [abs(T[m][i][1] - ref[i]['end']) for i in subset]
        return dict(n=len(es), start_p50=gt.pct(es, .5), start_p95=gt.pct(es, .95), start_max=max(es) if es else None,
                    end_p50=gt.pct(ee, .5), end_p95=gt.pct(ee, .95), end_max=max(ee) if ee else None, p95_upper_95ci=gt.quantile_upper_bound(es)[0])
    common = [i for i in narrated if all(i in T[m] for m in T)]
    out = dict(status='EVALUATED', reference=dict(phrases=len(ref), narrated=len(narrated), excluded=excluded,
                                                    uncertainty_max_s=max((ref[i]['uncertainty_s'] for i in narrated), default=None),
                                                    measured_uncertainty_max_s=max((ref[i]['measured_uncertainty_s'] for i in narrated), default=None)),
               proposed_targets='p95 <= 0.5 s, max <= 2.0 s (proposal; comparison only)', identical_phrase_set=common, methods={})
    for m in T:
        own = [i for i in narrated if i in T[m]]
        false = sorted(i for i, r in ref.items() if r['situation'] != 'narrated' and i in T[m])
        out['methods'][m] = dict(own=metrics(m, own), identical=metrics(m, common), coverage=round(len(own) / len(narrated), 4) if narrated else None,
                                 false_timings=false, per_phrase={str(i): [round(T[m][i][0] - ref[i]['start'], 3), round(T[m][i][1] - ref[i]['end'], 3)] for i in own})
        if m != 'A':
            flagged = [i for i in own if Q[m].get(i)]; clean = [i for i in own if not Q[m].get(i)]
            err = lambda i: max(abs(T[m][i][0] - ref[i]['start']), abs(T[m][i][1] - ref[i]['end']))
            out['methods'][m]['quality_flag_assessment'] = dict(flagged=flagged, clean=clean,
                                                               flagged_max_err=max((err(i) for i in flagged), default=None),
                                                               clean_max_err=max((err(i) for i in clean), default=None))
    thr = lambda i: max(PROPOSAL, ref[i]['uncertainty_s'])
    out['recovered_previously_unmatched'] = [dict(phrase=i, threshold_s=thr(i)) for i in narrated if i not in T['A'] and i in T['B2']
                                             and abs(T['B2'][i][0] - ref[i]['start']) <= thr(i) and abs(T['B2'][i][1] - ref[i]['end']) <= thr(i)]
    out['scope_note'] = 'Sample-level result on 16 phrases of one local book; not a whole-book or library-wide estimate.'
    return out


if __name__ == '__main__':
    r = evaluate(json.load(open(sys.argv[1])))
    json.dump(r, open(sys.argv[2], 'w'), indent=1)
    print(r['status'], r.get('reasons') or {m: v['own']['n'] for m, v in r.get('methods', {}).items()})
