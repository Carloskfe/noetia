#!/usr/bin/env python3
"""NEM-027 Checkpoint B — PA-A1-05: does a time-only seek tolerance accept a NEIGHBOURING phrase?
usage: python3 -I neighbour-risk.py <map.json>   (a sync map's phrases array, e.g. read-only from local dev)
For every 3rd narratable phrase: target = start + min(0.25, dur/2) (today's web nudge). A landing at
target -/+ tol is "accepted" by a time-only check; it is WRONG when the A.1 resolver (product-contract
§3.2: overlap -> greatest start; gap -> hold latest ended) maps the landing to a different phrase.
Also evaluates the proposed phrase-aware rule: confirmed iff the landing lies inside the TARGET
phrase's own interval [start, end) AND |landing - target| <= tau (tau = min(0.25 s, dur/2)). No network, no database; reads one local file."""
import json, sys, statistics
P = json.load(open(sys.argv[1]))
C = [(p['startTime'], p['endTime'], i) for i, p in enumerate(P)
     if isinstance(p, dict) and p.get('type', 'text') == 'text' and not p.get('exception')
     and isinstance(p.get('startTime'), (int, float)) and isinstance(p.get('endTime'), (int, float))
     and p['endTime'] > p['startTime'] >= 0]
def resolve(t):
    inside = [c for c in C if c[0] <= t < c[1]]
    if inside: return max(inside, key=lambda c: (c[0], -c[2]))[2]
    ended = [c for c in C if c[1] <= t]
    return max(ended, key=lambda c: (c[1], c[0], -c[2]))[2] if ended else -1
d = [e - s for s, e, _ in C]
print(f"narratable timed phrases: {len(C)}; duration median {statistics.median(d):.2f}s; <1.5s: {sum(x < 1.5 for x in d)}; <0.5s: {sum(x < 0.5 for x in d)}")
sample = C[::3]
for tol in (0.75, 0.5, 0.25, 0.1):
    early = late = 0
    for s, e, i in sample:
        tgt = s + min(0.25, (e - s) / 2)
        if resolve(tgt - tol) != i: early += 1
        if resolve(tgt + tol) != i: late += 1
    print(f"time-only tolerance ±{tol:.2f}s: sampled {len(sample)}; edge landing resolves to a DIFFERENT phrase — early side {early}, late side {late}")
self_ok = sum(resolve(s + min(0.25, (e - s) / 2)) == i for s, e, i in sample)
print(f"exact landing on target resolves to the intended phrase: {self_ok}/{len(sample)} (the rest are overlap/regression cases where another phrase wins by rule)")
acc = wrong = 0
for s_, e, i in sample:
    tgt = s_ + min(0.25, (e - s_) / 2); tau = min(0.25, (e - s_) / 2)
    for land in (tgt - 0.75, tgt - tau, tgt, tgt + tau, tgt + 0.75):
        ok = s_ <= land < e and abs(land - tgt) <= tau + 1e-9
        if ok:
            acc += 1
            if not (s_ <= land < e): wrong += 1
print(f"phrase-aware rule over 5 landings per target: accepted {acc}, accepted outside the target interval {wrong} (0 by construction); +/-0.75 s landings accepted: "
      + str(sum(1 for s_, e, i in sample for land in (s_ + min(0.25, (e - s_) / 2) - 0.75, s_ + min(0.25, (e - s_) / 2) + 0.75)
                if s_ <= land < e and abs(land - (s_ + min(0.25, (e - s_) / 2))) <= min(0.25, (e - s_) / 2) + 1e-9)))
