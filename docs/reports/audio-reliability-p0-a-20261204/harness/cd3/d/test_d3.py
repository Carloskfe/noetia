#!/usr/bin/env python3
"""NEM-027 C/D-3 — adversarial tests for identity_gate_v3 (PA-CD-11/12) and validator_v3 (PA-CD-13/14)."""
import copy, math, os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, '..', '..', 'cd2', 'd'))
import synth
import identity_gate_v3 as g
import validator_v3 as v

ISSUER = 'nem027-local-pipeline'


def on_asset(fx):
    return [fx['transcripts'][k] if k is not None else None for k in fx['order']]


def manifest_for(fx, transcripts=None):
    tr = transcripts or on_asset(fx)
    entries = [dict(segment_index=k, segment_payload_sha256=s['payload_sha'], transcript_sha256=g.transcript_sha(tr[k]))
               for k, s in enumerate(fx['segments'])]
    return dict(issuer=ISSUER, entries=entries), {ISSUER: g.manifest_digest(entries)}


def gt_map(fx):
    m = copy.deepcopy(fx['phrases'])
    for p in m:
        if p['type'] == 'text':
            gg = fx['gt'].get(p['index'])
            if gg:
                p['startTime'], p['endTime'] = round(gg[0], 3), round(gg[1], 3)
            else:
                p['startTime'], p['endTime'], p['exception'] = 0, 0, True
    return m


def dur(fx):
    return fx['segments'][-1]['start'] + fx['segments'][-1]['duration']


class Provenance(unittest.TestCase):
    def setUp(self):
        self.fx = synth.fixture('normal')

    def test_trusted_manifest_verifies(self):
        man, tr = manifest_for(self.fx)
        self.assertEqual(g.gate(self.fx['segments'], on_asset(self.fx), man, tr)[0], 'VERIFIED')

    def test_missing_hashes_not_verified(self):
        man, tr = manifest_for(self.fx)
        man['entries'][1]['transcript_sha256'] = ''
        tr = {ISSUER: g.manifest_digest(man['entries'])}
        st, ev = g.gate(self.fx['segments'], on_asset(self.fx), man, tr)
        self.assertEqual(st, 'UNVERIFIED'); self.assertEqual(ev['provenance']['status'], 'malformed_hash')

    def test_malformed_hex_not_verified(self):
        man, tr = manifest_for(self.fx)
        man['entries'][0]['segment_payload_sha256'] = 'XYZ' + man['entries'][0]['segment_payload_sha256'][3:]
        tr = {ISSUER: g.manifest_digest(man['entries'])}
        self.assertEqual(g.gate(self.fx['segments'], on_asset(self.fx), man, tr)[0], 'UNVERIFIED')

    def test_absent_equals_absent_never_verifies(self):
        segs = [dict(s, payload_sha=None) for s in self.fx['segments']]
        entries = [dict(segment_index=k, segment_payload_sha256=None, transcript_sha256=None) for k in range(len(segs))]
        st, ev = g.gate(segs, on_asset(self.fx), dict(issuer=ISSUER, entries=entries), {ISSUER: g.manifest_digest(entries)})
        self.assertNotEqual(st, 'VERIFIED')

    def test_self_asserted_provenance_ignored(self):
        man, _ = manifest_for(self.fx)
        man['issuer'] = 'transcript-file-itself'
        st, ev = g.gate(self.fx['segments'], on_asset(self.fx), man, {ISSUER: 'x' * 64})
        self.assertEqual(st, 'UNVERIFIED'); self.assertEqual(ev['provenance']['status'], 'untrusted_or_self_asserted')

    def test_unpinned_manifest_ignored(self):
        man, tr = manifest_for(self.fx)
        man['entries'][0]['transcript_sha256'] = '0' * 64                 # edited after pinning
        self.assertEqual(g.gate(self.fx['segments'], on_asset(self.fx), man, tr)[1]['provenance']['status'], 'manifest_digest_not_pinned')

    def test_substituted_transcript_contradicted(self):
        man, tr = manifest_for(self.fx)                                    # pinned for the genuine transcripts
        subst = on_asset(self.fx); subst[1] = synth.fixture('normal', seed=7)['transcripts'][1]
        st, ev = g.gate(self.fx['segments'], subst, man, tr)
        self.assertEqual(st, 'CONTRADICTED')
        self.assertIn('segment_1_transcript_differs_from_trusted_manifest', ev['contradictions'])

    def test_substituted_recording_contradicted(self):
        man, tr = manifest_for(self.fx)
        wrong = synth.fixture('wrong_recording')
        st, ev = g.gate(wrong['segments'], on_asset(self.fx), man, tr)
        self.assertEqual(st, 'CONTRADICTED')


