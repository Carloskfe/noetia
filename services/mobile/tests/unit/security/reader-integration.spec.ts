/**
 * SEC-01-I1: two people and the three-mode reader of NEM-027 on one phone. Everything real: the reader screen, playback hook, controller,
 * expo-av adapter, progress writer and queue, the SEC-01 session, client, fragment stores and replay. Replaced: the phone's storage and the
 * server (tests/helpers/phone.ts) and the native audio module (expo-sound.ts). SIMULATED: no device. The numbers are those of the brief, §5.
 */
import { elements, HookHost } from '../../helpers/hook-host';
import { ANA, BEN, Phone, settle as microtasks } from '../../helpers/phone';
import { createSoundFactory, FakeNative, playContinuously } from '../lib/playback/expo-sound';

let phone: Phone;
let app: ReturnType<Phone['start']>;
let mockNative: FakeNative;
let ticking: ReturnType<typeof setInterval>;
const hosts: HookHost<any>[] = [];
const BOOK = [{ index: 0, text: 'h', type: 'heading', startTime: 0, endTime: 0 }, ...[1, 2, 3, 4, 5, 6].map((i) => ({ index: i, text: `p${i}`, type: 'text', startTime: (i - 1) * 3, endTime: i * 3 }))];

function start() {
  app = phone.start();
  jest.doMock('react-native', () => ({
    ...Object.fromEntries(['ActivityIndicator', 'FlatList', 'Modal', 'SafeAreaView', 'Text', 'TextInput', 'TouchableOpacity', 'View', 'ScrollView', 'KeyboardAvoidingView', 'RefreshControl'].map((n) => [n, n])),
    StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'ios' }, Alert: { alert: jest.fn() },
  }));
  jest.doMock('expo-av', () => ({ Audio: { setAudioModeAsync: async () => ({}), Sound: function Sound() { return createSoundFactory(mockNative)(); } } }));
  jest.doMock('@react-navigation/native', () => ({ useRoute: () => ({ params: { bookId: 'b1', bookTitle: 'T' } }), useNavigation: () => ({ setOptions: () => {}, goBack: () => {} }) }));
  jest.doMock('../../../src/offline/book-storage', () => ({ loadChapter: async () => null }));
  const real = (phone as any).answer.bind(phone);
  (phone as any).answer = (m: string, p: string, t: string, b: any, reply: any) => {
    if (m === 'GET' && p === '/books/b1') return reply(200, { audioStreamUrl: 'https://audio.invalid/b1.mp3', textFileUrl: null });
    if (m === 'GET' && p === '/books/b1/sync-map') return reply(200, { phrases: BOOK });
    if (m === 'GET' && p === '/books/b1/fragments') return reply(200, []);
    if (m === 'GET' && p === '/books/b1/progress') return reply(200, { phraseIndex: 0 });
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
const list = (h: HookHost<any>) => elements(h.tree).find((e) => e.type === 'FlatList')!.props;
const row = (h: HookHost<any>, i: number) => list(h).renderItem({ item: list(h).data[i], index: i }).props;
const tap = async (h: HookHost<any>, i: number) => { row(h, i).onPress(); h.flush(); await wait(50, h); };
async function saveFragment(h: HookHost<any>, i: number) {
  row(h, i).onLongPress(); h.flush();
  const { es } = require('../../../src/i18n/es');
  const { textOf } = require('../../helpers/hook-host');
  elements(h.tree).filter((e) => e.type === 'TouchableOpacity' && textOf(e).includes(es.reader.saveFragment)).at(-1)!.props.onPress();
  await wait(200, h);
}
async function listen(h: HookHost<any>, mode: 'hybrid' | 'audio-only' = 'hybrid') {
  const { ReadingModeTabs } = require('../../../src/components/ReadingModeTabs');
  const { StartListeningSheet } = require('../../../src/components/StartListeningSheet');
  const tabs = elements(h.tree).find((e) => e.type === ReadingModeTabs)!;
  const t = elements(new HookHost(ReadingModeTabs as any, tabs.props).tree).filter((e) => e.type === 'TouchableOpacity');
  t[['text-only', 'hybrid', 'audio-only'].indexOf(mode)].props.onPress(); h.flush();
  const sheet = elements(h.tree).find((e) => e.type === StartListeningSheet)!.props;
  if (sheet.visible) { sheet.onChoose('beginning'); h.flush(); }
  await wait(600, h);
}
const playing = () => [...mockNative.players.values()].some((p) => p.shouldPlay);
const progress = (as: string) => phone.sent.filter((s) => s.method === 'POST' && s.path === '/books/b1/progress' && s.as === as).map((s) => s.body.phraseIndex);
const fragmentsSent = () => phone.sent.filter((s) => s.method === 'POST' && /fragments$/.test(s.path)).map((s) => [s.as, s.body?.text]);
/** What the app does when somebody signs out: the session ends, then the signed-in screens, the reader among them, are left. */
const signOut = async (h?: HookHost<any>) => { const out = await app.signOut(); if (h) { h.unmount(); hosts.splice(hosts.indexOf(h), 1); } await wait(100); return out; };

it('A reads, and her place is saved for her', async () => {
  await app.signIn(ANA); const h = await openReader();
  await tap(h, 3); await wait(3500, h);
  expect(progress(ANA)).toEqual([3]);
});

it('A keeps a fragment on the phone, which only she sees and sends (F-1: the server has no address for it)', async () => {
  await app.signIn(ANA); const h = await openReader();
  await saveFragment(h, 2);
  expect((await app.getUnsyncedFragments(ANA)).map((f) => f.text)).toEqual(['p2']);
  await signOut(h); await app.signIn(BEN);
  expect(await app.loadFragments(BEN)).toEqual([]);
  await app.sync();
  expect(fragmentsSent().filter(([as]) => as === BEN)).toEqual([]);
  await signOut(); await app.signIn(ANA); await app.sync();
  expect(phone.fragments.map((f) => [f.owner, f.text])).toEqual([[ANA, 'p2']]);
});

it('a fragment chosen in A’s reader before B signed in: the reader is closed, and its old save button saves nothing for anybody (SEC-01-I2)', async () => {
  await app.signIn(ANA); const h = await openReader();
  row(h, 5).onLongPress(); h.flush(); // A chose the passage
  const { es } = require('../../../src/i18n/es'); const { textOf } = require('../../helpers/hook-host');
  const save = elements(h.tree).filter((e) => e.type === 'TouchableOpacity' && textOf(e).includes(es.reader.saveFragment)).at(-1)!.props.onPress;
  await app.signOut(); await app.signIn(BEN); phone.sent.length = 0;
  await save(); await wait(200, h);
  expect(phone.sent.filter((s) => s.method !== 'GET')).toEqual([]);
  expect(await app.getUnsyncedFragments(ANA)).toEqual([]);
  expect(await app.loadFragments(BEN)).toEqual([]);
});

it('(H-1) a reader opened while the session names nobody keeps its fragment apart, for no one', async () => {
  await app.startSession({ accessToken: 'opaque' }, app.sessionGeneration()); const h = await openReader();
  await saveFragment(h, 3);
  expect(phone.store.noetia_unowned_fragments).toContain('p3');
  await signOut(h); await app.signIn(BEN); await app.sync();
  expect(await app.loadFragments(BEN)).toEqual([]);
  expect(fragmentsSent().filter(([as]) => as === BEN)).toEqual([]);
});

it('signing out while A listens: the player is released, nothing plays for B, and no later position of A is sent as anybody', async () => {
  await app.signIn(ANA); const h = await openReader();
  await listen(h); await wait(4000, h);
  expect(playing()).toBe(true);
  const before = progress(ANA).length;
  await signOut(h); await app.signIn(BEN); await wait(5000);
  expect(mockNative.players.size).toBe(0);
  expect(playing()).toBe(false);
  expect(progress(BEN)).toEqual([]);
  expect(progress(ANA).length).toBe(before);
});

it('a reader of A that stays open in memory after B signed in is closed: silent, its player released, and writes nothing (SEC-01-I2)', async () => {
  await app.signIn(ANA); const h = await openReader();
  await listen(h); await wait(2000, h);
  await app.signOut(); await app.signIn(BEN); phone.sent.length = 0;
  await wait(6000, h);
  expect(mockNative.players.size).toBe(0);
  expect(playing()).toBe(false);
  expect(elements(h.tree).find((e) => e.type === 'FlatList')).toBeUndefined();
  expect(phone.sent.filter((s) => s.method !== 'GET')).toEqual([]);
  expect(await app.loadProgress(BEN, 'b1')).toBeNull();
});

it('a position of A on its way when the session changes: confirmed for A, never sent again as B, and B’s own place stays B’s', async () => {
  await app.signIn(ANA); const h = await openReader();
  const gate = phone.hold('answer POST /books/b1/progress');
  await tap(h, 4); await wait(3500, h);
  expect(gate.reached()).toBe(true);
  await signOut(h); await app.signIn(BEN); gate.open(); await wait(200);
  expect(phone.sent.filter((s) => s.method === 'POST' && s.path === '/books/b1/progress').map((s) => s.as)).toEqual([ANA]);
  const mine = await openReader(); await tap(mine, 2); await wait(3500, mine);
  expect(progress(BEN)).toEqual([2]);
  expect((await app.loadProgress(ANA, 'b1'))?.phraseIndex).toBe(4);
});

it('a position that could not be sent waits for A; B’s replay sends none of it, A’s sends it once', async () => {
  await app.signIn(ANA); const h = await openReader();
  phone.failing = () => false; (phone as any).interfereProgress = true;
  const real = (phone as any).answer.bind(phone);
  (phone as any).answer = (m: string, p: string, t: string, b: any, reply: any) => (m === 'POST' && p === '/books/b1/progress' ? reply(503) : real(m, p, t, b, reply));
  await tap(h, 6); await wait(3500, h);
  (phone as any).answer = real;
  await signOut(h); await app.signIn(BEN); await app.sync();
  expect(progress(BEN)).toEqual([]);
  await signOut(); await app.signIn(ANA); await app.sync(); await wait(500); await app.sync();
  expect(progress(ANA).filter((i) => i === 6)).toEqual([6, 6]); // the failed one, and the replay
  expect((await app.loadProgress(ANA, 'b1'))?.synced).toBe(true);
});

it('the token expires while A reads: renewed for A, and her place is saved', async () => {
  await app.signIn(ANA); const h = await openReader();
  phone.expired.add(phone.tokens().access!);
  await tap(h, 2); await wait(3500, h);
  expect(phone.sent.filter((s) => s.path === '/auth/refresh')).toHaveLength(1);
  expect(progress(ANA).at(-1)).toBe(2);
  expect((await app.readSession()).account).toBe(ANA);
});

it('the app is killed while B signs in after A: A’s fragment and place are intact, and a restart shows one person or none', async () => {
  await app.signIn(ANA); const h = await openReader();
  await saveFragment(h, 1); await tap(h, 3); await wait(3500, h);
  await signOut(h);
  phone.hold('set noetia_session'); void app.signIn(BEN).catch(() => {}); await wait(100);
  start();
  expect((await app.readSession()).account).toBeNull();
  expect((await app.getUnsyncedFragments(ANA)).map((f) => f.text)).toEqual(['p1']);
  expect((await app.loadProgress(ANA, 'b1'))?.phraseIndex).toBe(3);
  await app.signIn(BEN);
  expect(await app.loadFragments(BEN)).toEqual([]);
});

it('a failed audio address while A listens: recovery happens for A, and stops with her session', async () => {
  await app.signIn(ANA); const h = await openReader();
  await listen(h); await wait(2000, h);
  const [key] = [...mockNative.players.keys()]; mockNative.kill(key);
  await signOut(h); await app.signIn(BEN); await wait(5000);
  expect(mockNative.players.size).toBe(0);
  expect(phone.sent.filter((s) => s.as === BEN && s.path.startsWith('/books/b1'))).toEqual([]);
});
