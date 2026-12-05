#!/usr/bin/env python3
"""NEM-027 C/D-5 C5-1 — Q-10 split into three explicitly different layers (spec: cd5/q10-layers.md). Reads the UNCHANGED
C/D-4 engine report (harness/cd4/engines/engine_report.py output: errorsS = landing error, absolute, WAV-calibrated) and
the Q-10P match file. Historical Q-10 results are not relabelled.

Q-10E  engine behaviour: absolute errors on the matched controls (untouched audio frames, candidate-identical header
       semantics). Per rate: median error, error in samples, dispersion; 'reproducible engine offset' when
       |median| > u and every control target agrees within u; else 'within instrumentation uncertainty'.
Q-10P  packaging-induced error: for each matched pair, P = median error(candidate at T) - median error(control at tau),
       same engine/version/run/calibration. u_P = sqrt(2) * u(sr) (two independent landings, each within +-u).
       PROPOSED rule (no new tolerance; the 50 ms criterion applied to the packaging-attributable component):
         PASS iff every repeat of both targets usable and |P| + u_P <= 0.050; FAIL iff |P| - u_P > 0.050; else UNVERIFIED.
       'neutral' flag: |P| <= u_P (packaging effect not distinguishable from zero).
Q-10U  end-to-end user accuracy: the candidate's absolute Q-10 state from engine_report (unchanged margin rule, 50 ms
       criterion, 10 ms gate). A Q-10P PASS never implies a Q-10U PASS.
usage: q10_layers.py <engine.report.json> <q10p-match.json> <out.json>"""
import json, math, statistics as S, sys
rep, match = json.load(open(sys.argv[1])), json.load(open(sys.argv[2]))
TH = 0.05
cal = {int(k): v for k, v in rep['calibration'].items()}
files = {f['file']: f for f in rep['files']}


def tgt(fname, t):
    f = files.get(fname)
    if not f:
        return None
    return next((x for x in f.get('targets', []) if abs(x['target'] - t) < 1e-3), None)


out = dict(engine=rep['engine'], version=rep.get('version'), calibration=rep['calibration'], Q10E={}, Q10P=[], Q10U={})
for m in match:
    cand = f"{m['source']}.A2v2.mp3"; sr = (files[cand].get('sr') or files[cand].get('ctxRate')) if cand in files else None
    c = cal.get(sr, {}); u = c.get('uncertaintyS')
    ctl = files.get(m['control'], {})
    errs = [e for x in ctl.get('targets', []) for e in x.get('errorsS', [])]
    meds = [S.median(x['errorsS']) for x in ctl.get('targets', []) if x.get('errorsS')]
    e = out['Q10E'].setdefault(m['source'], dict(sr=sr, u=u, calibration_validation=c.get('validation'), controls=[]))
    e['controls'].append(dict(control=m['control'], n=len(errs), median_error_s=round(S.median(errs), 4) if errs else None,
                              median_error_samples=round(S.median(errs) * sr) if errs and sr else None,
                              dispersion_s=round(max(errs) - min(errs), 4) if errs else None, target_states=[x['state'][:40] for x in ctl.get('targets', [])]))
    for p in m['pairs']:
        a, b = tgt(cand, p['candidate_target']), tgt(m['control'], p['control_target'])
        row = dict(source=m['source'], segment=m['segment'], candidate_target=p['candidate_target'], control_target=p['control_target'], sr=sr)
        if not a or not b or not a.get('errorsS') or not b.get('errorsS') or u is None:
            row.update(state='UNVERIFIED (no usable measurement for the pair)'); out['Q10P'].append(row); continue
        P = S.median(a['errorsS']) - S.median(b['errorsS']); uP = math.sqrt(2) * u
        all_usable = a['usable'] == a['repeats'] and b['usable'] == b['repeats']
        if c.get('validation') != 'PASS' or u > 0.01:
            st = 'UNVERIFIED (calibration)'
        elif all_usable and abs(P) + uP <= TH:
            st = 'PASS'
        elif abs(P) - uP > TH:
            st = 'FAIL'
        else:
            st = 'UNVERIFIED'
        row.update(candidate_median_error_s=round(S.median(a['errorsS']), 4), control_median_error_s=round(S.median(b['errorsS']), 4),
                   P_s=round(P, 4), P_samples=round(P * sr), u_P_s=round(uP, 4), neutral=abs(P) <= uP, state=st,
                   candidate_usable=f"{a['usable']}/{a['repeats']}", control_usable=f"{b['usable']}/{b['repeats']}")
        out['Q10P'].append(row)
    if cand in files and m['source'] not in out['Q10U']:
        f = files[cand]
        out['Q10U'][m['source']] = dict(file=cand, Q10=f.get('Q10'), maxAbsErrS=max((x['maxAbsErrS'] or 0 for x in f['targets'] if x.get('maxAbsErrS') is not None), default=None),
                                        target_states=[(x['target'], x['state'][:40]) for x in f['targets']])
for src, e in out['Q10E'].items():
    ok = [x for x in e['controls'] if x['median_error_s'] is not None]
    if ok and e['u'] is not None:
        allmed = [x['median_error_s'] for x in ok]
        e['summary'] = dict(median_error_s=round(S.median(allmed), 4), spread_between_controls_s=round(max(allmed) - min(allmed), 4),
                            classification='reproducible engine offset' if abs(S.median(allmed)) > e['u'] and max(allmed) - min(allmed) <= 2 * e['u']
                            else ('within instrumentation uncertainty' if abs(S.median(allmed)) <= e['u'] else 'inconsistent across controls'))
json.dump(out, open(sys.argv[3], 'w'), indent=1)
print(out['engine'], out.get('version'))
for src, e in out['Q10E'].items():
    print(f"Q-10E {src:28s} sr={e['sr']} u={e['u']} {e.get('summary')}")
for r in out['Q10P']:
    print(f"Q-10P {r['source'][:14]:14s} seg{r['segment']} T={r['candidate_target']:>8} P={r.get('P_s')} ({r.get('P_samples')} smp) uP={r.get('u_P_s')} neutral={r.get('neutral')} {r['state']}")
for src, q in out['Q10U'].items():
    print(f"Q-10U {src:28s} {q['Q10']} max|err|={q['maxAbsErrS']}")
