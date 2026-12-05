#!/usr/bin/env python3
"""NEM-027 C/D-4 — EXPERIMENTAL frame-level repackager A2, version 2 (report harness only; never application code).

Derived from harness/cd3/a2_repack.py (kept unchanged). Changes:
  PA-CD-18  safe paths and publication:
            - absolute, normalised, symlink-free source and destination paths; destination inside an approved
              workspace root and outside every immutable root; source and destination distinct;
            - source must be a regular file with exactly one hard link (no inode aliasing);
            - destination must NOT exist (no clobber, never an implicit overwrite);
            - exclusive temporary file (O_CREAT|O_EXCL|O_NOFOLLOW, mode 0600) in the destination directory;
            - source identity (device, inode, size, mtime_ns, ctime_ns, SHA-256) checked before pass 1, between
              passes and after pass 2; any change -> reject, temporary file removed;
            - the temporary output is re-parsed and verified (frame count, audio payload SHA-256, parameters,
              exactly one leading Info/Xing frame, header fields, tag CRC) BEFORE publication;
            - publication = os.link(tmp, dst) (atomic, fails if dst appeared) + unlink(tmp); inode re-checked;
            - SIGTERM/SIGINT -> SystemExit -> temporary file removed.
  PA-CD-19  generated header: --header selects the layout under qualification (default 'lame-marker-a2', after the
            header study; see cd4/header-assessment.md):
              lame-compat  Info/Xing + LAME-layout extension, version string 'LAME3.100' (compatibility marker,
                           NOT a claim of LAME encoding; see cd4/header-assessment.md), correct tag CRC and
                           music length / music CRC
              lame-nocrc   as lame-compat with tag CRC = 0 (the C/D-3 behaviour)
              honest       LAME-layout extension with version string 'NEM27A2v2' (not a recognised prefix)
              xing-only    Info/Xing without the LAME-layout extension (no delay/padding fields)
              lame-marker-blank / lame-marker-a2  'LAME' + NUL padding / 'LAME-A2v2' (marker without a version claim)
  PA-CD-20  reservoir: the first retained audio frame must have main_data_begin = 0; every frame's
            main_data_begin must not exceed the main-data bytes of the preceding retained audio frames
            (invalid reference); and (conservative, unchanged) no frame with main_data_begin > 0 may follow any
            removed block. CRC-protected frames: rejected (not qualified).
usage: a2_repack.py <in.mp3> <out.mp3> [--header lame-marker-a2|lame-marker-blank|lame-compat|lame-nocrc|honest|xing-only] [--workspace DIR]
"""
import hashlib, importlib.util, json, os, stat, sys

HERE = os.path.dirname(os.path.abspath(__file__))
_s = importlib.util.spec_from_file_location('ms', os.path.join(HERE, '..', 'cd2', 'mpeg_stream.py'))
ms = importlib.util.module_from_spec(_s); _s.loader.exec_module(ms)
CHUNK = 1 << 20
LAME_TAG_LEN = 36
DEFAULT_WORKSPACE = '/home/carloskfe/nem027-cd/work'
IMMUTABLE_ROOTS = ('/home/carloskfe/nem027-cd/inputs', '/home/carloskfe/Noetia', '/home/carloskfe/Noetia-arp0')
HEADERS = {'lame-compat': (b'LAME3.100', True, True), 'lame-nocrc': (b'LAME3.100', True, False),
           'honest': (b'NEM27A2v2', True, True), 'xing-only': (None, False, False),
           'lame-marker-blank': (b'LAME\x00\x00\x00\x00\x00', True, True),   # 4-byte layout marker, no version claimed
           'lame-marker-a2': (b'LAME-A2v2', True, True)}                  # 4-byte layout marker + A2 identification


class Reject(Exception):
    pass


# ───────────────────────── CRC-16 (poly 0x8005 reflected = 0xA001, init 0): LAME tag / music CRC ─────────────────
_T = []
for _i in range(256):
    _c = _i
    for _ in range(8):
        _c = (_c >> 1) ^ 0xA001 if _c & 1 else _c >> 1
    _T.append(_c)


def crc16(data, crc=0):
    for x in data:
        crc = (crc >> 8) ^ _T[(crc ^ x) & 0xFF]
    return crc


