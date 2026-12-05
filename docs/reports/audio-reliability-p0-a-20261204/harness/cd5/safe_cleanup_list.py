#!/usr/bin/env python3
"""NEM-027 C/D-5 — enumerated cleanup for large generated trees (e.g. the disposable MFA environment: ~66,000 files).

Same per-entry checks as harness/cd4/safe_cleanup.py (which extends the C/D-3 checks), applied to an enumerated LIST
FILE instead of command-line arguments:
  - the list is produced beforehand by `--enumerate <subtree>` (find-equivalent walk, no following of links) and its
    SHA-256 and counts are recorded; every entry is 'file:', 'link:' or 'dir:' with an absolute normalised path;
  - every entry must lie inside the declared <subtree>, which itself must be inside the supervised workspace and not
    the workspace root, inputs/ or a protected tree;
  - the WHOLE list is validated before anything is deleted (any refusal -> nothing deleted, exit 2);
  - files and symlinks (the link itself, never its target) are unlinked, then directories are removed deepest first,
    each only if empty; finally the subtree root must be gone (proves the list was complete; exit 3 otherwise).
usage: safe_cleanup_list.py --enumerate <subtree> <list-out>
       safe_cleanup_list.py [--dry-run] <subtree> <list-file>"""
import hashlib, os, sys
import importlib.util
_s = importlib.util.spec_from_file_location('safe_cleanup_cd4', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'cd4', 'safe_cleanup.py'))
c4 = importlib.util.module_from_spec(_s); _s.loader.exec_module(c4)      # its own 'import safe_cleanup' resolves to the C/D-3 module

ROOT = c4.ROOT


def subtree_ok(t):
    if not os.path.isabs(t) or os.path.normpath(t) != t or not t.startswith(ROOT + os.sep) or os.path.islink(t) or not os.path.isdir(t):
        return False
    return not any(t == d or t.startswith(d + os.sep) or d.startswith(t + os.sep) for d in c4.PROTECTED)


def enumerate_tree(t, out):
    assert subtree_ok(t), 'subtree refused'
    lines = []
    for dp, dns, fns in os.walk(t, topdown=True, followlinks=False):
        for n in sorted(fns):
            p = os.path.join(dp, n)
            lines.append(('link:' if os.path.islink(p) else 'file:') + p)
        for n in sorted(dns):
            p = os.path.join(dp, n)
            if os.path.islink(p):
                lines.append('link:' + p)
            else:
                lines.append('dir:' + p)
    lines.append('dir:' + t)
    open(out, 'w').write('\n'.join(lines) + '\n')
    h = hashlib.sha256(open(out, 'rb').read()).hexdigest()
    kinds = {k: sum(1 for l in lines if l.startswith(k)) for k in ('file:', 'link:', 'dir:')}
    print(f'enumerated {len(lines)} entries {kinds} list sha256 {h}')


def check(t, e):
    kind, _, p = e.partition(':')
    if kind not in ('file', 'link', 'dir') or not p:
        return 'malformed entry'
    if not (p == t or p.startswith(t + os.sep)):
        return 'outside the declared subtree'
    if kind == 'file':
        return c4.check(p)
    if kind == 'link':
        return c4.check('link:' + p)
    r = c4.check('dir:' + p)
    return None if r in (None, 'directory not empty') else r


def main(argv):
    if argv[:1] == ['--enumerate']:
        enumerate_tree(argv[1], argv[2]); return 0
    dry = argv[:1] == ['--dry-run']
    t, lst = (argv[1:3] if dry else argv[0:2])
    if not subtree_ok(t):
        print('refused: subtree'); return 2
    items = [l for l in open(lst).read().splitlines() if l]
    bad = [(e, r) for e in items for r in [check(t, e)] if r]
    if bad:
        for e, r in bad[:20]:
            print(f'refused: {e}: {r}')
        print(f'refused: {len(bad)} entries; nothing deleted'); return 2
    nf = nl = nd = 0
    for e in items:
        kind, _, p = e.partition(':')
        if kind in ('file', 'link'):
            if not dry:
                os.unlink(p)
            nf += kind == 'file'; nl += kind == 'link'
    for e in sorted((e for e in items if e.startswith('dir:')), key=lambda e: -e.count(os.sep)):
        p = e[4:]
        if not dry:
            if os.listdir(p):
                print(f'refused: {e}: directory not empty after deleting the enumerated entries'); return 3
            os.rmdir(p)
        nd += 1
    gone = not os.path.exists(t)
    print(f'{"would delete" if dry else "deleted"} files={nf} links={nl} dirs={nd}; subtree removed={gone if not dry else "n/a (dry run)"}')
    return 0 if (dry or gone) else 3


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
