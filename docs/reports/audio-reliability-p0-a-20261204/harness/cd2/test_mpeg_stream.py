#!/usr/bin/env python3
"""NEM-027 C/D-2 — tests for mpeg_stream.py (PA-CD-07 bounded memory, PA-CD-10 strict metadata).
Run: CD_ROOT=/home/carloskfe/nem027-cd python3 -m unittest -v test_mpeg_stream  (from harness/cd2)"""
import hashlib, importlib.util, json, os, shutil, subprocess, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.environ.get('CD_ROOT', '/home/carloskfe/nem027-cd')
IN = os.path.join(ROOT, 'inputs')
ADV = os.path.join(ROOT, 'work', 'adversarial-metadata')


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m


new = load('mpeg_stream', os.path.join(HERE, 'mpeg_stream.py'))
old = load('mpeg_frames', os.path.join(HERE, '..', 'cd', 'c', 'mpeg_frames.py'))   # C/D-1 parser (evidence)

VALID = ['L1/filipenses-localdev.mp3', 'L2/A-concat.mp3', 'L2/B-same-audio-other-tags.mp3', 'L2/C-other-audio-same-durations.mp3',
         'L2/D-id3v1-trailers.mp3', 'L2/G-large-id3.mp3', 'L2/I-single-file.mp3', 'L3/J-mpeg1-44k-stereo-concat.mp3',
         'L3/K-mpeg1-44k-stereo-single.mp3', 'L3/L-mpeg25-8k-mono-concat.mp3', 'L3/M-mpeg25-11k-mono-single.mp3',
         'L3/N-mpeg2-24k-mono-concat.mp3', 'L3/P-reservoir-dependency-at-boundary.mp3', 'L2/E-mixed-sample-rates.mp3',
         'L3/O-mixed-22k-24k-concat.mp3', 'L3/P2-reservoir-after-segment-start.mp3']


def summary(d):
    return dict(totals={k: d['totals'][k] for k in ('physical', 'audio', 'info', 'id3v2', 'id3v1', 'junk', 'truncated')},
                params=d['params'], payload=d['payload_sha256'], sha=d['sha256'],
                segs=[(s['start'], s['audio_frames'], round(s['seconds'], 6), s['main_data_begin'], s['payload_sha256'],
                       (s['info'] or {}).get('frames'), (s['info'] or {}).get('bytes'), (s['info'] or {}).get('delay'),
                       (s['info'] or {}).get('padding'), s['toc'])
                      for s in d['segments']])


def synchsafe(n):
    return bytes([(n >> 21) & 0x7F, (n >> 14) & 0x7F, (n >> 7) & 0x7F, n & 0x7F])


class Equivalence(unittest.TestCase):
    """Valid fixture results are preserved (PA-CD-07): new streaming parser == C/D-1 parser."""
    def test_equal_to_cd1_parser_on_valid_inputs(self):
        for rel in VALID:
            with self.subTest(rel=rel):
                a, b = old.parse(os.path.join(IN, rel)), new.parse(os.path.join(IN, rel))
                self.assertEqual(summary(a), summary(b))
                self.assertTrue(b['qualified_structure'], b['errors'])

    def test_chunk_size_invariance_and_boundary_crossing(self):
        # chunk sizes far below frame/tag sizes force ID3 headers, Info/Xing fields, TOCs and frames
        # to cross read-buffer boundaries
        for rel, chunks in [('L2/A-concat.mp3', [1, 3, 7, 13, 64, 4096]), ('L2/G-large-id3.mp3', [5, 97, 4096]),
                            ('L3/J-mpeg1-44k-stereo-concat.mp3', [2, 11, 1000]), ('L2/D-id3v1-trailers.mp3', [1, 129]),
                            ('L1/filipenses-localdev.mp3', [13, 4096])]:
            ref = summary(new.parse(os.path.join(IN, rel), 1 << 20))
            for c in chunks:
                with self.subTest(rel=rel, chunk=c):
                    self.assertEqual(summary(new.parse(os.path.join(IN, rel), c)), ref)

    def test_bounded_buffer(self):
        d = new.parse(os.path.join(IN, 'L1/filipenses-localdev.mp3'), 1 << 16)
        self.assertLessEqual(d['peak_buffer_bytes'], (1 << 16) + 2 * 1441 + 16)   # chunk + max frame + lookahead
        d = new.parse(os.path.join(IN, 'L2/G-large-id3.mp3'), 4096)
        self.assertLess(d['peak_buffer_bytes'], 300000)                              # 325 KB ID3 tag is skipped, not read


