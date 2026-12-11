/**
 * SEC-01-R1: what is left after the app is killed, or a storage step fails, in the middle of a change of session. "Killed" means: the
 * held step never completes, and the app starts again with fresh memory and the same storage. The numbers are those of the brief, §5.
 */
import { ANA, BEN, jwt, note, Phone, settle, who } from '../../helpers/phone';

const SIGNED_OUT = '{"v":1,"state":"signed-out"}';

let phone: Phone;
let app: ReturnType<Phone['start']>;
beforeEach(() => { phone = new Phone(); app = phone.start(); });
const restart = () => { app = phone.start(); };
/** One whole session of this account, or none: the same in memory and in storage, with nothing else beside it. */
async function only(account: string | null) {
  const s = await app.readSession();
  expect(s.account).toBe(account);
  const r = phone.record();
  if (account === null) {
    expect([s.accessToken, s.refreshToken, r]).toEqual([null, null, null]);
  } else {
    expect([who(r!.accessToken), r!.refreshToken === null ? account : r!.refreshToken.split(':')[0], r!.account]).toEqual([account, account, account]);
    expect([s.accessToken, s.refreshToken]).toEqual([r!.accessToken, r!.refreshToken]);
  }
  expect(Object.keys(phone.store).filter((k) => /^noetia_(access|refresh)_token$|^noetia_user_type$/.test(k))).toEqual([]);
}
const kill = async (step: string, run: () => Promise<unknown>) => {
  const gate = phone.hold(step); void run().catch(() => {}); await settle();
  expect(gate.reached()).toBe(true);
  restart();
};

describe('signing in', () => {
  it('(1) killed before anything was stored: the session before, whole, or none', async () => {
    await kill('answer POST /auth/login', () => app.signIn(ANA)); await only(null);
    await app.signIn(ANA);
    await kill('set noetia_session', () => app.signIn(BEN)); await only(ANA);
  });

  it('(2) killed while the one record is written: storage keeps its old value or its new one', async () => {
    await app.signIn(ANA);
    await kill('set noetia_session', () => app.signOut().then(() => app.signIn(BEN))); // the sign-out's write of "nobody"
    const now = (await app.readSession()).account;
    expect([null, ANA]).toContain(now); await only(now);
  });

  it.each([[1], [2], [3]])('(2, 12) killed after %i finished storage step(s) of a replacement: never parts of two people', async (n) => {
    await app.signIn(ANA);
    phone.hold('noetia_session', n); // whatever comes after the n-th step of the session never happens
    void app.signIn(BEN).catch(() => {}); await settle(); restart();
    const now = (await app.readSession()).account;
    expect([ANA, BEN]).toContain(now);
    await only(now);
  });

  it('(3) killed right after: the new person, whole', async () => {
    await app.signIn(ANA); await app.signIn(BEN); restart(); await only(BEN);
    expect(await app.isLoggedIn()).toBe(true);
  });

  it('(7, 8) the write fails: nobody, in memory and after a restart', async () => {
    await app.signIn(ANA);
    phone.failing = (s) => s === 'set noetia_session';
    await expect(app.signIn(BEN)).rejects.toThrow('storage failed'); phone.failing = () => false;
    await only(null); restart(); await only(null);
  });

  it('(12) a replacement killed half way never leaves parts of two people', async () => {
    await app.signIn(ANA);
    for (const step of ['POST /auth/login', 'answer POST /auth/login', 'set noetia_session']) {
      await kill(step, () => app.signOut().then(() => app.signIn(BEN)));
      const now = (await app.readSession()).account;
      expect([null, ANA]).toContain(now); // A only if her sign-out had not been stored yet
      await only(now);
      if (now === null) await app.signIn(ANA);
    }
  });
});

