#!/usr/bin/env python3
"""NEM-027 C/D-2 — EXPERIMENTAL v2 aligner (report harness only; never application code).

Times the FROZEN phrase list against transcript words; changes only startTime/endTime/exception.
1. text token stream T (narratable phrases, canonical order) and transcript word stream W (time order);
2. anchors: 4-grams unique in BOTH streams; longest increasing subsequence of (i_T, j_W) -> monotone backbone;
3. gaps between anchors: banded edit-distance alignment (match = equal normalised tokens); gaps whose
   product of lengths exceeds MAX_CELLS, or whose length ratio is implausible, stay UNALIGNED (no guess);
4. phrase timing = first/last aligned word of the phrase; a phrase needs >= half its tokens aligned
   (1 of 1-2 tokens) and its aligned words must be contiguous within a 2x window, else it is unmatched;
5. unmatched classification: 'no_transcript' when no transcript words exist between its neighbours'
   times, else 'alignment_gap' (ambiguous / not found). No sorting, clamping or stretching.
"""
import bisect, re, unicodedata

MAX_CELLS = 4_000_000


def norm(w):
    w = unicodedata.normalize('NFD', w.lower())
    w = ''.join(c for c in w if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^a-z0-9ñ]', '', w)


def lis(pairs):
    """pairs sorted by i; return LIS by j (strictly increasing) — O(n log n)."""
    tails, idx, prev = [], [], [None] * len(pairs)
    for k, (_, j) in enumerate(pairs):
        p = bisect.bisect_left(tails, j)
        if p == len(tails):
            tails.append(j); idx.append(k)
        else:
            tails[p] = j; idx[p] = k
        prev[k] = idx[p - 1] if p else None
    out, k = [], idx[-1] if idx else None
    while k is not None:
        out.append(pairs[k]); k = prev[k]
    return out[::-1]


def band_align(a, b):
    """Edit-distance alignment of token lists a, b; returns list of (ia, ib) matches."""
    n, m = len(a), len(b)
    if n == 0 or m == 0 or n * m > MAX_CELLS or max(n, m) > 4 * min(n, m) + 20:
        return []
    band = abs(n - m) + 25
    INF = 10 ** 9
    D = [[INF] * (m + 1) for _ in range(n + 1)]
    D[0][0] = 0
    for i in range(n + 1):
        lo, hi = max(0, i * m // max(1, n) - band), min(m, i * m // max(1, n) + band)
        for j in range(lo, hi + 1):
            if i == 0 and j == 0:
                continue
            best = INF
            if i and j and D[i - 1][j - 1] < INF:
                best = D[i - 1][j - 1] + (0 if a[i - 1] == b[j - 1] else 1)
            if i and D[i - 1][j] + 1 < best:
                best = D[i - 1][j] + 1
            if j and D[i][j - 1] + 1 < best:
                best = D[i][j - 1] + 1
            D[i][j] = best
    if D[n][m] >= INF:
        return []
    i, j, out = n, m, []
    while i and j:
        if a[i - 1] == b[j - 1] and D[i][j] == D[i - 1][j - 1]:
            out.append((i - 1, j - 1)); i -= 1; j -= 1
        elif D[i][j] == D[i - 1][j - 1] + 1:
            i -= 1; j -= 1
        elif D[i][j] == D[i - 1][j] + 1:
            i -= 1
        else:
            j -= 1
    return out[::-1]


def align(phrases, words):
    out = [dict(p) for p in phrases]
    T, owner = [], []
    for k, p in enumerate(phrases):
        if p.get('type', 'text') == 'text':
            for t in (norm(x) for x in p['text'].split()):
                if t:
                    T.append(t); owner.append(k)
    W = [(norm(w['word']), w['start'], w['end']) for w in words]
    W = [w for w in W if w[0]]
    Wt = [w[0] for w in W]

    def grams(seq):
        d = {}
        for i in range(len(seq) - 3):
            d.setdefault(tuple(seq[i:i + 4]), []).append(i)
        return {g: v[0] for g, v in d.items() if len(v) == 1}
    gt, gw = grams(T), grams(Wt)
    pairs = sorted((gt[g], gw[g]) for g in gt.keys() & gw.keys())
    backbone = lis(pairs)
    match = {}
    for (i, j) in backbone:
        for d in range(4):
            match[i + d] = j + d
    keys = sorted(match)
    # gaps: before first anchor, between anchors, after last anchor
    bounds = [(-1, -1)] + [(i, match[i]) for i in keys] + [(len(T), len(Wt))]
    for (i0, j0), (i1, j1) in zip(bounds, bounds[1:]):
        if i1 - i0 > 1 and j1 - j0 > 1:
            for (a, b) in band_align(T[i0 + 1:i1], Wt[j0 + 1:j1]):
                match[i0 + 1 + a] = j0 + 1 + b
    per = {}
    for i, j in match.items():
        per.setdefault(owner[i], []).append(j)
    ntok = {}
    for k in owner:
        ntok[k] = ntok.get(k, 0) + 1
    stats = dict(anchors=len(backbone), matched_tokens=len(match), text_tokens=len(T), transcript_words=len(W), unmatched={})
    for k, p in enumerate(out):
        if p.get('type', 'text') != 'text':
            continue
        js = sorted(per.get(k, []))
        need = 1 if ntok.get(k, 0) <= 2 else (ntok[k] + 1) // 2
        if len(js) >= need and js and (js[-1] - js[0]) <= 2 * ntok[k] + 2 and W[js[-1]][2] > W[js[0]][1]:
            p['startTime'] = round(W[js[0]][1], 3); p['endTime'] = round(W[js[-1]][2], 3); p.pop('exception', None)
        else:
            p['startTime'] = 0; p['endTime'] = 0; p['exception'] = True
    # classification of unmatched phrases (metadata only)
    timed_k = [k for k, p in enumerate(out) if p.get('type', 'text') == 'text' and not p.get('exception')]
    for k, p in enumerate(out):
        if p.get('type', 'text') == 'text' and p.get('exception'):
            lo = max([j for j in timed_k if j < k], default=None); hi = min([j for j in timed_k if j > k], default=None)
            t0 = out[lo]['endTime'] if lo is not None else 0.0
            t1 = out[hi]['startTime'] if hi is not None else float('inf')
            between = sum(1 for w in W if t0 < (w[1] + w[2]) / 2 < t1)
            stats['unmatched'][k] = 'no_transcript' if between == 0 else 'alignment_gap'
    return out, stats
