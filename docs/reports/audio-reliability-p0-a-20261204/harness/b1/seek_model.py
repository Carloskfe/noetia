#!/usr/bin/env python3
"""NEM-027 Checkpoint B.1 — reference model of phrase resolution and seek confirmation (PA-B04).

NOT application code. An executable specification used to (a) pin down the B.1 rules
deterministically and (b) measure local maps. The production implementation (Checkpoint E,
not authorized) must reproduce these results on the shared golden vectors.

Phrase element: dict(pos, type, s, e, x)  — pos = canonical position, type 'text'|'heading'|...,
s/e = startTime/endTime in seconds (float or None), x = exception flag.

Rules implemented (b1/06-seek-confirmation-spec.md):
  N        narratable set: type text, not exception, numeric 0 <= s < e
  resolve  t' = t - delta; among p in N with s_p <= t' < e_p pick greatest s (tie: lowest pos);
           none containing -> latest ended (greatest e <= t'; tie greatest s, then lowest pos);
           before every start -> None
  R_p      resolvable region of p inside its own interval = [s_p, e_p) minus the union of
           intervals of dominating phrases q (s_q > s_p, or s_q == s_p and pos_q < pos_p)
  E_p      effective interval = first maximal sub-interval of R_p with length >= L_MIN
  classes  REACHABLE (E_p exists) | SUB_RESOLUTION (R_p non-empty but every piece < L_MIN)
           | OBSCURED (R_p empty)
"""
import bisect
import json
import sys

L_MIN = 0.10          # s; = 2 x the 0.05 s per-engine landing accuracy bound (diagnostic-followups §5)
NUDGE = 0.25          # s; web nudge (BP-8 still open: one value for both platforms)
TAU_MAX = 0.25        # s
EPS = 1e-9


def narratable(el):
    s, e = el.get('s'), el.get('e')
    return (el.get('type', 'text') in ('text', None) and not el.get('x')
            and isinstance(s, (int, float)) and isinstance(e, (int, float)) and 0 <= s < e)


class Index:
    def __init__(self, elements, delta=0.0):
        self.delta = delta
        self.N = sorted((el for el in elements if narratable(el)), key=lambda el: (el['s'], el['pos']))
        self.starts = [el['s'] for el in self.N]
        self.by_pos = {el['pos']: el for el in self.N}
        self._regions = {}
        self.max_end, m = [], float('-inf')
        for el in self.N:
            m = max(m, el['e'])
            self.max_end.append(m)

    # ── time -> phrase ────────────────────────────────────────────────────────
    def resolve(self, t):
        tp = t - self.delta
        hi = bisect.bisect_right(self.starts, tp + EPS)  # candidates: indices < hi have s <= t'
        best = None
        for j in range(hi - 1, -1, -1):                   # descending start
            if self.max_end[j] <= tp and best is None:
                break                                      # nothing at or below j contains t'
            el = self.N[j]
            if best is not None and el['s'] < best['s']:
                break
            if el['s'] <= tp < el['e'] and (best is None or el['s'] > best['s']
                                            or (el['s'] == best['s'] and el['pos'] < best['pos'])):
                best = el
        if best is not None:
            return best['pos']
        ended = [el for el in self.N[:hi] if el['e'] <= tp]
        if not ended:
            return None
        ended.sort(key=lambda el: (-el['e'], -el['s'], el['pos']))
        return ended[0]['pos']

    # ── resolvable region / effective interval ────────────────────────────────
    def region(self, pos):
        if pos in self._regions:
            return self._regions[pos]
        p = self.by_pos[pos]
        i = bisect.bisect_left(self.starts, p['s'])
        cover = []
        for q in self.N[i:]:
            if q['s'] >= p['e']:
                break
            if q['pos'] == pos:
                continue
            if q['s'] > p['s'] or (q['s'] == p['s'] and q['pos'] < pos):
                cover.append((q['s'], min(q['e'], p['e'])))
        cover.sort()
        pieces, cur = [], p['s']
        for a, b in cover:
            if a > cur + EPS:
                pieces.append((cur, a))
            cur = max(cur, b)
        if p['e'] > cur + EPS:
            pieces.append((cur, p['e']))
        self._regions[pos] = pieces
        return pieces

    def effective(self, pos):
        for a, b in self.region(pos):
            if b - a >= L_MIN - EPS:
                return (a, b)
        return None

    def classify(self, pos):
        if self.effective(pos):
            return 'REACHABLE'
        return 'SUB_RESOLUTION' if self.region(pos) else 'OBSCURED'

    # ── phrase -> seek target ─────────────────────────────────────────────────
    def seek_target(self, pos):
        """Media time to seek to, or None when the phrase is not reachable."""
        eff = self.effective(pos)
        if not eff:
            return None
        a, b = eff
        return a + min(NUDGE, (b - a) / 2) + self.delta

    def tolerance(self, pos):
        a, b = self.effective(pos)
        return min(TAU_MAX, (b - a) / 2)


