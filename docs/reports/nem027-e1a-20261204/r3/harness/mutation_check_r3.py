#!/usr/bin/env python3
"""NEM-027 r3 mutation check. Each mutant puts ONE defect into a scratch copy of position_model_v5.py; test_r3.py must then
fail. V* reproduce the validation bypasses of PA-E1B-07. usage: mutation_check_r3.py <scratch dir> (NEM027_VECTORS set)"""
import os, re, shutil, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); W = os.path.join(sys.argv[1], 'r3m')
F = """        req['final'] = {s: parse_position(s, final[s]) for s in sorted(final)}"""
M = [
 ('V01 replay decided before authentication', "        why = self.authorize(session)                                                    # 1\n        if why:\n            return why, {}, {}\n        try:\n            req",
  "        if type(body) is dict and all(self.watermark(body.get('device'), s) for s in (body.get('final') or {})):\n            return 'NOT_NEWER', {}, {}\n        why = self.authorize(session)\n        if why:\n            return why, {}, {}\n        try:\n            req"),
 ('V02 replay decided before validation', "            req = self.parse_reconcile(body)                                             # 2, 3",
  "            if all((w := self.watermark(body['device'], s)) and (body['base_gen'], body['ordinal']) <= w for s in body['final']):\n                return 'NOT_NEWER', {s: 'NOT_NEWER' for s in body['final']}, self.marks(body['device'])\n            req = self.parse_reconcile(body)"),
 ('V03 replayed streams removed before validation', "        exact(base, set(final), 'base')",
  "        k = (req['base_gen'], req['ordinal']); final = {s: p for s, p in final.items() if not ((w := self.watermark(req['device'], s)) and k <= w)} or final; base = {s: base.get(s) for s in final}"),
 ('V04 book access not checked', "return None if session.user == self.user and self.book in session.books else 'FORBIDDEN'", "return None if session.user == self.user else 'FORBIDDEN'"),
 ('V05 user not checked', "return None if session.user == self.user and self.book", "return None if self.book"),
 ('V06 identity used before it is parsed', "        exact(body, RECONCILE_KEYS, 'fields')\n", "        self.rows.get((body['device'], 0))\n        exact(body, RECONCILE_KEYS, 'fields')\n"),
 ('V07 unexpected fields accepted', "if type(obj) is not dict or set(obj) != set(keys):", "if type(obj) is not dict or not set(obj) >= set(keys):"),
 ('V08 base revision not validated', "{s: integer(base[s], 'base') for s in sorted(final)}", "{s: base[s] if type(base[s]) is int else 0 for s in sorted(final)}"),
 ('V09 impossible base revision accepted', "            if req['base'][s] > self.rev[s]:\n                raise Invalid('base')\n", ""),
 ('V10 future generation accepted', "        if req['base_gen'] > self.gen:\n            raise Invalid('base_gen')\n", ""),
 ('V11 bundle and range not checked in reconcile', "                raise Invalid('base')\n            self.check_state(s, p)", "                raise Invalid('base')"),
 ('V12 bundle and range not checked for superseded writes', "            for s in need:\n                self.check_state(s, positions[s])", "            for s in need:\n                if self.owner == (device, instance):\n                    self.check_state(s, positions[s])"),
 ('V13 reserved legacy device accepted', "    if identifier(x, 'device') == LEGACY_DEVICE:\n        raise Invalid('device')\n", "    identifier(x, 'device')\n"),
 ('V14 identifier pattern only anchored at the start', "ID.fullmatch(x) is None", "ID.match(x) is None"),
 ('V15 audio phrase set need not be the bundle\'s', "            if ps in self.phrase_sets and ps != b['phrase_set']:\n                raise Invalid(f)", "            if False:\n                raise Invalid(f)"),
 ('R01 watermark ignored', "'NOT_NEWER' if mark is not None and key <= mark else", "'NOT_NEWER' if False else"),
 ('R02 watermark per device, not per stream', "if d == device and settled(row['result'].get(stream))", "if d == device"),
 ('R03 purge removes watermark rows', " and k not in held]", "]"),
 ('R04 changed payload answered as duplicate', "        if row and row['digest'] != dg:\n            return 'REJECTED_PAYLOAD_MISMATCH', {}, self.marks(device)\n", ""),
 ('R05 exhausted stream counts as settled', "and outcome != 'NOT_NEWER' and not outcome.endswith(EXHAUSTED)", "and outcome != 'NOT_NEWER'"),
 ('R06 NOT_NEWER advances the watermark', "return outcome is not None and outcome != 'NOT_NEWER' and not", "return outcome is not None and not"),
 ('R07 retention shorter than approved', "RETENTION_S = 30 * 86400", "RETENTION_S = 7 * 86400"),
 ('R08 purge also expires candidates', "        for k in keys:\n            self.rows.pop(k, None)\n", "        for k in keys:\n            self.rows.pop(k, None); self.cands.clear()\n"),
 # 'key < mark' instead of 'key <= mark' is equivalent: a row holding a watermark is never purged, so an equal key is
 # always answered from its row.
 ('I01 booleans accepted', "if type(x) not in (int, float) or", "if type(x) not in (int, float, bool) or"),
 ('I02 fractions truncated', "return int(x) if type(x) is float and x.is_integer() else x", "return int(x) if type(x) is float else x"),
 ('I03 integer-valued floats refused', "return int(x) if type(x) is float and x.is_integer() else x", "return x"),
 ('I04 range not enforced', "if type(n) is not int or not lo <= n <= INT_MAX:", "if type(n) is not int or not lo <= n:"),
 ('I05 generation wraps', "        if self.gen >= INT_MAX:\n            return 'GENERATION_EXHAUSTED'\n", "        if self.gen >= INT_MAX:\n            self.gen = 0\n"),
 ('P01 unverified digest adopted once known', "if c['identity'] == 'unverified' or c['source']", "if c['source']"),
 ('P02 legacy value bound to the current set', "p = dict(phraseIndex=idx, phraseSet=None)", "p = dict(phraseIndex=idx, phraseSet=self.current)"),
 ('P03 known but not current set applied', "return None if ident == 'qualified' or audio_only", "return None if ident in ('qualified', 'known_other') or audio_only"),
 ('P04 retired bundle applied', "if stream == 'audio' and self.bundles[p['bundle']].get('retired'):", "if False:"),
 ('P05 claim demotes text-only progress', "        if self.legacy_only and self.current is None:\n            return 'NO_PHRASE_SET'", "        if False:\n            return 'NO_PHRASE_SET'"),
 ('P06 phrase-set identity includes timing', "body.append([idx, kind, text])", "body.append([idx, kind, text, p.get('startTime')])"),
 ('P07 phrase-set identity ignores type', "body.append([idx, kind, text])", "body.append([idx, text])"),
 ('C01 client does not detect a fork', "            self.fork(body['instance']); return 'forked'", "            self.disk['queue'].remove(body); return None"),
 ('C02 fork judged on the last key, not per stream', "m > self.disk['issued'][s]) for s, m", "m > self.disk['last']) for s, m"),
 ('C03 refused entries dropped', "self.disk['quarantine'].append(body); return None", "return None"),
 ('C04 exhausted entries dropped', "all(settled(o) or o == 'NOT_NEWER' for o in result.values())", "True"),
 ('C05 fork keeps the old identity', "self.disk.update(id=self.new_id(), issued", "self.disk.update(issued"),
]
src = open(os.path.join(HERE, 'position_model_v5.py')).read(); bad = []
if subprocess.run([sys.executable, os.path.join(HERE, 'test_r3.py')], capture_output=True).returncode:
    sys.exit('the unmodified model does not pass: a kill would prove nothing')
for name, a, b in M:
    assert src.count(a) == 1, (name, src.count(a))
    shutil.rmtree(W, ignore_errors=True); os.makedirs(W); shutil.copy(os.path.join(HERE, 'test_r3.py'), W)
    open(os.path.join(W, 'position_model_v5.py'), 'w').write(src.replace(a, b))
    try:
        r = subprocess.run([sys.executable, os.path.join(W, 'test_r3.py')], capture_output=True, text=True, timeout=120)
        fails = sorted({m.split(' ')[1] for m in re.findall(r'^(?:FAIL|ERROR): \S+', r.stderr, re.M)}); ran = 'Ran ' in r.stderr
    except subprocess.TimeoutExpired:
        fails, ran = ['timeout'], True
    ok = bool(fails) and ran; bad += [] if ok else [name]
    print(f"{'KILLED  ' if ok else 'SURVIVED'} {name}  ({len(fails)}: {', '.join(fails[:3])})", flush=True)
shutil.rmtree(W, ignore_errors=True)
print(f'{len(M) - len(bad)}/{len(M)} mutants killed'); sys.exit(bool(bad))
