/**
 * SEC-01-R2: PA-SEC-R1-01 (one ownership rule for the whole life of a session) and PA-SEC-R1-02 (an earlier version's keys
 * never bring a session back). Synthetic accounts; storage failures injected step by step. Numbers: brief §5, in order.
 */
import { ANA, BEN, jwt, note, Phone, settle } from '../../helpers/phone';

const SIGNED_OUT = '{"v":1,"state":"signed-out"}';
let phone: Phone;
let app: ReturnType<Phone['start']>;
beforeEach(() => { phone = new Phone(); app = phone.start(); });
const restart = () => { app = phone.start(); };
const account = async () => (await app.readSession()).account;
const legacyKeys = () => Object.keys(phone.store).filter((k) => /^noetia_(access|refresh)_token$|^noetia_user_type$/.test(k)).sort();
/** The server answers the next sign-in or renewal with this instead. */
function answer(path: string, make: (issued: { accessToken: string; refreshToken: string }) => object) {
  const real = (phone as any).answer.bind(phone);
  (phone as any).answer = (m: string, p: string, t: string, b: any, reply: any) => {
    if (p !== path) return real(m, p, t, b, reply);
    const r = real(m, p, t, b, reply);
    return r.ok ? r.json().then((d: any) => reply(200, make(d))) : r;
  };
}
const legacy = (access: string | null, refresh: string | null) => {
  if (access) phone.store.noetia_access_token = access;
  if (refresh) phone.store.noetia_refresh_token = refresh;
};
const work = async (who: string) => {
  await app.saveFragment(who, note(`de ${who}`));
  await app.saveProgress({ account: who, bookId: 'b1', chapterIndex: 0, phraseIndex: 7, updatedAt: 1, synced: false, intentId: `i-${who}` });
};
const workOf = async (who: string) => [(await app.loadFragments(who)).map((f) => f.text), (await app.loadProgress(who, 'b1'))?.phraseIndex ?? null];

describe('PA-SEC-R1-01: one owner', () => {
  it('(1) access, refresh and the answer naming the same account: the session, and after a restart too', async () => {
    answer('/auth/login', (d) => ({ ...d, user: { id: ANA } }));
    expect(await app.signIn(ANA)).toBe(true);
    restart(); expect(await account()).toBe(ANA);
  });

  it.each([
    ['refresh token of another account', (d: any) => ({ ...d, refreshToken: `${BEN}:x` })],
    ['refresh token not in the server\'s form', (d: any) => ({ ...d, refreshToken: 'x' })],
    ['refresh token with more parts', (d: any) => ({ ...d, refreshToken: `${d.refreshToken}:y` })],
    ['refresh token without its id', (d: any) => ({ ...d, refreshToken: `${ANA}:` })],
    ['the answer naming another account', (d: any) => ({ ...d, user: { id: BEN } })],
    ['the answer naming an account that is no text', (d: any) => ({ ...d, user: { id: 7 } })],
    ['(5) an access token naming nobody', (d: any) => ({ ...d, accessToken: jwt('ana') })],
    ['(5) an unreadable access token', (d: any) => ({ ...d, accessToken: 'opaque' })],
  ])('(2) sign-in: %s does not become a session, and the session before stays', async (_n, make) => {
    await app.signIn(BEN); const before = phone.store.noetia_session;
    answer('/auth/login', make);
    await expect(app.signIn(ANA)).rejects.toThrow('inconsistent session');
    expect(phone.store.noetia_session).toBe(before);
    expect(await account()).toBe(BEN);
    restart(); expect(await account()).toBe(BEN);
  });

  it('(2) a refresh token may be absent (the server sends none on some sign-ins): the session, without renewal', async () => {
    answer('/auth/login', (d) => ({ accessToken: (d as any).accessToken }));
    expect(await app.signIn(ANA)).toBe(true);
    expect(phone.tokens().refresh).toBeNull();
  });

  it.each([
    ['tokens of another account', (d: any) => ({ ...d, accessToken: jwt(BEN, 99), refreshToken: `${BEN}:z` })],
    ['an access token of A with a refresh token of B', (d: any) => ({ ...d, refreshToken: `${BEN}:z` })],
    ['an answer naming B', (d: any) => ({ ...d, user: { id: BEN } })],
    ['an access token naming nobody', (d: any) => ({ ...d, accessToken: 'opaque' })],
  ])('(3) renewal: %s is not stored; the session stays A’s, and nothing is sent as anybody else', async (_n, make) => {
    await app.signIn(ANA); const before = phone.store.noetia_session;
    phone.expired.add(phone.tokens().access!);
    answer('/auth/refresh', make);
    await expect(app.api.get('/x')).rejects.toMatchObject({ status: 401 });
    expect(phone.store.noetia_session).toBe(before);
    expect(phone.sent.filter((s) => s.path === '/x').map((s) => s.as)).toEqual([ANA]);
    expect(phone.sent.filter((s) => s.path === '/auth/logout').length).toBe(1); // what was refused is cancelled at the server
  });

  it('(3) renewal without a new refresh token keeps the old one, which is A’s', async () => {
    await app.signIn(ANA); const { refresh } = phone.tokens(); phone.expired.add(phone.tokens().access!);
    answer('/auth/refresh', (d) => ({ accessToken: (d as any).accessToken }));
    await app.api.get('/x');
    expect(phone.tokens().refresh).toBe(refresh);
  });

  const rec = (over: object) => JSON.stringify({ v: 1, accessToken: jwt(ANA), refreshToken: `${ANA}:r1`, userType: null, account: ANA, ...over });
  it.each([
    ['a refresh token of another account', rec({ refreshToken: `${BEN}:r1` })], ['a refresh token not in the server\'s form', rec({ refreshToken: 'r1' })],
    ['(5) no account', rec({ account: null })], ['(5) an account missing', JSON.stringify({ v: 1, accessToken: jwt(ANA), refreshToken: null, userType: null })],
    ['(5) a token naming nobody, and no account', rec({ accessToken: jwt('ana'), account: null, refreshToken: null })],
    ['"nobody" with something more', JSON.stringify({ v: 1, state: 'signed-out', accessToken: jwt(ANA) })],
  ])('(4) a stored record with %s: nobody, replaced by "nobody", also after another restart', async (_n, raw) => {
    phone.store.noetia_session = raw; restart();
    expect(await account()).toBeNull();
    expect(phone.store.noetia_session).toBe(SIGNED_OUT);
    restart(); expect(await account()).toBeNull();
  });
});

