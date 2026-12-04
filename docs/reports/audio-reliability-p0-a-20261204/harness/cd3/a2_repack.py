#!/usr/bin/env python3
"""NEM-027 C/D-3 — EXPERIMENTAL frame-level repackager A2 (report harness only; never application code).

Pass 1 (validation): strict streaming parse (harness/cd2/mpeg_stream.py). Rejects malformed input, mixed
  MPEG parameters, junk/truncation, CRC frames (unqualified) and any audio frame that FOLLOWS a removed
  Info/Xing frame with main_data_begin > 0 (its bit reservoir would reach into removed bytes).
Pass 2 (write): streams the input again; copies every audio frame byte-for-byte in order; removes only
  structurally detected metadata: ID3v2 tags, ID3v1 trailers (--strip-id3) and Xing/Info/VBRI frames
  (--strip-info); writes ONE leading Info/Xing frame (LAME-tag layout) with:
    frames = audio frames (LAME convention: the Info frame itself not counted),
    bytes  = output file size (Info frame + audio frames),
    TOC    = 100 entries: entry 0 = 0 (LAME convention), entry i = 256 x output offset of the frame at i % of the
             audio duration / output size (offsets from file start; matches the FFmpeg-written TOCs within 1-3 units),
    delay  = source first segment's encoder delay, padding = --padding (asserved: 0 = keep the source-as-served
             end behaviour; chapter: the source LAST segment's padding).
  Output is written to <out>.tmp then renamed (no partial output survives a failure).
Never splits anywhere that is not a detected tag/Info boundary. Output records the source-to-candidate
segment mapping and full SHA-256 of the audio payload and of the output file.
usage: a2_repack.py <in.mp3> <out.mp3> [--strip-id3 yes|no] [--strip-info yes|no] [--padding asserved|chapter]
"""
import hashlib, importlib.util, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
_s = importlib.util.spec_from_file_location('ms', os.path.join(HERE, '..', 'cd2', 'mpeg_stream.py'))
ms = importlib.util.module_from_spec(_s); _s.loader.exec_module(ms)
CHUNK = 1 << 20
MAX_KEPT_TAG = 1 << 20
LAME_TAG_LEN = 36
ENCODER = b'LAME3.100'   # LAME-tag layout marker: decoders read delay/padding only for this prefix family; see report


class Reject(Exception):
    pass


def frame_iter(path):
    """Yields ('id3'|'id3v1'|'info'|'audio', abs_offset, bytes, header) streaming with bounded memory."""
    size = os.path.getsize(path)
    with open(path, 'rb') as fh:
        r = ms.Reader(fh, size, CHUNK)
        prev_end = None
        while r.remaining() > 0:
            r.ensure(10); b, p, at = r.buf, r.pos, r.abs
            if bytes(b[p:p + 3]) == b'ID3':
                ln = 10 + ((b[p + 6] << 21) | (b[p + 7] << 14) | (b[p + 8] << 7) | b[p + 9])
                if b[p + 3] == 4 and b[p + 5] & 0x10:
                    ln += 10
                if ln > MAX_KEPT_TAG:
                    yield ('id3', at, None, None)          # too large to retain; only removable
                else:
                    r.ensure(ln); yield ('id3', at, bytes(r.buf[r.pos:r.pos + ln]), None)
                r.skip(ln); continue
            if bytes(b[p:p + 3]) == b'TAG':
                r.ensure(128); yield ('id3v1', at, bytes(r.buf[r.pos:r.pos + 128]), None); r.skip(128); continue
            h = ms.header(b, p)
            if not isinstance(h, dict):
                raise Reject(f'unexpected bytes at {at}')
            r.ensure(h['len'] + 4); b, p = r.buf, r.pos
            fr = bytes(b[p:p + h['len']])
            x = ms.xing(b, p, h)
            yield ('info' if x else 'audio', at, fr, h)
            r.skip(h['len'])


