/**
 * SEC-01-I2 (PA-SEC-I1-01): the three-mode reader belongs to the session it was opened in. Once that session ends or
 * is replaced, the reader is closed: silent, its player released, every late callback without effect, nothing to
 * touch and nothing personal on screen. What it had already asked for stays with its owner. A renewed token is the
 * same session and changes nothing.
 *
 * Everything real: the reader screen, playback hook, seek controller, expo-av adapter (on the simulated native
 * module, tests/unit/lib/playback/expo-sound.ts), progress writer, the SEC-01 session, client and fragment stores.
 * Replaced: the phone's storage and the server (tests/helpers/phone.ts). SIMULATED: no device, no operating-system
 * audio. Two made-up accounts. Numbers are those of the brief, §6.
 */
import { elements, HookHost, textOf } from '../../helpers/hook-host';
import { ANA, BEN, Phone, settle as microtasks } from '../../helpers/phone';
import { createSoundFactory, FakeNative, playContinuously } from '../lib/playback/expo-sound';

let phone: Phone;
let app: ReturnType<Phone['start']>;
let mockNative: FakeNative;
let ticking: ReturnType<typeof setInterval>;
const hosts: HookHost<any>[] = [];
const BOOK = [{ index: 0, text: 'h', type: 'heading', startTime: 0, endTime: 0 }, ...[1, 2, 3, 4, 5, 6].map((i) => ({ index: i, text: `p${i}`, type: 'text', startTime: (i - 1) * 3, endTime: i * 3 }))];
/** Fragments the server holds, per account: what a reader shows as saved. */
const SAVED: Record<string, number[]> = { [ANA]: [2], [BEN]: [] };

function start() {
  app = phone.start();
  jest.doMock('react-native', () => ({
    ...Object.fromEntries(['ActivityIndicator', 'FlatList', 'Modal', 'SafeAreaView', 'Text', 'TextInput', 'TouchableOpacity', 'View', 'ScrollView', 'KeyboardAvoidingView', 'RefreshControl'].map((n) => [n, n])),
    StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'ios' }, Alert: { alert: jest.fn() },
  }));
  jest.doMock('expo-av', () => ({ Audio: { setAudioModeAsync: async () => ({}), Sound: function Sound() { return createSoundFactory(mockNative)(); } } }));
  jest.doMock('@react-navigation/native', () => ({ useRoute: () => ({ params: { bookId: 'b1', bookTitle: 'T' } }), useNavigation: () => ({ setOptions: (o: any) => { (global as any).mockHeader = o; }, goBack: () => {} }) }));
  jest.doMock('../../../src/offline/book-storage', () => ({ loadChapter: async () => null }));
  const real = (phone as any).answer.bind(phone);
  (phone as any).answer = (m: string, p: string, t: string, b: any, reply: any) => {
    const as = require('../../helpers/phone').who(t);
    if (m === 'GET' && p === '/books/b1') return reply(200, { audioStreamUrl: `https://audio.invalid/b1.mp3?for=${as}`, textFileUrl: null });
    if (m === 'GET' && p === '/books/b1/sync-map') return reply(200, { phrases: BOOK });
    if (m === 'GET' && p === '/books/b1/fragments') return reply(200, (SAVED[as] ?? []).map((i) => ({ id: `f${i}`, startPhraseIndex: i, endPhraseIndex: i })));
    if (m === 'GET' && p === '/clubs/members/me') return reply(200, [{ clubId: `club-of-${as}`, club: { id: `club-of-${as}`, name: 'C' } }]);
    if (m === 'GET' && p === '/books/b1/progress') return reply(200, { phraseIndex: as === ANA ? 4 : 0 });
    return real(m, p, t, b, reply);
  };
}
beforeEach(() => {
  jest.useFakeTimers();
  phone = new Phone(); mockNative = new FakeNative('ios'); mockNative.durationMillis = 18000;
  ticking = playContinuously(mockNative);
  start();
});
afterEach(() => { hosts.splice(0).forEach((h) => h.unmount()); clearInterval(ticking); jest.useRealTimers(); });

