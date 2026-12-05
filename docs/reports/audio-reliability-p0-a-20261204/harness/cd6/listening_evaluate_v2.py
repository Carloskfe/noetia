#!/usr/bin/env python3
"""NEM-027 C/D-6 — listening evaluator v2 (v1 listening_evaluate.py unchanged). v2 adds MARK VALIDATION (defect found on
reviewing the first real submission before interpretation): a first-word mark is valid only if it lies inside the
excerpt audio: start_s - 0.75 <= mark < end_s (the 0.25 s tail and the file end are excluded; a mark at the file end
means the key was pressed after playback finished). Invalid or missing marks are EXCLUDED from the timing-based identity
rule (never replaced by an assumed onset) and reported; the heard words are still evaluated in layers 2-3.
Evaluates a REAL listening-session response (nem027-listening-responses.json) in four separate layers.
Never run on invented observations.

  1. Recording identity      official scope from identity gate v5 (C/D-3 listening rules, unchanged): checkpoints
                             {t, first_word_t, span_end, heard}; at most VERIFIED_SAMPLED_REGIONS.
  2. Transcript accuracy     per excerpt: LCS ratio of the heard words against the sealed C/D-4 TRANSCRIPT reference.
  3. Canonical correspondence  E11 only (D5-7): heard words against the sealed C/D-6 CANONICAL reference (candidates,
                             then the chapter-4 fallback).
  4. Timestamp accuracy      NOT established: first-word marks include ~0.2 s reaction bias; offsets are reported, and
                             the gate uses them only within its 0.35 s identity rule.
E11 protocol: a transcript mismatch at E11 is EXPECTED (the cue is a known hallucination). It is reported as a
transcript-defect diagnostic and is never counted, by itself, as evidence that the recording is wrong:
  transcript mismatch + canonical match    -> 'transcript_defect_recording_consistent_with_canonical_text'
  transcript mismatch + no canonical match -> 'unresolved_neither_reference_heard' (investigate; not proof of substitution)
  transcript match                         -> 'unexpected_transcript_match' (the hallucination assumption is questioned)
Transcript binding: the committed transcript is ONE merged file on the asset timeline (exact sha b315f842...). The gate
needs one transcript per segment with segment-relative times, so per-segment transcripts are DERIVED deterministically
(cues assigned to the segment containing their start, times shifted by the segment start, rendered with
transcript_identity.render_vtt); both the merged digest and the derived digests are reported.
usage: listening_evaluate.py <responses.json> <out.json>"""
import hashlib, importlib.util, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); H = os.path.join(HERE, '..'); R = os.path.join(H, '..')


def load(n, p):
    s = importlib.util.spec_from_file_location(n, p); m = importlib.util.module_from_spec(s); s.loader.exec_module(m); return m


g5 = load('g5', os.path.join(H, 'cd5', 'd', 'identity_gate_v5.py')); ti = g5.ti
g3 = load('g3', os.path.join(H, 'cd3', 'd', 'identity_gate_v3.py'))
PKG = json.load(open(os.path.join(R, 'cd4', 'listening-package', 'excerpts.json')))
TREF = os.path.join(R, 'evidence', 'cd4', 'listening-expected-reference.sealed.json')
CREF = os.path.join(R, 'evidence', 'cd6', 'e11-canonical-reference.SEALED.json')
VTT = '/home/carloskfe/Noetia-arp0/transcriptions/filipenses.merged.vtt'
CANONICAL_REF_SHA = '0996a77e49f3c36b4e5eba3f06c9fd63e6523937b03d9a475830c47285fada07'
MATCH = 0.6


def words(s):
    return [g3.norm(w) for w in s.split() if g3.norm(w)]


def ratio(heard, ref_text):
    h = words(heard)
    return round(len(g3.lcs_all(h, words(ref_text))) / len(h), 3) if h else None


def per_segment_transcripts(raw, segs):
    cues = ti.cues_seconds(raw); out = []
    for k, s in enumerate(segs):
        a, b = s['start_s'], s['end_s']
        mine = [dict(start=round(c['start'] - a, 3), end=round(min(c['end'], b) - a, 3), text=c['text']) for c in cues if a <= c['start'] < b]
        out.append(ti.render_vtt(mine))
    return out


