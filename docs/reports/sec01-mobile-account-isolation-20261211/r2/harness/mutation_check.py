"""SEC-01-R2: each case removes one part of the ownership rule (PA-SEC-R1-01) or of the retirement of the earlier keys (PA-SEC-R1-02).
Run from the repository root; optional arguments select ids. Files are always restored."""
import re, subprocess, sys
T='services/mobile/src/auth/token-storage.ts'; C='services/mobile/src/api/client.ts'
M=[
('O01-refresh-owner-ignored',T,"    if (parts.length !== 2 || parts[0] !== account || !parts[1]) return null;","    if (!parts[1]) return null;"),
('O02-refresh-extra-parts',T,"parts.length !== 2 || parts[0]","parts.length < 2 || parts[0]"),
('O03-refresh-empty-id',T,"parts[0] !== account || !parts[1]) return null;","parts[0] !== account) return null;"),
('O04-answer-account-ignored',T,"return named.every((n) => n === undefined || n === account) ? account : null;","return account;"),
('O05-sign-in-not-checked',T,"const account = ownerOf(tokens.accessToken, tokens.refreshToken, userIdOf(tokens));","const account = accountOf(tokens.accessToken);"),
('O06-sign-in-without-account',T,"    if (account === null) throw new InconsistentSessionError(); // before anything changes: the session before stays as it was\n",""),
('O07-renewal-not-checked',T,"    if (ownerOf(tokens.accessToken, tokens.refreshToken ?? record.refreshToken, userIdOf(tokens), record.account) === null) return false;\n",""),
('O08-renewal-other-refresh',T,"ownerOf(tokens.accessToken, tokens.refreshToken ?? record.refreshToken, userIdOf(tokens), record.account)","ownerOf(tokens.accessToken, null, userIdOf(tokens), record.account)"),
('O09-renewal-answer-ignored',C,"refreshToken: data.refreshToken, user: data.user }","refreshToken: data.refreshToken }"),
('O10-record-owner-not-checked',T,"      && text(r.account) && ownerOf(r.accessToken, r.refreshToken, r.account) === r.account;","      && text(r.account) && accountOf(r.accessToken) === r.account;"),
('O11-record-without-account',T,"      && text(r.account) && ownerOf(","      && (r.account === null || r.account === undefined || true) && ownerOf("),
('O12-legacy-not-checked',T,"  const account = ownerOf(accessToken, refreshToken);","  const account = accountOf(accessToken);"),
('L01-invalid-record-removed',T,"  if (stored.kind === 'invalid') await AsyncStorage.setItem(SESSION_KEY, SIGNED_OUT).catch(() => {});","  if (stored.kind === 'invalid') await AsyncStorage.removeItem(SESSION_KEY).catch(() => {});"),
('L02-sign-out-removes-key',T,"  try {\n    await AsyncStorage.setItem(SESSION_KEY, SIGNED_OUT);\n  } catch (error) {","  try {\n    await AsyncStorage.removeItem(SESSION_KEY);\n  } catch (error) {"),
('L03-fallback-key-first',T,"      await removeLegacy();\n      await AsyncStorage.removeItem(SESSION_KEY);","      await AsyncStorage.removeItem(SESSION_KEY);\n      await removeLegacy();"),
('L04-fallback-failure-hidden',T,"    } catch {\n      throw error;\n    }","    } catch {\n      return;\n    }"),
('L05-adoption-no-nobody',T,"  await AsyncStorage.setItem(SESSION_KEY, record ? JSON.stringify(record) : SIGNED_OUT);","  if (record) await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(record));"),
('L06-adoption-removes-first',T,"  await AsyncStorage.setItem(SESSION_KEY, record ? JSON.stringify(record) : SIGNED_OUT);\n  await removeLegacy().catch(() => {}); // left over: never read again","  await removeLegacy().catch(() => {});\n  await AsyncStorage.setItem(SESSION_KEY, record ? JSON.stringify(record) : SIGNED_OUT);"),
('L07-adoption-removal-failure-fatal',T,"  await removeLegacy().catch(() => {}); // left over: never read again","  await removeLegacy();"),
('L08-nobody-with-more-accepted',T,"if (r.state === 'signed-out' && Object.keys(r).length === 2)","if (r.state === 'signed-out')"),
('L09-legacy-read-beside-nobody',T,"  if (raw === null) return adoptLegacy();\n  const stored = parse(raw);","  if (raw === null || raw === SIGNED_OUT) return adoptLegacy();\n  const stored = parse(raw);"),
('L10-sign-out-forgets-legacy-strictly',T,"  await removeLegacy().catch(() => {}); // never read again once the key is written","  await removeLegacy();"),
# Successors of R1 cases whose code R2 replaced (R02, R03, R09):
('O13-record-version-not-checked',T,"if (r === null || typeof r !== 'object' || r.v !== RECORD_VERSION) return { kind: 'invalid' };","if (r === null || typeof r !== 'object') return { kind: 'invalid' };"),
('L11-damaged-record-kept',T,"  if (stored.kind === 'invalid') await AsyncStorage.setItem(SESSION_KEY, SIGNED_OUT).catch(() => {});\n",""),
('L12-sign-out-leaves-the-record',T,"  try {\n    await AsyncStorage.setItem(SESSION_KEY, SIGNED_OUT);\n  } catch (error) {","  try {\n    await removeLegacy();\n  } catch (error) {"),
]
def jest():
    for _ in range(2):
        r=subprocess.run(['npx','--no-install','jest','--maxWorkers=2','security','auth','api'],cwd='services/mobile',capture_output=True,text=True,timeout=400); o=r.stdout+r.stderr
        m=re.search(r'^Tests:\s+(.*)$',o,re.M)
        if m: return m.group(1),bool(re.search(r'error.*TS\d+',o))
    return None,False
if len(sys.argv)>1: M=[m for m in M if m[0].split('-')[0] in sys.argv[1:]]
for n,f,a,b in M: assert open(f).read().count(a)==1,(n,open(f).read().count(a))
base,_=jest()
if not base or 'failed' in base: sys.exit(f'unmodified code does not pass ({base})')
alive=[]
for n,f,a,b in M:
    keep=open(f).read()
    try:
        open(f,'w').write(keep.replace(a,b)); res,ts=jest(); k=re.search(r'(\d+) failed',res or '')
        out=f'killed ({k.group(1)})' if k and not ts else 'TS-ERROR' if ts else 'SURVIVED'
        if not k or ts: alive.append(n)
    finally: open(f,'w').write(keep)
    print(n,'=>',out,flush=True)
print(f'Result: {len(M)} mutants; not killed: {alive or "none"}')
