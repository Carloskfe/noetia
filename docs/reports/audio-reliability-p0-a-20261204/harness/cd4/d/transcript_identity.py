#!/usr/bin/env python3
"""NEM-027 C/D-4 — transcript identity (PA-CD-22). Two distinct identities, never confused:

  source_sha256     SHA-256 of the EXACT transcript file bytes as stored (no decoding, no normalisation).
  canonical_sha256  SHA-256 of the canonical parsed cue representation produced by PARSER_VERSION under
                    CANONICAL_RULES. Two files with different bytes may share a canonical digest (formatting,
                    sub-millisecond timestamp differences); that is canonical equivalence, NOT source identity.

A canonical digest is comparable only when produced by the same PARSER_VERSION.
"""
import hashlib, json, re, unicodedata

PARSER_VERSION = 'nem027-vtt-parser/1'
CANONICAL_RULES = ('UTF-8 decode (BOM removed); line endings normalised; WEBVTT header and NOTE/STYLE/REGION blocks ignored; '
                   'cue identifiers ignored; timestamps [hh:]mm:ss.fff -> integer milliseconds (round half up on the '
                   '4th+ fractional digit, if any); cue settings ignored; cue text lines joined with a single space, '
                   'internal whitespace collapsed, Unicode NFC; cues kept in file order; canonical form = JSON array of '
                   '[start_ms, end_ms, text] with ensure_ascii=false, separators (",", ":")')
TS = re.compile(r'^(?:(\d+):)?(\d{2}):(\d{2})\.(\d{3,})$')


class TranscriptError(Exception):
    pass


def source_sha256(raw: bytes) -> str:
    if not isinstance(raw, (bytes, bytearray)):
        raise TranscriptError('source identity requires the exact bytes')
    return hashlib.sha256(bytes(raw)).hexdigest()


def _ms(ts):
    m = TS.match(ts.strip())
    if not m:
        raise TranscriptError(f'bad timestamp {ts!r}')
    h, mi, s, frac = m.groups()
    ms = int(frac[:3]) + (1 if len(frac) > 3 and int(frac[3]) >= 5 else 0)
    return ((int(h or 0) * 60 + int(mi)) * 60 + int(s)) * 1000 + ms


def parse(raw: bytes):
    text = bytes(raw).decode('utf-8')
    if text.startswith('﻿'):
        text = text[1:]
    blocks = re.split(r'\n\s*\n', text.replace('\r\n', '\n').replace('\r', '\n').strip())
    if not blocks or not blocks[0].startswith('WEBVTT'):
        raise TranscriptError('missing WEBVTT header')
    cues = []
    for b in blocks[1:]:
        lines = [l for l in b.split('\n')]
        if lines[0].startswith(('NOTE', 'STYLE', 'REGION')):
            continue
        k = next((i for i, l in enumerate(lines) if '-->' in l), None)
        if k is None:
            raise TranscriptError('cue without timing line')
        a, rest = lines[k].split('-->', 1)
        start, end = _ms(a), _ms(rest.strip().split()[0])
        if end < start:
            raise TranscriptError('cue end before start')
        body = unicodedata.normalize('NFC', re.sub(r'\s+', ' ', ' '.join(lines[k + 1:])).strip())
        cues.append([start, end, body])
    return cues


def canonical_sha256(cues) -> str:
    return hashlib.sha256(json.dumps(cues, ensure_ascii=False, separators=(',', ':')).encode('utf-8')).hexdigest()


def identity(raw: bytes) -> dict:
    cues = parse(raw)
    return dict(source_sha256=source_sha256(raw), canonical_sha256=canonical_sha256(cues), parser_version=PARSER_VERSION, cue_count=len(cues))


def cues_seconds(raw: bytes):
    """Cue list in seconds for consumers (listening checks); derived from the canonical form."""
    return [dict(start=a / 1000, end=b / 1000, text=t) for a, b, t in parse(raw)]


def render_vtt(cues, crlf=False, extra_blank=False, ident=False, digits=3):
    """Test helper: renders seconds-based cues as WEBVTT bytes (formatting variants for PA-CD-22 tests)."""
    def ts(x):
        u = round(x * 10 ** digits); whole, frac = divmod(u, 10 ** digits)
        h, r = divmod(whole, 3600); m, s = divmod(r, 60)
        return f'{h:02d}:{m:02d}:{s:02d}.{frac:0{digits}d}'
    nl = '\r\n' if crlf else '\n'
    out = ['WEBVTT', '']
    for i, c in enumerate(cues):
        if ident:
            out.append(f'cue-{i + 1}')
        out.append(f"{ts(c['start'])} --> {ts(c['end'])}")
        out.append(c['text'])
        out.append('')
        if extra_blank:
            out.append('')
    return nl.join(out).encode('utf-8')