const wait = async (ms: number, h?: HookHost<any>) => { for (let t = 0; t < ms; t += 50) { await jest.advanceTimersByTimeAsync(50); await microtasks(20); if (h) await h.settle(); } };
async function openReader() {
  const { BookReader } = require('../../../src/screens/reader/ReaderScreen');
  const h = new HookHost(BookReader, { bookId: 'b1', bookTitle: 'T' }); hosts.push(h);
  await wait(300, h);
  return h;
}
const es = () => require('../../../src/i18n/es').es;
const list = (h: HookHost<any>) => elements(h.tree).find((e) => e.type === 'FlatList')?.props;
const row = (h: HookHost<any>, i: number) => list(h).renderItem({ item: list(h).data[i], index: i }).props;
const tap = async (h: HookHost<any>, i: number) => { row(h, i).onPress(); h.flush(); await wait(50, h); };
const bar = (h: HookHost<any>) => elements(h.tree).find((e) => e.type === require('../../../src/components/AudioPlayerBar').AudioPlayerBar)?.props;
const tabs = (h: HookHost<any>) => elements(h.tree).find((e) => e.type === require('../../../src/components/ReadingModeTabs').ReadingModeTabs)?.props;
async function listen(h: HookHost<any>, mode: 'hybrid' | 'audio-only' = 'hybrid') {
  const { StartListeningSheet } = require('../../../src/components/StartListeningSheet');
  tabs(h).onSelect(mode); h.flush();
  const sheet = elements(h.tree).find((e) => e.type === StartListeningSheet)!.props;
  if (sheet.visible) { sheet.onChoose('beginning'); h.flush(); }
  await wait(600, h);
}
const saveButton = (h: HookHost<any>) => elements(h.tree).filter((e) => e.type === 'TouchableOpacity' && textOf(e).includes(es().reader.saveFragment)).at(-1);
const playing = () => [...mockNative.players.values()].some((p) => p.shouldPlay);
const loads = () => mockNative.calls.filter(([c]) => c === 'load').length;
const playCommands = () => mockNative.calls.filter(([c, s]) => c === 'set' && s.shouldPlay === true).length;
const progress = (as: string) => phone.sent.filter((s) => s.method === 'POST' && s.path === '/books/b1/progress' && s.as === as).map((s) => s.body.phraseIndex);
const sentAs = (as: string) => phone.sent.filter((s) => s.as === as && s.path.startsWith('/books/b1'));
const closed = (h: HookHost<any>) => textOf(h.tree).includes(es().reader.sessionEnded);
/** Nothing of the book, of a place, of a fragment, or of the player is left on screen. */
const showsNothingPersonal = (h: HookHost<any>) => {
  const text = textOf(h.tree);
  return list(h) === undefined && bar(h) === undefined && tabs(h) === undefined && !/p[1-6]/.test(text) && !elements(h.tree).some((e) => e.type === 'Modal');
};
/** Somebody else signs in while the reader is open: the session is replaced, without a sign-out in between. */
const replaceWith = async (account: string) => { await app.signIn(account); };

describe('SEC-01-I2: A reads and listens (1–3)', () => {
  it('1. A reads a book: her text, her saved place and fragments, her place written for her', async () => {
    await app.signIn(ANA); const h = await openReader();
    expect(list(h).data).toHaveLength(BOOK.length);
    await tap(h, 3); await wait(3500, h);
    expect(progress(ANA)).toEqual([3]);
    expect(closed(h)).toBe(false);
  });

  it('2. A listens in hybrid mode: one player, positions written for her', async () => {
    await app.signIn(ANA); const h = await openReader();
    await listen(h, 'hybrid'); await wait(4000, h);
    expect(playing()).toBe(true);
    expect(mockNative.players.size).toBe(1);
    expect(progress(ANA).length).toBeGreaterThan(0);
  });

  it('3. A listens in audio-only mode: one player, playing', async () => {
    await app.signIn(ANA); const h = await openReader();
    await listen(h, 'audio-only'); await wait(2000, h);
    expect(playing()).toBe(true);
    expect(mockNative.players.size).toBe(1);
  });
});

