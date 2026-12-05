#!/usr/bin/env python3
"""NEM-027 C/D-5 D-FA-1 stage FA-0 — preparation (host, no network, no audio written here).

1. Verifies the exact inputs against the approved fixtures:
     asset  inputs/L1/filipenses-localdev.mp3   sha256 c0ddf028…75fc45 (evidence/cd4/inputs.manifest.json)
     VTT    transcriptions/filipenses.merged.vtt  sha256 b315f842…c3b8bf (C/D-4 fa-pilot-spec §3)
     phrases work/d-phrases/Filipenses.json       phrase_set_sha256 6619f4c8…896ac (evidence/cd2/d-local.json,
                                                   harness/cd2/d/validator.py phrase_set_hash)
   Any mismatch -> exit 2 (STOP).
2. Method A = v2.1 cue-level alignment (harness/cd3/d/aligner_v21.py, unchanged) on the v1 word list parsed from the
   VTT (harness/cd2/d/run_v1.js, unchanged).
3. Segment table on the source-as-served timeline (ffmpeg decode, gapless trim), as in the C/D-4 staging.
4. Deterministic excerpt selection (4 cores of 39 s, each padded by 3 s -> 180 s of distinct audio):
     E1 the segment-1/2 transition (chapter-2 announcement vs stored title/footer text: text/audio mismatch)
     E2 the region with the most A-unmatched ('alignment_gap') text phrases not already covered
     E3 the region around an A 'ambiguous_repeat' phrase (repeated footer text; segment-2/3 transition)
     E4 normal prose: the fully A-timed core with the most phrases, in a segment not yet used
5. Corpus specification for two acoustic strategies (text = canonical frozen phrase text, normalised for alignment;
   every token keeps (phrase index, token position) so results map back to frozen phrase identities):
     B1 cue-based windows (control): one utterance per A-timed text phrase inside an excerpt region, audio window =
        [A.start, A.end] (derived from VTT cue timing). A-unmatched phrases get no window (cannot be recovered).
     B2 padded, overlapping windows: per excerpt two windows (region minus 10 s at one end, 25 s overlap), cut at segment boundaries (one speaker
        per utterance); text = every text phrase whose EXPECTED interval lies inside the window. Expected intervals:
        A timing when present, otherwise interpolated between the neighbouring A-timed phrases of the same chapter,
        clamped to that chapter's segment (chapter-level anchors: chapter N <-> segment N-1). '<unk>' absorbing tokens at both window edges take
        untranscribed edge speech. A phrase aligned in both windows yields two competing estimates (kept separate).
   Speaker = source segment (chapter track); no single-speaker assumption (see fa0 report: the metadata names no
   reader, and LibriVox projects may have one reader per chapter).
usage: fa0_prepare.py <out-dir>
"""
import copy, hashlib, importlib.util, json, os, re, subprocess, sys, unicodedata

ROOT = '/home/carloskfe/nem027-cd'
REPO = '/home/carloskfe/Noetia-arp0'
H = os.path.join(REPO, 'docs/reports/audio-reliability-p0-a-20261204/harness')
ASSET = os.path.join(ROOT, 'inputs/L1/filipenses-localdev.mp3')
VTT = os.path.join(REPO, 'transcriptions/filipenses.merged.vtt')
PHRASES = os.path.join(ROOT, 'work/d-phrases/Filipenses.json')
V1DIR = os.path.join(ROOT, 'work/v1')
EXPECT = dict(asset='c0ddf0285e06e1759c929828aee52d20d777adfba5c42576f0d02f9075f5fc45',
              vtt='b315f842200d3d18b34880b4c8f7490ffa9fe3dcbcfdbf93fa023de50cc3b8bf',
              phrase_set='6619f4c893acfecdd90b153b21b19ed39591cb1e51339e41d362c161249896ac')
CORE, PAD, EDGE_SHIFT = 39.0, 3.0, 10.0


def load(name, path):
    s = importlib.util.spec_from_file_location(name, path); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m


