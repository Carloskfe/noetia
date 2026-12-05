#!/usr/bin/env python3
"""NEM-027 C/D-5 FA-0 — maps MFA word intervals back to FROZEN phrase identities and compares A, B1, B2 (host, offline).

Per strategy and utterance: the MFA word tier is matched to the utterance's token list in order (difflib on the
normalised labels); a phrase is ALIGNED only if every one of its tokens is matched. Phrase start = window start + first
token start; end = window start + last token end (asset seconds, source-as-served timeline).
Quality signals (runtime-observable, no ground truth): per-utterance speech log-likelihood and phone-duration deviation
(MFA alignment_analysis.csv); per phrase the share of words shorter than 60 ms ('compressed': a force-fit signature of
text that is not in the audio).
B2 competing estimates: a phrase aligned in two overlapping windows keeps BOTH estimates; |delta| <= 0.10 s at start and
end -> 'agree' (the estimate farther from its window edge is reported); otherwise 'competing_disagree' and NO timing
is selected (explicit ambiguity).
Identity: the candidate map (frozen phrases + FA-0 timings) is checked with validator v4 identity_ok (recursive,
type-strict) and the C/D-2 phrase-set hash; any change -> STOP.
No ground truth exists yet (FA-1 pending): differences are method-to-method, never accuracy.
usage: fa0_map.py <fa0-dir> <out-json>"""
import copy, csv, difflib, importlib.util, json, os, sys

H = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
def load(n, p):
    s = importlib.util.spec_from_file_location(n, p); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m
v4 = load('v4', os.path.join(H, 'cd4', 'd', 'validator_v4.py'))
v2val = load('v2val', os.path.join(H, 'cd2', 'd', 'validator.py'))
fa0, outp = sys.argv[1:3]
spec = json.load(open(os.path.join(fa0, 'fa0-spec.json')))
frozen = json.load(open('/home/carloskfe/nem027-cd/work/d-phrases/Filipenses.json'))
SHORT, AGREE = 0.06, 0.10


def quality(B):
    with open(os.path.join(fa0, 'out', B, 'alignment_analysis.csv')) as f:
        return {r['file']: dict(speech_ll=round(float(r['speech_log_likelihood']), 2), phone_dur_dev=round(float(r['phone_duration_deviation']), 3),
                                snr=round(float(r['snr']), 2)) for r in csv.DictReader(f)}


def run(B):
    q = quality(B); est = {}; utts = []
    for u in spec['utterances'][B]:
        p = os.path.join(fa0, 'out', B, u['speaker'], u['id'] + '.json')
        if not os.path.exists(p):
            utts.append(dict(id=u['id'], status='NO OUTPUT')); continue
        words = [w for w in json.load(open(p))['tiers']['words']['entries'] if w[2] not in ('', 'sil', 'sp')]
        toks = u['tokens']
        sm = difflib.SequenceMatcher(a=[t['norm'] for t in toks], b=[w[2] for w in words], autojunk=False)
        hit = {}
        for a, b, n in sm.get_matching_blocks():
            for k in range(n):
                hit[a + k] = words[b + k]
        w0 = u['window'][0]
        by = {}
        for k, t in enumerate(toks):
            if t['phrase'] is not None:
                by.setdefault(t['phrase'], []).append(k)
        for ph, ks in by.items():
            m = [hit.get(k) for k in ks]
            if any(x is None for x in m):
                rec = dict(status='INCOMPLETE', matched=sum(x is not None for x in m), tokens=len(ks))
            else:
                durs = [x[1] - x[0] for x in m]
                rec = dict(status='ALIGNED', start=round(w0 + m[0][0], 3), end=round(w0 + m[-1][1], 3), tokens=len(ks),
                           compressed_share=round(sum(d < SHORT for d in durs) / len(durs), 3),
                           edge_distance_s=round(min(m[0][0], (u['window'][1] - u['window'][0]) - m[-1][1]), 3))
            rec.update(utterance=u['id'], window=u['window'], **q.get(u['id'], {}))
            est.setdefault(ph, []).append(rec)
        unk = [w for w in words if w[2] == '<unk>']
        utts.append(dict(id=u['id'], status='OUTPUT', words=len(words), unk_intervals=[[round(w0 + w[0], 3), round(w0 + w[1], 3)] for w in unk],
                         mismatch_candidates=u.get('mismatch_candidates', []), **q.get(u['id'], {})))
    final = {}
    for ph, es in est.items():
        ok = [e for e in es if e['status'] == 'ALIGNED']
        if not ok:
            final[ph] = dict(status='NOT ALIGNED (incomplete token match)', estimates=es); continue
        if len(ok) == 1:
            final[ph] = dict(status='ALIGNED', start=ok[0]['start'], end=ok[0]['end'], estimates=es); continue
        ds, de = abs(ok[0]['start'] - ok[1]['start']), abs(ok[0]['end'] - ok[1]['end'])
        if ds <= AGREE and de <= AGREE:
            best = max(ok, key=lambda e: e['edge_distance_s'])
            final[ph] = dict(status='ALIGNED (two windows agree)', start=best['start'], end=best['end'], competing_delta=[round(ds, 3), round(de, 3)], estimates=es)
        else:
            final[ph] = dict(status='AMBIGUOUS (competing windows disagree)', competing_delta=[round(ds, 3), round(de, 3)], estimates=es)
    return final, utts


