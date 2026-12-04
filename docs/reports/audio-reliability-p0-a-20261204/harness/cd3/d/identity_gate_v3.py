#!/usr/bin/env python3
"""NEM-027 C/D-3 — corrected three-state recording-identity gate (PA-CD-11 provenance, PA-CD-12 listening).

States: VERIFIED | UNVERIFIED | CONTRADICTED. VERIFIED means the RECORDING IDENTITY of the transcript is
established for the evidence's scope; it never means complete timestamp accuracy.

Provenance (PA-CD-11) is positive evidence only when ALL hold:
  * it comes as a manifest {issuer, entries[]} whose issuer is in `trusted` and whose canonical digest
    (sha256 of the sorted entries) equals the digest pinned for that issuer (trusted origin; self-asserted or
    unpinned provenance is ignored as positive evidence);
  * every entry has a valid, non-empty 64-hex `segment_payload_sha256` and `transcript_sha256`, and a
    `segment_index`; indices cover every asset segment exactly once;
  * entry.segment_payload_sha256 == the asset segment's payload sha (itself valid 64-hex; absent never equals
    absent) and entry.transcript_sha256 == sha256 of the exact transcript content supplied for that segment.
  A trusted, well-formed manifest that MISMATCHES the supplied transcript or asset is a CONTRADICTION
  (substituted transcript or recording).
Listening (PA-CD-12): checkpoints {t, first_word_t, span_end, heard[]} on the asset timeline.
  * matching is restricted to the transcript words of the checkpoint's own segment;
  * duplicates / overlapping checkpoints (< 5 s apart in a segment) count once;
  * ambiguity: if the heard sequence also matches (LCS >= 0.6) somewhere else in the segment > 3 s away, the
    checkpoint is AMBIGUOUS and does not count;
  * coverage: each segment needs >= 3 distinct unambiguous checkpoints with one in each third of the segment;
  * timing uncertainty budget: human first-word marking (~0.2 s) + cue interpolation; a segment passes when
    the median per-checkpoint offset error <= 0.35 s (VERIFY_OFFSET); any checkpoint whose content is absent
    (LCS < 0.3) or whose offset error > 1.25 s CONTRADICTS.
"""
import hashlib, json, re, unicodedata

HEX64 = re.compile(r'^[0-9a-f]{64}$')
VERIFY_OFFSET, CONTRA_OFFSET, MIN_SPACING_S = 0.35, 1.25, 5.0


def norm(w):
    w = unicodedata.normalize('NFD', w.lower())
    return re.sub(r'[^a-z0-9ñ]', '', ''.join(c for c in w if unicodedata.category(c) != 'Mn'))


def transcript_sha(cues):
    return hashlib.sha256(json.dumps([[round(c['start'], 3), round(c['end'], 3), c['text']] for c in cues], ensure_ascii=False).encode()).hexdigest()


def manifest_digest(entries):
    canon = sorted((e.get('segment_index'), e.get('segment_payload_sha256'), e.get('transcript_sha256')) for e in entries)
    return hashlib.sha256(json.dumps(canon).encode()).hexdigest()


def lcs_all(a, b):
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


def check_provenance(segments, transcripts, manifest, trusted):
    ev = dict(status='absent')
    if not manifest:
        return ev, False, None
    if not isinstance(manifest, dict) or manifest.get('issuer') not in (trusted or {}):
        ev['status'] = 'untrusted_or_self_asserted'; return ev, False, None
    entries = manifest.get('entries') or []
    if manifest_digest(entries) != trusted[manifest['issuer']]:
        ev['status'] = 'manifest_digest_not_pinned'; return ev, False, None
    n = len(segments)
    idx = [e.get('segment_index') for e in entries]
    if sorted(i for i in idx if isinstance(i, int)) != list(range(n)) or len(idx) != n:
        ev['status'] = 'manifest_incomplete_or_duplicate_segments'; return ev, False, None
    for e in entries:
        if not (isinstance(e.get('segment_payload_sha256'), str) and HEX64.match(e['segment_payload_sha256'])
                and isinstance(e.get('transcript_sha256'), str) and HEX64.match(e['transcript_sha256'])):
            ev['status'] = 'malformed_hash'; return ev, False, None
    contra = []
    for e in entries:
        k = e['segment_index']; seg = segments[k]
        sp = seg.get('payload_sha')
        if not (isinstance(sp, str) and HEX64.match(sp)):
            ev['status'] = 'asset_segment_hash_missing'; return ev, False, None
        if sp != e['segment_payload_sha256']:
            contra.append(f'segment_{k}_recording_differs_from_trusted_manifest')
        cues = transcripts[k] if k < len(transcripts) else None
        if cues is None or transcript_sha(cues) != e['transcript_sha256']:
            contra.append(f'segment_{k}_transcript_differs_from_trusted_manifest')
    ev['status'] = 'mismatch' if contra else 'verified'
    return ev, not contra, contra