describe('SEC-01-I2: the session ends while the reader is open (4–12)', () => {
  it('4. sign-out while playing: released at once, before the storage has been emptied; the player released; the reader closed', async () => {
    await app.signIn(ANA); const h = await openReader();
    await listen(h); await wait(2000, h);
    const before = progress(ANA).length;
    const erase = phone.hold('set noetia_session'); // the sign-out has begun but not yet reached the storage
    const out = app.signOut();
    expect(mockNative.calls.at(-1)).toEqual(['unload', 1]); // in the same call, before anything else can run
    await wait(50, h);
    expect(playing()).toBe(false);
    expect(mockNative.players.size).toBe(0);
    expect(closed(h)).toBe(true);
    expect(showsNothingPersonal(h)).toBe(true);
    erase.open(); await out; await wait(5000, h);
    expect(progress(ANA).length).toBe(before);
    expect(playCommands()).toBe(1);
  });

  it('4b. sign-out while playing, when the phone cannot forget the session: the reader is closed all the same', async () => {
    await app.signIn(ANA); const h = await openReader();
    await listen(h); await wait(2000, h);
    phone.failing = (step) => step.startsWith('set noetia_session') || step.startsWith('remove ');
    await expect(app.signOut()).rejects.toThrow();
    await wait(3000, h);
    expect(mockNative.players.size).toBe(0);
    expect(closed(h)).toBe(true);
  });

  it('5. B replaces A while A listens: the player is released, nothing is sent as B, B has no place', async () => {
    await app.signIn(ANA); const h = await openReader();
    await listen(h); await wait(2000, h);
    await replaceWith(BEN); await wait(50, h);
    expect(mockNative.players.size).toBe(0);
    expect(closed(h)).toBe(true);
    await wait(6000, h);
    expect(sentAs(BEN)).toEqual([]);
    expect(await app.loadProgress(BEN, 'b1')).toBeNull();
    expect(playCommands()).toBe(1);
  });

  it('6. B replaces A while A’s player is paused: released too, and the old play button does nothing', async () => {
    await app.signIn(ANA); const h = await openReader();
    await listen(h); await wait(2000, h);
    const old = bar(h); old.onPause(); h.flush(); await wait(300, h);
    expect(playing()).toBe(false);
    await replaceWith(BEN); await wait(50, h);
    expect(mockNative.players.size).toBe(0);
    old.onPlay(); old.onSkipForward(); old.onSeek(9); h.flush(); await wait(2000, h);
    expect(mockNative.players.size).toBe(0);
    expect(playCommands()).toBe(1);
    expect(sentAs(BEN)).toEqual([]);
  });

  it('7. B replaces A while a seek of A is landing: the seek is void, nothing plays, no position for anybody', async () => {
    await app.signIn(ANA); const h = await openReader();
    await listen(h); await wait(1000, h);
    mockNative.seekMs = 1500;
    const sent = phone.sent.length; const plays = playCommands();
    await tap(h, 5); // a phrase: a jump, still under way
    expect(mockNative.calls.some(([c, s]) => c === 'set' && 'positionMillis' in s)).toBe(true);
    await replaceWith(BEN); await wait(4000, h);
    expect(mockNative.players.size).toBe(0);
    expect(playCommands()).toBe(plays);
    expect(phone.sent.slice(sent).filter((s) => s.path === '/books/b1/progress')).toEqual([]);
  });

  it('8. B replaces A while A’s player recovers: no new address is asked for as B, no new player is created', async () => {
    await app.signIn(ANA); const h = await openReader();
    await listen(h); await wait(2000, h);
    const address = phone.hold('answer GET /books/b1'); // the new address of A's recovery is on its way
    const [key] = [...mockNative.players.keys()]; mockNative.kill(key);
    await wait(300, h);
    const created = loads();
    await replaceWith(BEN); address.open(); await wait(5000, h);
    expect(loads()).toBe(created);
    expect(mockNative.players.size).toBe(0);
    expect(phone.sent.filter((s) => s.method === 'GET' && s.path === '/books/b1' && s.as === BEN)).toEqual([]);
    expect(closed(h)).toBe(true);
  });

  it('8b. a recovery that begins after the reader closed asks for nothing', async () => {
    await app.signIn(ANA); const h = await openReader();
    await listen(h); await wait(2000, h);
    const refresh = (h as any).slots.map((s: any) => s.value?.current).find((v: any) => v?.refreshUrl)?.refreshUrl;
    await replaceWith(BEN); await wait(50, h);
    await expect(refresh()).rejects.toThrow('reader closed');
    expect(phone.sent.filter((s) => s.path === '/books/b1' && s.as === BEN)).toEqual([]);
  });

  it('8c. a recovery address asked for just as B takes over is never sent as B: the request is bound to A', async () => {
    await app.signIn(ANA); const h = await openReader();
    await listen(h); await wait(2000, h);
    const refresh = (h as any).slots.map((s: any) => s.value?.current).find((v: any) => v?.refreshUrl)?.refreshUrl;
    await app.api.post('/auth/login', { email: BEN }).then((tokens: any) => {
      // B's session is queued first; A's request, checked while A was still signed in, reads the session after it.
      void app.startSession(tokens, app.sessionGeneration());
      return expect(refresh()).rejects.toThrow();
    });
    await wait(200, h);
    expect(phone.sent.filter((s) => s.path === '/books/b1' && s.as === BEN)).toEqual([]);
    expect((await app.readSession()).account).toBe(BEN);
  });

  it('9. a late callback of the released engine, "playing at 9 s", changes nothing', async () => {
    await app.signIn(ANA); const h = await openReader();
    await listen(h); await wait(2000, h);
    const [key] = [...mockNative.players.keys()];
    await replaceWith(BEN); await wait(50, h);
    const sent = phone.sent.length;
    mockNative.emit('didUpdatePlaybackStatus', { key, status: { isLoaded: true, positionMillis: 9000, durationMillis: 18000, shouldPlay: true, isPlaying: true, isBuffering: false, rate: 1, didJustFinish: false } });
    mockNative.emit('ExponentAV.onError', { key, error: 'late' });
    await wait(4000, h);
    expect(phone.sent.slice(sent).filter((s) => s.method !== 'GET')).toEqual([]);
    expect(playCommands()).toBe(1);
    expect(loads()).toBe(1);
    expect(closed(h)).toBe(true);
  });

  it('10. a fragment A asked for, answered after B signed in: kept for A, nothing as B, and not shown', async () => {
    await app.signIn(ANA); const h = await openReader();
    const gate = phone.hold('answer POST /books/b1/fragments');
    row(h, 5).onLongPress(); h.flush(); saveButton(h)!.props.onPress();
    await wait(50, h);
    expect(gate.reached()).toBe(true);
    await replaceWith(BEN); gate.open(); await wait(300, h);
    expect((await app.getUnsyncedFragments(ANA)).map((f) => f.text)).toEqual(['p5']);
    expect(await app.loadFragments(BEN)).toEqual([]);
    expect(phone.sent.filter((s) => s.as === BEN && s.method !== 'GET')).toEqual([]);
    expect(showsNothingPersonal(h)).toBe(true);
  });

  it('10b. a fragment A had chosen but not saved: after B signed in, the old save button saves nothing for anybody', async () => {
    await app.signIn(ANA); const h = await openReader();
    row(h, 5).onLongPress(); h.flush();
    const save = saveButton(h)!.props.onPress;
    await replaceWith(BEN); await wait(50, h);
    phone.sent.length = 0;
    await save(); await wait(200, h);
    expect(phone.sent.filter((s) => s.method !== 'GET')).toEqual([]);
    expect(await app.getUnsyncedFragments(ANA)).toEqual([]);
    expect(await app.loadFragments(BEN)).toEqual([]);
  });

  it('10c. phrases A had selected: after B signed in, the old save button of the selection saves nothing for anybody', async () => {
    await app.signIn(ANA); const h = await openReader();
    const pencil = elements((global as any).mockHeader.headerRight()).find((e) => e.type === 'TouchableOpacity')!;
    pencil.props.onPress(); h.flush();
    row(h, 2).onPress(); h.flush(); row(h, 3).onPress(); h.flush();
    // The selection bar's button, which comes before the (hidden) single-fragment sheet's.
    const save = elements(h.tree).filter((e) => e.type === 'TouchableOpacity' && textOf(e).includes(es().reader.saveFragment))[0].props.onPress;
    await replaceWith(BEN); await wait(50, h);
    phone.sent.length = 0;
    await save(); await wait(200, h);
    expect(phone.sent.filter((s) => s.method !== 'GET')).toEqual([]);
    expect(await app.getUnsyncedFragments(ANA)).toEqual([]);
    expect(await app.loadFragments(BEN)).toEqual([]);
    expect((global as any).mockHeader.headerRight).toBeUndefined(); // nothing to switch on in a closed reader
  });

  it('10d. a club comment A was writing: after B signed in, the old club button posts nothing, as anybody', async () => {
    await app.signIn(ANA); const h = await openReader();
    row(h, 3).onLongPress(); h.flush();
    const clubButton = elements(h.tree).filter((e) => e.type === 'TouchableOpacity' && textOf(e).includes(es().clubs.commentInClub)).at(-1); // not the sheet around it
    await clubButton!.props.onPress(); await wait(100, h);
    elements(h.tree).find((e) => e.type === 'TextInput')!.props.onChangeText('hola'); h.flush();
    const post = elements(h.tree).find((e) => e.type === 'TouchableOpacity' && e.key === `club-of-${ANA}`)!.props.onPress;
    await replaceWith(BEN); await wait(50, h);
    phone.sent.length = 0;
    await post(); await wait(200, h);
    expect(phone.sent.filter((s) => s.path.startsWith('/clubs'))).toEqual([]);
  });

  it('10e. the old club button of A’s reader, pressed after B signed in, does not list B’s clubs in it', async () => {
    await app.signIn(ANA); const h = await openReader();
    row(h, 3).onLongPress(); h.flush();
    const open = elements(h.tree).filter((e) => e.type === 'TouchableOpacity' && textOf(e).includes(es().clubs.commentInClub)).at(-1)!.props.onPress;
    await replaceWith(BEN); await wait(50, h);
    phone.sent.length = 0;
    await open(); await wait(200, h);
    expect(phone.sent.filter((s) => s.path.startsWith('/clubs'))).toEqual([]);
    expect(elements(h.tree).some((e) => e.type === 'Modal')).toBe(false);
    expect(showsNothingPersonal(h)).toBe(true);
  });

  it('10f. a fragment A saves just as B takes over is never created as B: the request is bound to A', async () => {
    await app.signIn(ANA); const h = await openReader();
    row(h, 4).onLongPress(); h.flush();
    const save = saveButton(h)!.props.onPress;
    const tokens = await app.api.post<any>('/auth/login', { email: BEN });
    const saving = save(); // checked while A is signed in
    void app.startSession(tokens, app.sessionGeneration()); // B's session is queued before A's request reads it
    await saving; await wait(200, h);
    expect(phone.sent.filter((s) => s.method === 'POST' && /fragments$/.test(s.path) && s.as === BEN)).toEqual([]);
    expect((await app.readSession()).account).toBe(BEN);
    expect((await app.getUnsyncedFragments(ANA)).map((f) => f.text)).toEqual(['p4']); // kept for A
    expect(await app.loadFragments(BEN)).toEqual([]);
  });

  it('10g. a club comment A posts just as B takes over is never posted as B: the request is bound to A', async () => {
    await app.signIn(ANA); const h = await openReader();
    row(h, 3).onLongPress(); h.flush();
    await elements(h.tree).filter((e) => e.type === 'TouchableOpacity' && textOf(e).includes(es().clubs.commentInClub)).at(-1)!.props.onPress();
    await wait(100, h);
    elements(h.tree).find((e) => e.type === 'TextInput')!.props.onChangeText('hola'); h.flush();
    const post = elements(h.tree).find((e) => e.type === 'TouchableOpacity' && e.key === `club-of-${ANA}`)!.props.onPress;
    const tokens = await app.api.post<any>('/auth/login', { email: BEN });
    const posting = post(); // checked while A is signed in
    void app.startSession(tokens, app.sessionGeneration()); // B's session is queued before A's request reads it
    await posting; await wait(200, h);
    expect(phone.sent.filter((s) => s.method === 'POST' && s.path.startsWith('/clubs'))).toEqual([]);
    expect((await app.readSession()).account).toBe(BEN);
  });

  it('10g (control). the same comment while the session lasts is posted, as A', async () => {
    await app.signIn(ANA); const h = await openReader();
    row(h, 3).onLongPress(); h.flush();
    await elements(h.tree).filter((e) => e.type === 'TouchableOpacity' && textOf(e).includes(es().clubs.commentInClub)).at(-1)!.props.onPress();
    await wait(100, h);
    elements(h.tree).find((e) => e.type === 'TextInput')!.props.onChangeText('hola'); h.flush();
    await elements(h.tree).find((e) => e.type === 'TouchableOpacity' && e.key === `club-of-${ANA}`)!.props.onPress(); await wait(100, h);
    expect(phone.sent.filter((s) => s.method === 'POST' && s.path.startsWith('/clubs')).map((s) => [s.as, s.path])).toEqual([[ANA, `/clubs/club-of-${ANA}/discussions`]]);
  });

  it('10h. A’s clubs asked for just as B takes over: B’s clubs are not asked for, nor listed in A’s reader', async () => {
    await app.signIn(ANA); const h = await openReader();
    row(h, 3).onLongPress(); h.flush();
    const open = elements(h.tree).filter((e) => e.type === 'TouchableOpacity' && textOf(e).includes(es().clubs.commentInClub)).at(-1)!.props.onPress;
    const tokens = await app.api.post<any>('/auth/login', { email: BEN });
    const opening = open(); // checked while A is signed in
    void app.startSession(tokens, app.sessionGeneration()); // B's session is queued before A's request reads it
    await opening; await wait(200, h);
    expect(phone.sent.filter((s) => s.path === '/clubs/members/me')).toEqual([]);
    expect(textOf(h.tree)).not.toContain('club-of');
  });

  it('10i. (H-1, until SEC-01-R2 refuses such sessions) a reader opened while the session names nobody: after B signed in, its old club buttons send nothing as B', async () => {
    await app.startSession({ accessToken: 'opaque' }, app.sessionGeneration()); const h = await openReader();
    row(h, 3).onLongPress(); h.flush();
    const open = elements(h.tree).filter((e) => e.type === 'TouchableOpacity' && textOf(e).includes(es().clubs.commentInClub)).at(-1)!.props.onPress;
    await open(); await wait(100, h);
    elements(h.tree).find((e) => e.type === 'TextInput')!.props.onChangeText('hola'); h.flush();
    const post = elements(h.tree).find((e) => e.type === 'TouchableOpacity' && e.key === 'club-of-nobody')!.props.onPress;
    await replaceWith(BEN); await wait(50, h);
    phone.sent.length = 0;
    await open(); await post(); await wait(200, h);
    expect(phone.sent.filter((s) => s.path.startsWith('/clubs'))).toEqual([]);
  });

  it('11. a position of A acknowledged after B signed in: confirmed for A only; the closed reader writes nothing more', async () => {
    await app.signIn(ANA); const h = await openReader();
    const gate = phone.hold('answer POST /books/b1/progress');
    await tap(h, 3); await wait(3500, h);
    expect(gate.reached()).toBe(true);
    await replaceWith(BEN); gate.open(); await wait(3500, h);
    expect(phone.sent.filter((s) => s.method === 'POST' && s.path === '/books/b1/progress').map((s) => [s.as, s.body.phraseIndex])).toEqual([[ANA, 3]]);
    expect((await app.loadProgress(ANA, 'b1'))?.phraseIndex).toBe(3);
    expect(await app.loadProgress(BEN, 'b1')).toBeNull();
  });

  it('11b. a position of A still waiting to be written when B takes over stays A’s: kept for her, never sent as B', async () => {
    await app.signIn(ANA); const h = await openReader();
    await tap(h, 6); await wait(500, h); // within the pause before it is written
    await replaceWith(BEN); await wait(5000, h);
    expect(progress(BEN)).toEqual([]);
    expect(await app.loadProgress(BEN, 'b1')).toBeNull();
    await app.signOut(); await app.signIn(ANA); await app.sync(); await wait(500);
    expect(progress(ANA)).toContain(6);
  });

  it('12. a mode change asked of the obsolete reader: no player, no listening, still closed', async () => {
    await app.signIn(ANA); const h = await openReader();
    const old = tabs(h);
    await replaceWith(BEN); await wait(50, h);
    old.onSelect('hybrid'); old.onSelect('audio-only'); h.flush(); await wait(2000, h);
    expect(loads()).toBe(0);
    expect(mockNative.players.size).toBe(0);
    expect(closed(h)).toBe(true);
  });
});