sys.path.insert(0, os.path.join(H, 'cd2', 'd')); sys.path.insert(0, os.path.join(H, 'cd3', 'd'))
v2val = load('v2val', os.path.join(H, 'cd2', 'd', 'validator.py'))
a21 = load('a21', os.path.join(H, 'cd3', 'd', 'aligner_v21.py'))
ms = load('ms', os.path.join(H, 'cd2', 'mpeg_stream.py'))
sha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()


def tokens(text):
    """Alignment tokens of a phrase: lowercase words; verse numbers dropped (not narrated: the transcript never
    reads them); the 1909 orthography 'á' (preposition) -> 'a'. Returns [(pos, original, normalised)]."""
    out = []
    for pos, w in enumerate(re.findall(r'[0-9A-Za-zÀ-ÿ]+', unicodedata.normalize('NFC', text))):
        if w.isdigit():
            continue
        n = w.lower()
        out.append((pos, w, 'a' if n == 'á' else n))
    return out


def main(out):
    os.makedirs(out, exist_ok=True)
    got = dict(asset=sha(ASSET), vtt=sha(VTT))
    frozen = json.load(open(PHRASES))
    got['phrase_set'] = v2val.phrase_set_hash(frozen)
    verify = {k: dict(expected=EXPECT[k], observed=got[k], match=EXPECT[k] == got[k]) for k in EXPECT}
    json.dump(verify, open(os.path.join(out, 'input-verification.json'), 'w'), indent=1)
    if not all(v['match'] for v in verify.values()):
        print('STOP: input identity mismatch', verify); sys.exit(2)
    # method A
    inp, o1 = os.path.join(out, '.a-in.json'), os.path.join(out, '.a-v1.json')
    json.dump(dict(phrases=frozen, vtt=open(VTT, encoding='utf-8').read()), open(inp, 'w'))
    subprocess.run(['node', '--max-old-space-size=512', os.path.join(H, 'cd2', 'd', 'run_v1.js'), V1DIR, inp, o1], check=True)
    words = json.load(open(o1))['words']
    A, st = a21.align(copy.deepcopy(frozen), words)
    os.remove(inp); os.remove(o1)
    if v2val.phrase_set_hash(A) != EXPECT['phrase_set']:
        print('STOP: method A changed phrase identity'); sys.exit(2)
    unmatched = {int(k): v for k, v in st['unmatched'].items()}
    timedA = {p['index']: (p['startTime'], p['endTime']) for p in A if p.get('type', 'text') == 'text' and p.get('exception') is not True
              and isinstance(p.get('startTime'), (int, float)) and p['endTime'] > p['startTime']}
    # segment table (source-as-served)
    d = ms.parse(ASSET); sr = d['segments'][0]['sr']
    dec = lambda extra: len(subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error'] + extra + ['-i', ASSET, '-ac', '1', '-f', 's16le', '-'],
                                           capture_output=True, check=True).stdout) // 2
    n_on, n_off = dec([]), dec(['-flags2', '+skip_manual']); trim = n_off - n_on
    acc, segs = 0, []
    for s in d['segments']:
        a = max(0.0, (acc - trim) / sr); acc += s['samples']; b = min(n_on / sr, (acc - trim) / sr)
        segs.append(dict(index=len(segs), start=round(a, 4), end=round(b, 4), payload_sha256=s['payload_sha256']))
    D = n_on / sr
    seg_of = lambda t: next(s['index'] for s in segs if s['start'] <= t < s['end'] or s is segs[-1])
    texts = [p['index'] for p in frozen if p.get('type', 'text') == 'text']
    # chapter-level anchors: chapter N (stored heading 'Capítulo N') <-> source segment N-1 (4 headings, 4 chapter tracks)
    # verse phrases start with their verse number; other text phrases are title/editorial blocks. A run of non-verse
    # text phrases directly before a chapter heading belongs to that NEXT chapter (title block read at the chapter start).
    is_verse = {p['index']: bool(re.match(r'^\d+\s', p['text'])) for p in frozen if p.get('type', 'text') == 'text'}
    chap, cur, pending = {}, 0, []
    for p in frozen:
        m = re.match(r'Cap[ií]tulo (\d+)', p['text']) if p.get('type') == 'heading' else None
        if m:
            cur = int(m.group(1))
            for i in pending:
                chap[i] = cur
            pending = []
        elif p.get('type', 'text') == 'text':
            if is_verse[p['index']]:
                for i in pending:
                    chap[i] = max(cur, 1)
                pending = []
                chap[p['index']] = max(cur, 1)
            else:
                pending.append(p['index'])
    for i in pending:
        chap[i] = max(cur, 1)
    mismatch_candidates = sorted(i for i, v in is_verse.items() if not v)
    assert sorted(set(chap.values())) == [1, 2, 3, 4] == [k + 1 for k in range(len(segs))], 'chapter/segment correspondence'
    seg_of_phrase = {i: chap[i] - 1 for i in texts}
    # expected intervals (A, else interpolation between A-timed neighbours inside the same segment)
    expected = {}
    order = texts
    for k, i in enumerate(order):
        if i in timedA:
            expected[i] = dict(start=timedA[i][0], end=timedA[i][1], basis='A')
    for k, i in enumerate(order):
        if i in expected:
            continue
        prev = next((order[j] for j in range(k - 1, -1, -1) if order[j] in timedA), None)
        nxt = next((order[j] for j in range(k + 1, len(order)) if order[j] in timedA), None)
        sg = segs[seg_of_phrase[i]]                               # clamp to the phrase's own chapter segment
        lo = timedA[prev][1] if prev is not None and seg_of_phrase[prev] == seg_of_phrase[i] else sg['start']
        hi = timedA[nxt][0] if nxt is not None and seg_of_phrase[nxt] == seg_of_phrase[i] else sg['end']
        gap = [order[j] for j in range(len(order)) if order[j] not in timedA and seg_of_phrase[order[j]] == seg_of_phrase[i]
               and (prev is None or j > order.index(prev)) and (nxt is None or j < order.index(nxt))]
        w = [len(tokens(next(p['text'] for p in frozen if p['index'] == g))) or 1 for g in gap]
        pos = gap.index(i); tot = sum(w); c0 = sum(w[:pos])
        expected[i] = dict(start=round(lo + (hi - lo) * c0 / tot, 3), end=round(lo + (hi - lo) * (c0 + w[pos]) / tot, 3),
                           basis='interpolated_within_chapter_segment')
    # excerpt selection
    def core_at(c0):
        c0 = max(PAD, min(c0, D - CORE - PAD)); return [round(c0, 3), round(c0 + CORE, 3)]
    b1 = segs[1]['start']
    ex = [dict(id='E1', kind='segment 1/2 transition; chapter-2 announcement vs stored title/footer text (mismatch)', core=core_at(b1 - CORE / 2))]
    used = lambda c: any(not (c[1] + 2 * PAD <= e['core'][0] or e['core'][1] + 2 * PAD <= c[0]) for e in ex)
    gaps = [i for i, c in unmatched.items() if c == 'alignment_gap' and i in expected]
    best = max(((sum(1 for g in gaps if c[0] <= expected[g]['start'] < c[1]), c) for c in (core_at(expected[g]['start'] - 5) for g in gaps) if not used(c)), default=None)
    if best:
        ex.append(dict(id='E2', kind=f'A-unmatched (alignment_gap) region: {best[0]} gap phrases', core=best[1]))
    reps = [i for i, c in unmatched.items() if c == 'ambiguous_repeat' and i in expected]
    for r in reps:
        c = core_at(expected[r]['start'] - 10)
        if not used(c):
            ex.append(dict(id='E3', kind=f'repeated passage (A ambiguous_repeat phrase {r})', core=c)); break
    cands = []
    for i in texts:
        if i in timedA:
            c = core_at(timedA[i][0])
            inside = [j for j in texts if c[0] <= expected[j]['start'] and expected[j]['end'] <= c[1]]
            if inside and all(j in timedA for j in inside) and not used(c) and seg_of(c[0]) == seg_of(c[1]) \
                    and seg_of(c[0]) not in {seg_of(e['core'][0]) for e in ex}:
                cands.append((len(inside), -c[0], c))
    if cands:
        ex.append(dict(id='E4', kind='normal prose (fully A-timed)', core=max(cands)[2]))
    for e in ex:
        e['region'] = [round(e['core'][0] - PAD, 3), round(e['core'][1] + PAD, 3)]
    distinct = sum(e['region'][1] - e['region'][0] for e in ex)
    assert distinct <= 180.0 + 1e-6, distinct
    text_of = {p['index']: p['text'] for p in frozen}
    utt = dict(B1=[], B2=[])
    for e in ex:
        r0, r1 = e['region']
        for i in texts:                                           # B1: A-timed phrases fully inside the region
            if i in timedA and r0 <= timedA[i][0] and timedA[i][1] <= r1:
                utt['B1'].append(dict(id=f'{e["id"]}-p{i}', excerpt=e['id'], speaker=f'seg{seg_of(timedA[i][0])}', window=[timedA[i][0], timedA[i][1]],
                                      tokens=[dict(phrase=i, pos=p, word=o, norm=n) for p, o, n in tokens(text_of[i])], edges=False))
        wins = [[r0, r1 - EDGE_SHIFT], [r0 + EDGE_SHIFT, r1]]          # ~20 s overlap: middle phrases get two estimates
        for wn, (w0, w1) in enumerate(wins):
            cuts = sorted({w0, w1} | {s['start'] for s in segs if w0 < s['start'] < w1})
            for a, b in zip(cuts, cuts[1:]):
                inside = [i for i in texts if a <= expected[i]['start'] - 0.0 and expected[i]['end'] <= b]
                if b - a < 2.0 or not [i for i in inside if i not in mismatch_candidates]:
                    continue                                       # nothing alignable in this window
                toks = [dict(phrase=None, pos=None, word='<unk>', norm='<unk>')]
                for i in inside:
                    if i in mismatch_candidates:                  # title/editorial text: never forced onto speech
                        if toks[-1]['norm'] != '<unk>':
                            toks.append(dict(phrase=None, pos=None, word='<unk>', norm='<unk>'))
                        continue
                    toks += [dict(phrase=i, pos=p, word=o, norm=n) for p, o, n in tokens(text_of[i])]
                toks.append(dict(phrase=None, pos=None, word='<unk>', norm='<unk>'))
                utt['B2'].append(dict(id=f'{e["id"]}-w{wn}-{a:.1f}', excerpt=e['id'], speaker=f'seg{seg_of(a + 0.01)}', window=[round(a, 3), round(b, 3)],
                                      tokens=toks, edges=True, phrases=[i for i in inside if i not in mismatch_candidates],
                                      mismatch_candidates=[i for i in inside if i in mismatch_candidates]))
    spec = dict(asset=ASSET, asset_sha256=got['asset'], segments=segs, decoded_samples=n_on, sr=sr, trim_samples=trim, excerpts=ex,
                distinct_audio_s=round(distinct, 3), utterances=utt, method_A={str(i): [round(a, 4), round(b, 4)] for i, (a, b) in timedA.items()},
                A_unmatched={str(k): v for k, v in unmatched.items()}, expected={str(k): v for k, v in expected.items()},
                text_phrases=len(texts), phrase_set_sha256=got['phrase_set'], mismatch_candidates=mismatch_candidates,
                chapter_of_phrase={str(k): v for k, v in chap.items()})
    json.dump(spec, open(os.path.join(out, 'fa0-spec.json'), 'w'), ensure_ascii=False, indent=1)
    print(json.dumps(dict(excerpts=[(e['id'], e['kind'], e['core']) for e in ex], distinct_audio_s=round(distinct, 1), B1=len(utt['B1']),
                          B2=len(utt['B2']), A_timed=len(timedA), text_phrases=len(texts), unmatched=dict((c, list(unmatched.values()).count(c)) for c in set(unmatched.values())),
                          segments=[(s['start'], s['end']) for s in segs]), ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main(sys.argv[1])
