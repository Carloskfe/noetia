#!/usr/bin/env python3
"""NEM-027 C/D-5 FA-1 — evaluates A, B1 and B2 against the operator's blind reference (run ONLY on real operator input).

Reference per phrase (both passes must agree on the situation):
  narrated              start/end = asset region start + mean of the two passes;
                        uncertainty = max(operator-stated (max over passes), |pass1 - pass2| / 2)
  not_narrated / narrated_differently   -> a timing by a method is a FALSE TIMING
  ambiguous / outside_excerpt / situation differs between passes  -> excluded (reported)
Per method: start/end absolute error p50, p95, max over the evaluated phrases (n reported), coverage of narrated
reference phrases, false timings, errors larger than the reference uncertainty. Distribution-free 95 % upper bound on
p95 (ground_truth.quantile_upper_bound): NOT ESTIMABLE below n = 59, which is always the case for this 16-phrase sample.
Proposed semantic target p95 <= 0.5 s, max <= 2.0 s: reported for comparison only, never applied as a qualification.
usage: fa1_evaluate.py <operator.json> <fa0-spec.json> <fa0-results.json> <out.json>"""
import importlib.util, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
_s = importlib.util.spec_from_file_location('gt5', os.path.join(HERE, '..', 'd', 'ground_truth.py')); gt = importlib.util.module_from_spec(_s); _s.loader.exec_module(gt)


def reference(op, spec):
    region = {e['id']: e['region'][0] for e in spec['excerpts']}
    file_ex = {f'fa1-{e["id"]}.wav': e['id'] for e in spec['excerpts']}
    p1 = {r['phrase']: r for r in op['pass1']['rows']}; p2 = {r['phrase']: r for r in op['pass2']['rows']}
    ref, excluded = {}, {}
    for i in sorted(set(p1) | set(p2)):
        a, b = p1.get(i), p2.get(i)
        if not a or not b or a['situation'] != b['situation']:
            excluded[i] = 'situation differs between passes'; continue
        sit = a['situation']
        if sit in ('ambiguous', 'outside_excerpt'):
            excluded[i] = sit; continue
        if sit != 'narrated':
            ref[i] = dict(situation=sit); continue
        off = region[file_ex[a['file']]]
        s, e = off + (a['start_s'] + b['start_s']) / 2, off + (a['end_s'] + b['end_s']) / 2
        meas = max(abs(a['start_s'] - b['start_s']), abs(a['end_s'] - b['end_s'])) / 2
        ref[i] = dict(situation='narrated', start=round(s, 4), end=round(e, 4), measured_uncertainty_s=round(meas, 4),
                      uncertainty_s=round(max(meas, a['uncertainty_s'] or 0, b['uncertainty_s'] or 0), 4))
    return ref, excluded


def method_timings(spec, res):
    out = dict(A={int(k): tuple(v) for k, v in spec['method_A'].items()})
    for B in ('B1', 'B2'):
        out[B] = {int(k): (v['start'], v['end']) for k, v in res['strategies'][B]['phrases'].items() if v.get('start') is not None}
    return out


def evaluate(op, spec, res):
    ref, excluded = reference(op, spec)
    T = method_timings(spec, res)
    narrated = [i for i, r in ref.items() if r['situation'] == 'narrated']
    out = dict(reference_phrases=len(ref), narrated=len(narrated), excluded=excluded,
               reference_uncertainty_s=dict(max=max((ref[i]['uncertainty_s'] for i in narrated), default=None),
                                            measured_max=max((ref[i]['measured_uncertainty_s'] for i in narrated), default=None)),
               proposed_targets='p95 <= 0.5 s, max <= 2.0 s (proposal, comparison only)', methods={})
    for m, t in T.items():
        es = [abs(t[i][0] - ref[i]['start']) for i in narrated if i in t]
        ee = [abs(t[i][1] - ref[i]['end']) for i in narrated if i in t]
        false = [i for i, r in ref.items() if r['situation'] != 'narrated' and i in t]
        beyond = [i for i in narrated if i in t and max(abs(t[i][0] - ref[i]['start']), abs(t[i][1] - ref[i]['end'])) > ref[i]['uncertainty_s']]
        out['methods'][m] = dict(n=len(es), coverage=round(len(es) / len(narrated), 4) if narrated else None, false_timings=false,
                                 start_p50=gt.pct(es, .5), start_p95=gt.pct(es, .95), start_max=max(es) if es else None,
                                 end_p50=gt.pct(ee, .5), end_p95=gt.pct(ee, .95), end_max=max(ee) if ee else None,
                                 p95_upper_95ci=gt.quantile_upper_bound(es)[0], errors_beyond_reference_uncertainty=len(beyond),
                                 per_phrase={str(i): [round(t[i][0] - ref[i]['start'], 3), round(t[i][1] - ref[i]['end'], 3)] for i in narrated if i in t})
    both = [i for i in narrated if i in T['A'] and i in T['B2']]
    out['B2_vs_A_same_phrases'] = dict(n=len(both), B2_better=sum(1 for i in both if abs(T['B2'][i][0] - ref[i]['start']) < abs(T['A'][i][0] - ref[i]['start'])),
                                       A_better=sum(1 for i in both if abs(T['A'][i][0] - ref[i]['start']) < abs(T['B2'][i][0] - ref[i]['start'])))
    out['recovered_previously_unmatched'] = [i for i in narrated if i not in T['A'] and i in T['B2']
                                             and abs(T['B2'][i][0] - ref[i]['start']) <= 0.5 and abs(T['B2'][i][1] - ref[i]['end']) <= 0.5]
    out['note'] = 'Small feasibility sample: no statistically robust whole-book p95; no library-wide extrapolation.'
    return out


if __name__ == '__main__':
    op, spec, res = (json.load(open(p)) for p in sys.argv[1:4])
    r = evaluate(op, spec, res)
    json.dump(r, open(sys.argv[4], 'w'), indent=1)
    print(json.dumps({m: {k: v[k] for k in ('n', 'coverage', 'start_p95', 'start_max', 'end_p95', 'false_timings')} for m, v in r['methods'].items()}, indent=1))
