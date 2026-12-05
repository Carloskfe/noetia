#!/usr/bin/env python3
"""NEM-027 C/D-2 — identity gate (PA-CD-03) and independent validator (PA-CD-05) tests.
Known-answer maps come from the synthetic generator's ground truth; corrupted maps must be REJECTED."""
import copy, os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import synth, identity_gate as ig, validator as v


def gt_map(fx):
    m = copy.deepcopy(fx['phrases'])
    for p in m:
        g = fx['gt'].get(p['index'])
        if p['type'] == 'text':
            if g:
                p['startTime'], p['endTime'] = round(g[0], 3), round(g[1], 3)
            else:
                p['startTime'], p['endTime'], p['exception'] = 0, 0, True
    return m


def transcripts_on_asset(fx):
    return [fx['transcripts'][k] if k is not None else None for k in fx['order']]


def words_of(fx):
    out = []
    for slot, k in enumerate(fx['order']):
        if k is None:
            continue
        s = fx['segments'][slot]['start']
        for c in fx['transcripts'][k]:
            toks = c['text'].split()
            for j, t in enumerate(toks):
                a = s + c['start'] + (c['end'] - c['start']) * j / len(toks)
                out.append(dict(word=t, start=a, end=a + (c['end'] - c['start']) / len(toks)))
    return out


class IdentityGate(unittest.TestCase):
    def run_gate(self, fx, prov=True, listen=True):
        return ig.gate(fx['segments'], transcripts_on_asset(fx), fx['provenance'] if prov else None,
                       fx['listening'] if listen else None, fx['phrases'])

    def test_verified_by_provenance(self):
        self.assertEqual(self.run_gate(synth.fixture('normal'), listen=False)[0], 'VERIFIED')

    def test_verified_by_offset_locked_listening(self):
        st = {self.run_gate(synth.fixture('normal', seed=s), prov=False)[0] for s in range(1, 21)}
        self.assertIn('VERIFIED', st)                       # listening CAN verify ...
        self.assertNotIn('CONTRADICTED', st)                # ... and never contradicts a correct recording

    def test_wrong_recording_never_verified_over_20_seeds(self):
        for s in range(1, 21):
            with self.subTest(seed=s):
                self.assertNotEqual(self.run_gate(synth.fixture('wrong_recording', seed=s), prov=False)[0], 'VERIFIED')

    def test_no_contradiction_is_not_verification(self):
        st, ev = self.run_gate(synth.fixture('normal'), prov=False, listen=False)
        self.assertEqual(st, 'UNVERIFIED')
        self.assertIn('text_containment', ev['supporting'])            # supporting evidence present, still UNVERIFIED

    def test_wrong_recording_same_text_same_durations_never_verified(self):
        fx = synth.fixture('wrong_recording')
        self.assertEqual([round(s['duration'], 3) for s in fx['segments']], [round(s['duration'], 3) for s in fx['segments_for_transcript']])
        for prov in (True, False):
            for listen in (True, False):
                with self.subTest(prov=prov, listen=listen):
                    self.assertIn(self.run_gate(fx, prov, listen)[0], ('CONTRADICTED', 'UNVERIFIED'))

    def test_swapped_files_not_verified(self):
        self.assertIn(self.run_gate(synth.fixture('swapped_files'))[0], ('CONTRADICTED', 'UNVERIFIED'))

    def test_missing_chapter_unverified_not_contradicted(self):
        st, ev = self.run_gate(synth.fixture('missing_chapter'))
        self.assertEqual(st, 'UNVERIFIED'); self.assertEqual(ev['segments_without_transcript'], [1])


