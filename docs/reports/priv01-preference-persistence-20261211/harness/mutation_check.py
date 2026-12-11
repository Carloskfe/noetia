"""PRIV-01 mutation check: one safeguard at a time is removed, and the tests must notice.
Run from the repository root; optional arguments select ids. Files are always restored."""
import re, subprocess, sys
P='services/web/lib/privacy-preferences.ts'; T='services/web/components/PrivacyTab.tsx'; A='services/web/lib/api.ts'; C='services/web/lib/account.ts'
M=[
# named in the brief
('W01-wrong-key-for-the-session',P,"localStorage.getItem('access_token')","localStorage.getItem('noetia_token')"),
('W02-wrong-key-in-the-shared-client',A,"const token = typeof window !== 'undefined' ? localStorage.getItem('access_token') : null;\n  if (account","const token = typeof window !== 'undefined' ? localStorage.getItem('noetia_token') : null;\n  if (account"),
('W03-refusal-ignored',P,"return { kind: 'rejected' };\n      answered","return { kind: 'confirmed', value };\n      answered"),
('W04-lost-answer-ignored',P,"      answered = false;\n","      return { kind: 'confirmed', value };\n"),
('W05-saved-before-the-answer',P,"this.update(key, { wanted: value, phase: 'saving' });","this.update(key, { wanted: value, phase: 'saved' });"),
('W06-a-completed-request-is-enough',P,"if (answer?.[key] === value) return","return"),
('W07-older-answer-ends-a-newer-wish',P,"      if (wanted !== asked) {","      if (wanted !== asked && wanted === null) {"),
('W08-requests-of-one-preference-overlap',P,"    if (this.working.has(key)) return;\n",""),
('W09-answer-about-somebody-else-accepted',P,"return user && user.id === account ? user : null;","return user;"),
('W10-sent-for-whoever-is-signed-in',P,"{ account, redirectOnAuthFailure: false }","{ redirectOnAuthFailure: false }"),
('W11-account-not-checked-before-sending',A,"  if (account !== undefined && accountOf(token) !== account) throw new Error('account changed');\n",""),
# around them
('W12-missing-values-invented',P,"!PRIVACY_KEYS.every((k) => typeof values[k] === 'boolean')","false"),
('W13-a-wish-is-shown-as-confirmed',P,"this.update(key, { wanted: value, phase: 'saving' });","this.update(key, { wanted: value, confirmed: value, phase: 'saving' });"),
('W14-uncertain-called-refused',P,"answered ? { kind: 'rejected' } : { kind: 'unconfirmed', value: held }","{ kind: 'rejected' }"),
('W15-server-error-called-refused',P,"status >= 400 && status < 500 && status !== 408","status >= 400 && status !== 408"),
('W16-not-looked-up',P,"const now = await this.ask({ method: 'GET' }).catch(() => null);","const now = null as Record<string, unknown> | null;"),
('W17-waits-for-ever',P,"const limit = setTimeout(() => stop.abort(), ANSWER_LIMIT_MS);","const limit = setTimeout(() => {}, ANSWER_LIMIT_MS);"),
('W18-newest-wish-not-sent-after-an-uncertain-one',P,"if (outcome.kind === 'unconfirmed' || wanted !== confirmed) continue;","if (wanted !== confirmed) continue;"),
('W19-saved-claimed-after-a-refusal',P,"phase: outcome.kind === 'confirmed' ? 'saved' : 'idle' }","phase: 'saved' }"),
('W20-values-stay-after-the-session',P,"    this.set({ status: 'ended', entries: null });\n    return false;","    return false;"),
('W21-session-not-checked-after-loading',P,"isUnauthorized(e) ? 'ended' : null));\n    if (!this.check()) return;","isUnauthorized(e) ? 'ended' : null));"),
('W22-page-left-when-the-session-ends',P,"redirectOnAuthFailure: false","redirectOnAuthFailure: true"),
('W23-the-last-wish-is-sent-without-being-kept',P,"keepalive: true","keepalive: false"),
('W24-refusal-not-said',T,"entry.phase === 'rejected' ? t.privacy.notSaved(entry.confirmed)","entry.phase === 'rejected' ? null"),
('W25-uncertainty-not-said',T,"entry.phase === 'unconfirmed' ? t.privacy.unconfirmed(entry.confirmed)","entry.phase === 'unconfirmed' ? null"),
('W26-saved-said-after-a-refusal',T,"entry.phase === 'saved' ? t.privacy.saved","entry.phase !== 'idle' ? t.privacy.saved"),
('W27-saving-not-said',T,"{saving ? t.privacy.saving :","{false ? t.privacy.saving :"),
('W28-text-names-the-wrong-state',T,"t.privacy.notSaved(entry.confirmed)","t.privacy.notSaved(!entry.confirmed)"),
('W29-other-tab-not-noticed',T,"    window.addEventListener('storage', onStorage);\n",""),
('W30-closed-page-still-written',T,"if (preferences.current === mine) setState(next);","setState(next); void preferences;"),
('W31-renewal-for-somebody-else-kept',A,"        if (owner !== null && accountOf(d.accessToken) !== owner) return false;\n",""),
]
def jest():
    for _ in range(2):
        r=subprocess.run(['npx','--no-install','jest','--maxWorkers=2','privacy|Privacy|lib/api|lib/account'],cwd='services/web',capture_output=True,text=True,timeout=300); o=r.stdout+r.stderr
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
    except subprocess.TimeoutExpired: out='killed (endless)'
    finally: open(f,'w').write(keep)
    print(n,'=>',out,flush=True)
print(f'Result: {len(M)} mutants; not killed: {alive or "none"}')
