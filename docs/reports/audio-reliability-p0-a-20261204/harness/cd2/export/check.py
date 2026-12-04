#!/usr/bin/env python3
"""NEM-027 C/D-2 — checks for the export-mechanism qualification. usage: check.py <out> <small> <large>"""
import hashlib, json, os, re, sys

out, small, large = sys.argv[1:4]


def fsha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for c in iter(lambda: f.read(1 << 20), b''):
            h.update(c)
    return h.hexdigest()


exits = dict(re.findall(r'### (\S+?):.*\nexit=(\d+)', open(os.path.join(out, 'runs.log')).read()))


def js(n):
    lines = [l for l in open(os.path.join(out, n + '.stderr')) if l.startswith('{')]
    return json.loads(lines[-1]) if lines else {}


P, F = 0, []


def ok(c, m):
    global P
    if c:
        P += 1
    else:
        F.append(m)


p = js('X01-plan')
ok(exits.get('X01-plan') == '0' and p.get('status') == 'planned' and p.get('objectBytes') == os.path.getsize(small)
   and os.path.getsize(os.path.join(out, 'X01-plan.part')) == 0, 'X01 plan: exact size, no body')
for n, f in (('X02-export-small', small), ('X03-export-large-636MB', large)):
    s = js(n); part = os.path.join(out, n + '.part')
    ok(exits.get(n) == '0' and s.get('status') == 'complete', f'{n} complete')
    ok(s.get('sha256') == fsha(part) == fsha(f) and s.get('bytes') == os.path.getsize(f) == os.path.getsize(part),
       f'{n}: tool sha == host sha == source sha, exact size')
    ok(oct(os.stat(part).st_mode & 0o777) == '0o600', f'{n}: output mode 600 (umask 077)')
    ok(s.get('maxRssMiB', 999) < 128, f'{n}: bounded memory {s.get("maxRssMiB")} MiB')
for n, code, why in [('X04-not-allowlisted', '2', 'book id not in the allowlist'), ('X05-digest-mismatch', '2', 'allowlist digest mismatch'),
                     ('X06-expect-bytes-mismatch', '2', '--expect-bytes differs'), ('X13-max-requests-too-low', '2', '--max-requests below')]:
    s = js(n)
    ok(exits.get(n) == code and s.get('status') == 'refused' and why in s.get('reason', ''), f'{n} refused before any request ({s.get("reason")})')
for n, reason in [('X07-title-not-allowlisted', 'title_language_not_allowlisted'), ('X08-etag-changes', 'object_changed_etag'),
                  ('X09-size-changes', 'object_size_changed'), ('X10-short-read', None), ('X11-hang-timeout', 'timeout'),
                  ('X12-range-ignored', 'range_not_honoured_200'), ('X14-http-key', 'no_object_key'), ('X15-missing-object', 'missing_object'),
                  ('X16-db-unreachable', None), ('X17-storage-unreachable', None)]:
    s = js(n)
    ok(exits.get(n) == '3' and s.get('status') == 'failed' and (reason is None or s.get('reason') == reason), f'{n} fails closed ({s.get("reason")})')
    ok(os.path.getsize(os.path.join(out, n + '.part')) < os.path.getsize(small), f'{n}: partial output incomplete (deleted by name)')
reqs = [json.loads(l) for l in open(os.path.join(out, 'fake-s3-requests.jsonl'))]
ok(all(r['method'] in ('HEAD', 'GET') for r in reqs), 'storage saw only HEAD and GET')
ok(not any(r['method'] == 'GET' and r['range'] is None for r in reqs), 'every GET from the tool was ranged')
print(f'PASS {P}  FAIL {len(F)}')
for f in F:
    print('FAIL', f)
