"""SEC-01-I2: each case removes one part of the protection that closes an obsolete reader when its session ends or is
replaced (PA-SEC-I1-01). Run from the repository root; optional arguments select ids (L01 L02 ...). Files are always
restored. The unmodified code must pass first."""
import re, subprocess, sys
B='services/mobile/src/'; T=B+'auth/token-storage.ts'; R=B+'screens/reader/ReaderScreen.tsx'; H=B+'lib/playback/use-reader-playback.ts'
M=[
# the session tells
('L01-nobody-is-told',T,"  [...watchers].forEach((watcher) => {","  [].forEach((watcher: () => void) => {"),
('L02-sign-out-tells-nobody',T,"  const mine = (generation += 1);\n  generationChanged();\n  return inTurn(","  const mine = (generation += 1);\n  return inTurn("),
('L03-replacement-tells-nobody',T,"    const mine = (generation += 1);\n    generationChanged();","    const mine = (generation += 1);"),
('L04-already-ended-not-told',T,"      if (at !== generation) {\n        ended();\n        return () => {};","      if (at !== generation) {\n        return () => {};"),
('L05-told-again-and-again',T,"        watchers.delete(watcher);\n        ended();","        ended();"),
('L06-one-throwing-silences-the-rest',T,"    try { watcher(); } catch { /* one watcher cannot keep the others from hearing it */ }","    watcher();"),
('L07-stopped-listener-still-told',T,"      return () => { watchers.delete(watcher); };","      return () => {};"),
# the reader closes
('L08-reader-not-listening',R,"  useEffect(() => owner.onEnd(() => {","  useEffect(() => (() => {"),
('L09-player-not-released-at-once',R,"    current.current.release();\n",""),
('L10-reader-not-marked-ended',R,"    current.current.release();\n    setEnded(true);","    current.current.release();"),
('L11-reader-still-alive-after-end',R,"  const alive = useCallback(() => owner.isCurrent(), [owner]);","  const alive = useCallback(() => true, [owner]);"),
('L12-source-kept-after-close',R,"url: listening && !ended ? audioUrl : null","url: listening ? audioUrl : null"),
('L13-content-still-drawn',R,"  if (ended) {\n    return (","  if (false) {\n    return ("),
# what an obsolete reader may still do
('L14-recovery-asks-after-close',R,"      if (!alive()) throw new Error('reader closed');\n      const account","      const account"),
('L15-recovery-asks-as-whoever',R,"`/books/${bookId}`, account ? { account } : undefined)","`/books/${bookId}`)"),
('L16-save-fragment-after-close',R,"    if (!selectedPhrase || !alive()) return;","    if (!selectedPhrase) return;"),
('L17-save-selection-after-close',R,"    if (!frag || !alive()) return;","    if (!frag) return;"),
('L18-club-after-close',R,"    if (!selectedPhrase || !clubComment.trim() || !alive()) return;","    if (!selectedPhrase || !clubComment.trim()) return;"),
('L19-club-list-after-close',R,"  const handleOpenClubComment = useCallback(async () => {\n    if (!alive()) return;","  const handleOpenClubComment = useCallback(async () => {"),
('L24-club-post-as-whoever',R,"clubComment.trim(), account ? { account } : undefined);","clubComment.trim());"),
('L25-club-list-as-whoever',R,"clubsApi.getMyClubs(account ? { account } : undefined);","clubsApi.getMyClubs();"),
# the shared hook's release
('L20-release-does-not-destroy',H,"        waiting.current = null;\n        c?.destroy();\n        setSnapshot(IDLE);","        waiting.current = null;\n        setSnapshot(IDLE);"),
('L21-release-keeps-controller',H,"        const c = controller.current;\n        controller.current = null;\n        waiting.current = null;\n        c?.destroy();","        const c = controller.current;\n        waiting.current = null;\n        c?.destroy();"),
('L22-release-keeps-snapshot',H,"        c?.destroy();\n        setSnapshot(IDLE);\n      },","        c?.destroy();\n      },"),
('L23-release-keeps-waiting-request',H,"        controller.current = null;\n        waiting.current = null;\n        c?.destroy();\n        setSnapshot","        controller.current = null;\n        c?.destroy();\n        setSnapshot"),
]
def jest():
    for _ in range(2):
        r=subprocess.run(['npx','--no-install','jest','--maxWorkers=2','security|playback/use-reader-playback|ReaderScreen'],cwd='services/mobile',capture_output=True,text=True,timeout=400); o=r.stdout+r.stderr
        m=re.search(r'^Tests:\s+(.*)$',o,re.M)
        if m: return m.group(1),bool(re.search(r'error.*TS\d+',o))
    return None,False
if len(sys.argv)>1: M=[m for m in M if m[0].split('-')[0] in sys.argv[1:]]
for n,f,a,b in M: assert open(f).read().count(a)==1,(n,open(f).read().count(a))
base,_=jest()
if not base or 'failed' in base: sys.exit(f'the unmodified code does not pass ({base})')
print('baseline:',base,flush=True)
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
