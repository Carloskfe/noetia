#!/usr/bin/env python3
"""NEM-027 C/D-2 — PA-CD-08 failure-injection tests for pcm_compare."""
import importlib.util, os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location('pc', os.path.join(HERE, 'pcm_compare.py')); pc = importlib.util.module_from_spec(spec); spec.loader.exec_module(pc)
ROOT = os.environ.get('CD_ROOT', '/home/carloskfe/nem027-cd')
FAKE = [sys.executable, '-I', os.path.join(HERE, 'fake_decoder.py')]
SR, CH, N = 22050, 1, 22050 * 2 * 3   # 3 s of mono s16


def dec(mode):
    return FAKE + [mode, str(N)]


class FailureInjection(unittest.TestCase):
    def cmp(self, a, b, inner=0):
        return pc.compare('src', 'cand', SR, CH, inner, inner, dec(a), dec(b))

    def test_control_identical_complete_outputs_pass(self):
        self.assertEqual(self.cmp('ok', 'ok')['state'], 'PASS')

    def test_nonzero_exit_fails(self):
        r = self.cmp('ok', 'exit3_full'); self.assertEqual(r['state'], 'FAIL'); self.assertIn('decoder_exit_3', r['candidate']['errors'])

    def test_empty_pcm_fails(self):
        r = self.cmp('empty', 'empty'); self.assertEqual(r['state'], 'FAIL'); self.assertIn('empty_pcm', r['source']['errors'])

    def test_partial_then_failure_fails(self):
        self.assertEqual(self.cmp('ok', 'partial_fail')['state'], 'FAIL')

    def test_identical_partial_outputs_from_two_failing_decoders_fail(self):
        r = self.cmp('partial_fail', 'partial_fail')
        self.assertEqual(r['source']['sha256'], r['candidate']['sha256'])     # digests DO match ...
        self.assertEqual(r['state'], 'FAIL')                                    # ... and it still fails

    def test_invalid_sample_alignment_fails(self):
        r = self.cmp('odd', 'odd'); self.assertEqual(r['state'], 'FAIL'); self.assertIn('invalid_sample_alignment', r['source']['errors'])

    def test_unknown_diagnostic_is_fatal(self):
        self.assertEqual(self.cmp('stderr_unknown', 'stderr_unknown')['state'], 'FAIL')

    def test_permitted_diagnostic_needs_inner_metadata_to_explain_it(self):
        self.assertEqual(self.cmp('stderr_header_missing', 'stderr_header_missing', inner=0)['state'], 'FAIL')
        self.assertEqual(self.cmp('stderr_header_missing', 'stderr_header_missing', inner=1)['state'], 'PASS')


class RealDecoder(unittest.TestCase):
    def test_stream_parameter_mismatch_fails(self):
        f = os.path.join(ROOT, 'inputs/L2/I-single-file.mp3')
        self.assertIn('stream_params_mismatch', ' '.join(pc.decode(f, 44100, 2, 0)['errors']))

    def test_real_single_file_decodes_ok(self):
        r = pc.decode(os.path.join(ROOT, 'inputs/L2/I-single-file.mp3'), 22050, 1, 0)
        self.assertTrue(r['ok'], r['errors']); self.assertGreater(r['samples'], 0)


if __name__ == '__main__':
    unittest.main(verbosity=2)
