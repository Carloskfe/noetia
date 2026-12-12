# SEC-01-I2 copy of docs/reports/sec01-mobile-account-isolation-20261211/harness/mutation_check.py. Only change: the B01 and B02 anchors include the line SEC-01-I2 added.
"""SEC-01 mutation check: one safeguard at a time is removed or weakened, and the security tests must notice.
Run from the repository root; optional arguments select ids. Files are always restored."""
import re, subprocess, sys
B='services/mobile/src/'; T=B+'auth/token-storage.ts'; C=B+'api/client.ts'; F=B+'offline/fragment-storage.ts'; S=B+'offline/sync.ts'; N=B+'hooks/useNetworkSync.ts'; R=B+'screens/reader/ReaderScreen.tsx'; V=B+'screens/fragments/FragmentsScreen.tsx'; A=B+'auth/AuthContext.tsx'; O=B+'auth/SocialAuthButtons.tsx'; L=B+'screens/auth/LoginScreen.tsx'; G=B+'screens/auth/RegisterScreen.tsx'; U=B+'hooks/useClubSession.ts'; P=B+'offline/progress-storage.ts'; I=B+'lib/account.ts'; W=B+'screens/account/AccountScreen.tsx'
M=[
# A: fragments and positions
('A01-one-store-for-everybody',F,"const storeKey = (account: string) => `noetia_fragments_${account}`;","const storeKey = (_account: string) => 'noetia_fragments';"),
('A02-foreign-entry-in-the-store-accepted',F,".filter((f) => f.account === account);",";"),
('A03-old-entries-adopted',F,"  (await readList<StoredFragment>(storeKey(account)))","  [...(await readList<StoredFragment>(storeKey(account))), ...(await readList<StoredFragment>('noetia_offline_fragments')).map((f) => ({ ...f, account, revision: 'x' }))]"),
('A04-changes-do-not-take-turns',F,"  const result = turn.then(run);","  const result = run();"),
('A05-confirmation-covers-a-newer-state',F,"synced: f.revision === revision","synced: true"),
('A06-changed-fragment-purged',F,"f.localId !== localId || f.revision !== revision","f.localId !== localId"),
('A07-deletion-keeps-the-revision',F,"deleted: true, synced: false, revision: unique()","deleted: true, synced: false"),
('A08-replays-do-not-join',S,"  let replay = running.get(account);","  let replay: Promise<SyncResult> | undefined;"),
('A09-replays-of-two-people-join',S,"  let replay = running.get(account);","  let replay = [...running.values()][0];"),
('A10-fragment-sent-for-whoever-is-signed-in',N,"{ bookId, text, chapterIndex, createdAt }, { account })","{ bookId, text, chapterIndex, createdAt })"),
('A11-deletion-sent-for-whoever-is-signed-in',N,"apiClient.delete(`/fragments/${serverId}`, { account })","apiClient.delete(`/fragments/${serverId}`)"),
('A12-position-sent-for-whoever-is-signed-in',N,"{ chapterIndex, phraseIndex }, { account })","{ chapterIndex, phraseIndex })"),
('A13-changed-fragment-sent-twice',S,"this one takes its place.\n        if (fragment.serverId) await","this one takes its place.\n        if (fragment.serverId && account === '') await"),
('A14-reader-asks-again-whose-it-is',R,"    const account = await owner.account;\n    const entry = { ...fragment,","    const account = await openOwner().account;\n    const entry = { ...fragment,"),
('A15-reader-creates-for-whoever-is-signed-in',R,"body, account ? { account } : undefined);","body);"),
('A16-position-asks-again-whose-it-is',R,"    progressTimer.current = setTimeout(async () => {\n      const account = await owner.account;","    progressTimer.current = setTimeout(async () => {\n      const account = await openOwner().account;"),
('A17-ownerless-fragment-lost',R,"(account ? saveFragment(account, entry) : keepUnownedFragment(entry))","(account ? saveFragment(account, entry) : undefined)"),
('A18-list-asks-again-whose-it-is',V,"          const account = await owner.account;\n          await apiClient.delete","          const account = await openOwner().account;\n          await apiClient.delete"),
('A19-late-list-shown',V,"    if (!owner.isCurrent()) return;\n",""),
('A20-delete-in-the-list-without-owner',V,"`/fragments/${frag.id}`, account ? { account } : undefined)","`/fragments/${frag.id}`)"),
('A21-any-subject-is-an-account',I,"typeof sub === 'string' && ACCOUNT_ID.test(sub) ? sub : null","typeof sub === 'string' ? sub : null"),
('A22-unreadable-token-gets-a-name',I,"  } catch {\n    return null;","  } catch {\n    return token;"),
('A23-sent-position-sent-again',R,".then(() => markProgressSynced(entry))",""),
# B: the session
('B01-sign-out-without-a-new-generation',T,"  const mine = (generation += 1);\n  generationChanged();\n  return inTurn(async () => {\n    // Whatever","  const mine = generation;\n  generationChanged();\n  return inTurn(async () => {\n    // Whatever"),
('B02-sign-in-without-a-new-generation',T,"const mine = (generation += 1);\n    generationChanged();\n    // One write","const mine = generation;\n    generationChanged();\n    // One write"),
('B03-session-changes-do-not-take-turns',T,"  const result = turn.then(run);","  const result = run();"),
('B04-late-renewal-stored',T,"    if (session.generation !== generation || stored !== generation) return false;\n",""),
('B05-renewal-for-somebody-else-stored',T,"    if (session.account !== null && accountOf(tokens.accessToken) !== session.account) return false;\n",""),
('B06-late-sign-in-stored',T,"    if (attempt !== generation) return false;\n",""),
('B07-refresh-token-inherited',T,"refreshToken: tokens.refreshToken ?? null,\n        userType","refreshToken: tokens.refreshToken ?? (await load().catch(() => null))?.refreshToken ?? null,\n        userType"),
('B08-failed-sign-in-leaves-a-mixture',T,"      await erase().catch(() => {});\n      throw error;","      throw error;"),
('B09-ended-session-still-readable',T,"  if (stored !== generation) return { generation, ...NOBODY };\n",""),
('B10-failed-sign-out-kept-quiet',T,"  if (failed) throw failed.reason;","  void failed;"),
('B11-one-failure-stops-the-erasing',T,"Promise.allSettled([AsyncStorage.removeItem(SESSION_KEY), removeLegacy()])","Promise.allSettled([AsyncStorage.removeItem(SESSION_KEY).then(removeLegacy)])"),
('B12-request-follows-the-new-session',C,"    if (token !== null && session.generation !== sessionGeneration()) throw sessionChanged();\n",""),
('B13-owner-of-a-request-not-checked',C,"    if (account !== undefined && accountOf(token) !== account) throw sessionChanged();\n",""),
('B14-renewal-shared-between-sessions',C,"if (refreshInFlight?.generation === used.generation) return","if (refreshInFlight) return"),
('B15-renewals-not-shared',C,"  if (refreshInFlight?.generation === used.generation) return refreshInFlight.result;\n",""),
('B16-renewal-spent-twice',C,"      if (now.accessToken !== used.accessToken) return now.accessToken; // renewed while this answer was on its way\n",""),
('B17-renewed-session-left-open-on-the-server',C,"      void revokeSession({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken ?? null }); // nobody will use it\n",""),
('B18-sign-out-with-an-expired-token-not-told',C,"    if (renewed) await tell(renewed.accessToken, renewed.refreshToken);",""),
('B19-sign-out-waits-for-the-server',A,"    void revokeSession(ended);","    await revokeSession(ended);"),
('B20-server-not-told',A,"    void revokeSession(ended);\n",""),
('B21-login-goes-on-after-a-late-answer',L,"if (await startSession(data, attempt)) onLogin();","await startSession(data, attempt); onLogin();"),
('B22-login-takes-the-generation-afterwards',L,"startSession(data, attempt)","startSession(data, attempt * 0 + sessionGeneration())"),
('B23-register-takes-the-generation-afterwards',G,"startSession(data, attempt)","startSession(data, attempt * 0 + sessionGeneration())"),
('B24-owner-follows-the-session',T,"    account: readSession().then((s) => (s.generation === at ? s.account : null)).catch(() => null),","    get account() { return readSession().then((s) => s.account); },"),
('B25-owner-always-current',T,"    isCurrent: () => at === generation,","    isCurrent: () => at >= 0,"),
('B26-left-live-session-connects',U,"if (!token || left) return;","if (!token) return;"),
('B27-failed-sign-out-not-said',W,"logout().catch(() => Alert.alert(t.account.logout, t.account.logoutFailed));","logout().catch(() => {});"),
('B28-new-refresh-token-not-kept',T,"refreshToken: tokens.refreshToken ?? record.refreshToken","refreshToken: record.refreshToken"),
# SEC-01-R1: the session record
('R01-record-name-not-checked',T,"\n      && (r.account ?? null) === accountOf(r.accessToken);",";"),
('R02-version-not-checked',T,"r.v === RECORD_VERSION && text(r.accessToken)","text(r.accessToken)"),
('R03-damaged-record-kept',T,"  if (record === null) await AsyncStorage.removeItem(SESSION_KEY).catch(() => {});\n",""),
('R04-old-keys-taken-without-a-check',T,"(refreshToken === null || refreshToken.split(':')[0] === account)","true"),
('R05-old-keys-left-after-the-carry-over',T,"  if (record) await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(record)); // the record first: a crash now leaves it\n  await removeLegacy();\n","  if (record) await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(record)); // the record first: a crash now leaves it\n"),
('R06-old-keys-win-over-the-record',T,"  if (raw === null) return adoptLegacy();","  if (raw === null || (await AsyncStorage.getItem(LEGACY.TOKEN)) !== null) return adoptLegacy();"),
('R07-renewal-written-over-another-session',T,"    if (record === null || record.accessToken !== session.accessToken) return false;","    if (record === null) return false;"),
('R08-failed-sign-in-keeps-the-person-before',T,"      await erase().catch(() => {});\n      throw error;","      throw error;"),
('R09-sign-out-leaves-the-record',T,"Promise.allSettled([AsyncStorage.removeItem(SESSION_KEY), removeLegacy()])","Promise.allSettled([removeLegacy()])"),
('R10-session-written-in-two-steps',T,"    try {\n      await write({","    try {\n      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify({ v: RECORD_VERSION, accessToken: tokens.accessToken, refreshToken: (await load().catch(() => null))?.refreshToken ?? null, userType: null, account: accountOf(tokens.accessToken) }));\n      await write({"),
('R11-carry-over-without-the-record',T,"  if (record) await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(record)); // the record first: a crash now leaves it\n",""),
('R12-kind-of-user-forgotten',T,"(await load())?.userType ?? null","null"),
]
t=open(O).read(); s="      if (await startSession({ ...data, userType: data.user?.userType }, attempt)) onSuccess();"
SOCIAL=[('B29-google-takes-the-generation-afterwards',0),('B30-facebook-takes-the-generation-afterwards',1),('B31-apple-takes-the-generation-afterwards',2)]
def jest():
    for _ in range(2):
        r=subprocess.run(['npx','--no-install','jest','--maxWorkers=2','security|offline|auth|api|lib/account'],cwd='services/mobile',capture_output=True,text=True,timeout=300); o=r.stdout+r.stderr
        m=re.search(r'^Tests:\s+(.*)$',o,re.M)
        if m: return m.group(1),bool(re.search(r'error.*TS\d+',o))
    return None,False
