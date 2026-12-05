#!/usr/bin/env python3
"""NEM-027 G0 — checks the arithmetic of the G0 consolidation (inputs as transmitted; no production access)."""
import collections, sys
fails = []
def ok(c, m): print(('PASS ' if c else 'FAIL ') + m); c or fails.append(m)
# G0-5 per-book reading-progress counts [PD]
rp = [2, 3, 2, 1, 2, 1, 2, 2, 1, 1, 1, 2, 2, 1, 1, 1, 2, 2, 2, 1, 1, 1, 1, 2, 3]
ok(len(rp) == 25 and sum(rp) == 40, f'G0-5: {len(rp)} books, {sum(rp)} records, distribution {dict(sorted(collections.Counter(rp).items()))}')
# G0-2b Genesis walk [OR]
g = [(0, 1721.522, 65902), (13773312, 1756.082, 67225), (27823104, 1512.829, 57913)]
ok(sum(x[2] for x in g) == 191040, 'G0-2b: frames sum 191,040')
ok(round(sum(x[1] for x in g), 3) == 4990.433, 'G0-2b: durations sum 4,990.433 s')
ok(all(round(f * 576 / 22050, 3) == d for _, d, f in g), 'G0-2b: duration = frames x 576 / 22050 per segment')
ok(40894464 == 39 * 1048576, 'G0-2b: bytes read = 39 MiB')
es = [1722.622, 3478.763]  # genesis.merged.vtt section announcements (repo)
cum = [1721.522, 1721.522 + 1756.082]
ok(all(0 < e - c < 1.5 for e, c in zip(es, cum)), f'G0-2b vs Spanish transcript offsets {[round(e - c, 3) for e, c in zip(es, cum)]} s')
# G0-2a Eph/Phil vs archive.org _64kb.mp3 sizes (public metadata)
sizes = [6905340, 4819933, 5617399, 6211319, 8802455, 8215430]
starts = [0, 6905340, 11725273, 17342672, 23553991, 32356446]
c = 0
for i, s in enumerate(sizes):
    ok(c == starts[i], f'G0-2a: segment {i + 1} start {starts[i]} = cumulative archive.org size {c}'); c += s
ok(c == 40571876, 'G0-2a: sum of 6 archive.org files = object size 40,571,876')
ok(round(702.093 + 776.333, 3) == 1478.426, 'Ephesians candidate 1,478.426 s')
ok(23553991 - 11725273 == 11828718 and 32356446 - 23553991 == 8802455, 'candidate byte lengths')
# G0-4 storage gate
S, F = 414921494528, 177041461248
R = max(0.10 * S, 20 * 2**30)
ok(abs((F - R) / 8 / 1e9 - 16.94) < 0.01, f'gate: space-only max (G=0, m=7) {(F - R) / 8 / 1e9:.2f} GB')
ok(abs((F - R - 10e9) / 8 / 1e9 - 15.69) < 0.01, f'gate: G=10 GB {(F - R - 10e9) / 8 / 1e9:.2f} GB')
ok(abs((F - R - 10e9) / 9 / 1e9 - 13.95) < 0.01, f'gate: m=8 {(F - R - 10e9) / 9 / 1e9:.2f} GB')
ok(13014995149 - 13014543419 == 451730, 'audio dir - inventory = 451,730 B')
sys.exit(1 if fails else 0)