# ───────────────────────── PA-CD-18 path and identity checks ─────────────────────────
def _plain_abs(p, what):
    if not isinstance(p, str) or not os.path.isabs(p) or os.path.normpath(p) != p:
        raise Reject(f'{what}: not an absolute normalised path')
    acc = '/'
    for part in p.strip('/').split('/'):
        acc = os.path.join(acc, part)
        if os.path.islink(acc):
            raise Reject(f'{what}: symlink in path ({acc})')
    return p


def _inside(p, root):
    return p == root or p.startswith(root.rstrip('/') + '/')


def check_paths(src, dst, workspace):
    _plain_abs(src, 'source'); _plain_abs(dst, 'destination'); _plain_abs(workspace, 'workspace')
    if src == dst:
        raise Reject('source and destination are the same path')
    if not _inside(dst, workspace) or dst == workspace:
        raise Reject('destination outside the approved workspace')
    for r in IMMUTABLE_ROOTS:
        if _inside(dst, r):
            raise Reject('destination inside an immutable root')
    st = os.lstat(src)
    if not stat.S_ISREG(st.st_mode):
        raise Reject('source is not a regular file')
    if st.st_nlink != 1:
        raise Reject(f'source has {st.st_nlink} hard links (inode aliasing not allowed)')
    parent = os.path.dirname(dst)
    if not os.path.isdir(parent):
        raise Reject('destination directory does not exist')
    if os.path.lexists(dst):
        raise Reject('destination exists (no implicit overwrite)')
    if os.path.lexists(dst + '.tmp'):
        raise Reject('temporary path exists')
    pst = os.stat(parent)
    if (pst.st_dev, pst.st_ino) == (st.st_dev, st.st_ino):
        raise Reject('destination directory aliases the source')


def identity(path):
    st = os.stat(path)
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for c in iter(lambda: f.read(CHUNK), b''):
            h.update(c)
    return dict(dev=st.st_dev, ino=st.st_ino, size=st.st_size, mtime_ns=st.st_mtime_ns, ctime_ns=st.st_ctime_ns, sha256=h.hexdigest())


def same_identity(a, b):
    return all(a[k] == b[k] for k in ('dev', 'ino', 'size', 'mtime_ns', 'ctime_ns', 'sha256'))


# ───────────────────────── stream iteration (unchanged from v1) ─────────────────────────
def frame_iter(path):
    size = os.path.getsize(path)
    with open(path, 'rb') as fh:
        r = ms.Reader(fh, size, CHUNK)
        while r.remaining() > 0:
            r.ensure(10); b, p, at = r.buf, r.pos, r.abs
            if bytes(b[p:p + 3]) == b'ID3':
                ln = 10 + ((b[p + 6] << 21) | (b[p + 7] << 14) | (b[p + 8] << 7) | b[p + 9])
                if b[p + 3] == 4 and b[p + 5] & 0x10:
                    ln += 10
                yield ('id3', at, None, None); r.skip(ln); continue
            if bytes(b[p:p + 3]) == b'TAG':
                yield ('id3v1', at, None, None); r.skip(128); continue
            h = ms.header(b, p)
            if not isinstance(h, dict):
                raise Reject(f'unexpected bytes at {at}')
            r.ensure(h['len'] + 4); b, p = r.buf, r.pos
            fr = bytes(b[p:p + h['len']])
            yield ('info' if ms.xing(b, p, h) else 'audio', at, fr, h)
            r.skip(h['len'])


def mdb_of(fr, h):
    o = 4 + (2 if h['crc'] else 0)
    return ((fr[o] << 1) | (fr[o + 1] >> 7)) if h['ver'] == 3 else fr[o]


