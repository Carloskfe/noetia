/**
 * SEC-01-B: who is signed in, when signing in, signing out and renewing happen at the same time. The numbers are those of
 * the mission brief, section 6. Every race is made with barriers, not with delays.
 */
import { ANA, BEN, Gate, jwt, note, Phone, settle, who } from '../../helpers/phone';

let phone: Phone;
let app: ReturnType<Phone['start']>;
beforeEach(() => { phone = new Phone(); app = phone.start(); });
const signedIn = async () => (await app.readSession()).account;
const expire = () => { phone.expired.add(phone.tokens().access!); };
const renewals = () => phone.sent.filter((s) => s.path === '/auth/refresh');
const NOTHING = { access: null, refresh: null };
/** What is stored is one person's, whole, or nothing. Also after a restart. */
async function expectSession(account: string | null) {
  expect(await signedIn()).toBe(account);
  const { access, refresh } = phone.tokens();
  if (account === null) expect({ access, refresh }).toEqual(NOTHING);
  else expect([who(access), refresh?.split(':')[0]]).toEqual([account, account]);
  const again = phone.start();
  expect((await again.readSession()).account).toBe(account);
  expect(await again.isLoggedIn()).toBe(account !== null);
}

describe('a renewal and a sign-out', () => {
  // Every point at which the sign-out can meet the renewal.
  it.each([
    ['before it is asked for (13)', 'get noetia_refresh_token'],
    ['while the server has not received it', 'POST /auth/refresh'],
    ['while the answer is on its way (12)', 'answer POST /auth/refresh'],
    ['while the new refresh token is being written', 'set noetia_refresh_token'],
    ['between the two writes', 'set noetia_access_token'],
  ])('%s: the session stays ended, and the request of A is not repeated', async (_n, step) => {
    await app.signIn(ANA); expire();
    phone.sent.length = 0;
    let gate: Gate | null = null;
    if (step.startsWith('get')) { // the request itself reads once; the renewal reads the second time
      gate = phone.hold('answer POST /fragments');
    } else gate = phone.hold(step);
    const request = app.api.post('/fragments', { text: 'de Ana' }).then(() => 'answered', (e) => e.status ?? e.code); await settle();
    expect(gate.reached()).toBe(true);
    const out = app.signOut();
    expect(app.sessionGeneration()).toBe(2); // at once, not when the storage has been emptied
    gate.open(); await request; await (await out).told; await settle();
    expect(phone.sent.filter((s) => s.path === '/fragments')).toHaveLength(1);
    expect(phone.fragments).toEqual([]);
    expect(phone.refresh.size).toBe(0); // and the server keeps no way back either
    await expectSession(null);
  });

  it('(14) asked for after the sign-out: there is nothing to renew', async () => {
    await app.signIn(ANA);
    await app.signOut(); phone.sent.length = 0;
    await app.api.get('/x').catch(() => {});
    expect(phone.sent.map((s) => [s.path, s.as])).toEqual([['/x', 'nobody']]);
    await expectSession(null);
  });

  it('the sign-out does not wait for the network, with or without one', async () => {
    await app.signIn(ANA);
    phone.hold('POST /auth/logout'); // never answered
    const { ended } = await app.signOut();
    expect(ended.account).toBe(ANA);
    await expectSession(null);
  });

  it('with an expired access token the server is still told, and what was renewed for that is not kept', async () => {
    await app.signIn(ANA); expire();
    await (await app.signOut()).told;
    expect(phone.refresh.size).toBe(0);
    await expectSession(null);
  });

  it('a phone that cannot forget the session says so, and the next try finishes it', async () => {
    await app.signIn(ANA);
    phone.failing = (s) => s === 'remove noetia_access_token';
    await expect(app.signOut()).rejects.toThrow('storage failed');
    expect(await signedIn()).toBeNull(); // nothing works with it any more
    await expect(app.api.post('/fragments', { text: 'x' }, { account: ANA })).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
    phone.failing = () => false;
    await (await app.signOut()).told;
    expect(phone.sent.filter((s) => s.path === '/auth/logout')).toHaveLength(1);
    await expectSession(null);
  });
});

