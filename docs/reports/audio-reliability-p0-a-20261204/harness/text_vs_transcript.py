# ARP0-A scratch: correspondence of map phrase text vs committed Whisper transcript text at the
# phrase's timestamps (transcript = proxy for the audio). Prints scores only, never book text.
import json, re, sys, unicodedata, statistics
maps = {m['title']: m for m in json.load(open(sys.argv[1]))}
P = maps[sys.argv[2]]['phrases']; vtt = open(sys.argv[3], encoding='utf-8').read()
def norm(s):
    s = unicodedata.normalize('NFD', s.lower()); s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    return re.findall(r"[a-zñ0-9]+", s)
cues = []
for m in re.finditer(r'(\d+):(\d\d):(\d\d)\.(\d{3}) --> (\d+):(\d\d):(\d\d)\.(\d{3})[^\n]*\n(.*?)(?:\n\n|\Z)', vtt, re.S):
    g = list(map(int, m.groups()[:8])); s = g[0]*3600+g[1]*60+g[2]+g[3]/1000; e = g[4]*3600+g[5]*60+g[6]+g[7]/1000
    cues.append((s, e, norm(m.group(9))))
last_cue = cues[-1][1] if cues else 0
def score(p, slack=1.0):
    words = [w for s, e, ws in cues if e >= p['startTime']-slack and s <= p['endTime']+slack for w in ws]
    toks = norm(p['text'])
    if not toks: return None
    hit = sum(1 for t in toks if t in set(words))
    return hit/len(toks)
timed = [(i, p) for i, p in enumerate(P) if p['endTime'] > p['startTime'] and p.get('type','text') == 'text']
heads = [i for i, p in enumerate(P) if p.get('type') == 'heading']
n = len(timed)
picks = {'begin': timed[:5], 'middle': timed[n//2-2:n//2+3], 'end': timed[-5:]}
# first timed phrase after each of 3 headings in the middle of the book (chapter transitions)
trans = []
for h in heads[len(heads)//3: len(heads)//3+3]:
    nxt = next(((i, p) for i, p in timed if i > h), None)
    if nxt: trans.append(nxt)
picks['chapter-transition'] = trans
print(f"{sys.argv[2]}: transcript cues={len(cues)} lastCueEnd={last_cue:.1f}s mapLastEnd={max(p['endTime'] for _,p in timed):.1f}s")
allsc = []
for k, items in picks.items():
    sc = [score(p) for _, p in items]; allsc += [x for x in sc if x is not None]
    print(f"  {k:<19} idx={[i for i,_ in items]} token-containment={[round(x,2) if x is not None else None for x in sc]}")
# whole-map distribution (every 10th timed phrase)
dist = [x for x in (score(p) for _, p in timed[::10]) if x is not None]
print(f"  every-10th phrase (n={len(dist)}): median={statistics.median(dist):.2f} share<0.5={sum(1 for x in dist if x<0.5)/len(dist):.1%}")
# regressed (non-monotonic) phrases specifically
reg = [timed[k][1] for k in range(1, n) if timed[k][1]['startTime'] < timed[k-1][1]['startTime']]
rs = [x for x in (score(p) for p in reg) if x is not None]
if rs: print(f"  start-regressed phrases (n={len(rs)}): median containment={statistics.median(rs):.2f} share<0.5={sum(1 for x in rs if x<0.5)/len(rs):.1%}")
# For each start-regressed phrase: is its text ALSO present in the transcript between its
# neighbours (the expected position)? If yes, the stored time is a mis-anchor to an earlier occurrence.
idx_pos = {i: k for k, (i, _) in enumerate(timed)}
found_expected = 0; checked = 0; offsets = []
for k in range(1, n - 1):
    i, p = timed[k]; prev = timed[k-1][1]; nxt = timed[k+1][1]
    if p['startTime'] >= prev['startTime']: continue
    toks = norm(p['text'])
    if not toks: continue
    lo, hi = prev['startTime'], max(prev['endTime'], nxt['startTime']) + 2
    window = [w for s, e, ws in cues if e >= lo and s <= hi for w in ws]
    checked += 1
    if all(t in set(window) for t in toks):
        found_expected += 1; offsets.append(prev['startTime'] - p['startTime'])
if checked:
    print(f"  regressed phrases whose text is ALSO present at the expected position: {found_expected}/{checked}; median mis-anchor {statistics.median(offsets):.1f}s early")