# ───────────────────────── PA-CD-19 header ─────────────────────────
def build_info(h0, n_audio, total, toc, delay, padding, cbr, kbps, header, music_crc):
    enc, ext, with_crc = HEADERS[header]
    ver_bits = {3: 3, 2: 2, 0: 0}[h0['ver']]
    side = ms.side_len(h0)
    need = 4 + side + 120 + (LAME_TAG_LEN if ext else 0)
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
    b[2] = (bri << 4) | (sri << 2)
    b[3] = 0xC0 if h0['mono'] else 0x00
    o = 4 + side                                                        # side info all zero: main_data_begin = 0
    b[o:o + 4] = b'Info' if cbr else b'Xing'
    b[o + 4:o + 8] = (0x0F).to_bytes(4, 'big')
    b[o + 8:o + 12] = n_audio.to_bytes(4, 'big')
    b[o + 12:o + 16] = total.to_bytes(4, 'big')
    b[o + 16:o + 116] = bytes(toc)
    b[o + 116:o + 120] = (0).to_bytes(4, 'big')                         # quality: unknown
    if ext:
        q = o + 120
        b[q:q + 9] = enc
        b[q + 9] = 0x01 if cbr else 0x00                                # tag revision 0; VBR method: 1 = CBR, 0 = unknown
        b[q + 20] = min(255, kbps) if cbr else 0                        # bitrate (CBR) / unknown
        b[q + 21] = (delay >> 4) & 0xFF; b[q + 22] = ((delay & 0x0F) << 4) | ((padding >> 8) & 0x0F); b[q + 23] = padding & 0xFF
        b[q + 28:q + 32] = total.to_bytes(4, 'big')                     # music length: Info frame + audio frames
        b[q + 32:q + 34] = music_crc.to_bytes(2, 'big')                 # CRC-16 of the audio frames
        if with_crc:
            b[q + 34:q + 36] = crc16(b[:q + 34]).to_bytes(2, 'big')    # tag CRC: frame bytes before this field
    return bytes(b)


def read_lame_ext(fr, h):
    """Independent reader: Xing fields + LAME-layout extension regardless of the version string."""
    o = 4 + (2 if h['crc'] else 0) + ms.side_len(h)
    out = dict(tag=fr[o:o + 4].decode('latin1'), flags=int.from_bytes(fr[o + 4:o + 8], 'big'),
               frames=int.from_bytes(fr[o + 8:o + 12], 'big'), bytes=int.from_bytes(fr[o + 12:o + 16], 'big'), toc=list(fr[o + 16:o + 116]))
    q = o + 120
    if q + LAME_TAG_LEN <= len(fr) and any(fr[q:q + 9]):
        out.update(encoder=fr[q:q + 9].decode('latin1'), delay=(fr[q + 21] << 4) | (fr[q + 22] >> 4), padding=((fr[q + 22] & 0x0F) << 8) | fr[q + 23],
                   music_length=int.from_bytes(fr[q + 28:q + 32], 'big'), music_crc=int.from_bytes(fr[q + 32:q + 34], 'big'),
                   tag_crc=int.from_bytes(fr[q + 34:q + 36], 'big'), tag_crc_ok=int.from_bytes(fr[q + 34:q + 36], 'big') == crc16(fr[:q + 34]))
    return out