describe('a renewal and another account', () => {
  it.each([['POST /auth/refresh'], ['answer POST /auth/refresh'], ['set noetia_refresh_token'], ['set noetia_access_token']])(
    '(15, 17) B signs in while A is held at "%s": B stays', async (step) => {
      await app.signIn(ANA); expire();
      const gate = phone.hold(step);
      const request = app.api.post('/fragments', { text: 'de Ana' }).catch(() => {}); await settle();
      const change = app.signOut().then(() => app.signIn(BEN)); await settle();
      gate.open(); await request; await change; await settle();
      expect(phone.fragments).toEqual([]);
      await expectSession(BEN);
    });

  it('(15) the same without a sign-out in between', async () => {
    await app.signIn(ANA); expire();
    const gate = phone.hold('answer POST /auth/refresh');
    const request = app.api.get('/x').catch(() => {}); await settle();
    await app.signIn(BEN); gate.open(); await request;
    await expectSession(BEN);
  });

  it('A signs in again herself: the old renewal does not replace her new session', async () => {
    await app.signIn(ANA); expire();
    const gate = phone.hold('answer POST /auth/refresh');
    const request = app.api.get('/x').catch(() => {}); await settle();
    await app.signOut(); await app.signIn(ANA);
    const fresh = phone.tokens();
    gate.open(); await request; await settle();
    expect(phone.tokens()).toEqual(fresh);
    expect(phone.refresh.has(fresh.refresh!)).toBe(true);
    await expectSession(ANA);
  });

  it('a sign-in that brings no refresh token does not inherit the one before', async () => {
    await app.signIn(ANA);
    expect(await app.startSession({ accessToken: jwt(BEN) }, app.sessionGeneration())).toBe(true);
    expect(phone.tokens().refresh).toBeNull();
    phone.expired.add(jwt(BEN)); phone.sent.length = 0;
    await expect(app.api.get('/x')).rejects.toMatchObject({ status: 401 });
    expect(renewals()).toEqual([]);
  });

  it('a renewal that answers for somebody else is refused', async () => {
    await app.signIn(ANA); expire();
    const before = phone.tokens();
    phone.refresh.set(before.refresh!, BEN);
    await expect(app.api.get('/x')).rejects.toMatchObject({ status: 401 });
    expect(phone.tokens()).toEqual(before);
  });

  it('B needs a renewal while that of A hangs: B gets her own', async () => {
    await app.signIn(ANA); expire();
    phone.hold('answer POST /auth/refresh'); // for ever
    void app.api.get('/x').catch(() => {}); await settle();
    await app.signOut(); await app.signIn(BEN); expire();
    await app.api.get('/y');
    expect(phone.sent.at(-1)).toMatchObject({ path: '/y', as: BEN });
    await expectSession(BEN);
  });
});

describe('several renewals (16)', () => {
  it('five requests with an expired token: one renewal, and all are answered', async () => {
    await app.signIn(ANA); expire(); phone.sent.length = 0;
    await Promise.all(['/a', '/b', '/c', '/d', '/e'].map((p) => app.api.get(p)));
    expect(renewals()).toHaveLength(1);
    await expectSession(ANA);
  });

  it('a refusal that arrives after the renewal uses the new token, and does not spend the next one', async () => {
    await app.signIn(ANA); expire(); phone.sent.length = 0;
    const gate = phone.hold('answer GET /late');
    const late = app.api.get('/late'); await settle();
    await app.api.get('/x');
    gate.open(); await late;
    expect(renewals()).toHaveLength(1);
    expect(phone.sent.at(-1)).toMatchObject({ path: '/late', as: ANA, token: phone.tokens().access });
  });

  it('a renewal the server refuses leaves the session as it is', async () => {
    await app.signIn(ANA); expire(); const before = phone.tokens(); phone.refresh.clear();
    await expect(app.api.get('/x')).rejects.toMatchObject({ status: 401 });
    expect(phone.tokens()).toEqual(before);
  });
});

describe('signing in', () => {
  it('(17) an answer that comes after somebody else has signed in is ignored', async () => {
    const gate = phone.hold('answer POST /auth/login');
    const slow = app.signIn(ANA); await settle();
    expect(await app.signIn(BEN)).toBe(true);
    gate.open();
    expect(await slow).toBe(false);
    await expectSession(BEN);
  });

  it('two at once: the first one stored stays, whole', async () => {
    const results = await Promise.all([app.signIn(ANA), app.signIn(BEN)]);
    expect(results).toEqual([true, false]);
    await expectSession(ANA);
  });

  it('right after a sign-out that is still emptying the storage', async () => {
    await app.signIn(ANA);
    const gate = phone.hold('remove noetia_access_token');
    const out = app.signOut(); await settle();
    const next = app.signIn(BEN); await settle();
    gate.open(); await out;
    expect(await next).toBe(true);
    await expectSession(BEN);
  });

  it.each([['set noetia_access_token'], ['set noetia_refresh_token'], ['remove noetia_refresh_token']])(
    'a phone that fails at "%s" ends with nobody, never with a mixture', async (step) => {
      await app.signIn(ANA);
      let failed = false;
      phone.failing = (s) => !failed && s === step && (failed = true);
      await expect(app.signIn(BEN)).rejects.toThrow('storage failed');
      expect(await signedIn()).toBeNull();
      phone.failing = () => false;
      expect(phone.tokens()).toEqual(NOTHING); // so it is nobody after a restart too
      expect(await app.signIn(BEN)).toBe(true);
      await expectSession(BEN);
    });

  it.each([['remove noetia_refresh_token'], ['set noetia_access_token'], ['set noetia_refresh_token']])(
    'the app is closed while B is being stored, at "%s": afterwards nothing of A is left beside her', async (step) => {
      await app.signIn(ANA);
      phone.hold(step); // the write never happens: the app is gone
      void app.signIn(BEN); await settle();
      app = phone.start();
      const { access, refresh } = phone.tokens();
      const people = new Set([access && who(access), refresh?.split(':')[0]].filter(Boolean));
      expect(people.size).toBeLessThanOrEqual(1);
    });
});

