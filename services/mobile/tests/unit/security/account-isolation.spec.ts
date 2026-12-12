/**
 * SEC-01: two people, one phone. The numbers are those of the mission brief, section 6. Expected results come from the
 * brief. The real session, client, stores and replay run; only the phone's storage and the server are replaced.
 */
import { ANA, BEN, jwt, note, Phone, settle } from '../../helpers/phone';

let phone: Phone;
let app: ReturnType<Phone['start']>;
beforeEach(() => { phone = new Phone(); app = phone.start(); });
const texts = async (account: string) => (await app.loadFragments(account)).map((f) => f.text);
const created = () => phone.fragments.map((f) => [f.owner, f.text]);
const position = (account: string, phraseIndex = 7) => ({ account, bookId: 'b1', chapterIndex: 0, phraseIndex, updatedAt: 1, synced: false, intentId: `i${phraseIndex}` });

describe('fragments and positions belong to who made them (SEC-01-A)', () => {
  beforeEach(async () => {
    await app.signIn(ANA);
    await app.saveFragment(ANA, note('de Ana')); // 1
    await app.saveProgress(position(ANA));
    await app.signOut(); // 2
  });

  it('(1-5) B neither sees nor sends them', async () => {
    await app.signIn(BEN);
    expect(await texts(BEN)).toEqual([]);
    expect(await app.getUnsyncedFragments(BEN)).toEqual([]);
    expect(await app.getUnsyncedProgress()).toEqual([]);
    phone.sent.length = 0;
    await app.sync();
    expect(phone.sent).toEqual([]);
    expect(phone.dump()).toContain('de Ana'); // kept for Ana
  });

  it('(6) they wait for A, who sends them once, under her own name', async () => {
    await app.signIn(BEN); await app.sync(); await app.signOut();
    await app.signIn(ANA);
    expect(await texts(ANA)).toEqual(['de Ana']);
    phone.sent.length = 0;
    await app.sync(); await app.sync();
    expect(phone.sent.map((s) => [s.as, s.path])).toEqual([[ANA, '/fragments'], [ANA, '/books/b1/progress']]);
    expect(created()).toEqual([[ANA, 'de Ana']]);
  });

  it('(18) also after the app was closed and opened again', async () => {
    app = phone.start();
    await app.signIn(BEN); await app.sync();
    expect(created()).toEqual([]);
    await app.signOut();
    app = phone.start();
    await app.signIn(ANA);
    app = phone.start(); // closed while signed in
    await app.sync();
    expect(created()).toEqual([[ANA, 'de Ana']]);
  });

  it('two people with the same book and the same local name do not meet', async () => {
    await app.signIn(BEN);
    await app.saveFragment(BEN, { ...note('de Ben'), localId: 'local_de Ana' });
    await app.deleteFragment(BEN, 'local_de Ana');
    expect(await texts(ANA)).toEqual(['de Ana']);
    await app.sync();
    expect(await app.getUnsyncedFragments(BEN)).toEqual([]);
    expect(await app.getUnsyncedFragments(ANA)).toHaveLength(1);
  });

  it('an entry that found its way into the wrong store is not shown or sent', async () => {
    await app.signIn(BEN);
    phone.store[`noetia_fragments_${BEN}`] = phone.store[`noetia_fragments_${ANA}`];
    expect(await texts(BEN)).toEqual([]);
    await app.sync();
    expect(created()).toEqual([]);
  });
});

