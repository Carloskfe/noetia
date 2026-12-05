#!/usr/bin/env python3
"""NEM-027 C/D-2 — three-state transcript-to-recording identity gate (PA-CD-03; d/README §3).

Inputs (all optional except segments and transcript files):
  segments     [{start, duration, payload_sha}]       the ASSET (recording) structure
  transcripts  [cue lists | None] per asset segment    cue = {start, end, text}, file-relative times
  provenance   [{file, source_payload_sha} | None]     transcript -> recording link with content hashes
  listening    [{t, heard:[words]}]                    offset-locked spoken-content checkpoints on the ASSET
  phrases      frozen phrase list (for supporting text containment only)
Result: VERIFIED | UNVERIFIED | CONTRADICTED, with evidence. Duration agreement and text containment are
recorded as SUPPORTING only and can never produce VERIFIED.
"""
import re, unicodedata

def norm(w):
    w = unicodedata.normalize('NFD', w.lower())
    return re.sub(r'[^a-z0-9ñ]', '', ''.join(c for c in w if unicodedata.category(c) != 'Mn'))


VERIFY_OFFSET = 0.35   # per-segment median offset error needed for VERIFIED (scope: semantic p95 0.5 s)
CONTRA_OFFSET = 1.25   # a checkpoint whose median offset error exceeds this contradicts the transcript


def lcs_all(a, b):
    """All matched (ia, ib) pairs of one longest common subsequence of token lists a, b."""
    n, m = len(a), len(b)
    if not n or not m:
        return []
    D = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            D[i][j] = D[i + 1][j + 1] + 1 if a[i] == b[j] else max(D[i + 1][j], D[i][j + 1])
    i = j = 0; out = []
    while i < n and j < m:
        if a[i] == b[j]:
            out.append((i, j)); i += 1; j += 1
        elif D[i + 1][j] >= D[i][j + 1]:
            i += 1
        else:
            j += 1
    return out


def lcs_pairs(a, b):
    """Length of the longest common subsequence of token lists a, b and its first matched pair (ia, ib)."""
    n, m = len(a), len(b)
    if not n or not m:
        return 0, None
    D = [[0] * (m + 1) for _ in range(n + 1)]
    for i in range(n - 1, -1, -1):
        for j in range(m - 1, -1, -1):
            D[i][j] = D[i + 1][j + 1] + 1 if a[i] == b[j] else max(D[i + 1][j], D[i][j + 1])
    i = j = 0
    while i < n and j < m:
        if a[i] == b[j]:
            return D[0][0], (i, j)
        if D[i + 1][j] >= D[i][j + 1]:
            i += 1
        else:
            j += 1
    return D[0][0], None


def gate(segments, transcripts, provenance=None, listening=None, phrases=None, cp_window=0.5, min_cp_per_segment=3):
    """cp_window = offset-lock tolerance (s); must not exceed the qualification scope (semantic p95 0.5 s)."""
    ev = dict(contradictions=[], supporting={}, positive={})
    n = len(segments)
    if len(transcripts) != n:
        ev['contradictions'].append(f'transcript_file_count_{len(transcripts)}_vs_segments_{n}')
    # structural contradictions: cues beyond the segment's audio duration
    for k, cues in enumerate(transcripts[:n]):
        if cues is None:
            continue
        last = max((c['end'] for c in cues), default=0)
        if last > segments[k]['duration'] + 0.5:
            ev['contradictions'].append(f'segment_{k}_cues_end_{last:.2f}_beyond_audio_{segments[k]["duration"]:.2f}')
        ev['supporting'].setdefault('segment_end_gap_s', []).append(round(segments[k]['duration'] - last, 3))
    # offset-locked spoken content: transcript words at the same ASSET time must match what is heard
    words = []
    for k, cues in enumerate(transcripts[:n]):
        if cues is None:
            continue
        for c in cues:
            toks = [norm(x) for x in c['text'].split() if norm(x)]
            for j, t in enumerate(toks):
                words.append((segments[k]['start'] + c['start'] + (c['end'] - c['start']) * (j + 0.5) / max(1, len(toks)), t, k))
    cps = []
    words.sort()
    for cp in listening or []:
        heard = [norm(w) for w in cp['heard'] if norm(w)]
        seg = next((k for k, s in enumerate(segments) if s['start'] <= cp['t'] < s['start'] + s['duration']), None)
        if len(heard) < 4:
            continue
        if seg is None or seg >= len(transcripts) or transcripts[seg] is None:
            continue
        # ordered, offset-locked comparison against transcript words near the marked first-word time
        f0 = cp.get('first_word_t', cp['t']); f1 = cp.get('span_end', cp['t'] + 3.0)
        tw = [(t, w) for (t, w, k) in words if f0 - 1.5 <= t <= f1 + 1.5]
        pairs = lcs_all(heard, [w for _, w in tw])
        ratio = len(pairs) / len(heard)
        step = max(0.05, (f1 - f0) / len(heard))
        errs = sorted(abs(tw[j][0] - (f0 + i * step)) for i, j in pairs)
        off = errs[len(errs) // 2] if errs else None
        cps.append(dict(t=cp['t'], segment=seg, lcs_ratio=round(ratio, 3), offset_err=round(off, 3) if off is not None else None))
    # contradiction: spoken content absent from the transcript at that time, or timing far outside scope
    bad = [c for c in cps if c['lcs_ratio'] < 0.3 or (c['offset_err'] is not None and c['offset_err'] > CONTRA_OFFSET)]
    if bad:
        ev['contradictions'].append(f'offset_locked_mismatch_at_{[c["t"] for c in bad][:5]}')
    ev['checkpoints'] = cps
    # supporting only: text containment
    if phrases:
        text = {norm(w) for p in phrases if p.get('type') == 'text' for w in p['text'].split()}
        tw = [w for (_, w, _) in words]
        ev['supporting']['text_containment'] = round(sum(1 for w in tw if w in text) / max(1, len(tw)), 3)
    # positive, recording-specific evidence
    prov_ok = bool(provenance) and len(provenance) == n and all(
        p is not None and p.get('source_payload_sha') == segments[k].get('payload_sha') for k, p in enumerate(provenance))
    ev['positive']['provenance_chain_complete'] = prov_ok
    def seg_ok(k):
        cs = [c for c in cps if c['segment'] == k]
        good = [c for c in cs if c['lcs_ratio'] >= 0.6 and c['offset_err'] is not None]
        if len(good) < min_cp_per_segment or len(good) < len(cs):
            return False
        med = sorted(c['offset_err'] for c in good)[len(good) // 2]
        return med <= VERIFY_OFFSET
    cp_ok = bool(cps) and all(seg_ok(k) for k in range(n))
    ev['positive']['offset_locked_sufficient'] = cp_ok
    missing = [k for k in range(n) if k >= len(transcripts) or transcripts[k] is None]
    ev['segments_without_transcript'] = missing
    if missing:
        ev['positive']['offset_locked_sufficient'] = False
    if ev['contradictions']:
        state = 'CONTRADICTED'
    elif prov_ok or cp_ok:
        state = 'VERIFIED'
    else:
        state = 'UNVERIFIED'
    return state, ev
