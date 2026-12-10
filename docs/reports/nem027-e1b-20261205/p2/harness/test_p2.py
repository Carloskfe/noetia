#!/usr/bin/env python3
"""NEM-027 E-1B-P2: coherence tests of the P2 schema and of the storage-authority design, against the shared contract pinned
at PR #99. IN MEMORY ONLY: neither PostgreSQL nor MinIO is exercised. Expected values come from the mission text and the
specification, not from the models."""
import copy, json, os, re, sys, unittest

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); sys.dont_write_bytecode = True
import immutable_store as st             # noqa: E402
import pinned                            # noqa: E402
import schema_model_p2 as sm             # noqa: E402

v5 = pinned.contract(); MAX = 2147483647
with open(os.path.join(pinned.REPO, 'docs/reports/nem027-e1b-20261205/p1/harness/integrity_vectors.json')) as f:
    V = json.load(f)
ORDER = ('users', 'books', 'book_phrase_sets', 'sync_map_versions', 'playback_bundles', 'bundle_relations')
REST = ('reading_progress', 'position_candidates', 'position_reconciliations', 'fragments', 'club_discussions', 'club_sessions', 'shares')


def adapt(table, row):
    """P1 rows in P2 form. Only fields that P2 adds or moves are touched."""
    r = dict(row)
    if table == 'book_phrase_sets':
        r.setdefault('phraseCount', 200)
    if table == 'playback_bundles':
        r.setdefault('assetBucket', 'bundles'); r.setdefault('assetVersionId', 'v-' + str(r.get('id')))
    if table == 'position_reconciliations':
        r.pop('offlineSession', None)
    return r


def build():
    db = sm.DB(); fx = V['fixture']; set_of = {m['id']: m['phraseSetId'] for m in fx['sync_map_versions']}
    for t in ORDER:
        for r in fx[t]:
            db.insert(t, adapt(t, r))
    for p in fx['book_pointers']:
        db.update('books', {'id': p['id']}, dict({k: v for k, v in p.items() if k != 'id'}, currentPhraseSetId=set_of[p['currentMapVersionId']]))
    for t in REST:
        for r in fx[t]:
            db.insert(t, adapt(t, r))
    return db


def run(db, fn):
    try:
        fn(db); return 'ok'
    except sm.Violation as e:
        return e.code


class P1VectorsOnP2(unittest.TestCase):
    def test_all_53_vectors_keep_their_meaning(self):
        # A pointer to another book's map is refused by the same constraint, now carrying the phrase set as well.
        def apply(db, v):
            op = v['op']
            if op == 'insert':
                db.insert(v['table'], adapt(v['table'], dict(V['templates'].get(v['table'], {}), **v['row'])))
            elif op == 'update':
                db.update(v['table'], v['where'], v['set'])
            elif op == 'delete':
                db.delete(v['table'], **v['where'])
            elif op == 'delete_book':
                db.delete_book(v['book'], fail_after=v.get('fail_after'))
            elif op == 'delete_account':
                db.delete_account(v['user'])
            else:
                for kind, table, where, changes in v['steps']:
                    if kind == 'raw':
                        for r in db.find(table, **where):
                            r.update(changes)
                    else:
                        db.update(table, where, changes)
        self.assertEqual(len(V['vectors']), 53)
        for v in V['vectors']:
            with self.subTest(v['id'], why=v['why']):
                db = build(); code = run(db, lambda d: apply(d, v)); want = v['expect']
                self.assertTrue(code == want or (want.endswith(':*') and code.startswith(want[:-1])), f"{v['id']}: expected {want}, got {code}")
                for p in v.get('post', []):
                    if p[0] == 'count':
                        self.assertEqual(len(db.find(p[1], **p[2])), p[3], v['id'])
                    else:
                        self.assertEqual(db.one(p[0], **p[1]).get(p[2]), p[3], (v['id'], p))


