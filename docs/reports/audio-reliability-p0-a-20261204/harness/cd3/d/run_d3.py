#!/usr/bin/env python3
"""NEM-027 C/D-3 — D3-3 (v1 / v2 / v2.1) and D3-4 (cue-level timing) experiments on synthetic known answers.

Families: A = cd2 synth (word duration ~ characters); B = independent holdout model (syllable-based durations,
slow speaking-rate drift, varied pauses) so estimators are not tuned to the generator.
Cue word-timing estimators (all use only the VTT cue start/end and its text):
  E0 uniform (v1's parser) · E1 character-proportional · E2 syllable(vowel-group)-proportional
  E3 E2 + cue-edge snapping (a phrase whose first/last aligned word is a cue's first/last word takes the cue edge)
Splits: tuning = family A seeds 1-10; holdout = family A seeds 11-30 and family B seeds 1-20.
usage: run_d3.py <v1-build-dir> <work-dir> <out.json>
"""
import copy, json, math, os, random, re, statistics, subprocess, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, '..', '..', 'cd2', 'd'))
import synth, aligner_v2 as a2, aligner_v21 as a21, validator_v3 as v3, identity_gate_v3 as g3

v1dir, work, out = sys.argv[1:4]
os.makedirs(work, exist_ok=True)
VOW = re.compile(r'[aeiouáéíóúü]+')


def syl(w):
    return max(1, len(VOW.findall(w.lower())))


def narrate_b(phrases, seed):
    rnd = random.Random(seed); segs, cur, tglob = [], None, 0.0
    for p in phrases:
        if p['type'] == 'heading':
            cur = dict(words=[], t=0.0); segs.append(cur)
            for w in ('capítulo', str(len(segs)), 'grabación', 'de', 'prueba'):
                d = 0.12 * syl(w) + 0.05; cur['words'].append((w, cur['t'], cur['t'] + d, None)); cur['t'] += d + 0.04
            cur['t'] += rnd.uniform(0.8, 2.0); continue
        if p.get('editorial'):
            continue
        for w in synth.words_of(p['text']):
            ww = w.strip('.,:;').lower()
            rate = 1.0 + 0.15 * math.sin(tglob / 40.0)                           # slow speaking-rate drift
            d = (0.10 * syl(ww) + 0.04) * rate * rnd.uniform(0.85, 1.2)
            cur['words'].append((ww, cur['t'], cur['t'] + d, p['index'])); cur['t'] += d + rnd.uniform(0.0, 0.12); tglob += d
        cur['t'] += rnd.choice([0.2, 0.35, 0.6, 1.1])
    for s in segs:
        s['duration'] = round(s['t'] + 1.0, 3)
    acc = 0.0
    for s in segs:
        s['start'] = round(acc, 6); acc += s['duration']
        s['payload_sha'] = __import__('hashlib').sha256(json.dumps([round(x[1], 4) for x in s['words']]).encode()).hexdigest()
    return segs


def fixture(family, kind, seed):
    if family == 'A':
        return synth.fixture(kind, seed=seed)
    phrases = synth.make_book(seed, kind={'normal': 'normal', 'refrain': 'refrain', 'short': 'short'}.get(kind, 'normal'))
    segs = narrate_b(phrases, seed + 300)
    files = synth.asr(segs, seed + 400)
    return dict(name=kind, phrases=phrases, segments=[dict(start=s['start'], duration=s['duration'], payload_sha=s['payload_sha']) for s in segs],
                gt=synth.ground_truth(phrases, segs), transcripts=files, order=list(range(len(segs))), true_words=segs)


def cue_words(fx, est):
    out = []
    for slot, k in enumerate(fx['order']):
        if k is None:
            continue
        s0 = fx['segments'][slot]['start']
        for ci, c in enumerate(fx['transcripts'][k]):
            toks = c['text'].split()
            w = {'E0': [1] * len(toks), 'E1': [max(1, len(t)) for t in toks], 'E2': [syl(t) for t in toks], 'E3': [syl(t) for t in toks]}[est]
            tot, acc = sum(w), 0
            for j, t in enumerate(toks):
                a = s0 + c['start'] + (c['end'] - c['start']) * acc / tot; acc += w[j]
                b = s0 + c['start'] + (c['end'] - c['start']) * acc / tot
                out.append(dict(word=t, start=round(a, 4), end=round(b, 4), cue_first=j == 0, cue_last=j == len(toks) - 1,
                                cue_start=s0 + c['start'], cue_end=s0 + c['end']))
    return out


def snap(m, words, frozen):
    """E3: if a phrase's timing comes from a cue-first (cue-last) word, use the cue edge (information already in the VTT)."""
    by_start = {round(w['start'], 3): w for w in words}
    by_end = {round(w['end'], 3): w for w in words}
    for p in m:
        if p.get('exception') or p.get('type', 'text') != 'text':
            continue
        ws, we = by_start.get(round(p['startTime'], 3)), by_end.get(round(p['endTime'], 3))
        if ws and ws['cue_first']:
            p['startTime'] = round(ws['cue_start'], 3)
        if we and we['cue_last']:
            p['endTime'] = round(we['cue_end'], 3)
    return m