describe('signing out', () => {
  it('(4) killed before the record was removed: still signed in, whole. The server was not told, and nothing was claimed', async () => {
    await app.signIn(ANA); const { refresh } = phone.tokens();
    await kill('set noetia_session', () => app.signOut());
    await only(ANA);
    expect(phone.refresh.has(refresh!)).toBe(true);
  });

  it('(5) killed after it was confirmed: nobody, and the session is not brought back', async () => {
    await app.signIn(ANA); const { access, refresh } = phone.tokens();
    const { told } = await app.signOut(); await told; restart();
    await only(null);
    expect(phone.refresh.has(refresh!)).toBe(false);
    phone.sent.length = 0; await app.api.get('/x').catch(() => {});
    expect(phone.sent.map((s) => s.token)).not.toContain(access);
  });

  it('(9) the removal fails: the person is told, the session stays whole, and a later try ends it', async () => {
    await app.signIn(ANA);
    phone.failing = (s) => s === 'set noetia_session' || s === 'remove noetia_session'; // neither way of forgetting works
    await expect(app.signOut()).rejects.toThrow('storage failed');
    restart(); await only(ANA); // after a restart: as before the failed sign-out, not half of it
    phone.failing = () => false;
    await (await app.signOut()).told; restart(); await only(null);
  });
});

describe('renewing', () => {
  const expire = () => phone.expired.add(phone.tokens().access!);

  it('(6, 11) killed before the renewed record was stored: the old session, whole. Its spent refresh token signs nobody in', async () => {
    await app.signIn(ANA); expire(); const before = phone.tokens();
    await kill('set noetia_session', () => app.api.get('/x'));
    await only(ANA);
    expect(phone.tokens()).toEqual(before);
    await expect(app.api.get('/y')).rejects.toMatchObject({ status: 401 }); // the server already cancelled it
    await only(ANA); // unusable, but nobody else's
    await (await app.signOut()).told; await only(null);
  });

  it('(6) killed after: the renewed session, whole', async () => {
    await app.signIn(ANA); expire(); const before = phone.tokens();
    await app.api.get('/x'); restart();
    await only(ANA);
    expect(phone.tokens().access).not.toBe(before.access);
  });

  it('a renewal that answers after the record changed is not stored over it', async () => {
    await app.signIn(ANA); expire();
    const gate = phone.hold('answer POST /auth/refresh'); const first = app.api.get('/x').catch(() => {}); await settle();
    phone.store.noetia_session = JSON.stringify({ ...phone.record(), accessToken: jwt(ANA, 77) }); // written by an earlier run of the app
    gate.open(); await first;
    expect(phone.tokens().access).toBe(jwt(ANA, 77));
  });
});

describe('(10, 14) what is found after a restart', () => {
  const record = (over: object) => JSON.stringify({ v: 1, accessToken: jwt(ANA), refreshToken: `${ANA}:r1`, userType: null, account: ANA, ...over });
  it.each([
    ['not JSON', '{"v":1,"accessToken":'], ['not an object', '"x"'], ['null', 'null'], ['another version', record({ v: 2 })],
    ['no access token', record({ accessToken: '' })], ['a token of one account and the name of another', record({ account: BEN })],
    ['a token of another account than its name', record({ accessToken: jwt(BEN) })], ['a refresh token that is no text', record({ refreshToken: 7 })],
    ['a kind of user that is no text', record({ userType: {} })],
  ])('%s: nobody is signed in, and the record is replaced by "nobody" (SEC-01-R2: never removed)', async (_n, raw) => {
    phone.store.noetia_session = raw; restart();
    await only(null);
    expect(phone.store.noetia_session).toBe(SIGNED_OUT);
  });
});

