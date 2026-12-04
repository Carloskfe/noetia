#!/usr/bin/env python3
"""NEM-027 C/D-2 — synthetic narration fixtures with INDEPENDENT ground truth (PA-CD-03, PA-CD-05).

A "book" = frozen phrase list (headings + text phrases). A "recording" = per-chapter files, each with
an announcement, the narrated words of that chapter's phrases with generated timings, and trailing
silence; the asset timeline is the concatenation (segment starts known). Ground truth = the generator's
own word timings (never derived from any aligner). A "transcript" = ASR-like cue-level VTT per chapter
file (substitutions, deletions, insertions, timing jitter), produced from the recording it belongs to.
Also emits: provenance records (transcript sha -> source segment id/payload sha) and simulated
offset-locked listening checkpoints (words actually spoken at asset times, from ground truth).
"""
import hashlib, json, random

VOCAB = ('el señor dios pueblo tierra cielo palabra camino vida gracia paz corazón espíritu verdad luz casa '
         'hijo padre mano agua fuego noche día hombre mujer rey ciudad monte mar obra fe amor gloria').split()
REFRAIN = 'porque para siempre es su misericordia'
EDITORIAL = 'nota del editor texto no leído en la grabación'


def words_of(t):
    return t.split()


def make_book(seed, n_chapters=3, per_chapter=24, kind='normal'):
    rnd = random.Random(seed)
    phrases = []
    for c in range(n_chapters):
        phrases.append(dict(type='heading', text=f'Capítulo {c + 1}'))
        for k in range(per_chapter):
            if kind == 'refrain' and k % 2 == 1:
                txt = REFRAIN
            elif kind == 'short' and k % 3 == 0:
                txt = rnd.choice(['Sí.', 'Amén.', 'Y dijo:', 'Oíd.'])
            else:
                txt = ' '.join(rnd.choice(VOCAB) for _ in range(rnd.randint(4, 11))) + '.'
            phrases.append(dict(type='text', text=txt))
        if kind == 'editorial' and c == 1:
            phrases.append(dict(type='text', text=EDITORIAL, editorial=True))   # in the text, not narrated
    for i, p in enumerate(phrases):
        p['index'] = i
        p['startTime'] = 0
        p['endTime'] = 0
    return phrases


def narrate(phrases, seed, total_target=None, pause_scale=1.0, segment_targets=None):
    """Ground-truth timings per chapter file. Returns segments [{words:[(w,s,e,phrase_index)], duration}]."""
    rnd = random.Random(seed)
    segs, cur = [], None
    for p in phrases:
        if p['type'] == 'heading':
            cur = dict(words=[], t=0.0)
            segs.append(cur)
            for w in ('capítulo', str(len(segs)), 'esta', 'es', 'una', 'grabación', 'de', 'prueba'):   # announcement
                d = 0.18 + 0.04 * len(w); cur['words'].append((w, cur['t'], cur['t'] + d, None)); cur['t'] += d + 0.05
            cur['t'] += 1.2
            continue
        if p.get('editorial'):
            continue
        for w in words_of(p['text']):
            ww = w.strip('.,:;').lower()
            d = (0.16 + 0.045 * len(ww)) * rnd.uniform(0.8, 1.25)
            cur['words'].append((ww, cur['t'], cur['t'] + d, p['index'])); cur['t'] += d + rnd.uniform(0.02, 0.08)
        cur['t'] += rnd.uniform(0.25, 0.8) * pause_scale
    for s in segs:
        s['duration'] = round(s['t'] + 1.5, 3)                  # trailing silence / credits
    if total_target:
        # rescale internal timing so the TOTAL matches total_target exactly (same text, different timing)
        tot = sum(s['duration'] for s in segs); k = total_target / tot
        for s in segs:
            s['words'] = [(w, a * k, b * k, i) for (w, a, b, i) in s['words']]; s['duration'] = round(s['duration'] * k, 6)
    if segment_targets:
        # rescale each chapter file to an exact target duration (equal per-segment AND total durations)
        for s, tgt in zip(segs, segment_targets):
            k = tgt / s['duration']
            s['words'] = [(w, a * k, b * k, i) for (w, a, b, i) in s['words']]; s['duration'] = tgt
    acc = 0.0
    for s in segs:
        s['start'] = round(acc, 6); acc += s['duration']
        s['payload_sha'] = hashlib.sha256(json.dumps([round(x[1], 4) for x in s['words']]).encode()).hexdigest()
    return segs