def gate(segments, transcripts, manifest=None, trusted=None, listening=None, phrases=None):
    ev = dict(contradictions=[], supporting={}, positive={}, scope='recording identity only; timestamp accuracy NOT established by this gate')
    n = len(segments)
    if len(transcripts) != n:
        ev['contradictions'].append(f'transcript_file_count_{len(transcripts)}_vs_segments_{n}')
    for k, cues in enumerate(transcripts[:n]):
        if cues:
            last = max(c['end'] for c in cues)
            if last > segments[k]['duration'] + 0.5:
                ev['contradictions'].append(f'segment_{k}_cues_end_{last:.2f}_beyond_audio_{segments[k]["duration"]:.2f}')
    pev, prov_ok, pcontra = check_provenance(segments, transcripts, manifest, trusted)
    ev['provenance'] = pev
    if pcontra:
        ev['contradictions'] += pcontra
    ev['positive']['provenance_chain_verified'] = prov_ok
    # listening
    seg_words = {}
    for k, cues in enumerate(transcripts[:n]):
        if not cues:
            continue
        ws = []
        for c in cues:
            toks = [norm(x) for x in c['text'].split() if norm(x)]
            for j, t in enumerate(toks):
                ws.append((segments[k]['start'] + c['start'] + (c['end'] - c['start']) * (j + 0.5) / max(1, len(toks)), t))
        seg_words[k] = sorted(ws)
    cps, kept = [], {}
    for cp in listening or []:
        heard = [norm(w) for w in cp['heard'] if norm(w)]
        seg = next((k for k, s in enumerate(segments) if s['start'] <= cp['t'] < s['start'] + s['duration']), None)
        if len(heard) < 4 or seg is None or seg not in seg_words:
            continue
        if any(abs(cp['t'] - t0) < MIN_SPACING_S for t0 in kept.get(seg, [])):
            cps.append(dict(t=cp['t'], segment=seg, status='duplicate_or_overlapping')); continue
        kept.setdefault(seg, []).append(cp['t'])
        f0, f1 = cp.get('first_word_t', cp['t']), cp.get('span_end', cp['t'] + 3.0)
        ws = seg_words[seg]
        tw = [(t, w) for (t, w) in ws if f0 - 1.5 <= t <= f1 + 1.5]
        pairs = lcs_all(heard, [w for _, w in tw])
        ratio = len(pairs) / len(heard)
        step = max(0.05, (f1 - f0) / len(heard))
        errs = sorted(abs(tw[j][0] - (f0 + i * step)) for i, j in pairs)
        off = errs[len(errs) // 2] if errs else None
        # ambiguity: same heard sequence elsewhere in the segment (> 3 s away)
        amb = False
        others = [(t, w) for (t, w) in ws if t < f0 - 3.0 or t > f1 + 3.0]
        for a in range(0, max(1, len(others) - len(heard) * 2), max(1, len(heard))):
            win = others[a:a + len(heard) * 2]
            if win and len(lcs_all(heard, [w for _, w in win])) / len(heard) >= 0.6:
                amb = True; break
        cps.append(dict(t=cp['t'], segment=seg, lcs_ratio=round(ratio, 3), offset_err=round(off, 3) if off is not None else None,
                        status='ambiguous' if amb else 'counted'))
    counted = [c for c in cps if c['status'] == 'counted']
    bad = [c for c in counted if c['lcs_ratio'] < 0.3 or (c['offset_err'] is not None and c['offset_err'] > CONTRA_OFFSET)]
    if bad:
        ev['contradictions'].append(f'offset_locked_mismatch_at_{[c["t"] for c in bad][:5]}')
    ev['checkpoints'] = cps

    def seg_ok(k):
        cs = [c for c in counted if c['segment'] == k]
        s = segments[k]
        thirds = {min(2, int(3 * (c['t'] - s['start']) / s['duration'])) for c in cs}
        good = [c for c in cs if c['lcs_ratio'] >= 0.6 and c['offset_err'] is not None]
        if len(good) < 3 or len(good) < len(cs) or thirds != {0, 1, 2}:
            return False
        return sorted(c['offset_err'] for c in good)[len(good) // 2] <= VERIFY_OFFSET
    missing = [k for k in range(n) if k not in seg_words]
    ev['segments_without_transcript'] = missing
    listen_ok = bool(counted) and not missing and all(seg_ok(k) for k in range(n))
    ev['positive']['listening_sampled_regions_verified'] = listen_ok
    if phrases:
        text = {norm(w) for p in phrases if p.get('type') == 'text' for w in p['text'].split()}
        allw = [w for ws in seg_words.values() for _, w in ws]
        ev['supporting']['text_containment'] = round(sum(1 for w in allw if w in text) / max(1, len(allw)), 3)
    if ev['contradictions']:
        state = 'CONTRADICTED'
    elif prov_ok or listen_ok:
        state = 'VERIFIED'
    else:
        state = 'UNVERIFIED'
    return state, ev
