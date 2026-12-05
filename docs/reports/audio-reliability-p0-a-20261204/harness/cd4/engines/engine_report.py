#!/usr/bin/env python3
"""NEM-027 C/D-4 — per-engine evaluation for instrumentation v5b (clock-fit), PA-CD-15 / C4-2.

Calibration (revised after the smoke analysis): from PCM WAV controls only (kind 'wavcontrol', 2 per rate). WAV has no
encoder delay and no gapless logic and seeks exactly, so delta on WAV = INSTRUMENTATION latency (capture -> element
clock). MP3 single-file controls are NOT used for calibration any more (C/D-3 did): smoke data showed that engines treat
mid-file MP3 seeks and stream start differently (Chromium: 1,105 samples; Firefox: one frame), so MP3-control
calibration silently absorbed an engine-wide MP3 seek offset. MP3 controls are now TEST SUBJECTS like the candidates.
  usable seek   = LOCATED (NCC >= 0.6), continuity |err| <= 0.01 s, clock fit present with rate within 1 %,
                  at least 1.6 s of media after the target
  latency(sr)   = median delta over all usable WAV-control seeks (cold + warm, all directions)
  u(sr)         = max |delta - latency| over the same seeks (measurement uncertainty, kept separate)
  validation    = |median(control a) - median(control b)| <= 0.01 s and each control >= 3 usable seeks, else INSUFFICIENT
Landing error = delta - latency (absolute: actual content vs element time). Margin rule (50 ms criterion and 10 ms gate
unchanged): PASS iff every repeat usable, |landing - target| <= 0.05, max|error| + u <= 0.05, u <= 0.01; FAIL iff
validated calibration, u <= 0.01 and some usable repeat with |error| - u > 0.05 (or LOCATED with broken continuity);
otherwise UNVERIFIED. Diagnostic only: errorRelToMp3ControlsS = error - median error of the MP3 controls at that rate
(separates packaging effects from engine-wide MP3 behaviour; never used for a verdict).
Q-11: boundary shift |shift| <= one frame (same capture); absolute error after the boundary (margin rule); 2x (content
at both points, advance 2.4 +- 0.1 s, crossing shown, clock rate ok; NOT APPLICABLE for single files < 4 s);
beginning (margin rule); end (ended, not premature, no restart). Gating: a check that FAILS on a WAV calibration control
is invalid on that engine -> FAILs of that check become UNVERIFIED (environment). 'Content not located' is UNVERIFIED.
Aggregation: any FAIL -> FAIL; else any UNVERIFIED/BLOCKED -> UNVERIFIED; PASS only if every applicable item PASS.
usage: engine_report.py <engine.json> <out.json>
"""
import json, statistics, sys

d = json.load(open(sys.argv[1]))
for f in d['files']:
    f.setdefault('source', f['file'].rsplit('.', 2)[0])
FRAME = {22050: 576 / 22050, 24000: 576 / 24000, 8000: 576 / 8000, 44100: 1152 / 44100}
TH, UGATE = 0.05, 0.01


def usable(s, f):
    fit = s.get('clockFit') or {}
    return s.get('content') == 'LOCATED' and abs(s.get('continuityErrS', 1)) <= 0.01 and s.get('delta') is not None and fit.get('rateOk') \
        and f['refDuration'] - s['target'] >= 1.6


cal = {}
for sr in sorted({f['sr'] for f in d['files'] if f.get('kind') == 'wavcontrol'}):
    per = {f['source']: [s['delta'] for s in f.get('seeks', []) if usable(s, f)] for f in d['files'] if f.get('kind') == 'wavcontrol' and f['sr'] == sr}
    allv = [x for v in per.values() for x in v]
    if not allv:
        cal[sr] = dict(validation='NO_DATA', seeksPerControl={n: 0 for n in per}); continue
    lat = statistics.median(allv); u = max(abs(x - lat) for x in allv)
    meds = [statistics.median(v) for v in per.values() if v]
    enough = sum(1 for v in per.values() if len(v) >= 3) >= 2
    val = 'INSUFFICIENT' if not enough else ('PASS' if max(meds) - min(meds) <= 0.01 else 'FAIL')
    cal[sr] = dict(latencyS=round(lat, 4), uncertaintyS=round(u, 4), seeksPerControl={n: len(v) for n, v in per.items()},
                   controlMedianSpreadS=round(max(meds) - min(meds), 4) if len(meds) > 1 else None, validation=val)


def margin_state(errs, c, landing_ok=True, all_usable=True):
    if not c or c.get('validation') != 'PASS':
        return 'UNVERIFIED (no validated same-rate calibration)'
    u = c['uncertaintyS']
    if errs and u <= UGATE and any(abs(e) - u > TH for e in errs):
        return 'FAIL'
    if not all_usable or not errs:
        return 'UNVERIFIED (content not located / not usable on every repeat)'
    if u > UGATE:
        return 'UNVERIFIED (measurement uncertainty > 10 ms)'
    if landing_ok and max(abs(e) for e in errs) + u <= TH:
        return 'PASS'
    return 'UNVERIFIED (within measurement uncertainty of the 50 ms threshold)' if landing_ok else 'FAIL'


