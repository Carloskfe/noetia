#!/usr/bin/env python3
"""NEM-027 C/D-4 — adversarial tests for A2 v2 (PA-CD-18 safe paths/publication, PA-CD-20 reservoir, PA-CD-19 header).

Works only inside /home/carloskfe/nem027-cd/work/a2v2-tests (created here, removed through safe_cleanup at the end).
Fixtures are copies of immutable synthetic inputs; negative reservoir fixtures are made by editing side-info bits of a copy.
"""
import json, os, shutil, subprocess, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import a2_repack as a2  # noqa: E402

IN = '/home/carloskfe/nem027-cd/inputs'
WS = '/home/carloskfe/nem027-cd/work'
T = os.path.join(WS, 'a2v2-tests')
CREATED = []          # every path this suite creates, for enumerated cleanup


def mk(name, src=None, data=None):
    p = os.path.join(T, name)
    if src:
        shutil.copyfile(src, p)
    else:
        open(p, 'wb').write(data)
    CREATED.append(p)
    return p


def frames(path):
    return [(k, at, fr, h) for k, at, fr, h in a2.frame_iter(path)]


def set_mdb(path, index, value):
    """Rewrite main_data_begin of the index-th AUDIO frame (MPEG-2: 8 bits; MPEG-1: 9 bits)."""
    b = bytearray(open(path, 'rb').read())
    k = [x for x in frames(path) if x[0] == 'audio'][index]
    at, h = k[1], k[3]
    o = at + 4 + (2 if h['crc'] else 0)
    if h['ver'] == 3:
        b[o] = (value >> 1) & 0xFF; b[o + 1] = (b[o + 1] & 0x7F) | ((value & 1) << 7)
    else:
        b[o] = value & 0xFF
    open(path, 'wb').write(bytes(b))


