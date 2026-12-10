#!/usr/bin/env python3
"""NEM-027 E-1B-P1: targeted mutation check. Each mutant re-introduces ONE specific defect into a scratch copy and
asserts that test_p1.py then FAILS. usage: mutation_check_p1.py <scratch-dir>"""
import os, shutil, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__)); W = sys.argv[1]
S, RW = 'schema_model.py', 'reconcile_watermark.py'
MUTANTS = {
    'PA-E1B-06 UUID-only FK for the progress audio bundle': [(S, "('fk_rp_audio_bundle', 'reading_progress', ('bookId', 'audioBundleId'), 'playback_bundles', 'uq_book_id', 'restrict')",
                                                               "('fk_rp_audio_bundle', 'reading_progress', ('audioBundleId',), 'playback_bundles', 'pk', 'restrict')")],
    'PA-E1B-06 bundle->map FK without phrase-set binding': [(S, "('fk_pb_map_version', 'playback_bundles', ('bookId', 'mapVersionId', 'phraseSetId'), 'sync_map_versions', 'uq_book_id_ps', 'restrict')",
                                                              "('fk_pb_map_version', 'playback_bundles', ('bookId', 'mapVersionId'), 'sync_map_versions', 'uq_book_id', 'restrict')")],
    'PA-E1B-06 UUID-only current-bundle pointer': [(S, "('fk_books_current_bundle', 'books', ('id', 'currentBundleId'), 'playback_bundles', 'uq_book_id', 'restrict')",
                                                     "('fk_books_current_bundle', 'books', ('currentBundleId',), 'playback_bundles', 'pk', 'restrict')")],
    'PA-E1B-06 UUID-only relation endpoint': [(S, "('fk_br_to', 'bundle_relations', ('bookId', 'toBundleId'), 'playback_bundles', 'uq_book_id', 'restrict')",
                                                "('fk_br_to', 'bundle_relations', ('toBundleId',), 'playback_bundles', 'pk', 'restrict')")],
    'PA-E1B-06 same-timeline trigger removed': [(S, "                if f['timelineId'] is None or f['timelineId'] != to['timelineId'] or f['phraseSetId'] != to['phraseSetId']:",
                                                  "                if False:")],
    'PA-E1B-01 legacy overwrite applied on protocol-2 record (P0 behaviour)': [(S, "        if old['legacyOnly']:\n            if old['readingRev'] >= INT_MAX:",
                                                                                "        if True:\n            if old['readingRev'] >= INT_MAX:")],
    'PA-E1B-01 revision step not enforced': [(S, "            if new[c] not in (old[c], old[c] + 1):", "            if new[c] < old[c]:")],
    'PA-E1B-01 candidate-id exhaustion in the trigger missing': [(S, "            if old['nextCandidateId'] >= INT_MAX:\n                raise Violation('trigger', 'tg_rp_candidate_id_exhausted')",
                                                                  "            if False:\n                raise Violation('trigger', 'tg_rp_candidate_id_exhausted')")],
    'PA-E1B-02 audio phrase pair not enforced': [(S, "    if (r.get('audioPhraseIndex') is None) != (r.get('audioPhraseSetId') is None):\n        out.append('ck_rp_audio_phrase_pair')",
                                                  "    if False:\n        out.append('ck_rp_audio_phrase_pair')")],
    'PA-E1B-02 audio requires a phrase (P0 all-or-none CHECK)': [(S, "    if (r.get('audioSeconds') is None) != (r.get('audioBundleId') is None):\n        out.append('ck_rp_audio_asset_pair')",
                                                                  "    if (r.get('audioSeconds') is None) != (r.get('audioBundleId') is None) or (r.get('audioSeconds') is not None and r.get('audioPhraseIndex') is None):\n        out.append('ck_rp_audio_asset_pair')")],
    'PA-E1B-04 asset key not content-addressed': [(S, "and r['assetSha256'] in r.get('assetKey', ''))", ")")],
    'PA-E1B-05 retirement guard removed': [(S, "            if old['status'] != 'retired' and new['status'] == 'retired':\n                self._retire_guard(old)",
                                             "            if False:\n                self._retire_guard(old)")],
    'PA-E1B-05 bundles deleted before progress': [(S, "            lambda: self._delete_rows('reading_progress', self.find('reading_progress', bookId=book_id)),\n            lambda: self._delete_rows('bundle_relations', self.find('bundle_relations', bookId=book_id)),\n            lambda: self._delete_rows('playback_bundles', self.find('playback_bundles', bookId=book_id)),",
                                                    "            lambda: self._delete_rows('bundle_relations', self.find('bundle_relations', bookId=book_id)),\n            lambda: self._delete_rows('playback_bundles', self.find('playback_bundles', bookId=book_id)),\n            lambda: self._delete_rows('reading_progress', self.find('reading_progress', bookId=book_id)),")],
    'PD-6 refuse without PO authorization': [(S, "    if r.get('legacyAccess') == 'refuse' and not r.get('legacyAccessAuthRef'):", "    if False:")],
    'PA-E1B-03 watermark ignored (P0 behaviour)': [(RW, "        replay = {s for s in req['final'] if s in ('reading', 'audio') and (w := self.watermark(req['device'], s)) is not None and k <= w}",
                                                     "        replay = set()")],
    'PA-E1B-03 purge removes tombstones': [(RW, "                if self.watermark(d, s) == k:\n                    keep.add((d, sess))", "                pass")],
    'PA-E1B-03 single watermark per device (not per stream)': [(RW, "        ks = [r['keys'][stream] for (d, _), r in self.retained.items() if d == device and stream in r['keys']]",
                                                                 "        ks = [k for (d, _), r in self.retained.items() if d == device for k in r['keys'].values()]")],
}
res = []
for name, edits in MUTANTS.items():
    d = os.path.join(W, 'm'); shutil.rmtree(d, ignore_errors=True)
    shutil.copytree(HERE, d, ignore=shutil.ignore_patterns('__pycache__'))
    for f, a, b in edits:
        p = os.path.join(d, f); s = open(p).read()
        assert s.count(a) == 1, (name, 'pattern not unique', s.count(a))
        open(p, 'w').write(s.replace(a, b))
    # pinned.py resolves the repository from its own location; point the scratch copy at the real repository
    pp = os.path.join(d, 'pinned.py'); s = open(pp).read()
    open(pp, 'w').write(s.replace("REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', '..', '..'))",
                                  f"REPO = {os.path.abspath(os.path.join(HERE, '..', '..', '..', '..', '..'))!r}"))
    shutil.copy(os.path.join(HERE, 'integrity_vectors.json'), d)
    r = subprocess.run([sys.executable, '-I', os.path.join(d, 'test_p1.py')], capture_output=True, text=True, timeout=600)
    killed = r.returncode != 0
    fails = sorted({l.split(' ')[1] for l in r.stderr.splitlines() if l.startswith(('FAIL:', 'ERROR:'))})
    res.append(killed)
    print(f"{'KILLED  ' if killed else 'SURVIVED'}  {name}  ({len(fails)} failing: {', '.join(fails[:3])})", flush=True)
shutil.rmtree(os.path.join(W, 'm'), ignore_errors=True)
print(f"{sum(res)}/{len(res)} mutants killed")
sys.exit(0 if all(res) else 1)