class Validator(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fx = synth.fixture('normal'); cls.frozen = copy.deepcopy(cls.fx['phrases']); cls.good = gt_map(cls.fx); cls.words = words_of(cls.fx)

    def val(self, m, gt=True):
        return v.validate(self.frozen, m, self.words, self.fx['gt'] if gt else None)

    def test_known_answer_map_accepted(self):
        r = self.val(self.good); self.assertEqual(r['verdict'], 'ACCEPT', r)
        r = self.val(self.good, gt=False); self.assertEqual(r['verdict'], 'ACCEPT', r)

    def corrupt(self, f):
        m = copy.deepcopy(self.good); f(m); return m

    def test_global_shift_rejected(self):
        def f(m):
            for p in m:
                if p['type'] == 'text' and not p.get('exception'):
                    p['startTime'] += 3; p['endTime'] += 3
        self.assertIn('semantic', self.val(self.corrupt(f))['failed_gates'])

    def test_swapped_neighbours_rejected(self):
        def f(m):
            a, b = m[3], m[4]; a['startTime'], b['startTime'] = b['startTime'], a['startTime']; a['endTime'], b['endTime'] = b['endTime'], a['endTime']
        self.assertIn('chronology', self.val(self.corrupt(f))['failed_gates'])

    def test_monotone_shift_by_one_high_coverage_rejected(self):
        def f(m):
            T = [p for p in m if p['type'] == 'text' and not p.get('exception')]
            for a, b in zip(T, T[1:]):
                a['startTime'], a['endTime'] = b['startTime'], b['endTime']
            T[-1]['startTime'] += 5; T[-1]['endTime'] += 5
        m = self.corrupt(f)
        r = self.val(m); self.assertEqual(r['metrics']['regressions'], 0); self.assertIn('semantic', r['failed_gates'])
        r = self.val(m, gt=False); self.assertIn('semantic', r['failed_gates'])          # containment catches it without GT

    def test_identity_mutations_rejected(self):
        muts = [lambda m: m[5].__setitem__('text', m[5]['text'] + ' x'), lambda m: m.pop(7),
                lambda m: m.__setitem__(slice(5, 7), [m[6], m[5]]), lambda m: m[5].__setitem__('type', 'heading'),
                lambda m: [p.__setitem__('index', p['index'] + 1) for p in m],
                lambda m: m.insert(9, dict(m[9], text='re split'))]
        for k, f in enumerate(muts):
            with self.subTest(mutation=k):
                self.assertIn('identity', self.val(self.corrupt(f))['failed_gates'])

    def test_unreachable_phrase_rejected(self):
        def f(m):
            T = [p for p in m if p['type'] == 'text' and not p.get('exception')]
            T[5]['startTime'] = T[4]['startTime']; T[5]['endTime'] = T[4]['endTime']   # identical interval -> OBSCURED
        self.assertIn('reachability', self.val(self.corrupt(f))['failed_gates'])

    def test_refrain_misanchored_to_earlier_instance_rejected(self):
        fx = synth.fixture('refrain'); good = gt_map(fx); fr = copy.deepcopy(fx['phrases'])
        refr = [p for p in good if p['type'] == 'text' and p['text'] == synth.REFRAIN]
        refr[3]['startTime'], refr[3]['endTime'] = refr[1]['startTime'], refr[1]['endTime']
        r = v.validate(fr, good, words_of(fx), fx['gt'])
        self.assertEqual(r['verdict'], 'REJECT'); self.assertIn('chronology', r['failed_gates'])

    def test_wrong_recording_map_rejected(self):
        fx = synth.fixture('wrong_recording'); a = synth.fixture('normal')          # same seed/text; A timings
        m = gt_map(a)
        r = v.validate(copy.deepcopy(fx['phrases']), m, None, fx['gt'])
        self.assertIn('semantic', r['failed_gates'])

    def test_missing_chapter_false_timing_rejected(self):
        fx = synth.fixture('missing_chapter'); m = gt_map(fx)
        ch2 = [p for p in m if p['type'] == 'text' and 25 <= p['index'] < 50]
        t0 = ch2[0]['startTime']
        for k, p in enumerate(ch2):   # evenly interpolated, plausible-looking but wrong times
            p['startTime'] = round(t0 + k * 1.0, 3); p['endTime'] = round(t0 + k * 1.0 + 0.9, 3)
        r = v.validate(copy.deepcopy(fx['phrases']), m, words_of(fx), fx['gt'])
        self.assertIn('semantic', r['failed_gates'])

    def test_malformed_unmatched_marker_rejected(self):
        def f(m):
            T = [p for p in m if p['type'] == 'text']; T[3]['startTime'] = 5.0; T[3]['endTime'] = 5.0; T[3].pop('exception', None)
        self.assertIn('d1_d2', self.val(self.corrupt(f))['failed_gates'])

    def test_post_processing_detected(self):
        m = self.corrupt(lambda m: m[3].__setitem__('endTime', m[3]['endTime'] + 0.01))
        self.assertEqual(v.validate(self.frozen, m, self.words, self.fx['gt'], aligner_output=self.good)['gates']['no_post_processing'], False)


if __name__ == '__main__':
    unittest.main(verbosity=2)