describe('PA-SEC-R1-02: an earlier version’s keys', () => {
  it('(6) first start of this version, a coherent earlier session: carried over once, and the key now holds it', async () => {
    legacy(jwt(ANA), `${ANA}:r1`); restart();
    expect(await account()).toBe(ANA);
    expect(legacyKeys()).toEqual([]);
    await (await app.signOut()).told; restart();
    expect(await account()).toBeNull();
  });

  it('(6) first start on a phone without any session: the key says "nobody" from then on', async () => {
    expect(await account()).toBeNull();
    expect(phone.store.noetia_session).toBe(SIGNED_OUT);
  });

  it.each([['get noetia_access_token'], ['set noetia_session'], ['remove noetia_access_token'], ['remove noetia_user_type']])(
    '(7) killed during the carry-over at "%s": the next start finds the same person, or carries over again', async (step) => {
      legacy(jwt(ANA), `${ANA}:r1`); restart();
      const gate = phone.hold(step); void app.readSession().catch(() => {}); await settle();
      expect(gate.reached()).toBe(true);
      restart();
      expect(await account()).toBe(ANA);
      await (await app.signOut()).told; restart(); expect(await account()).toBeNull(); // and once ended, it stays ended
    });

  it('(7) the carry-over write fails: nothing carried over, nothing removed, and the next start tries again', async () => {
    legacy(jwt(ANA), `${ANA}:r1`); restart();
    phone.failing = (s) => s === 'set noetia_session';
    await expect(app.readSession()).rejects.toThrow('storage failed');
    expect(legacyKeys()).toEqual(['noetia_access_token', 'noetia_refresh_token']);
    phone.failing = () => false; restart();
    expect(await account()).toBe(ANA);
  });

  it('(8) the old keys cannot be removed: they are never read again, also after the session they carried ends', async () => {
    legacy(jwt(ANA), `${ANA}:r1`); restart();
    phone.failing = (s) => s.startsWith('remove noetia_');
    expect(await account()).toBe(ANA);
    await (await app.signOut()).told;
    expect(legacyKeys()).toEqual(['noetia_access_token', 'noetia_refresh_token']);
    restart(); expect(await account()).toBeNull();
    await app.signIn(BEN); await (await app.signOut()).told; restart();
    expect(await account()).toBeNull();
  });

  it.each([['not JSON', '{x'], ['another version', JSON.stringify({ v: 2 })], ['an inconsistent record', JSON.stringify({ v: 1, accessToken: jwt(BEN), refreshToken: null, userType: null, account: ANA })]])(
    '(9) %s beside an earlier version’s keys: nobody, and the earlier session does not come back', async (_n, raw) => {
      legacy(jwt(ANA), `${ANA}:r1`); phone.store.noetia_session = raw; restart();
      expect(await account()).toBeNull();
      restart(); expect(await account()).toBeNull();
      phone.failing = (s) => s === 'set noetia_session'; restart(); // even if it cannot be replaced
      phone.store.noetia_session = raw;
      expect(await account()).toBeNull();
    });

  it('(10) sign-out cannot write "nobody", but can remove: old keys first, then the key; the restart finds nobody', async () => {
    legacy(jwt(BEN), `${BEN}:r9`); phone.store.noetia_session = JSON.stringify({ v: 1, accessToken: jwt(ANA), refreshToken: `${ANA}:r1`, userType: null, account: ANA });
    restart();
    phone.failing = (s) => s === 'set noetia_session';
    await (await app.signOut()).told;
    expect(phone.store.noetia_session).toBeUndefined();
    expect(legacyKeys()).toEqual([]);
    phone.failing = () => false; restart();
    expect(await account()).toBeNull();
  });

  it('(10) sign-out can neither write nor remove the old keys: the key is not removed, the person is told, the session stays whole', async () => {
    legacy(jwt(BEN), `${BEN}:r9`); await app.signIn(ANA); legacy(jwt(BEN), `${BEN}:r9`); // old keys that could not be removed earlier
    phone.failing = (s) => s === 'set noetia_session' || s === 'remove noetia_access_token';
    await expect(app.signOut()).rejects.toThrow('storage failed');
    expect(phone.record()?.account).toBe(ANA);
    phone.failing = () => false; restart();
    expect(await account()).toBe(ANA); // never B, whose old keys are still there
  });

  it('(11) restart after a confirmed sign-out: nobody, whatever old keys are left', async () => {
    await app.signIn(ANA); await (await app.signOut()).told; legacy(jwt(ANA), `${ANA}:r1`);
    restart(); expect(await account()).toBeNull();
  });

  it.each([['set noetia_session'], ['remove noetia_access_token']])(
    '(12) restart after a sign-out killed at "%s": A whole, or nobody; never an earlier session', async (step) => {
      legacy(jwt(BEN), `${BEN}:r9`); await app.signIn(ANA); legacy(jwt(BEN), `${BEN}:r9`);
      const gate = phone.hold(step); void app.signOut().catch(() => {}); await settle();
      expect(gate.reached()).toBe(true); restart();
      expect([ANA, null]).toContain(await account());
    });

  it('(13) storage failing again and again: nobody gains a session; once it works, the last state is found', async () => {
    legacy(jwt(BEN), `${BEN}:r9`); restart();
    phone.failing = (s) => s.startsWith('set ') || s.startsWith('remove ');
    for (let i = 0; i < 3; i += 1) { await expect(app.readSession()).rejects.toThrow('storage failed'); restart(); }
    await expect(app.signIn(ANA)).rejects.toThrow('storage failed');
    phone.failing = () => false; restart();
    expect(await account()).toBe(BEN); // the migration never happened, so the earlier session is still the one to carry over
    await (await app.signOut()).told;
    phone.failing = (s) => s.startsWith('set ') || s.startsWith('remove ');
    for (let i = 0; i < 3; i += 1) { restart(); expect(await account()).toBeNull(); }
  });

  it('(14) the person’s work survives every one of these, and stays theirs (H-1 entries untouched)', async () => {
    phone.store.noetia_offline_fragments = '[{"text":"de antes"}]';
    await app.signIn(ANA); await work(ANA);
    phone.store.noetia_session = '{damaged'; restart();
    await app.signIn(BEN); await work(BEN);
    phone.failing = (s) => s === 'set noetia_session'; await (await app.signOut()).told; phone.failing = () => false; restart();
    expect(await workOf(ANA)).toEqual([['de ANA'.replace('ANA', ANA)], 7]);
    expect(await workOf(BEN)).toEqual([[`de ${BEN}`], 7]);
    expect(phone.store.noetia_offline_fragments).toBe('[{"text":"de antes"}]');
  });
});
