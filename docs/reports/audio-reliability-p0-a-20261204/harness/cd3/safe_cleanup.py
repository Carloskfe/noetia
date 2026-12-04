#!/usr/bin/env python3
"""NEM-027 C/D-3 — safe cleanup of explicitly enumerated generated files (PA-CD-17).

Deletes ONLY the listed paths, and only when every check passes (otherwise deletes nothing):
  - absolute, already-normalised paths (no '..'), regular files (not directories, not symlinks);
  - resolved real path inside the supervised workspace ROOT (default /home/carloskfe/nem027-cd);
  - not under ROOT/inputs (immutable inputs) and not under any protected tree (repository / evidence);
  - no symlink anywhere in the path components below ROOT (no escape through links).
usage: safe_cleanup.py [--dry-run] <file>...   (exit 0 deleted · 2 refused)
"""
import os, sys
ROOT = os.path.realpath(os.environ.get('CD_ROOT', '/home/carloskfe/nem027-cd'))
PROTECTED = [os.path.join(ROOT, 'inputs'), os.path.realpath('/home/carloskfe/Noetia-arp0'), os.path.realpath('/home/carloskfe/Noetia')]


def check(p):
    if not os.path.isabs(p) or os.path.normpath(p) != p:
        return 'not an absolute normalised path'
    if not p.startswith(ROOT + os.sep):
        return 'outside workspace'
    cur = ROOT
    for part in os.path.relpath(p, ROOT).split(os.sep):
        cur = os.path.join(cur, part)
        if os.path.islink(cur):
            return 'symlink in path'
    if not os.path.isfile(p):
        return 'not a regular file'
    real = os.path.realpath(p)
    if not real.startswith(ROOT + os.sep):
        return 'resolves outside workspace'
    if any(real == d or real.startswith(d + os.sep) for d in PROTECTED):
        return 'protected location'
    return None


def main(argv):
    dry = argv[:1] == ['--dry-run']
    files = argv[1:] if dry else argv
    if not files:
        print('refused: no files listed'); return 2
    bad = [(f, check(f)) for f in files]
    bad = [(f, r) for f, r in bad if r]
    if bad:
        for f, r in bad:
            print(f'refused: {f}: {r}')
        return 2
    for f in files:
        if not dry:
            os.remove(f)
        print(('would delete ' if dry else 'deleted ') + f)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