def ground_truth(phrases, segs):
    gt = {}
    for s in segs:
        for (w, a, b, i) in s['words']:
            if i is None:
                continue
            g = gt.setdefault(i, [a + s['start'], b + s['start']])
            g[1] = b + s['start']
    return gt   # phrase index -> [start, end] in asset time


def asr(segs, seed, sub=0.05, dele=0.03, ins=0.02, jitter=0.03):
    """ASR-like transcript per chapter file: words grouped into cues; returns list of per-file cue lists."""
    rnd = random.Random(seed)
    files = []
    for s in segs:
        out = []
        for (w, a, b, i) in s['words']:
            r = rnd.random()
            if r < dele:
                continue
            if r < dele + sub:
                w = rnd.choice(VOCAB)
            out.append((w, max(0.0, a + rnd.uniform(-jitter, jitter)), b + rnd.uniform(-jitter, jitter)))
            if rnd.random() < ins:
                out.append((rnd.choice(VOCAB), b, b + 0.2))
        cues, k = [], 0
        while k < len(out):
            n = rnd.randint(6, 12); grp = out[k:k + n]; k += n
            cues.append(dict(start=round(grp[0][1], 3), end=round(grp[-1][2], 3), text=' '.join(x[0] for x in grp)))
        files.append(cues)
    return files


def vtt(cues, offset=0.0):
    def ts(t):
        h, r = divmod(t, 3600); m, s = divmod(r, 60); return f'{int(h):02d}:{int(m):02d}:{s:06.3f}'
    return 'WEBVTT\n\n' + '\n'.join(f'{ts(c["start"] + offset)} --> {ts(c["end"] + offset)}\n{c["text"]}\n' for c in cues)


def merged_vtt(files, segs, order=None):
    order = order or list(range(len(files)))
    parts = ['WEBVTT\n']
    for slot, k in enumerate(order):
        if k is None:
            continue
        parts.append(vtt(files[k], segs[slot]['start'])[8:])
    return '\n'.join(parts)


def listening(segs, per_segment=3, seed=0):
    """Simulated offset-locked human listening on the ACTUAL asset: the ordered words heard during
    [t, t + 3 s] starting at a chosen asset time t (what a listener transcribes from a sample)."""
    rnd = random.Random(seed); out = []
    for s in segs:
        for q in range(per_segment):
            t = s['start'] + s['duration'] * (q + 0.5) / per_segment + rnd.uniform(-1, 1)
            hw = [(w, a + s['start']) for (w, a, b, i) in s['words'] if t <= a + s['start'] <= t + 3.0]
            if hw:   # first_word_t: when the first heard word begins (a listener can mark it to ~0.2 s)
                out.append(dict(t=round(t, 3), first_word_t=round(hw[0][1] + rnd.uniform(-0.2, 0.2), 3),
                                span_end=round(t + 3.0, 3), heard=[w for w, _ in hw]))
    return out


def fixture(name, seed=1):
    kinds = dict(normal='normal', refrain='refrain', short='short', editorial='editorial')
    kind = kinds.get(name, 'normal')
    phrases = make_book(seed, kind=kind)
    segs = narrate(phrases, seed + 100)
    files = asr(segs, seed + 200)
    fx = dict(name=name, phrases=phrases, segments=[dict(start=s['start'], duration=s['duration'], payload_sha=s['payload_sha']) for s in segs],
              gt=ground_truth(phrases, segs), transcripts=files, order=list(range(len(segs))),
              provenance=[dict(file=k, source_payload_sha=s['payload_sha']) for k, s in enumerate(segs)],
              listening=listening(segs, seed=seed))
    if name == 'missing_chapter':
        fx['order'] = [0, None, 2]
        fx['provenance'][1] = None
    if name == 'swapped_files':
        fx['order'] = [0, 2, 1]
        fx['provenance'] = [fx['provenance'][0], fx['provenance'][2], fx['provenance'][1]]
    if name == 'wrong_recording':
        # same text; the ASSET is narration B (different internal timing, SAME total duration);
        # the transcript and its provenance belong to narration A
        segs_b = narrate(phrases, seed + 999, pause_scale=1.6, segment_targets=[s['duration'] for s in segs])
        fx['segments'] = [dict(start=s['start'], duration=s['duration'], payload_sha=s['payload_sha']) for s in segs_b]
        fx['gt'] = ground_truth(phrases, segs_b)
        fx['listening'] = listening(segs_b, seed=seed)
        fx['segments_for_transcript'] = [dict(start=s['start'], duration=s['duration']) for s in segs]
    return fx
