#!/usr/bin/env python3
"""NEM-027 E-1B-P1: in-memory constraint model of the PROPOSED P1 schema (../08-schema-p1.md).

PURPOSE: execute the cross-book, audio-only, rollback-protection and deletion vectors against the constraint set
exactly as specified, to show the specification is internally coherent.

NOT DATABASE QUALIFICATION. This model is single-threaded and uses no locks, no MVCC, no PostgreSQL RI-trigger
ordering and no deferred checks. Composite foreign keys follow MATCH SIMPLE, as PostgreSQL's default does: if any
referencing column is NULL, the row is not checked. Every statement is atomic (all-or-nothing), mimicking one
statement inside a transaction. Real PostgreSQL 16 behaviour is qualified by E-1B-I1 (../14-future-mission-i1.md).
"""
import copy, math

INT_MAX = 2 ** 31 - 1


class Violation(Exception):
    def __init__(self, kind, name):
        super().__init__(f'{kind}:{name}'); self.code = f'{kind}:{name}'


def fin(x):
    return type(x) in (int, float) and math.isfinite(x)


def i4(x, lo=0):
    return type(x) is int and lo <= x <= INT_MAX


# ── keys: table -> {name: columns}; every FK target must be one of these ──
UNIQUE = {
    'books': {'pk': ('id',)},
    'book_phrase_sets': {'pk': ('bookId', 'phraseSetId')},
    'sync_map_versions': {'pk': ('id',), 'uq_book_id': ('bookId', 'id'), 'uq_book_id_ps': ('bookId', 'id', 'phraseSetId'),
                          'uq_book_sha': ('bookId', 'mapSha256')},
    'playback_bundles': {'pk': ('id',), 'uq_book_id': ('bookId', 'id'), 'uq_book_id_ps': ('bookId', 'id', 'phraseSetId'),
                         'uq_book_asset_map': ('bookId', 'assetSha256', 'mapVersionId')},
    'bundle_relations': {'pk': ('bookId', 'fromBundleId', 'toBundleId'), 'uq_relation_sha': ('relationSha256',)},
    'reading_progress': {'pk': ('id',), 'uq_user_book': ('userId', 'bookId')},
    'position_candidates': {'pk': ('userId', 'bookId', 'device', 'stream'), 'uq_cand_id': ('userId', 'bookId', 'candidateId')},
    'position_reconciliations': {'pk': ('userId', 'bookId', 'device', 'offlineSession')},
    'users': {'pk': ('id',)},
    'fragments': {'pk': ('id',)}, 'club_discussions': {'pk': ('id',)}, 'club_sessions': {'pk': ('id',)}, 'shares': {'pk': ('id',)},
}

