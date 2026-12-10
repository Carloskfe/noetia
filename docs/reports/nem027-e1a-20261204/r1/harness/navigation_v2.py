#!/usr/bin/env python3
"""NEM-027 E-1A-R1 — navigation reference model v2 with the APPROVED PO decisions (successor of ../../harness/navigation.py,
which is unchanged).

Definitions as v1: narrated / unmatched (text, not narrated) / structural (any other type). Canonical order = map order.
Approved:
  D-1  unmatched phrase selected -> nearest PRECEDING narrated phrase (across chapters).
  U-1  ... and if none precedes -> NO SEEK (never 0).
  U-4  heading / separator selected -> NEXT narrated phrase, if available; otherwise no seek.
  D-2  phrase controls move exactly two narrated phrases (skipping structural and unmatched), across chapters.
  U-2  fewer than two narrated phrases remain in the direction -> move to the first / last narrated phrase.
  U-3  from an unmatched phrase: resolve to the preceding narrated phrase (D-1), then move two narrated phrases.
  UX-8 phrase skipping applies in HYBRID mode only; AUDIO-ONLY mode uses time skipping (current 10 s web / 15 s mobile
       intervals are unchanged by this decision).
Undefined interactions (returned as PROPOSAL:<id>, never silently resolved; see ../decisions-register.md §2):
  P-A  U-3 when the unmatched start has NO preceding narrated phrase (U-1 + U-3).
  P-B  D-2 / U-2 when the current narrated phrase already IS the first/last narrated phrase in that direction.
  P-C  D-2 starting from a structural phrase (U-3 covers unmatched starts only).
  P-D  any navigation when the map has no narrated phrase at all.
Returns (target_index | None, rule).
"""
import math

STEP = 2


def narrated(p):
    s, e = p.get('startTime'), p.get('endTime')
    ok = all(isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) for x in (s, e))
    return p.get('type', 'text') == 'text' and p.get('exception') is not True and ok and 0 <= s < e


def kind(p):
    if p.get('type', 'text') != 'text':
        return 'structural'
    return 'narrated' if narrated(p) else 'unmatched'


def order(ph):
    return [j for j, p in enumerate(ph) if narrated(p)]


def select(ph, i):
    o = order(ph)
    if not o:
        return None, 'PROPOSAL:P-D'
    k = kind(ph[i])
    if k == 'narrated':
        return i, 'self'
    if k == 'unmatched':
        prev = [j for j in o if j < i]
        return (prev[-1], 'D-1') if prev else (None, 'U-1:no-seek')
    nxt = [j for j in o if j > i]
    return (nxt[0], 'U-4') if nxt else (None, 'U-4:none-available')


def step(ph, cur, direction, mode='hybrid'):
    if direction not in (1, -1):
        raise ValueError('direction must be +1 or -1')
    if mode != 'hybrid':
        return None, 'UX-8:time-skip-mode'
    o = order(ph)
    if not o:
        return None, 'PROPOSAL:P-D'
    k = kind(ph[cur])
    if k == 'structural':
        return None, 'PROPOSAL:P-C'
    rule = 'D-2'
    if k == 'unmatched':
        base, r = select(ph, cur)
        if base is None:
            return None, 'PROPOSAL:P-A'
        cur, rule = base, 'U-3'
    pos = o.index(cur)
    tgt = pos + direction * STEP
    if 0 <= tgt < len(o):
        return o[tgt], rule
    edge = 0 if direction < 0 else len(o) - 1
    if edge == pos:
        return None, 'PROPOSAL:P-B'
    return o[edge], rule + '+U-2'


def seek_target(ph, i):
    return None if i is None else ph[i]['startTime']