class Schema(unittest.TestCase):
    def check(self, fn, want):
        db = build(); before = copy.deepcopy(db.t); got = run(db, fn); self.assertEqual(got, want)
        if want != 'ok':
            self.assertEqual(db.t, before, 'a refused statement changed something')
        return db

    def cand(self, **kw):
        return dict(V['templates']['position_candidates'], **kw)

    def test_session_identity_is_the_key(self):
        row = dict(userId='u1', bookId='A', device='d2', baseGen=0, ordinal=1)
        self.check(lambda d: d.insert('position_reconciliations', row), 'unique:position_reconciliations.pk')
        self.check(lambda d: d.insert('position_reconciliations', dict(row, ordinal=2)), 'ok')

    def test_reserved_legacy_device(self):
        r = self.cand(device='legacy', stream='reading', phraseIndex=1, phraseSetId='PA2')
        self.check(lambda d: d.insert('position_candidates', r), 'check:ck_pc_legacy')

    def test_unverified_reference_needs_no_phrase_set_row_and_is_not_verified(self):
        r = self.cand(device='d9', stream='reading', phraseIndex=9999, unverifiedPhraseSetDigest='f' * 64)
        db = self.check(lambda d: d.insert('position_candidates', r), 'ok'); self.assertEqual(len(db.find('book_phrase_sets', bookId='A')), 2)
        self.check(lambda d: d.insert('position_candidates', dict(r, phraseSetId='PA2')), 'check:ck_pc_phrase_fields')
        self.check(lambda d: d.insert('position_candidates', dict(r, unverifiedPhraseSetDigest=None, phraseSetId='f' * 64)), 'fk:fk_pc_phrase_set')

    def test_protected_record_cannot_be_demoted(self):
        self.check(lambda d: d.update('reading_progress', {'id': 'rpA'}, {'legacyOnly': True}), 'trigger:tg_rp_no_demotion')
        self.check(lambda d: d.update('reading_progress', {'id': 'rpA'}, {'legacyOnly': True, 'phraseIndex': 3}), 'trigger:tg_rp_no_demotion')

    def test_identity_and_audio_change_only_with_their_revision(self):
        self.check(lambda d: d.update('reading_progress', {'id': 'rpA'}, {'readingPhraseSetId': None}), 'trigger:tg_rp_reading_identity')
        self.check(lambda d: d.update('reading_progress', {'id': 'rpA'}, {'audioSeconds': 1.0}), 'trigger:tg_rp_audio_rev')
        self.check(lambda d: d.update('reading_progress', {'id': 'rpA'}, {'audioSeconds': 1.0, 'audioRev': 3}), 'ok')

    def test_invalid_legacy_values_are_refused_whole(self):
        for v in (-1, MAX + 1, 1.5, None):
            for row in ('rpA', 'rpB'):
                db = build(); before = copy.deepcopy(db.t)
                self.assertNotEqual(run(db, lambda d: d.update('reading_progress', {'id': row}, {'phraseIndex': v})), 'ok'); self.assertEqual(db.t, before)

    def test_diverted_legacy_write_keeps_everything_protected(self):
        db = self.check(lambda d: d.update('reading_progress', {'id': 'rpA'}, {'phraseIndex': 5}), 'ok')
        old, new = build().one('reading_progress', id='rpA'), db.one('reading_progress', id='rpA')
        self.assertEqual({k for k in old if old[k] != new[k]}, {'nextCandidateId'})
        c = db.one('position_candidates', bookId='A', device='legacy'); self.assertEqual((c['phraseIndex'], c['phraseSetId'], c['unverifiedPhraseSetDigest']), (5, None, None))

    def test_text_only_book_has_reading_authority_without_audio(self):
        def text_only(d):
            d.insert('books', dict(id='T', legacyAccess='serve')); d.insert('sync_maps', dict(id='sm', bookId='T', phrases='one'))
            d.insert('book_phrase_sets', dict(bookId='T', phraseSetId='PT', phraseCount=10)); d.update('books', {'id': 'T'}, {'currentPhraseSetId': 'PT'})
        db = self.check(text_only, 'ok'); self.assertIsNone(db.one('books', id='T').get('currentMapVersionId'))
        self.assertEqual(run(db, lambda d: d.update('books', {'id': 'T'}, {'currentPhraseSetId': 'PA1'})), 'fk:fk_books_current_phrase_set')
        db.update('sync_maps', {'id': 'sm'}, {'phrases': 'two'}); self.assertIsNone(db.one('books', id='T')['currentPhraseSetId'])   # fails closed

    def test_replacing_or_deleting_the_unversioned_map_withdraws_identity_only_without_a_version(self):
        db = build(); db.insert('sync_maps', dict(id='a', bookId='A', phrases='x')); db.update('sync_maps', {'id': 'a'}, {'phrases': 'y'})
        self.assertEqual(db.one('books', id='A')['currentPhraseSetId'], 'PA2')           # immutable version is authoritative
        db = build(); db.insert('books', dict(id='T', legacyAccess='serve')); db.insert('sync_maps', dict(id='t', bookId='T', phrases='x'))
        db.insert('book_phrase_sets', dict(bookId='T', phraseSetId='PT', phraseCount=1)); db.update('books', {'id': 'T'}, {'currentPhraseSetId': 'PT'})
        db.delete('sync_maps', bookId='T'); self.assertIsNone(db.one('books', id='T')['currentPhraseSetId'])

    def test_map_and_phrase_set_pointers_agree(self):
        self.check(lambda d: d.update('books', {'id': 'A'}, {'currentPhraseSetId': 'PA1'}), 'fk:fk_books_current_map')
        self.check(lambda d: d.update('books', {'id': 'A'}, {'currentPhraseSetId': None}), 'check:ck_books_map_requires_phrase_set')

    def test_phrase_sets_are_immutable_and_not_empty(self):
        self.check(lambda d: d.update('book_phrase_sets', {'bookId': 'A', 'phraseSetId': 'PA1'}, {'phraseCount': 5}), 'trigger:tg_bps_immutable')
        self.check(lambda d: d.insert('book_phrase_sets', dict(bookId='A', phraseSetId='E', phraseCount=0)), 'check:ck_bps_phrase_count')

    def test_bundle_needs_a_real_object_version(self):
        base = dict(V['templates']['playback_bundles'], id='N', bookId='A', mapVersionId='MA1', phraseSetId='PA1', assetBucket='bundles')
        for v in (None, '', 'null'):
            self.check(lambda d: d.insert('playback_bundles', dict(base, assetVersionId=v)), 'check:ck_pb_asset_version')
        self.check(lambda d: d.insert('playback_bundles', dict(base, assetVersionId='3f2a')), 'ok')
        for change in ({'assetVersionId': 'x'}, {'assetBucket': 'audio'}):
            self.check(lambda d: d.update('playback_bundles', {'id': 'BA1'}, change), 'trigger:tg_pb_immutable')

    def test_interrupted_book_deletion_restores_every_pointer(self):
        for step in range(9):
            self.check(lambda d: d.delete_book('A', fail_after=step), f'interrupted:step{step}')