describe('answers that come late (SEC-01-A)', () => {
  beforeEach(async () => { await app.signIn(ANA); await app.saveFragment(ANA, note('uno')); });

  it('(7, 17) a confirmation after the account was replaced counts for A, and leaves B alone', async () => {
    const gate = phone.hold('answer POST /fragments');
    const replay = app.sync(); await settle();
    expect(gate.reached()).toBe(true);
    await app.signOut(); await app.signIn(BEN); await app.saveFragment(BEN, note('de Ben'));
    const before = phone.store[`noetia_fragments_${BEN}`];
    gate.open(); await replay;
    expect(phone.store[`noetia_fragments_${BEN}`]).toBe(before);
    expect(await app.getUnsyncedFragments(ANA)).toEqual([]);
    await app.sync();
    expect(created()).toEqual([[ANA, 'uno'], [BEN, 'de Ben']]);
  });

  it('(3, 5, 17) the rest of a replay stops when the account changes: nothing of A goes out as B', async () => {
    await app.saveFragment(ANA, note('dos')); await app.saveFragment(ANA, note('tres', { deleted: true, serverId: 's9' })); await app.saveProgress(position(ANA));
    const gate = phone.hold('answer POST /fragments');
    const replay = app.sync(); await settle();
    await app.signOut(); await app.signIn(BEN);
    phone.sent.length = 0;
    gate.open(); await replay;
    expect(phone.sent).toEqual([]);
    expect((await app.getUnsyncedFragments(ANA)).map((f) => f.text)).toEqual(['dos', 'tres']);
  });

  it('(3, 5, 17) the same for positions, when the change comes between two of them', async () => {
    await app.sync();
    await app.saveProgress(position(ANA)); await app.saveProgress({ ...position(ANA, 8), bookId: 'b2' });
    const gate = phone.hold('answer POST /books/b1/progress');
    const replay = app.sync(); await settle();
    expect(gate.reached()).toBe(true);
    await app.signOut(); await app.signIn(BEN); phone.sent.length = 0;
    gate.open(); await replay;
    expect(phone.sent).toEqual([]);
    expect(await app.loadProgress(ANA, 'b1')).toMatchObject({ synced: true });
    expect(await app.loadProgress(ANA, 'b2')).toMatchObject({ synced: false });
  });

  it('(8) a fragment changed while the old version is being sent stays pending, with its server id', async () => {
    const gate = phone.hold('answer POST /fragments');
    const replay = app.sync(); await settle();
    await app.saveFragment(ANA, note('uno, corregido', { localId: 'local_uno' }));
    gate.open(); await replay;
    expect(await app.getUnsyncedFragments(ANA)).toMatchObject([{ text: 'uno, corregido', serverId: 's1', synced: false }]);
    await app.sync();
    expect(created()).toEqual([[ANA, 'uno, corregido']]); // in place of the first, not beside it
  });

  it('(8) a fragment deleted while it is being sent is deleted on the server by the next replay', async () => {
    const gate = phone.hold('answer POST /fragments');
    const replay = app.sync(); await settle();
    await app.deleteFragment(ANA, 'local_uno');
    gate.open(); await replay;
    expect(created()).toHaveLength(1);
    await app.sync();
    expect(created()).toEqual([]);
    expect(await app.getUnsyncedFragments(ANA)).toEqual([]);
  });

  it('a deletion that fails, or is followed by a change, is not forgotten', async () => {
    await app.sync(); await app.deleteFragment(ANA, 'local_uno');
    const gate = phone.hold('answer DELETE');
    const replay = app.sync(); await settle();
    await app.saveFragment(ANA, note('uno otra vez', { localId: 'local_uno' }));
    gate.open(); await replay;
    expect((await app.loadFragments(ANA)).map((f) => f.text)).toEqual(['uno otra vez']);
  });

  it('(9) replays at the same time send everything once', async () => {
    await app.saveFragment(ANA, note('dos'));
    await Promise.all([app.sync(), app.sync(), app.sync()]);
    expect(created()).toEqual([[ANA, 'uno'], [ANA, 'dos']]);
  });

  it('(9) a replay of B neither joins nor waits for one of A', async () => {
    const gate = phone.hold('answer POST /fragments');
    const replayA = app.sync(); await settle();
    await app.signOut(); await app.signIn(BEN); await app.saveFragment(BEN, note('de Ben'));
    await app.sync();
    expect(created()).toEqual([[ANA, 'uno'], [BEN, 'de Ben']]);
    gate.open(); await replayA;
  });

  it('two changes at the same moment are both kept', async () => {
    await Promise.all([app.saveFragment(ANA, note('dos')), app.saveFragment(ANA, note('tres')), app.deleteFragment(ANA, 'local_uno')]);
    expect(await texts(ANA)).toEqual(['dos', 'tres']);
  });
});

