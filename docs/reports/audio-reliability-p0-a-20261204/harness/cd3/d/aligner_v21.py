#!/usr/bin/env python3
"""NEM-027 C/D-3 — EXPERIMENTAL v2.1 aligner (report harness only). Successor of cd2/d/aligner_v2.py (unchanged).

Same contract: times the FROZEN phrase list; changes only startTime/endTime/exception; no sorting, clamping or
stretching; zero chronological regressions by construction (monotone matches).
Refinements for repeated passages (refrains, recurring verses):
  1. recursive LOCAL anchoring: in every gap between accepted anchors, n-grams (n = 6, 5, 4, 3, 2) that are
     unique INSIDE that gap on both sides become anchors (longest increasing subsequence keeps monotonicity);
     a refrain that is ambiguous book-wide is usually unique between its neighbouring unique passages;
  2. optional chapter constraint: when per-segment transcript word ranges are supplied and the text has the
     same number of chapters (headings), alignment never crosses a chapter boundary;
  3. adaptive bounded bands for the remaining small gaps (band = |n - m| + max(25, 10 % of the gap),
     cells capped at MAX_CELLS);
  4. explicit ambiguity classification: a phrase left unmatched whose text recurs nearby in the book is
     'ambiguous_repeat'; otherwise 'no_transcript' / 'alignment_gap' as in v2.
"""
import bisect, importlib.util, os

_s = importlib.util.spec_from_file_location('v2', os.path.join(os.path.dirname(__file__), '..', '..', 'cd2', 'd', 'aligner_v2.py'))
v2 = importlib.util.module_from_spec(_s); _s.loader.exec_module(v2)
norm, lis = v2.norm, v2.lis
MAX_CELLS = 6_000_000
NS = (6, 5, 4, 3, 2)


def local_anchors(T, W, i0, i1, j0, j1):
    """Unique-within-range n-gram anchors between T[i0:i1] and W[j0:j1], monotone (LIS)."""
    for n in NS:
        if i1 - i0 < n or j1 - j0 < n:
            continue
        def uniq(seq, a, b):
            d = {}
            for k in range(a, b - n + 1):
                d.setdefault(tuple(seq[k:k + n]), []).append(k)
            return {g: v[0] for g, v in d.items() if len(v) == 1}
        ut, uw = uniq(T, i0, i1), uniq(W, j0, j1)
        pairs = sorted((ut[g], uw[g]) for g in ut.keys() & uw.keys())
        if pairs:
            return [(i, j, n) for (i, j) in lis(pairs)]
    return []


def band_align(a, b):
    n, m = len(a), len(b)
    if n == 0 or m == 0 or n * m > MAX_CELLS or max(n, m) > 4 * min(n, m) + 20:
        return []
    band = abs(n - m) + max(25, (n + m) // 20)
    INF = 10 ** 9
    D = [[INF] * (m + 1) for _ in range(n + 1)]
    D[0][0] = 0
    for i in range(n + 1):
        c = i * m // max(1, n)
        for j in range(max(0, c - band), min(m, c + band) + 1):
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


def solve(T, W, i0, i1, j0, j1, match, depth=0, stats=None):
    """Fill `match` for T[i0:i1] vs W[j0:j1] (exclusive bounds) recursively."""
    if i1 <= i0 or j1 <= j0:
        return
    anchors = local_anchors(T, W, i0, i1, j0, j1) if depth < 12 else []
    if not anchors:
        for (a, b) in band_align(T[i0:i1], W[j0:j1]):
            match[i0 + a] = j0 + b
        return
    stats['anchors'] += len(anchors)
    pi, pj = i0, j0
    for (i, j, n) in anchors:
        if i < pi or j < pj:
            continue
        solve(T, W, pi, i, pj, j, match, depth + 1, stats)
        for d in range(n):
            match[i + d] = j + d
        pi, pj = i + n, j + n
    solve(T, W, pi, i1, pj, j1, match, depth + 1, stats)


def align(phrases, words, chapter_word_ranges=None):
    out = [dict(p) for p in phrases]
    T, owner, chap_of_tok, chap = [], [], [], -1
    for k, p in enumerate(phrases):
        if p.get('type') == 'heading':
            chap += 1
        if p.get('type', 'text') == 'text':
            for t in (norm(x) for x in p['text'].split()):
                if t:
                    T.append(t); owner.append(k); chap_of_tok.append(max(chap, 0))
    Wfull = [(norm(w['word']), w['start'], w['end']) for w in words]
    Wfull = [w for w in Wfull if w[0]]
    Wt = [w[0] for w in Wfull]
    match, stats = {}, dict(anchors=0, chapter_constrained=False)
    nchap = max(chap_of_tok) + 1 if chap_of_tok else 0
    if chapter_word_ranges and len(chapter_word_ranges) == nchap:
        stats['chapter_constrained'] = True
        for c, (wa, wb) in enumerate(chapter_word_ranges):
            ti = [i for i, cc in enumerate(chap_of_tok) if cc == c]
            if ti and wb > wa:
                solve(T, Wt, ti[0], ti[-1] + 1, wa, wb, match, 0, stats)
    else:
        solve(T, Wt, 0, len(T), 0, len(Wt), match, 0, stats)
    # strictly monotone safety net: drop any non-monotone pair (should never trigger)
    last, mono = -1, {}
    for i in sorted(match):
        if match[i] > last:
            mono[i] = match[i]; last = match[i]
    stats['dropped_non_monotone'] = len(match) - len(mono)
    per, ntok = {}, {}
    for i, j in mono.items():
        per.setdefault(owner[i], []).append(j)
    for k in owner:
        ntok[k] = ntok.get(k, 0) + 1
    for k, p in enumerate(out):
        if p.get('type', 'text') != 'text':
            continue
        js = sorted(per.get(k, []))
        need = 1 if ntok.get(k, 0) <= 2 else (ntok[k] + 1) // 2
        if len(js) >= need and js and (js[-1] - js[0]) <= 2 * ntok[k] + 2 and Wfull[js[-1]][2] > Wfull[js[0]][1]:
            p['startTime'] = round(Wfull[js[0]][1], 3); p['endTime'] = round(Wfull[js[-1]][2], 3); p.pop('exception', None)
        else:
            p['startTime'] = 0; p['endTime'] = 0; p['exception'] = True
    texts = [' '.join(norm(x) for x in p.get('text', '').split()) for p in out]
    timed_k = [k for k, p in enumerate(out) if p.get('type', 'text') == 'text' and not p.get('exception')]
    stats['unmatched'] = {}
    for k, p in enumerate(out):
        if p.get('type', 'text') == 'text' and p.get('exception'):
            rep = any(texts[j] == texts[k] for j in range(max(0, k - 60), min(len(out), k + 60)) if j != k) and len(texts[k]) > 0
            lo = max([j for j in timed_k if j < k], default=None); hi = min([j for j in timed_k if j > k], default=None)
            t0 = out[lo]['endTime'] if lo is not None else 0.0
            t1 = out[hi]['startTime'] if hi is not None else float('inf')
            between = sum(1 for w in Wfull if t0 < (w[1] + w[2]) / 2 < t1)
            stats['unmatched'][k] = 'ambiguous_repeat' if rep and between else ('no_transcript' if between == 0 else 'alignment_gap')
    stats['matched_tokens'] = len(mono)
    return out, stats
