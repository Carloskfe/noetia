#!/usr/bin/env python3
"""NEM-027 A.1 — compare an audio-header run (JSON) with expected.json.
usage: python3 -I check.py expected.json run.json"""
import json, sys
exp = {k: v for k, v in json.load(open(sys.argv[1])).items() if not k.startswith('_')}
run = json.load(open(sys.argv[2]))
rows = {r['title']: r for r in run['rows']}
ok = True
for title, e in exp.items():
    r = rows.get(title)
    if r is None:
        print(f'FAIL {title}: row missing'); ok = False; continue
    bad = []
    if r['classification'] != e['classification']: bad.append(f"classification expected {e['classification']} actual {r['classification']}")
    if r.get('analysed') != e['analysed']: bad.append(f"analysed expected {e['analysed']} actual {r.get('analysed')}")
    for k in ('reasons', 'signals'):
        missing = [x for x in e.get(k, []) if x not in r.get(k, [])]
        if missing: bad.append(f'{k} missing {missing} (actual {r.get(k)})')
    if 'vbrType' in e and (r.get('vbrHeader') or {}).get('type') != e['vbrType']: bad.append(f"vbrType expected {e['vbrType']} actual {(r.get('vbrHeader') or {}).get('type')}")
    if 'secondWindow' in e and r.get('secondWindow') != e['secondWindow']: bad.append(f"secondWindow expected {e['secondWindow']} actual {r.get('secondWindow')}")
    if 'maxBytesRead' in e and r.get('bytesRead', 0) > e['maxBytesRead']: bad.append(f"bytesRead {r.get('bytesRead')} > {e['maxBytesRead']}")
    share = r.get('declaredShareOfAudioPayload')
    print(f"{'PASS' if not bad else 'FAIL'} {title:<30} {r['classification']:<26} share={share} req={r.get('requests')} bytes={r.get('bytesRead')} reasons={r.get('reasons')} signals={r.get('signals')}")
    for b in bad: print('     ', b)
    ok = ok and not bad
extra = set(rows) - set(exp)
if extra: print('unexpected rows:', sorted(extra)); ok = False
print('RESULT:', 'ALL PASS' if ok else 'MISMATCH'); sys.exit(0 if ok else 1)