describe('what has no owner (SEC-01-A)', () => {
  const OLD = JSON.stringify([note('de antes'), note('de antes, borrado', { deleted: true, serverId: 's3' })]);

  it('(10) entries from before are kept byte for byte: not shown, sent, moved or deleted, whoever signs in', async () => {
    phone.store.noetia_offline_fragments = OLD;
    phone.store.noetia_unsynced_progress = '["b1"]';
    phone.store.noetia_progress_b1 = '{"bookId":"b1","phraseIndex":3}';
    for (const account of [ANA, BEN]) {
      await app.signIn(account);
      await app.saveFragment(account, note('nuevo'));
      expect(await texts(account)).toEqual(['nuevo']);
      await app.sync(); await app.signOut();
    }
    expect(phone.store.noetia_offline_fragments).toBe(OLD);
    expect([phone.store.noetia_unsynced_progress, phone.store.noetia_progress_b1]).toEqual(['["b1"]', '{"bookId":"b1","phraseIndex":3}']);
    expect(phone.sent.filter((s) => JSON.stringify(s.body ?? '').includes('de antes') || s.path.includes('s3'))).toEqual([]);
    expect(created()).toEqual([[ANA, 'nuevo'], [BEN, 'nuevo']]);
  });

  it.each([['opaque', 'opaque'], ['without a subject', jwt(undefined)], ['with a name for a subject', jwt('ana')]])(
    '(11) a session whose token is %s owns nothing, and no name is derived from it', async (_n, accessToken) => {
      expect(await app.startSession({ accessToken, refreshToken: 'r' }, app.sessionGeneration())).toBe(true);
      const owner = app.openOwner();
      expect(await owner.account).toBeNull();
      await app.keepUnownedFragment(note('de nadie'));
      await app.sync();
      expect(phone.sent).toEqual([]);
      expect(Object.keys(phone.store).filter((k) => k.startsWith('noetia_fragments_'))).toEqual([]);
      await app.signOut(); await app.signIn(BEN);
      expect(await texts(BEN)).toEqual([]);
      await app.sync();
      expect(created()).toEqual([]);
      expect(phone.store.noetia_unowned_fragments).toContain('de nadie');
    });

  it('no token, or part of one, is in the name or content of any other entry', async () => {
    await app.signIn(ANA); await app.saveFragment(ANA, note('x')); await app.saveProgress(position(ANA));
    const { access, refresh } = phone.tokens();
    const rest = JSON.stringify(Object.entries(phone.store).filter(([k]) => k !== 'noetia_session'));
    for (const secret of [access!, access!.split('.')[1], refresh!.split(':')[1]]) expect(rest).not.toContain(secret);
  });
});

describe('who a screen works for', () => {
  it('is fixed when it opens, and not replaced by who signs in later', async () => {
    await app.signIn(ANA);
    const owner = app.openOwner(); await settle();
    await app.signOut(); await app.signIn(BEN);
    expect(await owner.account).toBe(ANA);
    expect(owner.isCurrent()).toBe(false);
  });

  it('is nobody when the session changes while it is being read', async () => {
    await app.signIn(ANA);
    const gate = phone.hold('get noetia_session');
    const read = app.readSession(); // holds the queue
    const owner = app.openOwner();
    const out = app.signOut();
    gate.open(); await read; await out;
    expect(await owner.account).toBeNull();
  });

  it('a renewal does not change it', async () => {
    await app.signIn(ANA);
    const owner = app.openOwner();
    phone.expired.add(phone.tokens().access!);
    await app.api.get('/x');
    expect(owner.isCurrent()).toBe(true);
  });
});

describe('when a screen’s session ends (SEC-01-I2)', () => {
  it('it is told once, at the moment of the sign-out, before the storage is emptied', async () => {
    await app.signIn(ANA);
    const ended = jest.fn(); app.openOwner().onEnd(ended);
    const erase = phone.hold('set noetia_session');
    const out = app.signOut();
    expect(ended).toHaveBeenCalledTimes(1);
    erase.open(); await out; await app.signIn(BEN); await app.signOut();
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('it is told when somebody else signs in without a sign-out, but not when the token is renewed', async () => {
    await app.signIn(ANA);
    const ended = jest.fn(); app.openOwner().onEnd(ended);
    phone.expired.add(phone.tokens().access!);
    await app.api.get('/x');
    expect(phone.sent.filter((s) => s.path === '/auth/refresh')).toHaveLength(1);
    expect(ended).not.toHaveBeenCalled();
    await app.signIn(BEN);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('it is told at once if the session has already ended; a sign-in that is refused tells nobody', async () => {
    await app.signIn(ANA);
    const owner = app.openOwner();
    const stale = app.sessionGeneration();
    await app.signIn(BEN);
    const late = jest.fn(); owner.onEnd(late);
    expect(late).toHaveBeenCalledTimes(1);
    const bens = jest.fn(); app.openOwner().onEnd(bens);
    expect(await app.startSession(phone.issue(ANA), stale)).toBe(false); // an answer too late
    expect(bens).not.toHaveBeenCalled();
  });

  it('one that stopped listening, or one that throws, keeps nobody else from being told', async () => {
    await app.signIn(ANA);
    const gone = jest.fn(); const stop = app.openOwner().onEnd(gone); stop();
    const throws = jest.fn(() => { throw new Error('x'); }); app.openOwner().onEnd(throws);
    const told = jest.fn(); app.openOwner().onEnd(told);
    await app.signOut();
    expect(gone).not.toHaveBeenCalled();
    expect(throws).toHaveBeenCalledTimes(1);
    expect(told).toHaveBeenCalledTimes(1);
  });
});