describe('SEC-01-I2: 12b', () => {
  const sheet = (h: HookHost<any>) => elements(h.tree).find((e) => e.type === require('../../../src/components/StartListeningSheet').StartListeningSheet)?.props;

  it('12b. the start sheet was open when the session ended: its old "from the beginning" starts no player', async () => {
    await app.signIn(ANA); const h = await openReader();
    tabs(h).onSelect('hybrid'); h.flush();
    const choose = sheet(h).onChoose; // A is being asked where to start
    await replaceWith(BEN); await wait(50, h);
    choose('beginning'); h.flush(); await wait(3000, h);
    expect(loads()).toBe(0);
    expect(playing()).toBe(false);
  });

  it('12b (control). the same answer while the session lasts starts listening', async () => {
    await app.signIn(ANA); const h = await openReader();
    tabs(h).onSelect('hybrid'); h.flush();
    sheet(h).onChoose('beginning'); h.flush(); await wait(3000, h);
    expect(loads()).toBe(1);
  });
});

describe('SEC-01-I2: what does not close the reader, and what comes after (13–17)', () => {
  it('13. A’s token is renewed while she listens: same session, the reader stays open and keeps playing', async () => {
    await app.signIn(ANA); const h = await openReader();
    await listen(h); await wait(2000, h);
    phone.expired.add(phone.tokens().access!);
    await wait(4000, h); // the next position meets the expired token, and the client renews it
    expect(phone.sent.filter((s) => s.path === '/auth/refresh')).toHaveLength(1);
    expect(closed(h)).toBe(false);
    expect(playing()).toBe(true);
    expect(mockNative.players.size).toBe(1);
    expect(loads()).toBe(1);
    expect(progress(ANA).length).toBeGreaterThan(1);
  });

  it('14. the app restarts while A listens: nothing plays by itself, and A’s reader opens at her place, reading', async () => {
    await app.signIn(ANA); const h = await openReader();
    await listen(h); await wait(2000, h);
    // The process is gone, and with it its timers, its player and its sound. The native module starts afresh.
    hosts.splice(0); jest.clearAllTimers(); mockNative = new FakeNative('ios'); mockNative.durationMillis = 18000;
    ticking = playContinuously(mockNative);
    start();
    const again = await openReader(); await wait(2000, again);
    expect(loads()).toBe(0);
    expect(mockNative.players.size).toBe(0);
    expect(closed(again)).toBe(false);
    expect(bar(again)).toBeUndefined();
  });

  it('15. A comes back after B: a new reader, nothing of the old one; her own place and fragments, her old position not offered', async () => {
    await app.signIn(ANA); const h = await openReader();
    await listen(h); await wait(5000, h);
    await replaceWith(BEN); await wait(50, h);
    await app.signOut(); await app.signIn(ANA);
    expect(closed(h)).toBe(true); // the old one stays closed, even for her
    const again = await openReader();
    expect(closed(again)).toBe(false);
    expect(mockNative.players.size).toBe(0);
    const { StartListeningSheet } = require('../../../src/components/StartListeningSheet');
    tabs(again).onSelect('hybrid'); again.flush();
    const sheet = elements(again.tree).find((e) => e.type === StartListeningSheet)!.props;
    expect(sheet.choices).not.toContain('heard'); // what the old player had heard went with it
    expect(sheet.readingExcerpt).toBe('p4'); // her place, from the server
  });

  it('16. no playback is restored: neither by time, nor by late answers, nor by the old controls', async () => {
    await app.signIn(ANA); const h = await openReader();
    await listen(h, 'audio-only'); await wait(2000, h);
    const old = { bar: bar(h), tabs: tabs(h) };
    await replaceWith(BEN); await wait(50, h);
    const after = mockNative.calls.length;
    old.bar.onPlay(); old.bar.onSkipBack(); old.tabs.onSelect('hybrid'); h.flush();
    await wait(20000, h);
    expect(mockNative.calls.slice(after).filter(([c, s]) => c === 'load' || (c === 'set' && s.shouldPlay))).toEqual([]);
    expect(playing()).toBe(false);
  });

  it('17. no personal information of A after B signed in: not in the old reader, and not in B’s', async () => {
    const styles = (r: HookHost<any>, i: number) => JSON.stringify(row(r, i).children.props.style.filter(Boolean));
    await app.signIn(ANA); const h = await openReader();
    expect(styles(h, 2)).not.toEqual(styles(h, 3)); // A sees her own fragment marked
    await replaceWith(BEN); await wait(50, h);
    expect(showsNothingPersonal(h)).toBe(true);
    const mine = await openReader();
    expect(phone.sent.filter((s) => s.path === '/books/b1/fragments' && s.method === 'GET').map((s) => s.as)).toEqual([ANA, BEN]);
    expect(styles(mine, 2)).toEqual(styles(mine, 3)); // nothing marked for B: A's fragment is not his
    expect(list(mine).data).toHaveLength(BOOK.length);
  });
});
