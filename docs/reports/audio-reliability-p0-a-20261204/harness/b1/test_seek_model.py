#!/usr/bin/env python3
"""NEM-027 B.1 — deterministic tests of the seek-confirmation reference model (PA-B04 list)."""
import unittest

from seek_model import Index, SeekController, b_rule_false_confirmations, L_MIN


def ph(pos, s, e, type='text', x=False):
    return dict(pos=pos, type=type, s=s, e=e, x=x)


def ctl(els, delta=0.0, version='v1'):
    return SeekController(Index(els, delta), version)


class Resolution(unittest.TestCase):
    def test_exact_boundaries(self):
        idx = Index([ph(0, 0.0, 1.0), ph(1, 1.0, 2.0)])
        self.assertEqual(idx.resolve(0.0), 0)            # s_p belongs to p
        self.assertEqual(idx.resolve(1.0), 1)            # e_p does not belong to p
        self.assertEqual(idx.resolve(0.999999), 0)
        self.assertEqual(idx.resolve(2.5), 1)            # after the last: hold latest ended

    def test_before_first_and_gap(self):
        idx = Index([ph(0, 1.0, 2.0), ph(1, 3.0, 4.0)])
        self.assertIsNone(idx.resolve(0.5))
        self.assertEqual(idx.resolve(2.5), 0)            # gap: latest ended

    def test_non_narratable_never_resolved(self):
        idx = Index([ph(0, 0, 0, type='heading'), ph(1, 0, 0, x=True), ph(2, 0.0, 1.0)])
        self.assertEqual(idx.resolve(0.0), 2)
        self.assertEqual(idx.classify(2), 'REACHABLE')

    def test_unsorted_array_order(self):              # F14: array order != time order
        idx = Index([ph(0, 5.0, 6.0), ph(1, 1.0, 2.0)])
        self.assertEqual(idx.resolve(1.5), 1)
        self.assertEqual(idx.resolve(5.5), 0)


class EffectiveIntervals(unittest.TestCase):
    def test_partial_overlap(self):
        # p = [0, 2), q = [1.5, 3): q dominates [1.5, 2) -> E_p = [0, 1.5)
        idx = Index([ph(0, 0.0, 2.0), ph(1, 1.5, 3.0)])
        self.assertEqual(idx.region(0), [(0.0, 1.5)])
        self.assertEqual(idx.effective(1), (1.5, 3.0))
        self.assertEqual(idx.resolve(1.7), 1)

    def test_fully_contained(self):
        # p = [0, 10) contains q = [2, 3): p is resolvable before and after q
        idx = Index([ph(0, 0.0, 10.0), ph(1, 2.0, 3.0)])
        self.assertEqual(idx.region(0), [(0.0, 2.0), (3.0, 10.0)])
        self.assertEqual(idx.effective(0), (0.0, 2.0))
        self.assertEqual(idx.resolve(2.5), 1)
        self.assertEqual(idx.resolve(3.5), 0)

    def test_contained_phrase_hidden_by_equal_start_lower_position(self):
        # p = [0, 1) fully covered by q = [0.0, 5) with equal start and lower position
        idx = Index([ph(0, 0.0, 5.0), ph(1, 0.0, 1.0)])
        self.assertEqual(idx.classify(1), 'OBSCURED')
        self.assertIsNone(idx.seek_target(1))

    def test_identical_starts_tie_lowest_position(self):
        idx = Index([ph(0, 1.0, 2.0), ph(1, 1.0, 3.0)])
        self.assertEqual(idx.resolve(1.5), 0)
        self.assertEqual(idx.region(1), [(2.0, 3.0)])   # p1 still reachable after p0 ends
        self.assertEqual(idx.classify(1), 'REACHABLE')

    def test_identical_starts_and_ends(self):
        idx = Index([ph(0, 1.0, 2.0), ph(1, 1.0, 2.0)])
        self.assertEqual(idx.classify(1), 'OBSCURED')

    def test_very_short_phrase(self):
        idx = Index([ph(0, 0.0, 1.0), ph(1, 1.0, 1.06), ph(2, 1.06, 2.0)])
        self.assertEqual(idx.classify(1), 'SUB_RESOLUTION')   # 0.06 s < L_MIN
        idx2 = Index([ph(0, 0.0, 1.0), ph(1, 1.0, 1.0 + L_MIN), ph(2, 1.0 + L_MIN, 2.0)])
        self.assertEqual(idx2.classify(1), 'REACHABLE')