class Paths(unittest.TestCase):
    def setUp(self):
        self.src = mk(f'src-{self._testMethodName}.mp3', os.path.join(IN, 'L3', 'N-mpeg2-24k-mono-concat.mp3'))

    def expect_reject(self, src, dst, msg, **kw):
        CREATED.append(dst)
        before = os.path.lexists(dst) and open(dst, 'rb').read()
        with self.assertRaises(a2.Reject) as cm:
            a2.repack(src, dst, **kw)
        self.assertIn(msg, str(cm.exception))
        self.assertFalse(os.path.lexists(dst + '.tmp'), 'temporary file left behind')
        if before is not False:
            self.assertEqual(open(dst, 'rb').read(), before, 'existing destination modified')

    def test_valid_publication(self):
        dst = os.path.join(T, 'ok.mp3'); CREATED.append(dst)
        r = a2.repack(self.src, dst)
        self.assertTrue(r['verified_before_publication']); self.assertEqual(os.stat(dst).st_mode & 0o777, 0o600)
        self.assertFalse(os.path.lexists(dst + '.tmp'))

    def test_identical_paths(self):
        self.expect_reject(self.src, self.src, 'same path')

    def test_existing_destination_never_overwritten(self):
        dst = mk('existing.mp3', data=b'qualified candidate - must survive')
        self.expect_reject(self.src, dst, 'destination exists')

    def test_relative_and_unnormalised(self):
        self.expect_reject('relative.mp3', os.path.join(T, 'x.mp3'), 'absolute normalised')
        self.expect_reject(self.src, T + '/../a2v2-tests/x.mp3', 'absolute normalised')

    def test_symlink_source_and_destination_dir(self):
        ln = os.path.join(T, 'src-link.mp3'); os.symlink(self.src, ln); CREATED.append('link:' + ln)
        self.expect_reject(ln, os.path.join(T, 'x1.mp3'), 'symlink')
        dl = os.path.join(T, 'dirlink'); os.symlink(IN, dl); CREATED.append('link:' + dl)
        self.expect_reject(self.src, os.path.join(dl, 'x2.mp3'), 'symlink')

    def test_hardlinked_source(self):
        hl = os.path.join(T, 'hardlink-of-src.mp3'); os.link(self.src, hl); CREATED.append(hl)
        self.expect_reject(self.src, os.path.join(T, 'x3.mp3'), 'hard links')

    def test_destination_in_immutable_or_outside_workspace(self):
        self.expect_reject(self.src, os.path.join(IN, 'L3', 'x4.mp3'), 'workspace')    # inputs is outside WS
        self.expect_reject(self.src, '/home/carloskfe/Noetia-arp0/x5.mp3', 'workspace')
        self.expect_reject(self.src, os.path.join(IN, 'x7.mp3'), 'immutable root', workspace='/home/carloskfe/nem027-cd')

    def test_preexisting_temporary_path(self):
        dst = os.path.join(T, 'x8.mp3'); stale = mk('x8.mp3.tmp', data=b'stale')
        with self.assertRaises(a2.Reject) as cm:
            a2.repack(self.src, dst)
        self.assertIn('temporary path exists', str(cm.exception))
        self.assertEqual(open(stale, 'rb').read(), b'stale', 'pre-existing file must not be touched')
        self.assertFalse(os.path.lexists(dst))

    def test_interrupted_write_leaves_nothing(self):
        dst = os.path.join(T, 'x9.mp3')
        def hook(stage):
            if stage == 'mid-write':
                raise KeyboardInterrupt('simulated interruption')
        with self.assertRaises(KeyboardInterrupt):
            a2.repack(self.src, dst, _hook=hook)
        self.assertFalse(os.path.lexists(dst)); self.assertFalse(os.path.lexists(dst + '.tmp'))

    def test_source_change_between_passes(self):
        for stage in ('after-parse', 'after-pass1', 'mid-write'):
            src = mk(f'chg-{stage}.mp3', self.src); dst = os.path.join(T, f'chg-{stage}-out.mp3')
            def hook(s, src=src, stage=stage):
                if s == stage:
                    with open(src, 'r+b') as f:       # same size, one byte changed in the last audio frame
                        f.seek(-5, 2); c = f.read(1); f.seek(-5, 2); f.write(bytes([c[0] ^ 0x55]))
            self.expect_reject(src, dst, 'source changed', _hook=hook)
            self.assertFalse(os.path.lexists(dst))

    def test_corrupted_temporary_never_published(self):
        """Verification before publication: one byte flipped in the complete, fsynced temporary file (inside the main
        data of the first audio frame), injected just before A2's verification parse, must be caught; nothing is
        published and the tmp is removed. (A mid-write hook cannot be used: the write buffer exceeds the fixture.)"""
        dst = os.path.join(T, 'corrupt-out.mp3'); CREATED.append(dst)
        first = [x for x in frames(self.src) if x[0] == 'audio'][0][2]
        real_parse = a2.ms.parse
        def corrupting_parse(path, *a, **kw):
            if path == dst + '.tmp':
                with open(path, 'r+b') as f:
                    data = f.read()
                    o = data.index(first) + len(first) - 3      # main-data bytes, not header or side info
                    f.seek(o); f.write(bytes([data[o] ^ 0xFF]))
            return real_parse(path, *a, **kw)
        a2.ms.parse = corrupting_parse
        try:
            with self.assertRaises(a2.Reject) as cm:
                a2.repack(self.src, dst)
        finally:
            a2.ms.parse = real_parse
        self.assertIn('candidate verification failed', str(cm.exception))
        self.assertIn('audio payload digest', str(cm.exception))
        self.assertFalse(os.path.lexists(dst)); self.assertFalse(os.path.lexists(dst + '.tmp'))

    def test_destination_appearing_before_publication(self):
        dst = os.path.join(T, 'race.mp3')
        def hook(s):
            if s == 'before-publish':
                open(dst, 'wb').write(b'appeared concurrently'); CREATED.append(dst)
        with self.assertRaises(FileExistsError):
            a2.repack(self.src, dst, _hook=hook)
        self.assertEqual(open(dst, 'rb').read(), b'appeared concurrently')
        self.assertFalse(os.path.lexists(dst + '.tmp'))


