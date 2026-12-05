#!/usr/bin/env python3
"""NEM-027 C/D-2 — bounded-memory, strict MPEG Layer III inspection (PA-CD-07, PA-CD-10).

Successor of harness/cd/c/mpeg_frames.py (kept unchanged as C/D-1 evidence). Differences:
- streaming: reads the file in chunks (default 1 MiB) through a compacting buffer; large ID3v2 tags
  are skipped by seeking (never read); whole-file and audio-payload SHA-256 computed incrementally;
  memory ~ one chunk + one frame regardless of file size;
- bounded outputs: at most MAX_SEGMENTS segments and MAX_ERRORS error records (overflow is itself an
  error); the TOC is kept only for each segment's first Xing/Info frame;
- strict metadata: malformed structures are FATAL errors (the input is not qualified), never junk:
  id3v2_truncated_header, id3v2_bad_version, id3v2_invalid_synchsafe, id3v2_length_beyond_eof,
  id3v2_footer_invalid, id3v1_truncated, xing_fields_truncated, xing_toc_exceeds_frame,
  side_info_insufficient, unsupported_layer, truncated_frame, junk_bytes, segment_table_overflow.
  The parser never advances beyond EOF.
Counting conventions are reported, not assumed (see b... cd2/q1-q5-spec.md).
usage: mpeg_stream.py [--chunk N] <file>...
"""
import hashlib, json, os, sys

SR = {3: (44100, 48000, 32000), 2: (22050, 24000, 16000), 0: (11025, 12000, 8000)}
KB1 = (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320)
KB2 = (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160)
VNAME = {3: '1', 2: '2', 0: '2.5'}
MAX_SEGMENTS = 4096
MAX_ERRORS = 50


