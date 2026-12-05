#!/usr/bin/env python3
"""NEM-027 C/D-5 — logic tests for fa1_evaluate.py on SYNTHETIC operator input. These numbers are invented test
fixtures; they are not, and must never be reported as, human observations."""
import os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fa1_evaluate as ev  # noqa: E402

SPEC = dict(excerpts=[dict(id='E1', region=[100.0, 145.0])], method_A={'2': [110.0, 115.0], '4': [120.0, 126.0]})
RES = dict(strategies=dict(B1=dict(phrases={'2': dict(start=110.1, end=115.0)}),
                           B2=dict(phrases={'2': dict(start=109.9, end=115.1), '4': dict(start=119.0, end=126.0), '6': dict(start=130.2, end=134.9),
                                            '8': dict(start=140.0, end=141.0)})))


def op(p2_change=None):
    rows = [dict(phrase=2, file='fa1-E1.wav', start_s=10.0, end_s=15.0, uncertainty_s=0.05, situation='narrated'),
            dict(phrase=4, file='fa1-E1.wav', start_s=20.0, end_s=26.0, uncertainty_s=0.05, situation='narrated'),
            dict(phrase=6, file='fa1-E1.wav', start_s=30.0, end_s=35.0, uncertainty_s=0.05, situation='narrated'),
            dict(phrase=8, file='fa1-E1.wav', start_s=None, end_s=None, uncertainty_s=None, situation='narrated_differently'),
            dict(phrase=10, file='fa1-E1.wav', start_s=None, end_s=None, uncertainty_s=None, situation='ambiguous')]
    rows2 = [dict(r) for r in rows]
    rows2[0]['start_s'] = 10.2                               # pass disagreement of 0.2 s -> measured uncertainty 0.1 s
    if p2_change:
        p2_change(rows2)
    return dict(pass1=dict(rows=rows), pass2=dict(rows=rows2))


class FA1Evaluate(unittest.TestCase):
    def test_reference_mean_and_measured_uncertainty(self):
        ref, exc = ev.reference(op(), SPEC)
        self.assertAlmostEqual(ref[2]['start'], 110.1); self.assertAlmostEqual(ref[2]['measured_uncertainty_s'], 0.1)
        self.assertAlmostEqual(ref[2]['uncertainty_s'], 0.1)               # max(stated 0.05, measured 0.1)
        self.assertEqual(ref[8]['situation'], 'narrated_differently'); self.assertEqual(exc, {10: 'ambiguous'})

    def test_situation_disagreement_excluded(self):
        ref, exc = ev.reference(op(lambda r: r[2].update(situation='not_narrated')), SPEC)
        self.assertNotIn(6, ref); self.assertEqual(exc[6], 'situation differs between passes')

    def test_metrics_false_timings_and_recovery(self):
        r = ev.evaluate(op(), SPEC, RES)
        self.assertEqual(r['methods']['B2']['false_timings'], [8])
        self.assertEqual(r['methods']['A']['n'], 2); self.assertEqual(r['methods']['B2']['n'], 3)
        self.assertAlmostEqual(r['methods']['B2']['start_max'], 1.0)
        self.assertIsNone(r['methods']['B2']['p95_upper_95ci'])            # n < 59: not estimable
        self.assertEqual(r['recovered_previously_unmatched'], [6])
        self.assertEqual(r['B2_vs_A_same_phrases']['n'], 2)


if __name__ == '__main__':
    unittest.main(verbosity=2)