class Reservoir(unittest.TestCase):
    def test_first_frame_nonzero_main_data_begin(self):
        src = mk('res-first.mp3', os.path.join(IN, 'L6', 'S24c-mpeg2-24k-single.mp3')); set_mdb(src, 0, 7)
        with self.assertRaises(a2.Reject) as cm:
            a2.repack(src, os.path.join(T, 'res-first-out.mp3'))
        self.assertIn('first audio frame', str(cm.exception))

    def test_invalid_reference_beyond_available(self):
        src = mk('res-invalid.mp3', os.path.join(IN, 'L6', 'S24c-mpeg2-24k-single.mp3')); set_mdb(src, 1, 255)
        with self.assertRaises(a2.Reject) as cm:
            a2.repack(src, os.path.join(T, 'res-invalid-out.mp3'))
        self.assertIn('invalid reservoir reference', str(cm.exception))

    def test_removed_metadata_followed_by_dependent_frame(self):
        src = mk('res-p2.mp3', os.path.join(IN, 'L3', 'P2-reservoir-after-segment-start.mp3'))
        with self.assertRaises(a2.Reject) as cm:
            a2.repack(src, os.path.join(T, 'res-p2-out.mp3'))
        self.assertTrue('removed block' in str(cm.exception) or 'invalid reservoir' in str(cm.exception), str(cm.exception))

    def test_valid_independent_segment_starts(self):
        for n in ('J-mpeg1-44k-stereo-concat', 'L-mpeg25-8k-mono-concat', 'N-mpeg2-24k-mono-concat', 'P-reservoir-dependency-at-boundary'):
            src = mk(f'seg-{n}.mp3', os.path.join(IN, 'L3', n + '.mp3')); dst = os.path.join(T, f'seg-{n}-out.mp3'); CREATED.append(dst)
            r = a2.repack(src, dst)
            self.assertEqual(r['payload_sha256'], a2.ms.parse(src)['payload_sha256'])

    def test_crc_protected_frames_rejected(self):
        src = mk('crc.mp3', os.path.join(IN, 'L6', 'S24c-mpeg2-24k-single.mp3'))
        b = bytearray(open(src, 'rb').read())
        for k, at, fr, h in frames(src):            # clear the protection bit (= CRC present) on every frame header
            b[at + 1] &= 0xFE
        open(src, 'wb').write(bytes(b))
        with self.assertRaises(a2.Reject):
            a2.repack(src, os.path.join(T, 'crc-out.mp3'))


class Header(unittest.TestCase):
    def test_tag_crc_and_fields(self):
        src = mk('hdr.mp3', os.path.join(IN, 'L2', 'I-single-file.mp3'))
        for hd in ('lame-marker-a2', 'lame-marker-blank', 'lame-compat', 'honest', 'lame-nocrc', 'xing-only'):
            dst = os.path.join(T, f'hdr-{hd}.mp3'); CREATED.append(dst)
            r = a2.repack(src, dst, header=hd)
            L = r['lame']
            self.assertEqual(L['frames'], r['audio_frames']); self.assertEqual(L['bytes'], r['output_bytes'])
            if hd == 'xing-only':
                self.assertNotIn('encoder', L)
            else:
                self.assertEqual((L['delay'], L['padding']), (r['delay'], r['padding']))
                self.assertEqual(L['music_length'], r['output_bytes'])
                self.assertEqual(L['tag_crc_ok'], hd != 'lame-nocrc')
            self.assertEqual(L['toc'][0] if 'toc' in L else 0, 0)


def tearDownModule():
    entries = [p for p in dict.fromkeys(CREATED) if p.startswith('link:') or os.path.lexists(p)] + ['dir:' + T]
    r = subprocess.run([sys.executable, '-I', os.path.join(HERE, 'safe_cleanup.py')] + entries, capture_output=True, text=True)
    print('\n[cleanup rc=%d] %s' % (r.returncode, r.stdout.strip().splitlines()[-1] if r.stdout else r.stderr), file=sys.stderr)


if __name__ == '__main__':
    os.makedirs(T, exist_ok=False)
    unittest.main(verbosity=2)