def header(b, p):
    """Layer III header at b[p:p+4]; returns dict, ('unsupported_layer', ver) or None."""
    if b[p] != 0xFF or (b[p + 1] & 0xE0) != 0xE0:
        return None
    ver, layer = (b[p + 1] >> 3) & 3, (b[p + 1] >> 1) & 3
    bri, sri = b[p + 2] >> 4, (b[p + 2] >> 2) & 3
    if ver == 1 or layer == 0 or bri in (0, 15) or sri == 3:
        return None
    if layer != 1:
        return 'unsupported_layer'
    sr = SR[ver][sri]
    kbps = (KB1 if ver == 3 else KB2)[bri]
    spf = 1152 if ver == 3 else 576
    length = (spf // 8) * kbps * 1000 // sr + ((b[p + 2] >> 1) & 1)
    return dict(ver=ver, sr=sr, kbps=kbps, spf=spf, len=length, mono=(b[p + 3] >> 6) == 3, crc=(b[p + 1] & 1) == 0)


def side_len(h):
    return (17 if h['mono'] else 32) if h['ver'] == 3 else (9 if h['mono'] else 17)


def side_info_ok(h):
    return h['len'] >= 4 + (2 if h['crc'] else 0) + side_len(h)


def xing(b, p, h):
    """Xing/Info inside the frame b[p:p+len]; ('error', code) when fields exceed the frame."""
    off = p + 4 + (2 if h['crc'] else 0) + side_len(h)
    end = p + h['len']
    if off + 4 > end or bytes(b[off:off + 4]) not in (b'Xing', b'Info'):
        return None
    if off + 8 > end:
        return ('error', 'xing_fields_truncated')
    flags = int.from_bytes(b[off + 4:off + 8], 'big')
    q = off + 8
    out = dict(tag=bytes(b[off:off + 4]).decode(), flags=flags, frames=None, bytes=None, toc=None)
    for bit, name, size in ((1, 'frames', 4), (2, 'bytes', 4), (4, 'toc', 100), (8, 'quality', 4)):
        if flags & bit:
            if q + size > end:
                return ('error', 'xing_toc_exceeds_frame' if name == 'toc' else 'xing_fields_truncated')
            if name in ('frames', 'bytes'):
                out[name] = int.from_bytes(b[q:q + 4], 'big')
            elif name == 'toc':
                out['toc'] = list(b[q:q + 100])
            q += size
    if q + 24 <= end and bytes(b[q:q + 4]) in (b'LAME', b'Lavc', b'Lavf', b'L3.9', b'GOGO'):
        out['encoder'] = bytes(b[q:q + 9]).decode('latin1', 'replace').strip('\x00 ')
        d = b[q + 21:q + 24]
        out['delay'] = (d[0] << 4) | (d[1] >> 4)
        out['padding'] = ((d[1] & 0x0F) << 8) | d[2]
    return out


def main_data_begin(b, p, h):
    o = p + 4 + (2 if h['crc'] else 0)
    return ((b[o] << 1) | (b[o + 1] >> 7)) if h['ver'] == 3 else b[o]


class Reader:
    def __init__(self, fh, size, chunk):
        self.fh, self.size, self.chunk = fh, size, chunk
        self.buf, self.pos, self.base = bytearray(), 0, 0
        self.peak_buf = 0

    @property
    def abs(self):
        return self.base + self.pos

    def avail(self):
        return len(self.buf) - self.pos

    def ensure(self, n):
        """True when n bytes are available at pos (or as many as remain before EOF)."""
        if self.avail() >= n:
            return True
        if self.pos:
            del self.buf[:self.pos]; self.base += self.pos; self.pos = 0
        while len(self.buf) < n and self.base + len(self.buf) < self.size:
            data = self.fh.read(max(self.chunk, n - len(self.buf)) if n > self.chunk else self.chunk)
            if not data:
                break
            self.buf += data
        self.peak_buf = max(self.peak_buf, len(self.buf))
        return self.avail() >= n

    def remaining(self):
        return self.size - self.abs

    def skip(self, n):
        if n <= self.avail():
            self.pos += n
            return
        rest = n - self.avail()
        self.base += len(self.buf); self.buf = bytearray(); self.pos = 0
        self.fh.seek(rest, 1); self.base += rest


def parse(path, chunk=1 << 20):
    size = os.path.getsize(path)
    errors, err_count = [], 0
    file_hash = hashlib.sha256()
    tot = dict(physical=0, audio=0, info=0, id3v2=0, id3v1=0, junk=0, junk_runs=0, truncated=0)
    params, segs = set(), []
    total_hash = hashlib.sha256()
    state = dict(cur=None, prev_end=None, in_junk=False)

    def err(code, at):
        nonlocal err_count
        err_count += 1
        if len(errors) < MAX_ERRORS:
            errors.append(dict(code=code, at=at))

    def open_seg(at):
        if len(segs) >= MAX_SEGMENTS:
            err('segment_table_overflow', at); return False
        state['cur'] = dict(start=at, audio=0, samples=0, sr=None, spf=None, info=None, toc=None, mdb=None, h=hashlib.sha256())
        segs.append(state['cur']); return True

    with open(path, 'rb') as fh:
        # whole-file hash in a separate bounded pass (keeps the parser pass seekable)
        for c in iter(lambda: fh.read(chunk), b''):
            file_hash.update(c)
        fh.seek(0)
        r = Reader(fh, size, chunk)
        open_seg(0)
        while r.remaining() > 0:
            r.ensure(10)
            b, p = r.buf, r.pos
            at = r.abs
            if bytes(b[p:p + 3]) == b'ID3':
                if r.remaining() < 10:
                    err('id3v2_truncated_header', at); break
                major, rev, flags = b[p + 3], b[p + 4], b[p + 5]
                if major < 2 or major > 4 or rev == 0xFF:
                    err('id3v2_bad_version', at); break
                if any(x >= 0x80 for x in b[p + 6:p + 10]):
                    err('id3v2_invalid_synchsafe', at); break
                ln = 10 + ((b[p + 6] << 21) | (b[p + 7] << 14) | (b[p + 8] << 7) | b[p + 9])
                footer = major == 4 and bool(flags & 0x10)
                if ln + (10 if footer else 0) > r.remaining():
                    err('id3v2_length_beyond_eof', at); break
                if footer:
                    here = fh.tell()
                    fh.seek(at + ln); f = fh.read(10); fh.seek(here)
                    if f[:3] != b'3DI' or f[3] != major or bytes(f[6:10]) != bytes(b[p + 6:p + 10]):
                        err('id3v2_footer_invalid', at); break
                    ln += 10
                if state['cur']['audio'] and not open_seg(at):
                    break
                tot['id3v2'] += ln; state['in_junk'] = False; state['prev_end'] = None
                r.skip(ln)
                continue
            if bytes(b[p:p + 3]) == b'TAG':
                if r.remaining() < 128:
                    err('id3v1_truncated', at); break
                tot['id3v1'] += 128; state['in_junk'] = False; state['prev_end'] = None
                r.skip(128)
                continue
            h = header(b, p) if r.avail() >= 4 else None
            if h == 'unsupported_layer':
                err('unsupported_layer', at); break
            if h:
                if not side_info_ok(h):
                    err('side_info_insufficient', at); break
                if h['len'] > r.remaining():
                    tot['truncated'] += r.remaining(); err('truncated_frame', at); break
                r.ensure(h['len'] + 4)
                b, p = r.buf, r.pos
                nxt = p + h['len']
                at_eof = at + h['len'] >= size
                n_after = r.avail() - h['len']
                if at_eof:
                    succ = True
                elif n_after >= 3 and bytes(b[nxt:nxt + 3]) in (b'ID3', b'TAG'):
                    succ = True
                elif n_after >= 4 and isinstance(header(b, nxt), dict):
                    succ = True
                else:
                    succ = state['prev_end'] == at      # directly continues a confirmed frame
                if succ:
                    state['in_junk'] = False; state['prev_end'] = at + h['len']
                    tot['physical'] += 1
                    x = xing(b, p, h)
                    if isinstance(x, tuple):
                        err(x[1], at); break
                    cur = state['cur']
                    if x:
                        if cur['audio'] and not open_seg(at):
                            break
                        cur = state['cur']
                        tot['info'] += 1
                        if cur['info'] is None:
                            cur['toc'] = x.pop('toc'); cur['info'] = x
                    else:
                        if cur['audio'] == 0:
                            cur['mdb'] = main_data_begin(b, p, h)
                        fr = bytes(b[p:nxt])
                        cur['h'].update(fr); total_hash.update(fr)
                        cur['audio'] += 1; cur['samples'] += h['spf']; cur['sr'] = cur['sr'] or h['sr']; cur['spf'] = h['spf']
                        tot['audio'] += 1
                        params.add(f"MPEG-{VNAME[h['ver']]}/{h['sr']}/{'mono' if h['mono'] else 'stereo'}{'/crc' if h['crc'] else ''}")
                    r.skip(h['len'])
                    continue
                # unconfirmed frame: if it carries a Xing/Info tag whose fields overflow the declared
                # frame, report that metadata error explicitly (PA-CD-10) instead of generic junk
                x = xing(b, p, h)
                if isinstance(x, tuple):
                    err(x[1], at); break
            if not state['in_junk']:
                tot['junk_runs'] += 1; state['in_junk'] = True
                err('junk_bytes', at)
            tot['junk'] += 1; state['prev_end'] = None
            r.skip(1)
        peak = r.peak_buf
    return dict(file=os.path.basename(path), bytes=size, sha256=file_hash.hexdigest(), totals=tot, params=sorted(params),
                errors=errors, error_count=err_count, qualified_structure=err_count == 0,
                segments=[dict(start=s['start'], audio_frames=s['audio'], spf=s['spf'], sr=s['sr'],
                               seconds=round(s['samples'] / s['sr'], 6) if s['sr'] else 0.0, samples=s['samples'],
                               main_data_begin=s['mdb'], info=s['info'], toc=s['toc'], payload_sha256=s['h'].hexdigest())
                          for s in segs],
                payload_sha256=total_hash.hexdigest(), peak_buffer_bytes=peak, chunk=chunk)


if __name__ == '__main__':
    args = sys.argv[1:]
    ch = 1 << 20
    if args and args[0] == '--chunk':
        ch = int(args[1]); args = args[2:]
    for f in args:
        print(json.dumps(parse(f, ch)))