class StrictMetadata(unittest.TestCase):
    """PA-CD-10: malformed metadata is a fatal error; parser never runs past EOF."""
    @classmethod
    def setUpClass(cls):
        os.makedirs(ADV, exist_ok=True)
        base = open(os.path.join(IN, 'L2/I-single-file.mp3'), 'rb').read()   # ID3v2.3 + LAME Info + 121 frames
        id3len = 10 + ((base[6] << 21) | (base[7] << 14) | (base[8] << 7) | base[9])
        cls.cases = {}

        def put(name, data, code):
            p = os.path.join(ADV, name + '.mp3'); open(p, 'wb').write(data); cls.cases[name] = (p, code)
        put('m01-id3-length-beyond-eof', base + b'ID3\x03\x00\x00' + synchsafe(100000), 'id3v2_length_beyond_eof')
        put('m02-id3-truncated-header', base + b'ID3\x03\x00', 'id3v2_truncated_header')
        b = bytearray(base); b[7] |= 0x80; put('m03-id3-invalid-synchsafe', bytes(b), 'id3v2_invalid_synchsafe')
        b = bytearray(base); b[3] = 5; put('m04-id3-bad-version', bytes(b), 'id3v2_bad_version')
        b = bytearray(base); b[3] = 4; b[5] |= 0x10; put('m05-id3-footer-flag-without-footer', bytes(b), 'id3v2_footer_invalid')
        # Info frame at id3len: MPEG-2 22.05 kHz 64 kb/s (209 B). Shrinking its bitrate index makes the
        # declared Xing fields overflow the (now shorter) frame.
        b = bytearray(base); b[id3len + 2] = (b[id3len + 2] & 0x0F) | (1 << 4)        # 8 kb/s -> 26 B frame
        put('m06-xing-fields-truncated', bytes(b), 'xing_fields_truncated')
        b = bytearray(base); b[id3len + 2] = (b[id3len + 2] & 0x0F) | (4 << 4)        # 32 kb/s -> 104 B frame
        put('m07-xing-toc-exceeds-frame', bytes(b), 'xing_toc_exceeds_frame')
        put('m08-truncated-final-frame', base[:-100], 'truncated_frame')
        put('m09-id3v1-truncated', base + b'TAG' + b'x' * 50, 'id3v1_truncated')
        mp2 = os.path.join(ADV, 'm10-layer2.mp3')
        subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=1:r=22050',
                        '-c:a', 'mp2', '-b:a', '64k', '-f', 'mp3', mp2], check=False)
        if not os.path.exists(mp2) or os.path.getsize(mp2) == 0:
            subprocess.run(['ffmpeg', '-nostdin', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=1:r=22050',
                            '-c:a', 'mp2', '-b:a', '64k', mp2.replace('.mp3', '.mp2')], check=True)
            shutil.move(mp2.replace('.mp3', '.mp2'), mp2)
        cls.cases['m10-layer2'] = (mp2, 'unsupported_layer')

    def test_each_malformed_case_is_rejected_with_its_code(self):
        for name, (p, code) in self.cases.items():
            with self.subTest(case=name):
                h0 = hashlib.sha256(open(p, 'rb').read()).hexdigest()
                d = new.parse(p, 4096)
                self.assertFalse(d['qualified_structure'])
                self.assertIn(code, [e['code'] for e in d['errors']], d['errors'])
                self.assertEqual(hashlib.sha256(open(p, 'rb').read()).hexdigest(), h0)   # input untouched
                for e in d['errors']:
                    self.assertLessEqual(e['at'], d['bytes'])                           # never beyond EOF

    def test_side_info_check(self):
        self.assertFalse(new.side_info_ok(dict(len=12, crc=False, mono=True, ver=2)))
        self.assertTrue(new.side_info_ok(dict(len=13, crc=False, mono=True, ver=2)))
        self.assertFalse(new.side_info_ok(dict(len=37, crc=True, mono=False, ver=3)))

    def test_known_negatives_flagged(self):
        for rel, code in [('L2/F-junk-between.mp3', 'junk_bytes'), ('L2/H-truncated-tail.mp3', 'truncated_frame'),
                          ('L3/Q-free-format-patched.mp3', 'junk_bytes'), ('L3/R-corrupt-region-filipenses.mp3', 'junk_bytes')]:
            with self.subTest(rel=rel):
                d = new.parse(os.path.join(IN, rel))
                self.assertIn(code, [e['code'] for e in d['errors']])


class P1LeadingBytes(unittest.TestCase):
    """PA-CD-07: the P-1 classification reads only the leading bytes it needs."""
    def test_reads_at_most_65536_bytes_and_matches_cd1(self):
        cd1 = {r['fixture']: r for r in json.load(open(os.path.join(HERE, '..', '..', 'evidence', 'cd', 'c', 'parser-qualification.json')))
               if r.get('p1')}
        for name, r in cd1.items():
            with self.subTest(fixture=name):
                out = json.loads(subprocess.run(['node', os.path.join(HERE, 'p1_leading.js'), os.path.join(IN, 'L3', name + '.mp3')],
                                                capture_output=True, text=True, check=True).stdout)
                self.assertLessEqual(out['bytesRead'], 65536)
                self.assertEqual(out['classification'], r['p1']['actual'])


if __name__ == '__main__':
    unittest.main(verbosity=2)