class ContractAndSchemaAgree(unittest.TestCase):
    """Everything the shared contract can store must be representable, and what it refuses must not be needed."""

    def test_every_candidate_the_contract_creates_is_storable(self):
        me = v5.Session('u1', {'A'}); r = v5.Record('u1', 'A', {'PA1': 200, 'PA2': 200}, 'PA2', {
            'BA1': dict(duration=900, phrase_set='PA1'), 'BA2': dict(duration=905, phrase_set='PA2'), 'BA3': dict(duration=900, phrase_set='PA1', retired=True)}, 40)
        r.claim(me, 'd1', 'i', 0); R = lambda i, ps: dict(phraseIndex=i, phraseSet=ps); A = lambda b, i=None, ps=None: dict(phraseIndex=i, phraseSet=ps, seconds=10, bundle=b)
        cases = [('c1', {'reading': R(1, 'PA2')}), ('c2', {'reading': R(1, 'PA1')}), ('c3', {'reading': R(9999, 'f' * 64)}), ('c4', {'audio': A('BA2')}),
                 ('c5', {'audio': A('BA1', 5, 'PA1')}), ('c6', {'audio': A('BA2', 7, 'e' * 64)}), ('c7', {'audio': A('BA3')}), ('c8', {'reading': R(3, 'PA2'), 'audio': A('BA2', 3, 'PA2')})]
        for dev, final in cases:
            self.assertEqual(r.reconcile(me, dict(device=dev, instance='i', base_gen=1, ordinal=1, base={s: 0 for s in final}, final=final), 0)[0], 'DONE')
        r.legacy_write(me, 8); db = build(); db.delete('position_candidates', bookId='A'); self.assertEqual(len(r.cands), 10)
        for (dev, stream), c in r.cands.items():
            p, k = c['position'], c['key'] or (None,) * 3
            db.insert('position_candidates', dict(
                userId='u1', bookId='A', device=dev, stream=stream, candidateId=c['id'], candidateRev=c['rev'], keyGen=k[0], keyOrdinal=k[1], keySeq=k[2], source=c['source'],
                phraseIndex=p['phraseIndex'], phraseSetId=p['phraseSet'] if c['identity'] in ('qualified', 'known_other') else None,
                unverifiedPhraseSetDigest=p['phraseSet'] if c['identity'] == 'unverified' else None, seconds=p.get('seconds'), bundleId=p.get('bundle')))
        for (dev, key), row in r.rows.items():
            db.insert('position_reconciliations', dict(userId='u1', bookId='A', device=dev, baseGen=key[0], ordinal=key[1]))

    def test_same_limits(self):
        self.assertEqual(v5.INT_MAX, sm.INT_MAX); self.assertEqual(v5.LEGACY_DEVICE, 'legacy')
        self.assertTrue(re.fullmatch(r'[0-9a-f]{40}', pinned.R3_COMMIT))