def evaluate(resp):
    sha = lambda p: hashlib.sha256(open(p, 'rb').read()).hexdigest()
    checks = dict(asset=resp.get('package_asset_sha256') == PKG['asset']['sha256'],
                  sealed_transcript_ref=resp.get('sealed_expected_reference_sha256') == PKG['sealed_expected_reference_sha256'] == sha(TREF),
                  canonical_ref=sha(CREF) == CANONICAL_REF_SHA,
                  complete=sorted(r['id'] for r in resp.get('responses', [])) == sorted(x['id'] for x in PKG['excerpts']))
    if not all(checks.values()):
        return dict(status='REFUSED (package or reference identity / completeness)', checks=checks)
    tref = {x['id']: ' '.join(x['cue_text_overlapping']) for x in json.load(open(TREF))['excerpts']}
    cref = json.load(open(CREF))
    raw = open(VTT, 'rb').read()
    segs = PKG['asset']['segments']
    derived = per_segment_transcripts(raw, segs)
    segments = [dict(start=s['start_s'], duration=s['end_s'] - s['start_s'], payload_sha=s['payload_sha256']) for s in segs]
    listening, rows = [], []
    for r in resp['responses']:
        heard = '' if r.get('unintelligible') else (r.get('heard') or '')
        row = dict(id=r['id'], segment=r['segment_index'], unintelligible=bool(r.get('unintelligible')), first_word_mark_s=r.get('first_word_mark_s'),
                   transcript_lcs=ratio(heard, tref[r['id']]))
        row['transcript_match'] = row['transcript_lcs'] is not None and row['transcript_lcs'] >= MATCH
        if r['id'] == 'E11':
            best = max((ratio(heard, c['text']) or 0 for c in cref['candidates']), default=0)
            fb = max((ratio(heard, c['text']) or 0 for c in cref['chapter4_fallback']), default=0)
            row.update(canonical_candidates_lcs=best, canonical_chapter4_lcs=fb, canonical_match=best >= MATCH or fb >= MATCH)
            row['e11_classification'] = ('unexpected_transcript_match' if row['transcript_match'] else
                                         'transcript_defect_recording_consistent_with_canonical_text' if row['canonical_match'] else
                                         'unresolved_neither_reference_heard')
        m = r.get('first_word_mark_s')
        row['mark_valid'] = isinstance(m, (int, float)) and r['start_s'] - 0.75 <= m < r['end_s']
        row['mark_issue'] = None if row['mark_valid'] else ('missing' if m is None else 'outside excerpt audio (e.g. pressed after playback ended)')
        rows.append(row)
        if heard and row['mark_valid']:
            listening.append(dict(t=r['start_s'], first_word_t=m, span_end=r['end_s'], heard=heard.split()))
    scope = g5.gate(PKG['asset']['payload_sha256'], segments, derived, listening=listening, listening_origin=resp.get('listener') or 'unattributed listener')
    return dict(status='EVALUATED', checks=checks,
                transcript_binding=dict(merged_source_sha256=hashlib.sha256(raw).hexdigest(),
                                        derived_per_segment_sha256=[hashlib.sha256(d).hexdigest() for d in derived],
                                        derivation='cues by start time into segments; times minus segment start; render_vtt'),
                layer1_recording_identity=dict(state=scope['state'], whole_book_identity=scope['whole_book_identity'],
                                               sampled_ranges=[s['sampled_ranges'] for s in scope['segments']], notes=scope['notes'][:5],
                                               contradictions=scope['contradictions']),
                layer2_transcript_accuracy=rows, layer3_canonical_correspondence=next((r for r in rows if r['id'] == 'E11'), None),
                marks=dict(valid=sum(1 for r in rows if r['mark_valid']), missing=sum(1 for r in rows if r['mark_issue'] == 'missing'),
                           invalid=sum(1 for r in rows if r['mark_issue'] not in (None, 'missing'))),
                layer4_timestamp_accuracy='NOT ESTABLISHED (key-press marks; reaction bias ~0.2 s)')


if __name__ == '__main__':
    out = evaluate(json.load(open(sys.argv[1])))
    json.dump(out, open(sys.argv[2], 'w'), ensure_ascii=False, indent=1)
    print(out['status'], (out.get('layer1_recording_identity') or {}).get('state'))