# (name, child, child_cols, parent, parent_key, on_delete)   on_delete in {'restrict', 'cascade'}
FKS = [
    ('fk_bps_book', 'book_phrase_sets', ('bookId',), 'books', 'pk', 'restrict'),
    ('fk_smv_book', 'sync_map_versions', ('bookId',), 'books', 'pk', 'restrict'),
    ('fk_smv_phrase_set', 'sync_map_versions', ('bookId', 'phraseSetId'), 'book_phrase_sets', 'pk', 'restrict'),
    ('fk_pb_book', 'playback_bundles', ('bookId',), 'books', 'pk', 'restrict'),
    ('fk_pb_map_version', 'playback_bundles', ('bookId', 'mapVersionId', 'phraseSetId'), 'sync_map_versions', 'uq_book_id_ps', 'restrict'),
    ('fk_br_from', 'bundle_relations', ('bookId', 'fromBundleId'), 'playback_bundles', 'uq_book_id', 'restrict'),
    ('fk_br_to', 'bundle_relations', ('bookId', 'toBundleId'), 'playback_bundles', 'uq_book_id', 'restrict'),
    ('fk_books_current_bundle', 'books', ('id', 'currentBundleId'), 'playback_bundles', 'uq_book_id', 'restrict'),
    ('fk_books_current_map', 'books', ('id', 'currentMapVersionId'), 'sync_map_versions', 'uq_book_id', 'restrict'),
    ('fk_books_legacy_bundle', 'books', ('id', 'legacyBundleId'), 'playback_bundles', 'uq_book_id', 'restrict'),
    # existing (main @ 8f2f294): CASCADE from books / users
    ('fk_rp_user', 'reading_progress', ('userId',), 'users', 'pk', 'cascade'),
    ('fk_rp_book', 'reading_progress', ('bookId',), 'books', 'pk', 'cascade'),
    ('fk_rp_audio_bundle', 'reading_progress', ('bookId', 'audioBundleId'), 'playback_bundles', 'uq_book_id', 'restrict'),
    ('fk_rp_audio_phrase_set', 'reading_progress', ('bookId', 'audioBundleId', 'audioPhraseSetId'), 'playback_bundles', 'uq_book_id_ps', 'restrict'),
    ('fk_rp_reading_phrase_set', 'reading_progress', ('bookId', 'readingPhraseSetId'), 'book_phrase_sets', 'pk', 'restrict'),
    ('fk_pc_record', 'position_candidates', ('userId', 'bookId'), 'reading_progress', 'uq_user_book', 'cascade'),
    ('fk_pc_bundle', 'position_candidates', ('bookId', 'bundleId'), 'playback_bundles', 'uq_book_id', 'restrict'),
    ('fk_pc_bundle_phrase_set', 'position_candidates', ('bookId', 'bundleId', 'phraseSetId'), 'playback_bundles', 'uq_book_id_ps', 'restrict'),
    ('fk_pc_phrase_set', 'position_candidates', ('bookId', 'phraseSetId'), 'book_phrase_sets', 'pk', 'restrict'),
    ('fk_pr_record', 'position_reconciliations', ('userId', 'bookId'), 'reading_progress', 'uq_user_book', 'cascade'),
    ('fk_frag_user', 'fragments', ('userId',), 'users', 'pk', 'cascade'),
    ('fk_frag_book', 'fragments', ('bookId',), 'books', 'pk', 'cascade'),
    ('fk_cd_book', 'club_discussions', ('bookId',), 'books', 'pk', 'cascade'),
    ('fk_cs_book', 'club_sessions', ('bookId',), 'books', 'pk', 'cascade'),
    # shares: NO foreign keys (existing, migration 1748300000065)
]


def _checks_rp(r):
    out = []
    if (r.get('audioSeconds') is None) != (r.get('audioBundleId') is None):
        out.append('ck_rp_audio_asset_pair')
    if (r.get('audioPhraseIndex') is None) != (r.get('audioPhraseSetId') is None):
        out.append('ck_rp_audio_phrase_pair')
    if r.get('audioPhraseIndex') is not None and r.get('audioSeconds') is None:
        out.append('ck_rp_audio_phrase_requires_seconds')
    if r.get('audioSeconds') is not None and not (fin(r['audioSeconds']) and r['audioSeconds'] >= 0):
        out.append('ck_rp_audio_seconds_finite')
    for c, lo in (('phraseIndex', 0), ('readingRev', 0), ('readingSeq', 0), ('audioRev', 0), ('audioSeq', 0), ('gen', 0), ('nextCandidateId', 1)):
        if not i4(r.get(c), lo):
            out.append('ck_rp_int4_' + c)
    if r.get('audioPhraseIndex') is not None and not i4(r['audioPhraseIndex']):
        out.append('ck_rp_int4_audioPhraseIndex')
    if (r.get('gen') == 0) != (r.get('ownerDevice') is None) or (r.get('ownerDevice') is None) != (r.get('ownerInstance') is None):
        out.append('ck_rp_owner')
    return out