def manifest(fx):
    tr = [fx['transcripts'][k] for k in fx['order']]
    e = [dict(segment_index=k, segment_payload_sha256=s['payload_sha'], transcript_sha256=g3.transcript_sha(tr[k])) for k, s in enumerate(fx['segments'])]
    return dict(issuer='syn', entries=e), {'syn': g3.manifest_digest(e)}


def run_v1(fx, tag):
    vt = synth.merged_vtt(fx['transcripts'], fx['segments'], fx['order'])
    inp, o1 = os.path.join(work, tag + '.in.json'), os.path.join(work, tag + '.v1.json')
    json.dump(dict(phrases=fx['phrases'], vtt=vt), open(inp, 'w'))
    subprocess.run(['node', os.path.join(HERE, '..', '..', 'cd2', 'd', 'run_v1.js'), v1dir, inp, o1], check=True)
    r = json.load(open(o1)); os.remove(inp); os.remove(o1)
    return r['phrases'], r['words']


def evaluate(fx, m, frozen, gate, words):
    D = fx['segments'][-1]['start'] + fx['segments'][-1]['duration']
    r = v3.validate(frozen, m, D, gate, fx['gt'], transcript_words=words)
    return dict(structural=r['structural_verdict'], failed=r['failed_structural'], semantic=r['semantic_verdict'],
                **{k: r['metrics'].get(k) for k in ('regressions', 'start_p95', 'start_max', 'end_p95', 'end_max', 'legitimate_coverage', 'false_matches_gt_err_gt_2s', 'false_timed', 'M7')})


rows = []
splits = [('tuning', 'A', range(1, 11)), ('holdout', 'A', range(11, 31)), ('holdout', 'B', range(1, 21))]
for split, fam, seeds in splits:
    for kind in ('normal', 'refrain', 'short'):
        for seed in seeds:
            fx = fixture(fam, kind, seed); frozen = copy.deepcopy(fx['phrases'])
            man, tr = manifest(fx)
            gate = g3.gate(fx['segments'], [fx['transcripts'][k] for k in fx['order']], man, tr)[0]
            row = dict(split=split, family=fam, kind=kind, seed=seed, gate=gate)
            tag = f'{fam}-{kind}-{seed}'
            m1, w0 = run_v1(fx, tag)
            row['v1_E0'] = evaluate(fx, m1, frozen, gate, w0)
            t0 = time.time(); m2, _ = a2.align(copy.deepcopy(frozen), w0); row['v2_E0'] = evaluate(fx, m2, frozen, gate, w0); row['v2_seconds'] = round(time.time() - t0, 3)
            for est in ('E0', 'E1', 'E2', 'E3'):
                ws = w0 if est == 'E0' else cue_words(fx, est)
                t0 = time.time(); m21, st = a21.align(copy.deepcopy(frozen), ws)
                if est == 'E3':
                    m21 = snap(m21, ws, frozen)
                row[f'v21_{est}'] = evaluate(fx, m21, frozen, gate, ws); row[f'v21_{est}_seconds'] = round(time.time() - t0, 3)
                if est == 'E0':
                    row['v21_unmatched_classes'] = {c: list(st['unmatched'].values()).count(c) for c in set(st['unmatched'].values())}
            rows.append(row)
    print(split, fam, 'done', flush=True)


def summ(sel, key, metric, worst=max):
    vals = [r[key][metric] for r in sel if r[key].get(metric) is not None]
    return (round(statistics.median(vals), 3), round(worst(vals), 3)) if vals else None


summary = {}
for split, fam in (('tuning', 'A'), ('holdout', 'A'), ('holdout', 'B')):
    for kind in ('normal', 'refrain', 'short'):
        sel = [r for r in rows if r['split'] == split and r['family'] == fam and r['kind'] == kind]
        s = {}
        for key in ('v1_E0', 'v2_E0', 'v21_E0', 'v21_E1', 'v21_E2', 'v21_E3'):
            s[key] = dict(start_p95=summ(sel, key, 'start_p95'), end_p95=summ(sel, key, 'end_p95'), coverage=summ(sel, key, 'legitimate_coverage', min),
                          regressions_max=max(r[key]['regressions'] for r in sel), false_matches_max=max((r[key]['false_matches_gt_err_gt_2s'] or 0) for r in sel),
                          qualified=sum(1 for r in sel if r[key]['semantic'] == 'QUALIFIED'), n=len(sel))
        summary[f'{split}-{fam}-{kind}'] = s
json.dump(dict(rows=rows, summary=summary), open(out, 'w'), indent=1)
for k, s in summary.items():
    print(k)
    for key, x in s.items():
        print(f"   {key:7s} start_p95(med,worst)={x['start_p95']} end_p95={x['end_p95']} cov(med,min)={x['coverage']} reg_max={x['regressions_max']} false_max={x['false_matches_max']} qualified={x['qualified']}/{x['n']}")
