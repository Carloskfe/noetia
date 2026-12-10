#!/usr/bin/env python3
"""NEM-027 E-1B-P2 mutation check: one defect at a time in a scratch copy; test_p2.py must then fail.
usage: mutation_check_p2.py <scratch dir>"""
import os, re, shutil, subprocess, sys
import pinned
HERE = os.path.dirname(os.path.abspath(__file__)); W = os.path.join(sys.argv[1], 'p2m'); S, I = 'schema_model_p2.py', 'immutable_store.py'
ENV = dict(os.environ, NEM027_REPO=pinned.REPO)
M = [
 ('separate session id kept as the key', S, "('userId', 'bookId', 'device', 'baseGen', 'ordinal')", "('userId', 'bookId', 'device', 'offlineSession')"),
 ('map pointer does not carry the phrase set', S, "('id', 'currentMapVersionId', 'currentPhraseSetId'), 'sync_map_versions', 'uq_book_id_ps'", "('id', 'currentMapVersionId'), 'sync_map_versions', 'uq_book_id'"),
 ('phrase-set pointer by id only', S, "    ('fk_books_current_phrase_set', 'books', ('id', 'currentPhraseSetId'), 'book_phrase_sets', 'pk', 'restrict'),\n", ""),
 ('map allowed without phrase set', S, "(['ck_books_map_requires_phrase_set'] if r.get('currentMapVersionId') and not r.get('currentPhraseSetId') else [])", "[]"),
 ('version "null" accepted', S, "v not in ('', 'null')", "v not in ('',)"),
 ('object version optional', S, "out = [] if type(v) is str and", "out = [] if v is None or"),
 ('legacy device usable by clients', S, "(['ck_pc_legacy'] if (r['device'] == 'legacy') != (r['source'] == 'legacy_after_protocol2') else [])", "[]"),
 ('demotion allowed', S, "if new['legacyOnly'] and not old['legacyOnly']:", "if False:"),
 ('audio changes without a revision', S, "if new['audioRev'] == old['audioRev'] and any(new.get(c) != old.get(c) for c in AUDIO):", "if False:"),
 ('reading identity changes without a revision', S, "if new['readingRev'] == old['readingRev'] and new.get('readingPhraseSetId') != old.get('readingPhraseSetId'):", "if False:"),
 ('changed map keeps its old identity', S, "            b['currentPhraseSetId'] = None\n", "            pass\n"),
 ('immutable map version loses its identity', S, "if b and not b.get('currentMapVersionId'):", "if b:"),
 ('phrase set mutable', S, "if table == 'book_phrase_sets' and old != new:", "if False:"),
 ('interrupted deletion leaves pointers cleared', S, "            self.t = snap; raise", "            raise"),
 ('read ignores the version', I, "if version is None or v[0] == version]", "]"),
 ('unversioned bucket accepted for publication', I, "    if version == 'null':\n        raise ValueError('the bucket is not versioned: refuse to publish')\n", ""),
 ('API can write bundles', I, "'bundles': {'get_version'}},\n    'ingestion'", "'bundles': {'get_version', 'put'}},\n    'ingestion'"),
 ('API can presign without a version', I, "'bundles': {'get_version'}},\n    'ingestion'", "'bundles': {'get_version', 'get'}},\n    'ingestion'"),
 ('publisher can delete versions', I, "'bundles': {'put', 'get_version'}", "'bundles': {'put', 'get_version', 'delete_version'}"),
 ('create-only condition ignored', I, "if if_none_match and cur:", "if False:"),
 ('compliance lock can be bypassed', I, "(b.lock['mode'] == 'COMPLIANCE' or not bypass)", "not bypass"),
 ('versioning can be suspended under a lock', I, "        if self.b[bucket].lock:\n            raise Denied('a bucket with object lock keeps versioning')\n", ""),
 ('missing version replaced by the latest', I, "        if not found:\n            raise KeyError('404')\n", "        if not found:\n            found = self.b[bucket].objects[key]\n"),
]
if subprocess.run([sys.executable, os.path.join(HERE, 'test_p2.py')], capture_output=True, env=ENV).returncode:
    sys.exit('the unmodified models do not pass: a kill would prove nothing')
bad = []
for name, f, a, b in M:
    shutil.rmtree(W, ignore_errors=True); shutil.copytree(HERE, W, ignore=shutil.ignore_patterns('__pycache__'))
    p = os.path.join(W, f); s = open(p).read(); assert s.count(a) == 1, (name, s.count(a)); open(p, 'w').write(s.replace(a, b))
    r = subprocess.run([sys.executable, os.path.join(W, 'test_p2.py')], capture_output=True, text=True, env=ENV)
    fails = sorted(set(re.findall(r'^(?:FAIL|ERROR): (\S+)', r.stderr, re.M))); ok = bool(fails) and 'Ran 25 tests' in r.stderr; bad += [] if ok else [name]
    print(f"{'KILLED  ' if ok else 'SURVIVED'} {name}  ({', '.join(fails[:2])})", flush=True)
shutil.rmtree(W, ignore_errors=True); print(f'{len(M) - len(bad)}/{len(M)} mutants killed'); sys.exit(bool(bad))