# ───────────────────────── repack ─────────────────────────
def repack(src, dst, header='lame-marker-a2', workspace=DEFAULT_WORKSPACE, _hook=None):
    if header not in HEADERS:
        raise Reject('unknown header layout')
    check_paths(src, dst, workspace)
    id0 = identity(src)
    d = ms.parse(src)
    if d['error_count']:
        raise Reject('malformed input: ' + ','.join(sorted({e['code'] for e in d['errors']})))
    if len(d['params']) != 1:
        raise Reject('mixed MPEG parameters' if d['params'] else 'no audio frames')
    if any('/crc' in p for p in d['params']):
        raise Reject('CRC-protected frames not qualified')
    lead_info = d['segments'][0]['info'] or {}
    delay = (next((s['info'] for s in d['segments'] if s['info']), {}) or {}).get('delay') or 0
    padding = (lead_info.get('padding') or 0) if lead_info.get('frames') == d['totals']['audio'] else 0
    if _hook:
        _hook('after-parse')
    if not same_identity(id0, identity(src)):
        raise Reject('source changed between passes (after parse)')
    # pass 1b: reservoir validation (PA-CD-20)
    n_audio, removed_before, bitrates, h0, avail = 0, False, set(), None, 0
    for kind, at, fr, h in frame_iter(src):
        if kind in ('id3', 'id3v1', 'info'):
            removed_before = True; continue
        if h0 is None:
            h0 = h
        mdb = mdb_of(fr, h)
        if n_audio == 0 and mdb > 0:
            raise Reject(f'first audio frame depends on unavailable main data (main_data_begin {mdb})')
        if mdb > avail:
            raise Reject(f'invalid reservoir reference at byte {at} (main_data_begin {mdb} > {avail} available)')
        if removed_before and mdb > 0:
            raise Reject(f'reservoir dependency across a removed block at byte {at} (main_data_begin {mdb})')
        if removed_before:
            avail = 0
        removed_before = False
        cap = len(fr) - 4 - (2 if h['crc'] else 0) - ms.side_len(h)
        avail = min(avail + cap, 511 if h['ver'] == 3 else 255)
        bitrates.add(h['kbps']); n_audio += 1
    if n_audio != d['totals']['audio']:
        raise Reject('frame count mismatch between passes')
    if _hook:
        _hook('after-pass1')
    if not same_identity(id0, identity(src)):
        raise Reject('source changed between passes (after pass 1)')
    cbr = len(bitrates) == 1
    kbps = min(bitrates)
    tmp = dst + '.tmp'
    toc_frames = [int(i * n_audio / 100) for i in range(100)]
    offsets = [0] * 100
    placeholder = build_info(h0, n_audio, 0, [0] * 100, delay, padding, cbr, kbps, header, 0)
    hl = len(placeholder)
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        if (os.fstat(fd).st_dev, os.fstat(fd).st_ino) == (id0['dev'], id0['ino']):
            raise Reject('temporary file aliases the source')
        payload, music_crc, pos, tp, fw = hashlib.sha256(), 0, hl, 0, 0
        with os.fdopen(fd, 'wb') as w:
            fd = None
            w.write(placeholder)
            for kind, at, fr, h in frame_iter(src):
                if kind != 'audio':
                    continue
                while tp < 100 and toc_frames[tp] == fw:
                    offsets[tp] = pos; tp += 1
                w.write(fr); payload.update(fr); music_crc = crc16(fr, music_crc); pos += len(fr); fw += 1
                if _hook and fw == max(1, n_audio // 2):
                    _hook('mid-write')
            total = pos
            info = build_info(h0, n_audio, total, [0] + [min(255, int(256 * offsets[i] / total)) for i in range(1, 100)],
                              delay, padding, cbr, kbps, header, music_crc)
            if len(info) != hl:
                raise Reject('header length changed')
            w.seek(0); w.write(info); w.flush(); os.fsync(w.fileno())
        if not same_identity(id0, identity(src)):
            raise Reject('source changed between passes (after write)')
        # verification BEFORE publication
        v = ms.parse(tmp)
        vh = None
        for kind, at, fr, h in frame_iter(tmp):
            vh = (fr, h); break
        lame = read_lame_ext(*vh)
        problems = []
        if v['error_count']: problems.append('candidate parse errors')
        if v['totals']['audio'] != n_audio: problems.append('audio frame count')
        if v['payload_sha256'] != d['payload_sha256']: problems.append('audio payload digest')
        if v['params'] != d['params']: problems.append('parameters')
        if v['totals']['info'] != 1 or v['totals']['id3v2'] or v['totals']['id3v1']: problems.append('metadata not exactly one leading Info')
        if lame['frames'] != n_audio or lame['bytes'] != total or os.path.getsize(tmp) != total: problems.append('header counts')
        if HEADERS[header][1] and (lame.get('delay'), lame.get('padding')) != (delay, padding): problems.append('header delay/padding')
        if HEADERS[header][2] and not lame.get('tag_crc_ok'): problems.append('tag CRC')
        if problems:
            raise Reject('candidate verification failed: ' + ', '.join(problems))
        if _hook:
            _hook('before-publish')
        os.link(tmp, dst)                     # atomic no-clobber publication
        os.unlink(tmp)
        st = os.stat(dst)
        if (st.st_dev, st.st_ino) == (id0['dev'], id0['ino']) or st.st_nlink != 1:
            raise Reject('published file aliases the source')
    except BaseException:
        if fd is not None:
            os.close(fd)
        if os.path.lexists(tmp):
            os.unlink(tmp)
        raise
    oh = identity(dst)['sha256']
    return dict(source=os.path.basename(src), candidate=os.path.basename(dst), header=header, delay=delay, padding=padding, cbr=cbr,
                audio_frames=n_audio, output_bytes=total, info_frame_bytes=hl, payload_sha256=d['payload_sha256'], output_sha256=oh,
                source_sha256=id0['sha256'], lame=dict((k, v) for k, v in lame.items() if k != 'toc'), verified_before_publication=True)


if __name__ == '__main__':
    import signal
    for _sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(_sig, lambda n, f: sys.exit(128 + n))
    a = sys.argv[1:]
    opt = dict(zip(a[2::2], a[3::2]))
    try:
        r = repack(a[0], a[1], opt.get('--header', 'lame-marker-a2'), opt.get('--workspace', DEFAULT_WORKSPACE))
        print(json.dumps(r)); sys.exit(0)
    except Reject as e:
        print(json.dumps(dict(source=os.path.basename(a[0]), status='REJECTED', reason=str(e)))); sys.exit(3)