def variants():
    for n,f,a,b in M: yield n,f,lambda c,a=a,b=b,n=n: (c.replace(a,b) if c.count(a)==1 else sys.exit(f'{n}: pattern found {c.count(a)} times'))
    for n,k in SOCIAL:
        def nth(c,k=k):
            parts=c.split(s); assert len(parts)==4
            return s.join(parts[:k+1])+s.replace('attempt)','attempt * 0 + sessionGeneration())')+s.join(parts[k+1:])
        yield n,O,nth
todo=[v for v in variants() if len(sys.argv)==1 or v[0].split('-')[0] in sys.argv[1:]]
for n,f,change in todo: assert change(open(f).read())!=open(f).read(),n
base,_=jest()
if not base or 'failed' in base: sys.exit(f'the unmodified code does not pass ({base})')
alive=[]
for n,f,change in todo:
    keep=open(f).read()
    try:
        open(f,'w').write(change(keep)); res,ts=jest(); k=re.search(r'(\d+) failed',res or '')
        out=f'killed ({k.group(1)})' if k and not ts else 'TS-ERROR' if ts else 'SURVIVED' if res else 'NO RESULT'
        if not k or ts: alive.append(n)
    except subprocess.TimeoutExpired: out='killed (endless)'
    finally: open(f,'w').write(keep)
    print(n,'=>',out,flush=True)
print(f'Result: {len(todo)} mutants; not killed: {alive or "none"}')