class Storage(unittest.TestCase):
    OLD, NEW = b'original audio bytes', b'REPLACED audio bytes'

    def store(self, versioned=True, lock=None):
        s = st.Store(); s.b = {'audio': st.Bucket(), 'bundles': st.Bucket(versioned, lock)}; return s

    def url(self, s, b, who='api'):
        return s.presign(who, b['assetBucket'], b['assetKey'], b['assetVersionId'])

    def test_today_one_overwrite_changes_a_url_already_handed_out(self):
        s = self.store(); s.put('ingestion', 'audio', 'books/x-audio.mp3', self.OLD); u = s.presign('api', 'audio', 'books/x-audio.mp3')
        self.assertEqual(u(0, 4), self.OLD[:4]); s.put('ingestion', 'audio', 'books/x-audio.mp3', self.NEW)
        self.assertEqual(u(), self.NEW); self.assertNotEqual(u(0, 8), self.OLD[:8])       # mid-listening, between two ranges

    def test_a_content_addressed_key_alone_does_not_prevent_it(self):
        s = self.store(versioned=False); s.put(st.ROOT, 'bundles', 'sha256-abc.mp3', self.OLD); u = s.presign(st.ROOT, 'bundles', 'sha256-abc.mp3')
        s.put(st.ROOT, 'bundles', 'sha256-abc.mp3', self.NEW); self.assertEqual(u(), self.NEW)

    def test_publication_refuses_an_unversioned_bucket(self):
        with self.assertRaises(ValueError):
            st.publish(self.store(versioned=False), 'A', self.OLD)

    def test_a_pinned_version_never_returns_other_bytes(self):
        s = self.store(); b = st.publish(s, 'A', self.OLD); u = self.url(s, b); self.assertEqual(u(3, 9), self.OLD[3:9])
        for who in ('publisher', st.ROOT):                                                # even root can only add a version
            s.put(who, b['assetBucket'], b['assetKey'], self.NEW); self.assertEqual(u(), self.OLD); self.assertEqual(u(3, 9), self.OLD[3:9])

    def test_no_application_identity_can_write_delete_or_reconfigure(self):
        s = self.store(); b = st.publish(s, 'A', self.OLD)
        for who in ('api', 'ingestion', 'auditor'):
            with self.assertRaises(st.Denied):
                s.put(who, 'bundles', b['assetKey'], self.NEW)
        for who in st.POLICY:
            with self.assertRaises(st.Denied):
                s.delete_version(who, 'bundles', b['assetKey'], b['assetVersionId'])
            with self.assertRaises(st.Denied):
                s.suspend_versioning(who, 'bundles')
        with self.assertRaises(st.Denied):
            s.presign('ingestion', 'bundles', b['assetKey'], b['assetVersionId'])
        with self.assertRaises(st.Denied):
            s.presign('api', 'bundles', b['assetKey'])                                    # unpinned retrieval is not even allowed

    def test_publishing_the_same_key_twice_is_refused(self):
        s = self.store(); st.publish(s, 'A', self.OLD)
        with self.assertRaises(st.Denied):
            st.publish(s, 'A', self.OLD)

    def test_a_missing_version_fails_visibly_instead_of_substituting(self):
        s = self.store(); b = st.publish(s, 'A', self.OLD); u = self.url(s, b); s.put(st.ROOT, 'bundles', b['assetKey'], self.NEW)
        s.delete_version(st.ROOT, 'bundles', b['assetKey'], b['assetVersionId'])          # the remaining root boundary: loss, not substitution
        with self.assertRaises(KeyError):
            u()

    def test_lock_modes_and_the_root_boundary(self):
        for mode, bypass, survives in (('GOVERNANCE', False, True), ('GOVERNANCE', True, False), ('COMPLIANCE', True, True)):
            s = self.store(lock=dict(mode=mode, seconds=100)); b = st.publish(s, 'A', self.OLD)
            try:
                s.delete_version(st.ROOT, 'bundles', b['assetKey'], b['assetVersionId'], bypass=bypass); gone = True
            except st.Denied:
                gone = False
            self.assertEqual(gone, not survives, (mode, bypass))
            with self.assertRaises(st.Denied):
                s.suspend_versioning(st.ROOT, 'bundles')
        s.now = 101; s.delete_version(st.ROOT, 'bundles', b['assetKey'], b['assetVersionId'])          # a finite lock ends

    def test_version_null_is_never_acceptable(self):
        s = self.store(versioned=False); v = s.put(st.ROOT, 'bundles', 'k', self.OLD); self.assertEqual(v, 'null')
        u = s.presign(st.ROOT, 'bundles', 'k', 'null'); s.put(st.ROOT, 'bundles', 'k', self.NEW); self.assertEqual(u(), self.NEW)


if __name__ == '__main__':
    unittest.main(verbosity=2)
