"""SEC-01-I1: what only the combined code has. Each case removes one binding between the reader's progress path and the SEC-01 session.
Run from the repository root; optional arguments select ids. Files are always restored."""
import re, subprocess, sys
B='services/mobile/src/'; PS=B+'offline/progress-sync.ts'; N=B+'hooks/useNetworkSync.ts'; R=B+'screens/reader/ReaderScreen.tsx'
M=[
('X01-reader-position-sent-for-whoever-is-signed-in',PS,"{ phraseIndex }, { account })","{ phraseIndex })"),
('X02-replayed-position-not-bound',N,"    updateProgress: replayProgress,","    updateProgress: ({ bookId, phraseIndex }) => apiClient.post(`/books/${bookId}/progress`, { phraseIndex }),"),
('X03-left-reader-still-records',PS,"      if (!open || !mine()) return;","      if (!open) return;"),
('X04-reader-asks-again-whose-it-is',PS,"(mine() ? accountOf(token) : null)","accountOf(token)"),
('X05-reader-fragments-for-whoever-is-signed-in',R,"    const account = await owner.account;\n    const entry = { ...fragment,","    const account = await openOwner().account;\n    const entry = { ...fragment,"),
]
def jest():
    for _ in range(2):
        r=subprocess.run(['npx','--no-install','jest','--maxWorkers=2','security|offline|auth|api|lib/account|Reader|playback'],cwd='services/mobile',capture_output=True,text=True,timeout=400); o=r.stdout+r.stderr
        m=re.search(r'^Tests:\s+(.*)$',o,re.M)
        if m: return m.group(1),bool(re.search(r'error.*TS\d+',o))
    return None,False
if len(sys.argv)>1: M=[m for m in M if m[0].split('-')[0] in sys.argv[1:]]
for n,f,a,b in M: assert open(f).read().count(a)==1,(n,open(f).read().count(a))
base,_=jest()
if not base or 'failed' in base: sys.exit(f'the unmodified code does not pass ({base})')
alive=[]
for n,f,a,b in M:
    keep=open(f).read()
    try:
        open(f,'w').write(keep.replace(a,b)); res,ts=jest(); k=re.search(r'(\d+) failed',res or '')
        out=f'killed ({k.group(1)})' if k and not ts else 'TS-ERROR' if ts else 'SURVIVED' if res else 'NO RESULT'
        if not k or ts: alive.append(n)
    finally: open(f,'w').write(keep)
    print(n,'=>',out,flush=True)
print(f'Result: {len(M)} mutants; not killed: {alive or "none"}')