describe('what a request belongs to', () => {
  it('a request for A is not sent as B, nor as nobody', async () => {
    await app.signIn(BEN); phone.sent.length = 0;
    await expect(app.api.post('/fragments', { text: 'de Ana' }, { account: ANA })).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
    await app.signOut(); phone.sent.length = 0;
    await expect(app.api.delete('/fragments/s1', { account: ANA })).rejects.toMatchObject({ code: 'SESSION_CHANGED' });
    expect(phone.sent.filter((s) => s.path.startsWith('/fragments'))).toEqual([]);
  });

  it('a request that was reading its session when that ended is not sent any more', async () => {
    await app.signIn(ANA); phone.sent.length = 0;
    const gate = phone.hold('get noetia_refresh_token');
    const request = app.api.post('/fragments', { text: 'de Ana' }); const result = request.then(() => 'sent', (e) => e.code); await settle();
    expect(gate.reached()).toBe(true);
    const out = app.signOut(); gate.open();
    expect(await result).toBe('SESSION_CHANGED');
    await out;
    expect(phone.sent.filter((s) => s.path === '/fragments')).toEqual([]);
  });

  it('nobody sees half a session: a read waits for the change before it', async () => {
    await app.signIn(ANA);
    const gate = phone.hold('set noetia_access_token');
    const change = app.signIn(BEN); await settle();
    const read = app.readSession(); await settle();
    gate.open(); await change;
    expect(await read).toMatchObject({ account: BEN, refreshToken: expect.stringContaining(BEN) });
  });
});

describe('any order at all', () => {
  /** Steps are released in a random order; what must never happen is checked after each run. */
  it('400 random runs: one whole session or none, the last change wins, and nothing goes out under another name', async () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      let s = seed * 7919;
      const rnd = (n: number) => { s = (s * 48271) % 2147483647; return s % n; };
      phone = new Phone();
      const waiting: Array<() => void> = [];
      phone.step = () => new Promise((r) => waiting.push(r));
      app = phone.start();
      const jobs: Promise<unknown>[] = [];
      const release = async (n: number) => { for (let i = 0; i < n && waiting.length; i += 1) { waiting.splice(rnd(waiting.length), 1)[0](); await settle(12); } };
      let expected: { generation: number; account: string | null } = { generation: 0, account: null };
      for (let k = 0; k < 14; k += 1) {
        const account = rnd(2) ? ANA : BEN;
        const job = rnd(7);
        if (job === 0) jobs.push(app.signIn(account).then((ok) => { const g = app.sessionGeneration(); if (ok && g > expected.generation) expected = { generation: g, account }; }));
        else if (job === 1) { const out = app.signOut(); expected = { generation: app.sessionGeneration(), account: null }; jobs.push(out.then((o) => o.told)); }
        else if (job === 2 && phone.store.noetia_access_token) { phone.expired.add(phone.store.noetia_access_token); jobs.push(app.api.get('/x')); }
        else if (job === 3) jobs.push(app.sync());
        else {
          const owner = app.openOwner();
          jobs.push(owner.account.then((a) => (a ? app.saveFragment(a, note(`de ${a} ${k}`)) : undefined)));
        }
        await release(rnd(9));
      }
      while (waiting.length) await release(1);
      phone.step = null;
      await Promise.allSettled(jobs); await settle();
      const { access, refresh } = phone.tokens();
      const now = await app.readSession();
      const about = `seed ${seed}`;
      expect([about, access === null ? null : who(access), refresh?.split(':')[0] ?? null]).toEqual([about, now.account, now.account]);
      expect([about, now.generation, now.account]).toEqual([about, expected.generation, expected.account]);
      for (const f of phone.fragments) expect([about, f.text]).toEqual([about, expect.stringContaining(`de ${f.owner}`)]);
      for (const account of [ANA, BEN]) for (const f of await app.loadFragments(account)) expect([about, f.text]).toEqual([about, expect.stringContaining(`de ${account}`)]);
      expect(new Set(phone.fragments.map((f) => f.text)).size).toBe(phone.fragments.length);
    }
  }, 120000);
});
