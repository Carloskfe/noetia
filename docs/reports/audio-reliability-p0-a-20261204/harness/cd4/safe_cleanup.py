#!/usr/bin/env python3
"""NEM-027 C/D-4 — safe cleanup of explicitly enumerated generated paths (PA-CD-17; extends harness/cd3/safe_cleanup.py).

All checks of the C/D-3 version apply to regular files. Additionally, for test fixtures only:
  link:<path>   unlinks a SYMLINK itself (never its target); every parent component must be a real directory
                inside the workspace, outside inputs/ and protected trees;
  dir:<path>    removes an EMPTY directory inside the workspace (never inputs/, never ROOT itself).
The whole list is refused if any entry fails. usage: safe_cleanup.py [--dry-run] <entry>...  (0 done · 2 refused)
"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'cd3'))
import safe_cleanup as base  # noqa: E402

ROOT, PROTECTED = base.ROOT, base.PROTECTED


def _parents_ok(p):
    if not os.path.isabs(p) or os.path.normpath(p) != p or not p.startswith(ROOT + os.sep):
        return 'not an absolute normalised path inside the workspace'
    cur = ROOT
    for part in os.path.relpath(os.path.dirname(p), ROOT).split(os.sep):
        if part == '.':
            break
        cur = os.path.join(cur, part)
        if os.path.islink(cur):
            return 'symlink in parent path'
    if any(p == d or p.startswith(d + os.sep) for d in PROTECTED):
        return 'protected location'
    return None


def check(e):
    if e.startswith('link:'):
        p = e[5:]
        return _parents_ok(p) or (None if os.path.islink(p) else 'not a symlink')
    if e.startswith('dir:'):
        p = e[4:]
        r = _parents_ok(p)
        if r: return r
        if p == ROOT or os.path.islink(p) or not os.path.isdir(p): return 'not a real directory'
        return None if not os.listdir(p) else 'directory not empty'
    return base.check(e)


def main(argv):
    dry = argv[:1] == ['--dry-run']
    items = argv[1:] if dry else argv
    if not items:
        print('refused: nothing listed'); return 2
    bad = [(e, check(e)) for e in items]
    bad = [(e, r) for e, r in bad if r and r != 'directory not empty']   # emptiness re-checked after file deletion
    if bad:
        for e, r in bad: print(f'refused: {e}: {r}')
        return 2
    for e in items:
        if e.startswith('dir:'):
            continue
        p = e.split(':', 1)[1] if e.startswith('link:') else e
        if not dry: os.unlink(p)
        print(('would delete ' if dry else 'deleted ') + e)
    for e in items:                       # directories last, each must now be empty
        if e.startswith('dir:'):
            r = check(e)
            if r: print(f'refused: {e}: {r}'); return 2
            if not dry: os.rmdir(e[4:])
            print(('would remove ' if dry else 'removed ') + e)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