def agg(states):
    if any(s.startswith('FAIL') for s in states):
        return 'FAIL'
    if any(s.startswith(('UNVERIFIED', 'NOT RUN', 'BLOCKED')) for s in states):
        return 'UNVERIFIED'
    return 'PASS' if states else 'UNVERIFIED'


_ctrl_errs = {}
for g in d['files']:
    c0 = cal.get(g['sr']) or {}
    if g.get('kind') == 'control' and c0.get('latencyS') is not None:
        _ctrl_errs[g['file']] = [[round(s['delta'] - c0['latencyS'], 4) for s in g.get('seeks', []) if usable(s, g)]]

rows = []
for f in d['files']:
    sr, D = f['sr'], f['refDuration']
    r = dict(file=f['file'], kind=f.get('kind'), captureMode=f.get('captureMode'), ctxRate=f.get('ctxRate'), reportedDuration=f.get('reportedDuration'), refDuration=D,
             durationDiffS=round(f['reportedDuration'] - D, 4) if f.get('reportedDuration') else None, targets=[], boundaries=[])
    if f.get('instrumentationError') or not f.get('loaded'):
        r.update(state='BLOCKED', Q10='BLOCKED', Q11='BLOCKED', why=f.get('instrumentationError') or f.get('mediaError')); rows.append(r); continue
    c = cal.get(sr); lat = c.get('latencyS') if c else None
    by = {}
    for s in f['seeks']:
        by.setdefault(s['target'], []).append(s)
    for t, ss in sorted(by.items()):
        if D - t < 1.6:
            r['targets'].append(dict(target=t, state='NOT APPLICABLE')); continue
        located = [s for s in ss if s.get('content') == 'LOCATED']
        broken = [s for s in located if abs(s.get('continuityErrS', 0)) > 0.01]
        us = [s for s in ss if usable(s, f)]
        errs = [round(s['delta'] - lat, 4) for s in us] if lat is not None else []
        if broken:
            st = 'FAIL (content located but continuity broken)'
        else:
            st = margin_state(errs, c, landing_ok=all(abs(s['landing'] - s['target']) <= TH for s in ss), all_usable=len(us) == len(ss))
        grp = lambda pred: [round(s['delta'] - lat, 4) for s in us if pred(s)] if lat is not None else []
        r['targets'].append(dict(target=t, state=st, repeats=len(ss), usable=len(us), errorsS=errs, maxAbsErrS=max((abs(e) for e in errs), default=None),
                                 dispersionS=round(max(errs) - min(errs), 4) if len(errs) > 1 else None,
                                 cold=grp(lambda s: s.get('state') == 'cold'), warm=grp(lambda s: s.get('state') == 'warm'),
                                 directions={k: grp(lambda s, k=k: s.get('direction') == k) for k in ('cold', 'forward', 'backward', 'forward2')},
                                 fitRmsMaxS=max(((s.get('clockFit') or {}).get('rmsS') or 0) for s in ss)))
    for b in f.get('boundaries', []):
        sh = b.get('shiftAcrossBoundaryS')
        ok = sh is not None and b['before']['ncc'] >= 0.6 and b['after']['ncc'] >= 0.6
        st = ('PASS' if abs(sh) <= FRAME.get(sr, 0.026) + 1e-9 else 'FAIL') if ok else 'UNVERIFIED (content not located across boundary)'
        drift = round(b['deltaAfter'] - lat, 4) if (lat is not None and b.get('deltaAfter') is not None) else None
        dst = margin_state([drift], c) if (ok and drift is not None and (b.get('clockFit') or {}).get('rateOk')) else 'UNVERIFIED (no usable absolute measurement)'
        r['boundaries'].append(dict(boundary=b['boundary'], shiftS=sh, shiftState=st, absoluteErrAfterS=drift, absoluteState=dst, crossed=b.get('crossedByContent'),
                                    zeroRunMaxS=b.get('zeroRunMaxS'), eventsDuring=b.get('eventsDuring')))
    x = f.get('rate2x') or {}
    if not f.get('boundaries') and D < 4.0:
        st2 = 'NOT APPLICABLE (single file shorter than 4 s)'
    elif x.get('nccA') is None:
        st2 = 'UNVERIFIED (2x content not located)'
    elif min(x['nccA'], x['nccB']) >= 0.6:
        crossed_ok = x.get('crossedByContent') is not False
        if abs(x['rateErrS']) <= 0.1 and crossed_ok and (x.get('clockFit') or {}).get('rateOk'):
            st2 = 'PASS'
        elif abs(x['rateErrS']) > 0.1:
            st2 = 'FAIL'
        else:
            st2 = 'UNVERIFIED (crossing not demonstrated or clock rate not confirmed)'
    else:
        st2 = 'UNVERIFIED (2x content not located with confidence)'
    r['rate2x'] = dict(state=st2, **{k: x.get(k) for k in ('nccA', 'nccB', 'contentA', 'contentB', 'contentAdvanceS', 'rateErrS', 'crossedByContent', 'boundary')})
    bgn = f.get('beginning') or {}
    if bgn.get('content') == 'LOCATED' and bgn.get('delta') is not None and lat is not None:
        r['beginning'] = dict(errS=round(bgn['delta'] - lat, 4), state=margin_state([round(bgn['delta'] - lat, 4)], c))
    else:
        r['beginning'] = dict(state='UNVERIFIED (content not located)', content=bgn.get('content'))
    e = f['end']
    ev_end = [z['t'] for z in e.get('eventsSince', []) if z['ev'] == 'ended']
    ended = e['ended'] or bool(ev_end)
    at = e['endedAt'] if e['ended'] else (min(ev_end) if ev_end else e['endedAt'])
    premature = ended and at < D - 0.5
    r['end'] = dict(state='PASS' if ended and not premature and not e['restartDetected'] else 'FAIL', ended=ended, endedAt=at, prematureEnded=premature,
                    restartDetected=e['restartDetected'], endedFromEventLog=(not e['ended'] and bool(ev_end)))
    stalls = sum(1 for s in f['seeks'] for ev in (s.get('eventsDuring') or []) if ev in ('waiting', 'stalled'))
    r['stallEventsDuringCaptures'] = stalls
    r['captureGaps'] = sum((s.get('captureGaps') or 0) for s in f['seeks'])
    mp3c = [e for g in d['files'] if g.get('kind') == 'control' and g['sr'] == sr for t in _ctrl_errs.get(g['file'], []) for e in t]
    if mp3c:
        ref_med = statistics.median(mp3c)
        for t in r['targets']:
            if t.get('errorsS'):
                t['errorRelToMp3ControlsS'] = [round(e - ref_med, 4) for e in t['errorsS']]
        r['mp3ControlMedianErrorS'] = round(ref_med, 4)
    q10 = [t['state'] for t in r['targets'] if t['state'] != 'NOT APPLICABLE']
    q11 = [b['shiftState'] for b in r['boundaries']] + [b['absoluteState'] for b in r['boundaries']] +           [x for x in (r['rate2x']['state'], r['beginning']['state'], r['end']['state']) if not x.startswith('NOT APPLICABLE')]
    r['Q10'] = agg(q10); r['Q11'] = agg(q11)
    r['state'] = agg([r['Q10'], r['Q11']])
    r['cumulativeAbsoluteErrAfterBoundariesS'] = [b['absoluteErrAfterS'] for b in r['boundaries']]
    rows.append(r)