class Listening(unittest.TestCase):
    def test_distributed_listening_can_verify_and_never_contradicts_correct(self):
        st = [g.gate(synth.fixture('normal', seed=s)['segments'], on_asset(synth.fixture('normal', seed=s)), listening=synth.fixture('normal', seed=s)['listening'])[0]
              for s in range(1, 21)]
        self.assertNotIn('CONTRADICTED', st)

    def test_duplicate_checkpoints_do_not_count(self):
        fx = synth.fixture('normal')
        cp = [c for c in fx['listening'] if fx['segments'][0]['start'] <= c['t'] < fx['segments'][0]['start'] + fx['segments'][0]['duration']][:1]
        dup = [dict(c) for c in fx['listening'] if c not in cp]
        dup += [dict(cp[0]) for _ in range(3)]                              # same checkpoint repeated
        st, ev = g.gate(fx['segments'], on_asset(fx), listening=dup)
        self.assertNotEqual(st, 'VERIFIED')
        self.assertTrue(any(c['status'] == 'duplicate_or_overlapping' for c in ev['checkpoints']))

    def test_concentrated_checkpoints_do_not_verify(self):
        fx = synth.fixture('normal')
        conc = []
        for s in fx['segments']:                                            # all checkpoints in the first third
            for q in range(4):
                t = s['start'] + 1 + q * 6.0
                words = [w for w in synth.narrate(fx['phrases'], 101)[fx['segments'].index(s)]['words'] if t <= w[1] + s['start'] <= t + 3]
                if words:
                    conc.append(dict(t=t, first_word_t=words[0][1] + s['start'], span_end=t + 3, heard=[w[0] for w in words]))
        self.assertNotEqual(g.gate(fx['segments'], on_asset(fx), listening=conc)[0], 'VERIFIED')

    def test_equal_duration_different_timing_never_verified(self):
        for s in range(1, 21):
            with self.subTest(seed=s):
                fx = synth.fixture('wrong_recording', seed=s)
                self.assertNotEqual(g.gate(fx['segments'], on_asset(fx), listening=fx['listening'])[0], 'VERIFIED')

    def test_ambiguous_refrain_checkpoint_not_counted(self):
        fx = synth.fixture('refrain')
        st, ev = g.gate(fx['segments'], on_asset(fx), listening=fx['listening'])
        self.assertTrue(any(c['status'] == 'ambiguous' for c in ev['checkpoints']), ev['checkpoints'])

    def test_scope_is_explicit(self):
        fx = synth.fixture('normal'); man, tr = manifest_for(fx)
        self.assertIn('timestamp accuracy NOT established', g.gate(fx['segments'], on_asset(fx), man, tr)[1]['scope'])


class ValidatorV3(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fx = synth.fixture('normal'); cls.frozen = copy.deepcopy(cls.fx['phrases']); cls.good = gt_map(cls.fx); cls.D = dur(cls.fx)

    def val(self, m, gate='VERIFIED', gt=True):
        return v.validate(self.frozen, m, self.D, gate, self.fx['gt'] if gt else None)

    def mut(self, f):
        m = copy.deepcopy(self.good); f(m); return m

    def test_known_answer_qualified(self):
        r = self.val(self.good); self.assertEqual((r['structural_verdict'], r['semantic_verdict']), ('ACCEPT', 'QUALIFIED'), r)

    def test_unverified_recording_never_semantically_accepted(self):
        r = self.val(self.good, gate='UNVERIFIED')
        self.assertEqual(r['structural_verdict'], 'ACCEPT'); self.assertTrue(r['semantic_verdict'].startswith('NOT ELIGIBLE'))

    def test_wrong_end_times(self):
        def f(m):
            for p in m:
                if v.timed(p):
                    p['endTime'] = round(p['endTime'] + 1.5, 3)
        r = self.val(self.mut(f))
        self.assertIn('end accuracy', r['semantic_verdict'])

    def test_chapter_mutation(self):
        for f in (lambda m: m[0].__setitem__('text', 'Capítulo 9'), lambda m: m.__setitem__(slice(0, 2), [m[1], m[0]]),
                  lambda m: m[5].__setitem__('chapter', 2), lambda m: m[5].__setitem__('index', '5')):
            with self.subTest():
                self.assertIn('identity', self.val(self.mut(f))['failed_structural'])

    def test_timestamps_beyond_eof(self):
        r = self.val(self.mut(lambda m: [p.__setitem__('endTime', self.D + 10) for p in m if v.timed(p)][-1:]))
        self.assertIn('times_valid', r['failed_structural'])

    def test_nan_and_infinite_values(self):
        for bad in (float('nan'), float('inf'), -1.0, '3.2', True):
            with self.subTest(bad=bad):
                def f(m, bad=bad):
                    p = [p for p in m if v.timed(p)][3]; p['startTime'] = bad
                self.assertEqual(self.val(self.mut(f))['structural_verdict'], 'REJECT')

    def test_invalid_exception_markers(self):
        for f in (lambda m: [p for p in m if v.timed(p)][2].__setitem__('exception', True),        # exception with real times
                  lambda m: [p for p in m if v.timed(p)][2].__setitem__('exception', 'yes'),       # non-boolean
                  lambda m: [p for p in m if v.timed(p)][2].update(startTime=4.0, endTime=4.0)):   # neither interval nor 0/0
            with self.subTest():
                self.assertEqual(self.val(self.mut(f))['structural_verdict'], 'REJECT')

    def test_artificially_small_perfect_subset_not_qualified(self):
        def f(m):
            T = [p for p in m if v.timed(p)]
            for p in T[10:]:
                p['startTime'], p['endTime'], p['exception'] = 0, 0, True
        r = self.val(self.mut(f))
        self.assertEqual(r['structural_verdict'], 'ACCEPT'); self.assertIn('legitimate coverage', r['semantic_verdict'])

    def test_timed_non_narrated_phrase(self):
        fx = synth.fixture('editorial'); m = gt_map(fx)
        ed = next(p for p in m if p['text'] == synth.EDITORIAL); ed.update(startTime=5.0, endTime=5.5); ed.pop('exception', None)
        r = v.validate(copy.deepcopy(fx['phrases']), m, dur(fx), 'VERIFIED', fx['gt'])
        self.assertTrue('timed non-narrated' in r['semantic_verdict'] or r['structural_verdict'] == 'REJECT')

    def test_post_processing_detected(self):
        m = self.mut(lambda m: [p for p in m if v.timed(p)][0].__setitem__('endTime', [p for p in m if v.timed(p)][0]['endTime'] + 0.01))
        self.assertIn('no_post_processing', v.validate(self.frozen, m, self.D, aligner_output=self.good)['failed_structural'])


if __name__ == '__main__':
    unittest.main(verbosity=2)