class SeekController:
    """Client-side seek bookkeeping: operation ids and bundle version (conditions 1 and 5)."""

    def __init__(self, index, version):
        self.index, self.version, self.op, self.pending = index, version, 0, None

    def request(self, pos):
        self.op += 1
        target = self.index.seek_target(pos)
        self.pending = dict(op=self.op, pos=pos, target=target, version=self.version)
        if target is None:
            # bounded recovery: seek to the phrase start; never claim p; highlight what resolves
            p = self.index.by_pos[pos]
            return dict(op=self.op, seek_to=p['s'] + self.index.delta, status='TARGET_UNREACHABLE',
                        classification=self.index.classify(pos))
        return dict(op=self.op, seek_to=target, status='ISSUED')

    def change_version(self, index, version):
        self.index, self.version = index, version

    def completed(self, op, landing):
        """Media layer reports completion of seek `op` with the landing time."""
        pend = self.pending
        if pend is None or op != pend['op']:
            return dict(status='STALE_OPERATION', write=False)                  # cond. 5 / 1
        if pend['version'] != self.version:
            return dict(status='VERSION_CHANGED', write=False)                  # cond. 5
        pos, idx = pend['pos'], self.index
        resolved = idx.resolve(landing)
        if pend['target'] is None:
            # unreachable target: confirmation of the *resolved* phrase only, never of pos
            return dict(status='TARGET_UNREACHABLE', write=False, highlight=resolved)
        p = idx.by_pos[pos]
        tp = landing - idx.delta
        if abs(landing - pend['target']) > idx.tolerance(pos) + EPS:
            return dict(status='UNCONFIRMED_TOLERANCE', write=False, highlight=resolved)   # cond. 2
        if not (p['s'] <= tp < p['e']):
            return dict(status='UNCONFIRMED_INTERVAL', write=False, highlight=resolved)    # cond. 3
        if resolved != pos:
            return dict(status='UNCONFIRMED_RESOLVER', write=False, highlight=resolved)    # cond. 4
        self.pending = None
        return dict(status='CONFIRMED', write=True, highlight=pos)


def b_rule_false_confirmations(idx):
    """Checkpoint B rule (interval + tolerance, no resolver check), landing exactly on the B target."""
    out = []
    for p in idx.N:
        d = p['e'] - p['s']
        t = p['s'] + min(NUDGE, d / 2) + idx.delta
        if idx.resolve(t) != p['pos']:
            out.append(p['pos'])
    return out


def measure(elements, delta=0.0):
    idx = Index(elements, delta)
    classes = {'REACHABLE': 0, 'SUB_RESOLUTION': 0, 'OBSCURED': 0}
    overlap = {'partial': 0, 'contained': 0, 'identical_start': 0}
    for k, p in enumerate(idx.N):
        classes[idx.classify(p['pos'])] += 1
        if k + 1 < len(idx.N):
            q = idx.N[k + 1]
            if q['s'] == p['s']:
                overlap['identical_start'] += 1
            elif q['s'] < p['e']:
                overlap['contained' if q['e'] <= p['e'] else 'partial'] += 1
    durations = sorted(p['e'] - p['s'] for p in idx.N)
    return dict(elements=len(elements), narratable=len(idx.N), classes=classes,
                adjacent_overlaps_start_sorted=overlap,
                narratable_shorter_than_L_MIN=sum(1 for d in durations if d < L_MIN),
                b_rule_false_confirmations=len(b_rule_false_confirmations(idx)),
                min_duration_s=round(durations[0], 3) if durations else None)


def load_local_map(path):
    raw = json.load(open(path))
    def num(v):
        try:
            return float(v) if v is not None else None
        except (TypeError, ValueError):
            return None
    return [dict(pos=k, type=el.get('t') or 'text', s=num(el.get('s')), e=num(el.get('e')),
                 x=bool(el.get('x'))) for k, el in enumerate(raw or [])]


if __name__ == '__main__':
    for path in sys.argv[1:]:
        els = load_local_map(path)
        print(json.dumps(dict(map=path.rsplit('/', 1)[-1], **measure(els))))
