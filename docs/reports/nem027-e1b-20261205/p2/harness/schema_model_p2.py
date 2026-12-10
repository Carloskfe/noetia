#!/usr/bin/env python3
"""NEM-027 E-1B-P2: in-memory constraint model of the proposed P2 schema (../08-schema-p2.md), as explicit changes to the
unchanged P1 model. Coherence only: NOT PostgreSQL, no locks, no MVCC, no real trigger ordering."""
import pinned

p1 = pinned.p1_schema()
Violation, INT_MAX = p1.Violation, p1.INT_MAX

# ── keys ──
p1.UNIQUE['position_reconciliations'] = {'pk': ('userId', 'bookId', 'device', 'baseGen', 'ordinal')}     # the session IS its key
p1.UNIQUE['sync_maps'] = {'pk': ('id',), 'uq_book': ('bookId',)}                                         # existing table
p1.FKS[:] = [f for f in p1.FKS if f[0] != 'fk_books_current_map'] + [
    ('fk_books_current_phrase_set', 'books', ('id', 'currentPhraseSetId'), 'book_phrase_sets', 'pk', 'restrict'),
    ('fk_books_current_map', 'books', ('id', 'currentMapVersionId', 'currentPhraseSetId'), 'sync_map_versions', 'uq_book_id_ps', 'restrict'),
    ('fk_sm_book', 'sync_maps', ('bookId',), 'books', 'pk', 'cascade')]

# ── checks ──
_books, _pb, _pc, _rec = (p1.CHECKS[t] for t in ('books', 'playback_bundles', 'position_candidates', 'position_reconciliations'))


def books(r):
    return _books(r) + (['ck_books_map_requires_phrase_set'] if r.get('currentMapVersionId') and not r.get('currentPhraseSetId') else [])


def bundles(r):
    v = r.get('assetVersionId')
    out = [] if type(v) is str and v not in ('', 'null') else ['ck_pb_asset_version']
    return out + ([] if r.get('assetBucket') else ['ck_pb_asset_bucket']) + _pb(r)


def candidates(r):
    return (['ck_pc_legacy'] if (r['device'] == 'legacy') != (r['source'] == 'legacy_after_protocol2') else []) + _pc(r)


def phrase_sets(r):
    return [] if p1.i4(r.get('phraseCount'), 1) else ['ck_bps_phrase_count']


p1.CHECKS.update(books=books, playback_bundles=bundles, position_candidates=candidates, book_phrase_sets=phrase_sets)

AUDIO = ('audioSeconds', 'audioBundleId', 'audioPhraseIndex', 'audioPhraseSetId')


class DB(p1.DB):
    def _before_update(self, table, old, new):
        if table == 'book_phrase_sets' and old != new:
            raise Violation('trigger', 'tg_bps_immutable')
        new = super()._before_update(table, old, new)
        if table == 'sync_maps' and old.get('phrases') != new.get('phrases'):
            self._phrases_changed(new['bookId'])
        return new

    def _delete_rows(self, table, rows):
        if table == 'sync_maps':
            for r in rows:
                self._phrases_changed(r['bookId'])
        super()._delete_rows(table, rows)

    def _phrases_changed(self, book_id):
        """tg_sm_phrases: an unversioned map changed, so the identity derived from it is no longer established."""
        b = self.one('books', id=book_id)
        if b and not b.get('currentMapVersionId'):
            b['currentPhraseSetId'] = None

    def _protect_progress(self, old, new):
        """tg_rp_protect, P2: P1's rules plus no demotion, and no silent change of identity or audio."""
        if new['legacyOnly'] and not old['legacyOnly']:
            raise Violation('trigger', 'tg_rp_no_demotion')
        if new['audioRev'] == old['audioRev'] and any(new.get(c) != old.get(c) for c in AUDIO):
            raise Violation('trigger', 'tg_rp_audio_rev')
        if new['readingRev'] == old['readingRev'] and new.get('readingPhraseSetId') != old.get('readingPhraseSetId'):
            raise Violation('trigger', 'tg_rp_reading_identity')
        return super()._protect_progress(old, new)

    def delete_book(self, book_id, fail_after=None):
        snap = {k: [dict(r) for r in v] for k, v in self.t.items()}
        try:
            for r in self.find('books', id=book_id):                    # step 1, extended: all four pointers
                r['currentPhraseSetId'] = None; r['currentMapVersionId'] = None; r['currentBundleId'] = None
            super().delete_book(book_id, fail_after)
        except Violation:
            self.t = snap; raise
