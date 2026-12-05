#!/usr/bin/env python3
"""NEM-027 C/D-4 — recording-identity gate v4 with machine-readable evidence SCOPE (PA-CD-21) and exact +
canonical transcript identity (PA-CD-22). Listening rules (PA-CD-12) are reused unchanged from C/D-3 v3.

Result: gate(...) -> scope dict
  state            UNVERIFIED | CONTRADICTED | VERIFIED_SAMPLED_REGIONS | VERIFIED_PROVENANCE
  asset            {payload_sha256 (whole asset audio payload)}
  segments[k]      {index, payload_sha256, transcript: {source_sha256, canonical_sha256, parser_version},
                    basis: 'provenance' | 'sampled' | None, sampled_ranges [[a, b], ...] (asset seconds),
                    uncertainty_s, origin}
  evidence         list of {kind, origin, ...}
  whole_book_identity       True only for VERIFIED_PROVENANCE covering every segment
  timestamp_accuracy_established  ALWAYS False (identity evidence never establishes timing accuracy)
  contradictions / notes
Provenance record (trusted, pinned):  {issuer, entries:[{segment_index, segment_payload_sha256,
  transcript_source_sha256, transcript_canonical_sha256, parser_version}], asset_payload_sha256}
  - positive only when issuer trusted AND record digest pinned AND every entry well-formed;
  - exact source digest equal for a segment -> provenance basis for that segment;
  - exact source differs but canonical equal under the SAME parser version -> canonical equivalence only:
    NOT verified, NOT contradicted (note 'canonical_only');
  - parser version differs -> canonical comparison not valid (note); exact digest still decides;
  - exact AND canonical differ (same parser) or payload differs -> CONTRADICTED.
Listening -> VERIFIED_SAMPLED_REGIONS at most: scope = exact sampled ranges, never the whole book.
"""
import hashlib, importlib.util, json, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
sys_path = os.path.join(HERE, '..', '..', 'cd3', 'd')
_s = importlib.util.spec_from_file_location('g3', os.path.join(sys_path, 'identity_gate_v3.py'))
g3 = importlib.util.module_from_spec(_s); _s.loader.exec_module(g3)
_t = importlib.util.spec_from_file_location('ti', os.path.join(HERE, 'transcript_identity.py'))
ti = importlib.util.module_from_spec(_t); _t.loader.exec_module(ti)
HEX64 = re.compile(r'^[0-9a-f]{64}$')
FIELDS = ('segment_index', 'segment_payload_sha256', 'transcript_source_sha256', 'transcript_canonical_sha256', 'parser_version')


def record_digest(record):
    canon = dict(asset_payload_sha256=record.get('asset_payload_sha256'),
                 entries=sorted([[e.get(k) for k in FIELDS] for e in record.get('entries') or []], key=lambda x: (str(x[0]), str(x[1:]))))
    return hashlib.sha256(json.dumps(canon, sort_keys=True).encode()).hexdigest()