A = {int(k): v for k, v in spec['method_A'].items()}
res = dict(strategies={}, comparison={}, identity={})
finals = {}
for B in ('B1', 'B2'):
    f, u = run(B)
    finals[B] = f
    res['strategies'][B] = dict(utterances=u, phrases={str(k): v for k, v in sorted(f.items())})
# every frozen text phrase inside an excerpt region: what each method did
rows = []
for e in spec['excerpts']:
    r0, r1 = e['region']
    for i in sorted(int(k) for k, v in spec['expected'].items() if r0 <= v['start'] and v['end'] <= r1):
        row = dict(phrase=i, excerpt=e['id'], A=A.get(i), A_class=spec['A_unmatched'].get(str(i), 'timed' if i in A else None),
                   mismatch_candidate=i in spec['mismatch_candidates'], chapter=spec['chapter_of_phrase'][str(i)])
        for B in ('B1', 'B2'):
            f = finals[B].get(i)
            row[B] = None if f is None else dict(status=f['status'], start=f.get('start'), end=f.get('end'),
                                                compressed=max((x.get('compressed_share', 0) for x in f['estimates']), default=None),
                                                speech_ll=min((x.get('speech_ll', 0) for x in f['estimates']), default=None))
            if f and f.get('start') is not None and i in A:
                row[f'{B}_minus_A'] = [round(f['start'] - A[i][0], 3), round(f['end'] - A[i][1], 3)]
        if row['B1'] and row['B2'] and row['B1'].get('start') is not None and row['B2'].get('start') is not None:
            row['B2_minus_B1'] = [round(row['B2']['start'] - row['B1']['start'], 3), round(row['B2']['end'] - row['B1']['end'], 3)]
        rows.append(row)
res['comparison']['per_phrase'] = rows
# chronology of B2 results in canonical order
b2 = sorted((i, f['start'], f['end']) for i, f in finals['B2'].items() if f.get('start') is not None)
res['comparison']['B2_chronological_regressions'] = sum(1 for a, b in zip(b2, b2[1:]) if b[1] < a[1])
res['comparison']['B2_overlapping_neighbours'] = sum(1 for a, b in zip(b2, b2[1:]) if b[1] < a[2] - 0.05)
# identity: frozen phrases + FA-0 B2 timings; nothing else may change
cand = copy.deepcopy(frozen)
for p in cand:
    f = finals['B2'].get(p['index'])
    if f and f.get('start') is not None:
        p['startTime'], p['endTime'] = f['start'], f['end']
ok, why = v4.identity_ok(frozen, cand)
res['identity'] = dict(validator_v4_identity=ok, failure=why, phrase_set_sha256_before=v2val.phrase_set_hash(frozen), phrase_set_sha256_after=v2val.phrase_set_hash(cand),
                       unchanged=v2val.phrase_set_hash(frozen) == v2val.phrase_set_hash(cand) == spec['phrase_set_sha256'])
json.dump(res, open(outp, 'w'), ensure_ascii=False, indent=1)
summ = dict(identity=res['identity'], B2_regressions=res['comparison']['B2_chronological_regressions'],
            B2_overlaps=res['comparison']['B2_overlapping_neighbours'],
            statuses={B: {s: sum(1 for f in finals[B].values() if f['status'] == s) for s in {f['status'] for f in finals[B].values()}} for B in finals})
print(json.dumps(summ, ensure_ascii=False, indent=1))