def _checks_pc(r):
    out = []
    audio = r['stream'] == 'audio'
    if r['stream'] not in ('reading', 'audio'):
        out.append('ck_pc_stream')
    if audio != (r.get('seconds') is not None) or audio != (r.get('bundleId') is not None):
        out.append('ck_pc_audio_columns')
    if r.get('seconds') is not None and not (fin(r['seconds']) and r['seconds'] >= 0):
        out.append('ck_pc_seconds_finite')
    if r.get('phraseIndex') is None:
        if not audio or r.get('phraseSetId') is not None or r.get('unverifiedPhraseSetDigest') is not None:
            out.append('ck_pc_phrase_fields')
    elif r.get('phraseSetId') is not None and r.get('unverifiedPhraseSetDigest') is not None:
        out.append('ck_pc_phrase_fields')
    elif r['source'] != 'legacy_after_protocol2' and r.get('phraseSetId') is None and r.get('unverifiedPhraseSetDigest') is None:
        out.append('ck_pc_phrase_fields')
    if r['source'] == 'legacy_after_protocol2' and (r['stream'] != 'reading' or r['device'] != 'legacy' or r.get('keyGen') is not None):
        out.append('ck_pc_legacy')
    for c in ('candidateId', 'candidateRev'):
        if not i4(r.get(c), 1):
            out.append('ck_pc_int4_' + c)
    for c in ('keyGen', 'keyOrdinal', 'keySeq', 'phraseIndex'):
        if r.get(c) is not None and not i4(r[c]):
            out.append('ck_pc_int4_' + c)
    return out


def _checks_pb(r):
    out = []
    if not (isinstance(r.get('assetSha256'), str) and len(r['assetSha256']) == 64 and r['assetSha256'] in r.get('assetKey', '')):
        out.append('ck_pb_content_addressed_key')
    if not (fin(r.get('qualifiedDurationS')) and r['qualifiedDurationS'] > 0):
        out.append('ck_pb_duration')
    if r.get('status') not in ('draft', 'active', 'retired') or (r['status'] == 'retired') != (r.get('retiredAt') is not None):
        out.append('ck_pb_status')
    return out


def _checks_books(r):
    out = []
    if r.get('legacyAccess', 'serve') not in ('serve', 'refuse'):
        out.append('ck_books_legacy_access')
    if r.get('legacyAccess') == 'refuse' and not r.get('legacyAccessAuthRef'):
        out.append('ck_books_refuse_requires_po_authorization')
    return out


def _checks_br(r):
    out = []
    if r['fromBundleId'] == r['toBundleId']:
        out.append('ck_br_distinct')
    if r['kind'] not in ('same_timeline', 'phrase_mapping') or (r['kind'] == 'phrase_mapping') != (r.get('mapping') is not None):
        out.append('ck_br_kind_mapping')
    return out


def _checks_rec(r):
    return [] if (i4(r.get('baseGen')) and i4(r.get('ordinal'), 1)) else ['ck_pr_int4']


CHECKS = {'reading_progress': _checks_rp, 'position_candidates': _checks_pc, 'playback_bundles': _checks_pb,
          'books': _checks_books, 'bundle_relations': _checks_br, 'position_reconciliations': _checks_rec}