def gate(asset_payload_sha256, segments, transcript_files, record=None, trusted=None, listening=None, listening_origin=None):
    """segments: [{start, duration, payload_sha}]; transcript_files: [exact bytes | None] per segment."""
    n = len(segments)
    out = dict(state='UNVERIFIED', asset=dict(payload_sha256=asset_payload_sha256), segments=[], evidence=[], contradictions=[], notes=[],
               whole_book_identity=False, timestamp_accuracy_established=False)
    tids = []
    for k in range(n):
        raw = transcript_files[k] if k < len(transcript_files) else None
        try:
            tid = ti.identity(raw) if raw is not None else None
        except ti.TranscriptError as e:
            tid = None; out['notes'].append(f'segment_{k}_transcript_unparseable: {e}')
        tids.append(tid)
        out['segments'].append(dict(index=k, payload_sha256=segments[k].get('payload_sha'), transcript=tid, basis=None, sampled_ranges=[], uncertainty_s=None, origin=None))
    if len(transcript_files) != n:
        out['contradictions'].append(f'transcript_file_count_{len(transcript_files)}_vs_segments_{n}')
    # ── provenance ──
    prov_segments = set()
    if record is not None:
        ok = isinstance(record, dict) and record.get('issuer') in (trusted or {}) and record_digest(record) == (trusted or {}).get(record.get('issuer'))
        entries = record.get('entries') if isinstance(record, dict) else None
        if not ok:
            out['notes'].append('provenance_ignored: untrusted, self-asserted or unpinned record')
        elif not isinstance(entries, list) or sorted(e.get('segment_index') for e in entries if isinstance(e.get('segment_index'), int)) != list(range(n)) or len(entries) != n:
            out['notes'].append('provenance_ignored: entries incomplete or duplicated')
        elif not all(all(isinstance(e.get(k), str) and HEX64.match(e[k]) for k in FIELDS[1:4]) and isinstance(e.get('parser_version'), str) for e in entries) \
                or not (isinstance(record.get('asset_payload_sha256'), str) and HEX64.match(record['asset_payload_sha256'])):
            out['notes'].append('provenance_ignored: malformed digest fields')
        else:
            if record['asset_payload_sha256'] != asset_payload_sha256:
                out['contradictions'].append('asset_payload_differs_from_trusted_record')
            for e in entries:
                k = e['segment_index']; seg = out['segments'][k]; tid = tids[k]
                sp = segments[k].get('payload_sha')
                if not (isinstance(sp, str) and HEX64.match(sp)):
                    out['notes'].append(f'segment_{k}_payload_digest_missing'); continue
                if sp != e['segment_payload_sha256']:
                    out['contradictions'].append(f'segment_{k}_recording_differs_from_trusted_record'); continue
                if tid is None:
                    out['notes'].append(f'segment_{k}_no_transcript_bytes'); continue
                exact = tid['source_sha256'] == e['transcript_source_sha256']
                same_parser = e['parser_version'] == tid['parser_version']
                canon = same_parser and tid['canonical_sha256'] == e['transcript_canonical_sha256']
                if exact:
                    seg.update(basis='provenance', origin=record['issuer'])
                    if same_parser and not canon:
                        out['notes'].append(f'segment_{k}_exact_match_but_canonical_differs (parser behaviour changed?)')
                    if not same_parser:
                        out['notes'].append(f'segment_{k}_parser_version_differs: canonical not compared')
                    prov_segments.add(k)
                elif canon:
                    out['notes'].append(f'segment_{k}_canonical_only: transcript bytes differ from the trusted source; canonical cues equal under {tid["parser_version"]} (not verified, not contradicted)')
                elif not same_parser:
                    out['notes'].append(f'segment_{k}_exact_differs_and_parser_version_differs: identity undetermined')
                else:
                    out['contradictions'].append(f'segment_{k}_transcript_differs_from_trusted_record')
            out['evidence'].append(dict(kind='provenance', origin=record['issuer'], segments=sorted(prov_segments)))
    # ── listening (C/D-3 rules) ──
    sampled_ok = False
    if listening:
        cues = [ti.cues_seconds(transcript_files[k]) if tids[k] else [] for k in range(n)]
        st3, ev3 = g3.gate(segments, cues, listening=listening)
        out['contradictions'] += [c for c in ev3['contradictions'] if c.startswith('offset_locked')]
        sampled_ok = ev3['positive']['listening_sampled_regions_verified']
        for cp in ev3.get('checkpoints', []):
            if cp['status'] == 'counted' and sampled_ok:
                src = next(c for c in listening if c['t'] == cp['t'])
                seg = out['segments'][cp['segment']]
                seg['sampled_ranges'].append([round(src.get('first_word_t', src['t']), 3), round(src.get('span_end', src['t'] + 3.0), 3)])
                seg['uncertainty_s'] = g3.VERIFY_OFFSET
                if seg['basis'] is None:
                    seg['basis'] = 'sampled'; seg['origin'] = listening_origin or 'unattributed listening'
        out['evidence'].append(dict(kind='listening', origin=listening_origin or 'unattributed listening', checkpoints=ev3.get('checkpoints', []),
                                    rule='>= 3 distinct unambiguous checkpoints per segment, one per third; median offset <= 0.35 s'))
    if out['contradictions']:
        out['state'] = 'CONTRADICTED'
        for s in out['segments']:
            s['basis'] = None
    elif prov_segments == set(range(n)) and n > 0:
        out['state'] = 'VERIFIED_PROVENANCE'; out['whole_book_identity'] = True
    elif sampled_ok or prov_segments:
        out['state'] = 'VERIFIED_SAMPLED_REGIONS' if sampled_ok else 'UNVERIFIED'
        if prov_segments and not sampled_ok:
            out['notes'].append(f'provenance covers segments {sorted(prov_segments)} only')
    return out


def scope_covers(scope, t0, t1):
    """True when [t0, t1] (asset seconds) lies inside evidence scope: a provenance-verified segment, or a sampled range."""
    if scope['state'] == 'VERIFIED_PROVENANCE':
        return True
    if scope['state'] != 'VERIFIED_SAMPLED_REGIONS':
        return False
    return any(a <= t0 and t1 <= b for s in scope['segments'] for a, b in s['sampled_ranges'])
