#!/usr/bin/env python3
"""NEM-027 C/D-1 — independent MPEG Layer III frame parser (PA-CD-01, PA-CD-02).

Independent of the JS identity walker (different language and code path) so they cross-check.
Reports separately: physical frames, audio-payload frames, Xing/Info frames and their declared
counts, TOC, LAME encoder delay / end padding, ID3v2 / ID3v1 / junk bytes, per-segment tables
(a segment starts at an ID3v2 tag or an Info/Xing frame that follows audio), samples per frame
derived from the actual version (MPEG-1 1152; MPEG-2 / 2.5 576), main_data_begin per segment start,
and audio-payload sha256 per segment and in total.
usage: mpeg_frames.py <file> [...]  -> one JSON object per file
"""
import hashlib
import json
import sys

SR = {3: (44100, 48000, 32000), 2: (22050, 24000, 16000), 0: (11025, 12000, 8000)}
KB1 = (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320)
KB2 = (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160)
VNAME = {3: '1', 2: '2', 0: '2.5'}


def header(b, p):
    if p + 4 > len(b) or b[p] != 0xFF or (b[p + 1] & 0xE0) != 0xE0:
        return None
    ver, layer = (b[p + 1] >> 3) & 3, (b[p + 1] >> 1) & 3
    bri, sri = b[p + 2] >> 4, (b[p + 2] >> 2) & 3
    if ver == 1 or layer != 1 or bri in (0, 15) or sri == 3:
        return None
    sr = SR[ver][sri]
    kbps = (KB1 if ver == 3 else KB2)[bri]
    spf = 1152 if ver == 3 else 576
    pad = (b[p + 2] >> 1) & 1
    length = (spf // 8) * kbps * 1000 // sr + pad
    mono = (b[p + 3] >> 6) == 3
    crc = (b[p + 1] & 1) == 0
    return dict(ver=ver, sr=sr, kbps=kbps, spf=spf, len=length, mono=mono, crc=crc)


def side_len(h):
    return (17 if h['mono'] else 32) if h['ver'] == 3 else (9 if h['mono'] else 17)


def main_data_begin(b, p, h):
    o = p + 4 + (2 if h['crc'] else 0)
    return ((b[o] << 1) | (b[o + 1] >> 7)) if h['ver'] == 3 else b[o]


def xing(b, p, h):
    off = p + 4 + (2 if h['crc'] else 0) + side_len(h)
    end = p + h['len']
    if off + 8 > end or b[off:off + 4] not in (b'Xing', b'Info'):
        return None
    flags = int.from_bytes(b[off + 4:off + 8], 'big')
    q = off + 8
    out = dict(tag=b[off:off + 4].decode(), frames=None, bytes=None, toc=None)
    if flags & 1:
        out['frames'] = int.from_bytes(b[q:q + 4], 'big'); q += 4
    if flags & 2:
        out['bytes'] = int.from_bytes(b[q:q + 4], 'big'); q += 4
    if flags & 4:
        out['toc'] = list(b[q:q + 100]); q += 100
    if flags & 8:
        q += 4
    if q + 24 <= end and b[q:q + 4] in (b'LAME', b'Lavc', b'Lavf', b'L3.9', b'GOGO'):
        out['encoder'] = b[q:q + 9].decode('latin1', 'replace').strip('\x00 ')
        d = b[q + 21:q + 24]
        out['delay'] = (d[0] << 4) | (d[1] >> 4)
        out['padding'] = ((d[1] & 0x0F) << 8) | d[2]
    return out


def parse(path):
    b = open(path, 'rb').read()
    n = len(b)
    p = 0
    segs, cur = [], None
    tot = dict(physical=0, audio=0, info=0, id3v2=0, id3v1=0, junk=0, junk_runs=0, truncated=0)
    total_hash = hashlib.sha256()
    params = set()
    in_junk = False
    prev_end = None

    def open_seg(at):
        nonlocal cur
        cur = dict(start=at, audio=0, samples=0, sr=None, spf=None, info=None, mdb=None, h=hashlib.sha256())
        segs.append(cur)

    open_seg(0)
    while p < n:
        if b[p:p + 3] == b'ID3' and p + 10 <= n and all(x < 0x80 for x in b[p + 6:p + 10]):
            size = (b[p + 6] << 21) | (b[p + 7] << 14) | (b[p + 8] << 7) | b[p + 9]
            ln = 10 + size + (10 if b[p + 3] == 4 and b[p + 5] & 0x10 else 0)
            if cur['audio']:
                open_seg(p)
            tot['id3v2'] += ln; p += ln; in_junk = False; continue
        if b[p:p + 3] == b'TAG' and p + 128 <= n:
            tot['id3v1'] += 128; p += 128; in_junk = False; continue
        h = header(b, p)
        if h:
            if p + h['len'] > n:
                tot['truncated'] += n - p; break
            nxt = p + h['len']
            ok = nxt >= n or header(b, nxt) is not None or b[nxt:nxt + 3] in (b'ID3', b'TAG') or prev_end == p
            if ok:
                in_junk = False
                prev_end = nxt
                tot['physical'] += 1
                x = xing(b, p, h)
                if x:
                    if cur['audio']:
                        open_seg(p)
                    tot['info'] += 1
                    cur['info'] = cur['info'] or x
                else:
                    if cur['audio'] == 0:
                        cur['mdb'] = main_data_begin(b, p, h)
                    cur['h'].update(b[p:nxt]); total_hash.update(b[p:nxt])
                    cur['audio'] += 1; cur['samples'] += h['spf']; cur['sr'] = cur['sr'] or h['sr']; cur['spf'] = h['spf']
                    tot['audio'] += 1
                    params.add(f"MPEG-{VNAME[h['ver']]}/{h['sr']}/{'mono' if h['mono'] else 'stereo'}{'/crc' if h['crc'] else ''}")
                p = nxt
                continue
        if not in_junk:
            tot['junk_runs'] += 1; in_junk = True
        tot['junk'] += 1; p += 1
    seg_out = []
    for s in segs:
        seg_out.append(dict(start=s['start'], audio_frames=s['audio'], spf=s['spf'], sr=s['sr'],
                            seconds=round(s['samples'] / s['sr'], 6) if s['sr'] else 0.0,
                            samples=s['samples'], main_data_begin=s['mdb'],
                            info={k: v for k, v in (s['info'] or {}).items() if k != 'toc'} if s['info'] else None,
                            toc=(s['info'] or {}).get('toc') if s['info'] else None,
                            payload_sha256=s['h'].hexdigest()))
    return dict(file=path.rsplit('/', 1)[-1], bytes=n, sha256=hashlib.sha256(b).hexdigest(), totals=tot,
                params=sorted(params), segments=seg_out, payload_sha256=total_hash.hexdigest())


if __name__ == '__main__':
    for f in sys.argv[1:]:
        print(json.dumps(parse(f)))
