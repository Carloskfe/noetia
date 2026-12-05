#!/usr/bin/env python3
"""NEM-027 E-1A — reference model of the APPROVED phrase-navigation rules (shared by web and mobile later).

Definitions (canonical phrase order = sync-map array order; phrase identities are never redefined):
  narrated(i)  type 'text' (or absent), exception is not True, finite 0 <= startTime < endTime.
  unmatched(i) type 'text' and not narrated (the aligner writes unmatched phrases as exception=true, 0/0).
  structural(i) any other type (heading, paragraph-break, separator, ...).
Approved rules:
  D-1  selecting an unmatched phrase -> the nearest PRECEDING narrated phrase in canonical order, across chapters.
  D-2  backward / forward controls move EXACTLY two narrated phrases, skipping headings, separators and unmatched
       phrases, across chapter boundaries.
Unresolved (returned as UNDECIDED, never guessed):
  U-1  D-1 when no narrated phrase precedes (before-first-narrated)          [proposal pending]
  U-2  D-2 beyond the first / last narrated phrase (endpoints)                [proposal pending]
  U-3  D-2 starting from a non-narrated phrase (structural or unmatched)      [proposal pending]
  U-4  selecting a structural phrase                                          [proposal pending]
Return value: (target_index | None, rule) where rule is 'self', 'D-1', 'D-2' or 'UNDECIDED:U-n'.
"""
import math

STEP = 2


def narrated(p):
    t = p.get('type', 'text')
    s, e = p.get('startTime'), p.get('endTime')
    ok = all(isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) for x in (s, e))
    return t == 'text' and p.get('exception') is not True and ok and 0 <= s < e


def kind(p):
    if p.get('type', 'text') != 'text':
        return 'structural'
    return 'narrated' if narrated(p) else 'unmatched'


def select(phrases, i):
    k = kind(phrases[i])
    if k == 'narrated':
        return i, 'self'
    if k == 'structural':
        return None, 'UNDECIDED:U-4'
    prev = [j for j in range(i - 1, -1, -1) if narrated(phrases[j])]
    return (prev[0], 'D-1') if prev else (None, 'UNDECIDED:U-1')


def step(phrases, cur, direction):
    """direction = +1 (forward) or -1 (backward); moves exactly STEP narrated phrases."""
    if direction not in (1, -1):
        raise ValueError('direction must be +1 or -1')
    if not narrated(phrases[cur]):
        return None, 'UNDECIDED:U-3'
    order = [j for j, p in enumerate(phrases) if narrated(p)]
    k = order.index(cur) + direction * STEP
    if k < 0 or k >= len(order):
        return None, 'UNDECIDED:U-2'
    return order[k], 'D-2'


def seek_target(phrases, i):
    """Canonical requested position for a resolved phrase: its stored startTime (no offset, no compensation)."""
    return phrases[i]['startTime'] if i is not None else None
