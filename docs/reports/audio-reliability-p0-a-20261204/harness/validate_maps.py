# ARP0-A scratch: structural validation of sync maps (no content printed).
import json, sys, statistics
maps = json.load(open(sys.argv[1]))
rows = []
for m in maps:
    P = m['phrases']; n = len(P)
    idx = [p.get('index') for p in P]; missingIdx = sum(1 for i in idx if i is None)
    dup = n - len(set(idx)); contiguous = idx == list(range(n))
    types = {}
    for p in P: types[p.get('type','(none)')] = types.get(p.get('type','(none)'),0)+1
    timed = [p for p in P if (p.get('endTime') or 0) > (p.get('startTime') or 0)]
    zero = [p for p in P if (p.get('endTime') or 0) == (p.get('startTime') or 0)]
    neg = [p for p in P if (p.get('endTime') or 0) < (p.get('startTime') or 0)]
    text_untimed = [p for p in P if p.get('type','text')=='text' and (p.get('endTime') or 0) <= (p.get('startTime') or 0)]
    exc = sum(1 for p in P if p.get('exception'))
    bad = sum(1 for p in P if not isinstance(p.get('startTime'),(int,float)) or not isinstance(p.get('endTime'),(int,float)))
    starts = [p['startTime'] for p in timed]
    nonmono = sum(1 for a,b in zip(starts, starts[1:]) if b < a)
    overl = sum(1 for a,b in zip(timed, timed[1:]) if b['startTime'] < a['endTime'] - 1e-6)
    gaps = [b['startTime']-a['endTime'] for a,b in zip(timed, timed[1:])]
    big = sum(1 for g in gaps if g > 10)
    first_timed_idx = timed[0].get('index') if timed else None
    first_start = timed[0]['startTime'] if timed else None
    zero_start_timed = sum(1 for p in timed if p['startTime']==0)
    durs = [p['endTime']-p['startTime'] for p in timed]
    last_end = max((p['endTime'] for p in timed), default=None)
    rows.append(dict(title=m['title'][:28], src=m['source'], cov=m['coverage'], n=n, missingIdx=missingIdx, dupIdx=dup, contiguous=contiguous,
        types=types, timed=len(timed), zeroDur=len(zero), negDur=len(neg), textUntimed=len(text_untimed), exception=exc,
        malformed=bad, nonMonotonicStarts=nonmono, overlaps=overl, gapsOver10s=big,
        maxGap=round(max(gaps),1) if gaps else None, firstTimedIdx=first_timed_idx, firstStart=first_start,
        timedStartingAtZero=zero_start_timed, medianDur=round(statistics.median(durs),2) if durs else None,
        maxDur=round(max(durs),1) if durs else None, lastEnd=round(last_end,1) if last_end else None))
json.dump(rows, open(sys.argv[2],'w'), indent=1)
for r in rows:
    print(f"{r['title']:<28} {r['src']:<7} n={r['n']:<5} noIdx={r['missingIdx']} dup={r['dupIdx']} contig={r['contiguous']} timed={r['timed']:<5} zero={r['zeroDur']:<5} textUntimed={r['textUntimed']:<5} exc={r['exception']:<4} nonmono={r['nonMonotonicStarts']:<4} overlap={r['overlaps']:<4} gap>10s={r['gapsOver10s']:<3} first={r['firstTimedIdx']}@{r['firstStart']} zeroStartTimed={r['timedStartingAtZero']} lastEnd={r['lastEnd']} cov={r['cov']}")
