#!/usr/bin/env python3
"""NEM-027 C/D-3 — checks for export v3. usage: check.py <logs-dir> <work-dir> <small> <large> <alt>"""
import hashlib, json, os, re, sys
logs, work, small, large, alt = sys.argv[1:6]


def fsha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for c in iter(lambda: f.read(1 << 20), b''):
            h.update(c)
    return h.hexdigest()


ex = dict(re.findall(r'### (\S+?):?(?: .*)?\nexit=(\d+)', open(os.path.join(logs, 'runs.log')).read()))


def js(n):
    l = [x for x in open(os.path.join(logs, n + '.stderr')) if x.startswith('{')]
    return json.loads(l[-1]) if l else {}


P, F = 0, []


def ok(c, m):
    global P
    if c: P += 1
    else: F.append(m)


ok(ex.get('Y01-plan-unknown-size-james') == '0' and js('Y01-plan-unknown-size-james').get('objectBytes') == os.path.getsize(small)
   and js('Y01-plan-unknown-size-james').get('allowlistedBytes') == '*', 'Y01 metadata-only preflight discovers the size of a "*" entry')
for n in ('Y02-plan-small', 'Y04-plan-large'):
    s = js(n); ok(ex.get(n) == '0' and re.fullmatch(r'[0-9a-f]{64}', s.get('planToken', '')) and os.path.getsize(os.path.join(work, n + '.part')) == 0, f'{n}: token, no body')
for n, f in (('Y03-export-small', small), ('Y05-export-large-636MB', large)):
    s = js(n); part = os.path.join(work, n + '.part')
    ok(ex.get(n) == '0' and s.get('status') == 'complete' and s.get('sha256') == fsha(part) == fsha(f) and os.path.getsize(part) == os.path.getsize(f), f'{n}: complete, sha tool == host == source')
    ok(oct(os.stat(part).st_mode & 0o777) == '0o600', f'{n}: mode 600'); ok(s.get('maxRssMiB', 999) < 128, f'{n}: RSS {s.get("maxRssMiB")} MiB')
for n, why in (('Y06-export-without-plan-token', 'requires --plan-token'), ('Y07-export-star-entry-refused', 'plan-only'),
               ('Y20-not-allowlisted', 'not in the allowlist'), ('Y21-digest-mismatch', 'digest mismatch')):
    s = js(n); ok(ex.get(n) == '2' and s.get('status') == 'refused' and why in s.get('reason', ''), f'{n} refused ({s.get("reason")})')
for n, reasons in (('Y08-wrong-plan-token', {'object_differs_from_plan'}), ('Y09-absent-etag', {'etag_missing'}),
                   ('Y11-export-after-same-size-replacement', {'object_differs_from_plan'}),
                   ('Y13-object-changes-during-transfer', {'precondition_failed_object_changed', 'object_changed_etag', 'object_changed_during_transfer'}),
                   ('Y14-stalled-stdout', {'stdout_stalled'}), ('Y16-expired-deadline', {'deadline'}),
                   ('Y18-interrupted-body', {'short_read', 'network_ECONNRESET', 'body_stalled', 'error_Error'}),
                   ('Y19-title-not-allowlisted', {'title_language_not_allowlisted'})):
    s = js(n); ok(ex.get(n) == '3' and s.get('status') == 'failed' and s.get('reason') in reasons, f'{n} fails closed ({s.get("reason")})')
ok(js('Y14-stalled-stdout').get('durationMs', 99999) < 15000, 'Y14 stall detected within bound')
ok(js('Y16-expired-deadline').get('durationMs', 99999) < 6500, 'Y16 absolute deadline enforced (< 6.5 s for 4 s)')
req = [json.loads(l) for l in open(os.path.join(logs, 'fake-s3-requests.jsonl'))]
gets = [r for r in req if r['method'] == 'GET']
ok(all(r['ifMatch'] for r in gets), 'every GET carried If-Match')
ok(all(r['range'] for r in gets), 'every GET was ranged')
ok(not any(r['key'] == 'replace-me.mp3' and r['method'] == 'GET' for r in req), 'Y11: no body read of the replaced object')
ok(any(r['status'] == 412 for r in req) or js('Y13-object-changes-during-transfer').get('reason') != 'precondition_failed_object_changed', 'Y13: 412 observed when reason is precondition')
print(f'PASS {P}  FAIL {len(F)}')
for f in F:
    print('FAIL', f)