gated = set()
for r in rows:
    if r.get('kind') == 'wavcontrol' and r.get('end', {}).get('state') == 'FAIL': gated.add('end')
    if r.get('kind') == 'wavcontrol' and r.get('beginning', {}).get('state') == 'FAIL': gated.add('beginning')
for r in rows:
    if r.get('state') == 'BLOCKED':
        continue
    for k in gated:
        if r.get(k, {}).get('state') == 'FAIL':
            r[k]['state'] = 'UNVERIFIED (calibration controls fail this check on this engine: environment)'
    if r.get('kind') == 'wavcontrol':
        r['role'] = 'calibration control (not a candidate)'
    q11 = [b['shiftState'] for b in r['boundaries']] + [b['absoluteState'] for b in r['boundaries']] +           [x for x in (r['rate2x']['state'], r['beginning']['state'], r['end']['state']) if not x.startswith('NOT APPLICABLE')]
    r['Q11'] = agg(q11) if q11 else 'NOT APPLICABLE'; r['state'] = agg([r['Q10']] + ([r['Q11']] if r['Q11'] != 'NOT APPLICABLE' else []))
json.dump(dict(engine=d['engine'], version=d['version'], gatedChecks=sorted(gated), instrumentation=d.get('instrumentation'), env=d.get('env'), calibration=cal, files=rows), open(sys.argv[2], 'w'), indent=1)
print(d['engine'], d['version'], d.get('instrumentation'))
for sr, c in cal.items():
    print('  calibration', sr, c)
for r in rows:
    mx = [t['maxAbsErrS'] for t in r['targets'] if t.get('maxAbsErrS') is not None]
    print(f"{r['file']:40s} {r['state']:10s} Q10={r.get('Q10'):10s} Q11={r.get('Q11'):10s} dur={r['durationDiffS']} maxErr={max(mx) if mx else None} "
          f"shift={[b['shiftS'] for b in r['boundaries']]} absAfter={r.get('cumulativeAbsoluteErrAfterBoundariesS')} 2x={r.get('rate2x', {}).get('state', '')[:30]} "
          f"begin={r.get('beginning', {}).get('state', '')[:12]} end={r.get('end', {}).get('state')}")