class Confirmation(unittest.TestCase):
    def test_confirmed_happy_path(self):
        c = ctl([ph(0, 0.0, 2.0), ph(1, 2.0, 4.0)])
        r = c.request(1)
        self.assertAlmostEqual(r['seek_to'], 2.25)
        self.assertEqual(c.completed(r['op'], 2.26)['status'], 'CONFIRMED')

    def test_landing_in_interval_but_resolver_returns_other(self):
        # PA-B04 core case: landing inside p's interval [0, 2) but inside q's dominance [1.5, 2)
        els = [ph(0, 0.0, 2.0), ph(1, 1.5, 3.0)]
        c = ctl(els)
        r = c.request(0)
        res = c.completed(r['op'], 1.6)
        self.assertNotEqual(res['status'], 'CONFIRMED')
        self.assertFalse(res['write'])

    def test_resolver_condition_alone_rejects(self):
        # tolerance and interval pass, resolver fails: p = [0, 0.5) with q = [0.3, 1.0)
        c = ctl([ph(0, 0.0, 0.5), ph(1, 0.30, 1.0)])
        r = c.request(0)                                 # E_0 = [0, 0.3) -> target 0.15, tau 0.15
        self.assertAlmostEqual(r['seek_to'], 0.15)
        self.assertEqual(c.completed(r['op'], 0.29)['status'], 'CONFIRMED')
        r = c.request(0)
        self.assertEqual(c.completed(r['op'], 0.30)['status'], 'UNCONFIRMED_RESOLVER')

    def test_b_rule_would_confirm_wrong_phrase(self):
        els = [ph(0, 0.0, 2.0), ph(1, 0.1, 3.0)]        # q starts 0.1 s after p
        idx = Index(els)
        self.assertEqual(b_rule_false_confirmations(idx), [0])   # B rule: target 0.25 resolves to q
        c = ctl(els)
        r = c.request(0)
        self.assertEqual(r['status'], 'ISSUED')           # E_0 = [0, 0.1): target 0.05
        self.assertAlmostEqual(r['seek_to'], 0.05)

    def test_tolerance_rejects_neighbour(self):
        c = ctl([ph(0, 0.0, 2.0), ph(1, 2.0, 4.0)])
        r = c.request(1)
        self.assertEqual(c.completed(r['op'], 1.9)['status'], 'UNCONFIRMED_TOLERANCE')

    def test_shared_offset(self):
        els = [ph(0, 0.0, 2.0), ph(1, 2.0, 4.0)]
        c = ctl(els, delta=0.25)
        r = c.request(1)
        self.assertAlmostEqual(r['seek_to'], 2.5)        # a + nudge + delta
        self.assertEqual(c.completed(r['op'], 2.5)['status'], 'CONFIRMED')
        r = c.request(1)
        # landing at media 2.2 -> t' = 1.95, inside phrase 0
        self.assertNotEqual(c.completed(r['op'], 2.2)['status'], 'CONFIRMED')

    def test_rapid_consecutive_seeks(self):
        c = ctl([ph(0, 0.0, 2.0), ph(1, 2.0, 4.0), ph(2, 4.0, 6.0)])
        r1 = c.request(1)
        r2 = c.request(2)
        self.assertEqual(c.completed(r1['op'], 2.25)['status'], 'STALE_OPERATION')
        self.assertEqual(c.completed(r2['op'], 4.25)['status'], 'CONFIRMED')

    def test_out_of_order_completion(self):
        c = ctl([ph(0, 0.0, 2.0), ph(1, 2.0, 4.0), ph(2, 4.0, 6.0)])
        r1 = c.request(1)
        r2 = c.request(2)
        self.assertEqual(c.completed(r2['op'], 4.25)['status'], 'CONFIRMED')
        self.assertEqual(c.completed(r1['op'], 2.25)['status'], 'STALE_OPERATION')  # late, ignored

    def test_chapter_transition(self):
        # last phrase of chapter 1 overlaps the first phrase of chapter 2 (F30-style offset)
        els = [ph(0, 270.0, 280.5), ph(1, 0, 0, type='heading'), ph(2, 280.03, 285.0)]
        idx = Index(els)
        self.assertEqual(idx.effective(0), (270.0, 280.03))
        c = ctl(els)
        r = c.request(2)
        self.assertEqual(c.completed(r['op'], r['seek_to'])['status'], 'CONFIRMED')

    def test_asset_change_during_seek(self):
        els = [ph(0, 0.0, 2.0), ph(1, 2.0, 4.0)]
        c = ctl(els, version='bundle-1')
        r = c.request(1)
        c.change_version(Index([ph(0, 0.0, 2.1), ph(1, 2.1, 4.0)]), 'bundle-2')
        self.assertEqual(c.completed(r['op'], 2.25)['status'], 'VERSION_CHANGED')

    def test_unreachable_target_never_confirms(self):
        els = [ph(0, 1.0, 2.0), ph(1, 1.0, 2.0)]
        c = ctl(els)
        r = c.request(1)
        self.assertEqual(r['status'], 'TARGET_UNREACHABLE')
        self.assertEqual(r['classification'], 'OBSCURED')
        res = c.completed(r['op'], 1.0)
        self.assertEqual(res['status'], 'TARGET_UNREACHABLE')
        self.assertFalse(res['write'])
        self.assertEqual(res['highlight'], 0)            # honest: shows what resolves


if __name__ == '__main__':
    unittest.main(verbosity=2)
