#!/usr/bin/env python3
"""NEM-027 C/D-1 — immutable input manifest: sha256, size, mode for every file under <cd-root>/inputs.
usage: manifest.py <cd-root> write <out.json> | verify <manifest.json>"""
import hashlib, json, os, stat, sys
root, mode = sys.argv[1], sys.argv[2]
def scan():
    out = []
    for d, _, fs in sorted(os.walk(os.path.join(root, 'inputs'))):
        for f in sorted(fs):
            p = os.path.join(d, f); h = hashlib.sha256()
            with open(p, 'rb') as fh:
                for c in iter(lambda: fh.read(1 << 20), b''): h.update(c)
            st = os.stat(p)
            out.append(dict(path=os.path.relpath(p, root), bytes=st.st_size, sha256=h.hexdigest(), mode=oct(stat.S_IMODE(st.st_mode))))
    return out
cur = scan()
if mode == 'write':
    json.dump(dict(note='C/D-1 immutable local inputs; audio not committed', files=cur), open(sys.argv[3], 'w'), indent=1); print(len(cur), 'files')
else:
    ref = {f['path']: f for f in json.load(open(sys.argv[3]))['files']}
    bad = [f['path'] for f in cur if ref.get(f['path'], {}).get('sha256') != f['sha256'] or f['mode'] != '0o444'] + [p for p in ref if p not in {f['path'] for f in cur}]
    print('INPUTS UNCHANGED' if not bad else 'INPUT CHANGE: ' + ', '.join(bad)); sys.exit(1 if bad else 0)