def build_info(h0, n_audio, total_bytes_fn, toc, delay, padding, cbr):
    """Leading Info/Xing frame using the audio stream's version/rate/mode; smallest bitrate that fits."""
    ver_bits = {3: 3, 2: 2, 0: 0}[h0['ver']]
    side = ms.side_len(h0)
    need = 4 + side + 4 + 4 + 4 + 4 + 100 + 4 + LAME_TAG_LEN
    tbl = ms.KB1 if h0['ver'] == 3 else ms.KB2
    sri = ms.SR[h0['ver']].index(h0['sr'])
    for bri in range(1, 15):
        ln = (h0['spf'] // 8) * tbl[bri] * 1000 // h0['sr']
        if ln >= need:
            break
    else:
        raise Reject('no bitrate large enough for the Info frame')
    b = bytearray(ln)
    b[0] = 0xFF; b[1] = 0xE0 | (ver_bits << 3) | (1 << 1) | 1          # Layer III, no CRC
    b[2] = (bri << 4) | (sri << 2)                                       # no padding bit
    b[3] = 0xC0 if h0['mono'] else 0x00                                  # mono / stereo
    o = 4 + side
    b[o:o + 4] = b'Info' if cbr else b'Xing'
    b[o + 4:o + 8] = (0x0F).to_bytes(4, 'big')                           # frames, bytes, TOC, quality
    b[o + 8:o + 12] = n_audio.to_bytes(4, 'big')
    b[o + 12:o + 16] = total_bytes_fn(ln).to_bytes(4, 'big')
    b[o + 16:o + 116] = bytes(toc(ln))
    b[o + 116:o + 120] = (0).to_bytes(4, 'big')
    q = o + 120
    b[q:q + 9] = ENCODER
    b[q + 21] = (delay >> 4) & 0xFF; b[q + 22] = ((delay & 0x0F) << 4) | ((padding >> 8) & 0x0F); b[q + 23] = padding & 0xFF
    return bytes(b)


def repack(src, out, strip_id3=True, strip_info=True, padding_mode='asserved'):
    d = ms.parse(src)
    if d['error_count']:
        raise Reject('malformed input: ' + ','.join(sorted({e['code'] for e in d['errors']})))
    if len(d['params']) != 1:
        raise Reject('mixed MPEG parameters' if d['params'] else 'no audio frames')
    if any('/crc' in p for p in d['params']):
        raise Reject('CRC-protected frames not qualified')
    segs = [s for s in d['segments'] if s['audio_frames']]
    first_info = next((s['info'] for s in d['segments'] if s['info']), {}) or {}
    last_info = next((s['info'] for s in reversed(d['segments']) if s['info']), {}) or {}
    delay = first_info.get('delay') or 0
    # source-as-served end behaviour: a decoder trims end padding only when the LEADING header describes the
    # whole stream (its frame count = all audio frames, e.g. a single file); a concatenation's leading header
    # describes chapter 1 only, so nothing is trimmed at the end (iteration-1 defect: always 0)
    lead_info = d['segments'][0]['info'] or {}
    lead_covers_all = lead_info.get('frames') == d['totals']['audio']
    if padding_mode == 'asserved':
        padding = (lead_info.get('padding') or 0) if lead_covers_all else 0
    else:
        padding = last_info.get('padding') or 0
    # pass 1b: reservoir safety at every removed block; collect sizes for TOC
    n_audio, sizes_ok, removed_before, mapping, bitrates = 0, True, False, [], set()
    h0 = None
    seg_idx = -1
    for kind, at, fr, h in frame_iter(src):
        leading = n_audio == 0                              # before the first audio frame: replaced by the new header
        if kind in ('id3', 'id3v1'):
            if not leading and not strip_id3 and fr is None:
                raise Reject(f'inner tag at {at} larger than {MAX_KEPT_TAG} bytes cannot be retained')
            removed_before = removed_before or strip_id3 or leading
            continue
        if kind == 'info':
            removed_before = removed_before or strip_info or leading
            continue
        if h0 is None:
            h0 = h
        o = 4 + (2 if h['crc'] else 0)
        mdb = ((fr[o] << 1) | (fr[o + 1] >> 7)) if h['ver'] == 3 else fr[o]
        if removed_before and mdb > 0 and n_audio > 0:
            raise Reject(f'reservoir dependency across a removed block at byte {at} (main_data_begin {mdb})')
        removed_before = False
        bitrates.add(h['kbps']); n_audio += 1
    if n_audio != d['totals']['audio']:
        raise Reject('frame count mismatch between passes')
    cbr = len(bitrates) == 1
    # pass 2: write audio frames after a placeholder; record offsets for the TOC
    tmp = out + '.tmp'
    toc_frames = [int(i * n_audio / 100) for i in range(100)]
    offsets, idx, payload = [0] * 100, 0, hashlib.sha256()
    placeholder = build_info(h0, n_audio, lambda ln: 0, lambda ln: [0] * 100, delay, padding, cbr)
    hl = len(placeholder)
    seg_map, cur_seg, frames_written, kept = [], None, 0, {}
    try:
        with open(tmp, 'wb') as w:
            w.write(placeholder)
            pos = hl
            tp = 0
            for kind, at, fr, h in frame_iter(src):
                if kind == 'audio':
                    if cur_seg is None:
                        cur_seg = dict(source_byte=at, candidate_byte=pos, candidate_frame=frames_written); seg_map.append(cur_seg)
                    while tp < 100 and toc_frames[tp] == frames_written:
                        offsets[tp] = pos; tp += 1
                    w.write(fr); payload.update(fr); pos += len(fr); frames_written += 1
                    continue
                cur_seg = None if kind in ('id3', 'info') else cur_seg
                keep = frames_written > 0 and ((kind in ('id3', 'id3v1') and not strip_id3) or (kind == 'info' and not strip_info))
                if keep:
                    w.write(fr); pos += len(fr); kept[kind] = kept.get(kind, 0) + 1
            total = pos
            info = build_info(h0, n_audio, lambda ln: total, lambda ln: [0] + [min(255, int(256 * offsets[i] / total)) for i in range(1, 100)], delay, padding, cbr)
            assert len(info) == hl
            w.seek(0); w.write(info)
        os.replace(tmp, out)
    except BaseException:
        if os.path.exists(tmp):
            os.remove(tmp)
        raise
    h = hashlib.sha256()
    with open(out, 'rb') as f:
        for c in iter(lambda: f.read(CHUNK), b''):
            h.update(c)
    return dict(source=os.path.basename(src), candidate=os.path.basename(out), strip_id3=strip_id3, strip_info=strip_info, padding_mode=padding_mode,
                delay=delay, padding=padding, cbr=cbr, audio_frames=n_audio, retained_inner_blocks=kept, output_bytes=total, info_frame_bytes=hl,
                payload_sha256=payload.hexdigest(), source_payload_sha256=d['payload_sha256'], output_sha256=h.hexdigest(),
                segment_mapping=[dict(m, source_audio_frames=s['audio_frames']) for m, s in zip(seg_map, segs)] if len(seg_map) == len(segs) else seg_map)


if __name__ == '__main__':
    import signal
    # rev b: SIGTERM/SIGINT -> SystemExit, so the BaseException handler removes <out>.tmp (default SIGTERM skipped it)
    for _sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(_sig, lambda n, f: sys.exit(128 + n))
    a = sys.argv[1:]
    src, out = a[0], a[1]
    opt = dict(zip(a[2::2], a[3::2]))
    try:
        r = repack(src, out, opt.get('--strip-id3', 'yes') == 'yes', opt.get('--strip-info', 'yes') == 'yes', opt.get('--padding', 'asserved'))
        print(json.dumps(r)); sys.exit(0)
    except Reject as e:
        print(json.dumps(dict(source=os.path.basename(src), status='REJECTED', reason=str(e)))); sys.exit(3)
