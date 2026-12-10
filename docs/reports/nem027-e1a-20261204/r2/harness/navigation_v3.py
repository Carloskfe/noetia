#!/usr/bin/env python3
"""NEM-027 E-1A-R2: navigation reference model v3. Successor of ../../r1/harness/navigation_v2.py, which stays
unchanged as a historical file.

The former proposals P-A…P-D are now PO-approved (2026-12-05), so they return decided outcomes. Rule strings
match the E-1A-N application component (PR #101 at a891a61, docs/reports/nem027-e1a-n-20261205/requirements.md).

  select -> (target | None, rule)
  step   -> (target | None, rule)
  P-A  unmatched with no preceding narrated phrase -> (None, 'P-A:no-movement')
  P-B  already at the first/last narrated phrase    -> (None, 'P-B:no-movement')
  P-C  structural start -> next narrated phrase, then ±2 ('P-C', 'P-C+U-2'); none -> (None, 'P-C:none-available')
  P-D  no narrated phrase                           -> (None, 'P-D:unavailable')
  UX-8 audio-only mode                              -> (None, 'UX-8:time-skip-mode')
  UX-7 highlight_index: None before the first narrated phrase; never a phrase that is not narrated.
"""
import math

STEP = 2


def narrated(p):
    if not isinstance(p, dict):
        return False
    s, e = p.get('startTime'), p.get('endTime')
    ok = all(type(x) in (int, float) and math.isfinite(x) for x in (s, e))
    return p.get('type', 'text') == 'text' and p.get('exception') is not True and ok and 0 <= s < e


def kind(p):
    if not isinstance(p, dict) or p.get('type', 'text') != 'text':
        return 'structural'
    return 'narrated' if narrated(p) else 'unmatched'


def order(ph):
    return [j for j, p in enumerate(ph) if narrated(p)]


def select(ph, i):
    o = order(ph)
    if not o:
        return None, 'P-D:unavailable'
    if type(i) is not int or not 0 <= i < len(ph):
        return None, 'invalid-position'
    k = kind(ph[i])
    if k == 'narrated':
        return i, 'self'
    if k == 'unmatched':
        prev = [j for j in o if j < i]
        return (prev[-1], 'D-1') if prev else (None, 'U-1:no-seek')
    nxt = [j for j in o if j > i]
    return (nxt[0], 'U-4') if nxt else (None, 'U-4:none-available')


def step(ph, cur, direction, mode='hybrid'):
    if mode not in ('hybrid', 'audio-only'):
        return None, 'invalid-mode'
    if direction not in (1, -1) or type(direction) is not int:
        return None, 'invalid-direction'
    if mode == 'audio-only':
        return None, 'UX-8:time-skip-mode'
    o = order(ph)
    if not o:
        return None, 'P-D:unavailable'
    if type(cur) is not int or not 0 <= cur < len(ph):
        return None, 'invalid-position'
    k = kind(ph[cur])
    if k == 'narrated':
        base, rule = o.index(cur), 'D-2'
    elif k == 'unmatched':
        prev = [n for n, j in enumerate(o) if j < cur]
        if not prev:
            return None, 'P-A:no-movement'
        base, rule = prev[-1], 'U-3'
    else:
        nxt = [n for n, j in enumerate(o) if j > cur]
        if not nxt:
            return None, 'P-C:none-available'
        base, rule = nxt[0], 'P-C'
    tgt = base + direction * STEP
    if 0 <= tgt < len(o):
        return o[tgt], rule
    edge = 0 if direction < 0 else len(o) - 1
    if edge == base:
        return None, 'P-B:no-movement'
    return o[edge], rule + '+U-2'


def highlight_index(ph, t):
    """UX-7: the last narrated phrase that has started at time t; None before the first narrated phrase or for a
    non-finite t. Narrated phrases are scanned in map order; a later phrase with an earlier time never wins."""
    if type(t) not in (int, float) or not math.isfinite(t):
        return None
    best = None
    for j in order(ph):
        if ph[j]['startTime'] <= t:
            best = j
        else:
            break
    return best