class DB:
    def __init__(self):
        self.t = {name: [] for name in UNIQUE}

    # ── helpers ──
    def find(self, table, **eq):
        return [r for r in self.t[table] if all(r.get(k) == v for k, v in eq.items())]

    def one(self, table, **eq):
        rows = self.find(table, **eq)
        return rows[0] if rows else None

    def _key_exists(self, table, key, values):
        cols = UNIQUE[table][key]
        return any(tuple(r.get(c) for c in cols) == values for r in self.t[table])

    def _validate_all(self):
        for table, rows in self.t.items():
            for key, cols in UNIQUE[table].items():
                seen = set()
                for r in rows:
                    v = tuple(r.get(c) for c in cols)
                    if any(x is None for x in v):
                        continue
                    if v in seen:
                        raise Violation('unique', f'{table}.{key}')
                    seen.add(v)
            chk = CHECKS.get(table)
            for r in rows:
                if chk:
                    bad = chk(r)
                    if bad:
                        raise Violation('check', bad[0])
        for name, child, cols, parent, pkey, _ in FKS:
            for r in self.t[child]:
                v = tuple(r.get(c) for c in cols)
                if any(x is None for x in v):           # MATCH SIMPLE
                    continue
                if not self._key_exists(parent, pkey, v):
                    raise Violation('fk', name)
        self._trigger_consistency()

    def _trigger_consistency(self):
        for b in self.t['books']:
            if b.get('currentBundleId') is not None:
                pb = self.one('playback_bundles', id=b['currentBundleId'])
                if pb['status'] != 'active' or pb['mapVersionId'] != b.get('currentMapVersionId'):
                    raise Violation('trigger', 'tg_books_current_pointer')
        for rel in self.t['bundle_relations']:
            if rel['kind'] == 'same_timeline':
                f, to = self.one('playback_bundles', id=rel['fromBundleId']), self.one('playback_bundles', id=rel['toBundleId'])
                if f['timelineId'] is None or f['timelineId'] != to['timelineId'] or f['phraseSetId'] != to['phraseSetId']:
                    raise Violation('trigger', 'tg_br_same_timeline')

    def _atomic(self, fn):
        snap = copy.deepcopy(self.t)
        try:
            fn(); self._validate_all()
        except Violation:
            self.t = snap; raise

    # ── statements ──
    def insert(self, table, row):
        def f():
            self.t[table].append(dict(row))
        self._atomic(f)

    def update(self, table, where, changes):
        def f():
            rows = self.find(table, **where)
            for r in rows:
                old = dict(r); new = dict(r); new.update(changes)
                new = self._before_update(table, old, new)
                r.clear(); r.update(new)
        self._atomic(f)

    def delete(self, table, **where):
        """DELETE with the declared referential actions (RESTRICT checked on every row removed, incl. cascaded)."""
        def f():
            self._delete_rows(table, self.find(table, **where))
        self._atomic(f)

    def _delete_rows(self, table, rows):
        if not rows:
            return
        ids = [id(r) for r in rows]
        self.t[table] = [r for r in self.t[table] if id(r) not in ids]
        for name, child, cols, parent, pkey, action in FKS:
            if parent != table:
                continue
            pcols = UNIQUE[parent][pkey]
            gone = {tuple(r.get(c) for c in pcols) for r in rows}
            refs = [r for r in self.t[child] if tuple(r.get(c) for c in cols) in gone and not any(r.get(c) is None for c in cols)]
            if not refs:
                continue
            if action == 'restrict':
                raise Violation('restrict', name)
            self._delete_rows(child, refs)

    # ── triggers ──
    def _before_update(self, table, old, new):
        if table == 'playback_bundles':
            frozen = set(old) - {'status', 'retiredAt'}
            if any(old.get(k) != new.get(k) for k in frozen):
                raise Violation('trigger', 'tg_pb_immutable')
            if old['status'] != 'retired' and new['status'] == 'retired':
                self._retire_guard(old)
        if table == 'bundle_relations' and old != new:
            raise Violation('trigger', 'tg_br_immutable')
        if table == 'sync_map_versions' and old != new:
            raise Violation('trigger', 'tg_smv_immutable')
        if table == 'reading_progress':
            new = self._protect_progress(old, new)
        return new

    def _retire_guard(self, b):
        refs = (self.find('books', currentBundleId=b['id']) or self.find('books', legacyBundleId=b['id'])
                or self.find('reading_progress', audioBundleId=b['id']) or self.find('position_candidates', bundleId=b['id'])
                or [r for r in self.t['bundle_relations'] if b['id'] in (r['fromBundleId'], r['toBundleId'])])
        if refs:
            raise Violation('trigger', 'tg_pb_retire_referenced')

    def _protect_progress(self, old, new):
        """tg_rp_protect (PA-E1B-01), BEFORE UPDATE on reading_progress."""
        for c in ('readingRev', 'audioRev'):
            if new[c] not in (old[c], old[c] + 1):
                raise Violation('trigger', 'tg_rp_rev_step')
        if new['gen'] < old['gen'] or new['nextCandidateId'] < old['nextCandidateId']:
            raise Violation('trigger', 'tg_rp_monotonic')
        legacy_style = new['phraseIndex'] != old['phraseIndex'] and new['readingRev'] == old['readingRev']
        if not legacy_style:
            return new
        if old['legacyOnly']:
            if old['readingRev'] >= INT_MAX:
                raise Violation('trigger', 'tg_rp_reading_rev_exhausted')
            new['readingRev'] = old['readingRev'] + 1; new['readingPhraseSetId'] = None
            return new
        # protocol-2 record: divert the legacy value into the ('legacy', 'reading') candidate; keep the protected position
        slot = self.one('position_candidates', userId=old['userId'], bookId=old['bookId'], device='legacy', stream='reading')
        if slot is None:
            if old['nextCandidateId'] >= INT_MAX:
                raise Violation('trigger', 'tg_rp_candidate_id_exhausted')
            self.t['position_candidates'].append(dict(
                userId=old['userId'], bookId=old['bookId'], device='legacy', stream='reading', candidateId=old['nextCandidateId'],
                candidateRev=1, keyGen=None, keyOrdinal=None, keySeq=None, source='legacy_after_protocol2',
                phraseIndex=new['phraseIndex'], phraseSetId=None, unverifiedPhraseSetDigest=None, seconds=None, bundleId=None))
            new['nextCandidateId'] = old['nextCandidateId'] + 1
        else:
            if slot['candidateRev'] >= INT_MAX:
                raise Violation('trigger', 'tg_rp_candidate_rev_exhausted')
            slot['candidateRev'] += 1; slot['phraseIndex'] = new['phraseIndex']
        new['phraseIndex'] = old['phraseIndex']
        return new

    # ── procedures (explicit, transactional) ──
    def delete_book(self, book_id, fail_after=None):
        """Explicit deletion order (09-integrity-deletion.md §3). `fail_after` simulates an interruption."""
        steps = [
            lambda: self.update('books', {'id': book_id}, {'currentBundleId': None, 'currentMapVersionId': None, 'legacyBundleId': None}),
            lambda: self._delete_rows('position_candidates', self.find('position_candidates', bookId=book_id)),
            lambda: self._delete_rows('position_reconciliations', self.find('position_reconciliations', bookId=book_id)),
            lambda: self._delete_rows('reading_progress', self.find('reading_progress', bookId=book_id)),
            lambda: self._delete_rows('bundle_relations', self.find('bundle_relations', bookId=book_id)),
            lambda: self._delete_rows('playback_bundles', self.find('playback_bundles', bookId=book_id)),
            lambda: self._delete_rows('sync_map_versions', self.find('sync_map_versions', bookId=book_id)),
            lambda: self._delete_rows('book_phrase_sets', self.find('book_phrase_sets', bookId=book_id)),
            lambda: self._delete_rows('books', self.find('books', id=book_id)),   # existing CASCADE: fragments, clubs, sync_maps
        ]

        def run():
            for n, s in enumerate(steps):
                if fail_after is not None and n == fail_after:
                    raise Violation('interrupted', f'step{n}')
                s()
        self._atomic(run)

    def delete_account(self, user_id):
        def run():
            for t in ('position_candidates', 'position_reconciliations'):
                self._delete_rows(t, self.find(t, userId=user_id))
            self._delete_rows('users', self.find('users', id=user_id))       # CASCADE: reading_progress, fragments
        self._atomic(run)