describe('(13) a session stored by an earlier version, in three keys', () => {
  const legacy = (access: string | null, refresh: string | null, userType: string | null = null) => {
    if (access) phone.store.noetia_access_token = access;
    if (refresh) phone.store.noetia_refresh_token = refresh;
    if (userType) phone.store.noetia_user_type = userType;
    restart();
  };

  it('whole: carried over into one record, the old keys removed, and it works', async () => {
    legacy(jwt(ANA), `${ANA}:r1`, 'author'); phone.refresh.set(`${ANA}:r1`, ANA);
    await only(ANA);
    expect(await app.getUserType()).toBe('author');
    phone.expired.add(jwt(ANA)); await app.api.get('/x'); await only(ANA);
  });

  it('an access token alone is a session without renewal', async () => {
    legacy(jwt(ANA), null); await only(ANA);
    expect(phone.tokens().refresh).toBeNull();
  });

  it.each([
    ['access of one, refresh of another', jwt(BEN), `${ANA}:r1`], ['a refresh token alone', null, `${ANA}:r1`],
    ['an access token that names nobody', jwt('ana'), null], ['an unreadable access token', 'opaque', `${ANA}:r1`],
  ])('%s: nobody, and the old keys are removed', async (_n, access, refresh) => {
    legacy(access, refresh, 'author');
    await only(null);
  });

  it('a record and old keys at once (killed during the carry-over): the record wins, and the old keys go', async () => {
    phone.store.noetia_session = JSON.stringify({ v: 1, accessToken: jwt(BEN), refreshToken: `${BEN}:r1`, userType: null, account: BEN });
    legacy(jwt(ANA), `${ANA}:r1`);
    expect((await app.readSession()).account).toBe(BEN);
    await app.signOut(); await only(null);
  });

  it('killed during the carry-over, before the old keys were removed: the next start finds the same', async () => {
    phone.store.noetia_access_token = jwt(ANA); phone.store.noetia_refresh_token = `${ANA}:r1`;
    await kill('remove noetia_access_token', () => app.readSession());
    expect((await app.readSession()).account).toBe(ANA);
  });
});

describe('(15) the person’s work after a recovery', () => {
  it('nothing of A is lost when her session record was damaged, nothing appears for B, and A finds it again', async () => {
    await app.signIn(ANA); await app.saveFragment(ANA, note('de Ana')); await app.saveProgress({ account: ANA, bookId: 'b1', chapterIndex: 0, phraseIndex: 4, updatedAt: 1, synced: false, intentId: 'i' });
    phone.store.noetia_session = '{damaged'; restart();
    await only(null);
    await app.signIn(BEN);
    expect(await app.loadFragments(BEN)).toEqual([]);
    await app.sync();
    expect(phone.fragments).toEqual([]);
    await app.signOut(); await app.signIn(ANA); await app.sync();
    expect(phone.fragments.map((f) => [f.owner, f.text])).toEqual([[ANA, 'de Ana']]);
  });
});

describe('killed anywhere', () => {
  it('400 random runs, killed at a random step, also with failing storage: one whole session or none, and never one that was signed out', async () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      let s = seed * 104729;
      const rnd = (n: number) => { s = (s * 48271) % 2147483647; return s % n; };
      phone = new Phone();
      const waiting: Array<() => void> = [];
      phone.step = () => new Promise((r) => waiting.push(r));
      phone.failing = (step) => step.startsWith('set') || step.startsWith('remove') ? rnd(12) === 0 : false;
      app = phone.start();
      const ended = new Set<string>();
      const ops = 4 + rnd(10);
      for (let k = 0; k < ops; k += 1) {
        const job = rnd(5);
        if (job === 0) void app.signIn(rnd(2) ? ANA : BEN).catch(() => {});
        else if (job === 1) void app.signOut().then(({ ended: e }) => { if (e.accessToken) ended.add(e.accessToken); }, () => {});
        else if (job === 2 && phone.tokens().access) { phone.expired.add(phone.tokens().access!); void app.api.get('/x').catch(() => {}); }
        else if (job === 3) void app.readSession();
        else void app.saveFragment(ANA, note(`k${k}`)).catch(() => {});
        for (let i = rnd(6); i > 0 && waiting.length; i -= 1) { waiting.splice(rnd(waiting.length), 1)[0](); await settle(10); }
      }
      phone.step = null; phone.failing = () => false;
      app = phone.start(); // killed: whatever was still waiting never happens
      const about = `seed ${seed}`;
      const r = phone.record(); const session = await app.readSession();
      if (session.account === null) expect([about, session.accessToken]).toEqual([about, null]);
      else {
        expect([about, who(session.accessToken), session.refreshToken?.split(':')[0] ?? session.account]).toEqual([about, session.account, session.account]);
        expect([about, ended.has(session.accessToken!)]).toEqual([about, false]);
      }
      expect([about, Object.keys(phone.store).filter((k) => /^noetia_(access|refresh)_token$/.test(k) && r !== null)]).toEqual([about, []]);
    }
  }, 120000);
});
