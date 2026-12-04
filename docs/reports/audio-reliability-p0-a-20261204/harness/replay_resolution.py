# ARP0-A scratch: replay web/mobile phrase resolution over a sync map (no text printed).
# Mirrors services/web/lib/reader-utils.ts phraseAt/activePhraseForPlayback (8f2f294 L49-95)
# and services/mobile/src/hooks/useAudioPlayer.ts L33-40 (same scan, no offset).
import json, sys
maps = {m['title']: m for m in json.load(open(sys.argv[1]))}
title = sys.argv[2]
P = maps[title]['phrases']
def phrase_at(t):
    active = -1
    for i, p in enumerate(P):
        s, e = p.get('startTime') or 0, p.get('endTime') or 0
        if e <= s: continue
        if t < s: break
        active = i
    return active
timed = [(i, p['startTime'], p['endTime']) for i, p in enumerate(P) if (p.get('endTime') or 0) > (p.get('startTime') or 0)]
# regressions in start times
regs = [(timed[k][0], round(timed[k-1][1]-timed[k][1],2)) for k in range(1,len(timed)) if timed[k][1] < timed[k-1][1]]
regs_mag = sorted(r[1] for r in regs)
print(f"{title}: phrases={len(P)} timed={len(timed)} startRegressions={len(regs)}")
if regs_mag:
    import statistics
    print(f"  regression size s: min={regs_mag[0]} median={statistics.median(regs_mag)} p90={regs_mag[int(.9*len(regs_mag))-1]} max={regs_mag[-1]}")
end = max(e for _, _, e in timed)
step = 0.5
total = wrong = backwards = 0
prev = -1
seen = set()
for k in range(int(end/step)):
    t = k*step
    w = phrase_at(t - 0.25)
    total += 1
    seen.add(w)
    if w >= 0:
        s, e = P[w]['startTime'], P[w]['endTime']
        # is there a later-started timed phrase containing t that the early-break scan skipped?
    if prev >= 0 and w >= 0 and w < prev: backwards += 1
    prev = w if w >= 0 else prev
# exact containment check with full scan (ground truth = latest-started phrase whose interval contains t)
def truth(t):
    best = -1; bs = -1
    for i, s, e in timed:
        if s <= t < e and s >= bs: best, bs = i, s
    return best
mism = 0; samples = 0
for k in range(0, int(end/step), 4):  # every 2 s
    t = k*step
    tr = truth(t)
    if tr < 0: continue
    samples += 1
    if phrase_at(t) != tr: mism += 1
unreached = [i for i, _, _ in timed if i not in seen]
print(f"  web replay @0.5s steps: highlight moved BACKWARD {backwards} times; timed phrases never highlighted during continuous play: {len(unreached)}")
print(f"  scan result != containing phrase (no offset, every 2s, where a containing phrase exists): {mism}/{samples}")
