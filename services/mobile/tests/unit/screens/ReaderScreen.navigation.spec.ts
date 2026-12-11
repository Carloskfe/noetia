/**
 * NEM-027 E-1A-I1, I1-R1 and E-1A-M1, SIMULATED mobile qualification: the real ReaderScreen, playback hook,
 * controller, expo-av adapter, mode tabs, start sheet and player bar, over the installed expo-av Sound
 * class and a fake native module (expo-sound.ts). No device or emulator is involved.
 */
import * as fs from 'fs';
import * as path from 'path';
import VECTORS from './transition-vectors.json';
import { HookHost, elements, textOf } from '../../helpers/hook-host';
import { createSoundFactory, FakeNative, playContinuously, stallAtLanding } from '../lib/playback/expo-sound';

const mockScrollToIndex = jest.fn();
const mockScrollToOffset = jest.fn();
let mockNative: FakeNative;
jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator', FlatList: 'FlatList', Modal: 'Modal', SafeAreaView: 'SafeAreaView',
  Text: 'Text', TextInput: 'TextInput', TouchableOpacity: 'TouchableOpacity', View: 'View',
  StyleSheet: { create: (s: unknown) => s },
}));
jest.mock('expo-av', () => ({
  Audio: {
    setAudioModeAsync: jest.fn().mockResolvedValue({}),
    Sound: function Sound() { return createSoundFactory(mockNative)(); },
  },
}));
const mockNavigation = { setOptions: jest.fn(), goBack: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ params: { bookId: 'b1', bookTitle: 'T' } }),
  useNavigation: () => mockNavigation,
}));
const mockGet = jest.fn();
const mockPost = jest.fn();
jest.mock('../../../src/api/client', () => ({ apiClient: { get: (u: string) => mockGet(u), post: (...a: any[]) => mockPost(...a), patch: jest.fn() } }));
const mockSaveProgress = jest.fn().mockResolvedValue(undefined);
const mockMarkSynced = jest.fn().mockResolvedValue(undefined);
jest.mock('../../../src/offline/progress-storage', () => ({ saveProgress: (p: any) => mockSaveProgress(p), markProgressSynced: (p: any) => mockMarkSynced(p) }));
let mockToken = '';
jest.mock('../../../src/auth/token-storage', () => ({ getToken: async () => mockToken, sessionGeneration: () => 0 }));
const mockLoadChapter = jest.fn();
jest.mock('../../../src/offline/book-storage', () => ({ loadChapter: (...a: any[]) => mockLoadChapter(...a) }));

import { BookReader, ReaderScreen } from '../../../src/screens/reader/ReaderScreen';
import { AudioPlayerBar } from '../../../src/components/AudioPlayerBar';
import { ReadingModeTabs } from '../../../src/components/ReadingModeTabs';
import { StartListeningSheet } from '../../../src/components/StartListeningSheet';
import type { StartChoice } from '../../../src/lib/reader-mode';
import { READING_MODES } from '../../../src/lib/reader-mode';
import type { ReadingMode } from '../../../src/lib/reader-navigation';
import { en } from '../../../src/i18n/en';
import { es } from '../../../src/i18n/es';

const n = (index: number, s: number, e: number) => ({ index, text: `n${index}`, type: 'text', startTime: s, endTime: e });
const u = (index: number) => ({ index, text: `u${index}`, type: 'text', startTime: 0, endTime: 0, exception: true });
const h = (index: number) => ({ index, text: `h${index}`, type: 'heading', startTime: 0, endTime: 0 });
const br = (index: number) => ({ index, text: '', type: 'paragraph-break', startTime: 0, endTime: 0 });
// Same book as the web spec. Narrated: 2 3 5 8 9 10.
const BOOK = [u(0), h(1), n(2, 12, 15), n(3, 15, 18), u(4), n(5, 18, 21), br(6), h(7), n(8, 21, 24), n(9, 24, 27), n(10, 27, 30), h(11), u(12)];
const ZERO = [h(0), n(1, 0, 3), n(2, 3, 6), n(3, 6, 9)];

let visit = 0;
describe.each(['android', 'ios'] as const)('simulated %s', (platform) => {
let host: HookHost<any>;
let mounted = false;
let ticking: ReturnType<typeof setInterval> | null = null;

beforeEach(() => {
  jest.useFakeTimers();
  mockToken = `h.${Buffer.from(JSON.stringify({ sub: `00000000-0000-4000-8000-${String((visit += 1)).padStart(12, '0')}` })).toString('base64url')}.s`; // writers outlive a reader: no test may inherit one
  mockNative = new FakeNative(platform);
  mockNative.durationMillis = 30000;
  [mockScrollToIndex, mockPost, mockSaveProgress, mockMarkSynced].forEach((m) => m.mockClear());
  mockPost.mockResolvedValue({});
  mockLoadChapter.mockResolvedValue(null);
  mockScrollToOffset.mockClear();
  ticking = playContinuously(mockNative);
});
const leave = () => { if (mounted) host.unmount(); mounted = false; };
afterEach(() => {
  leave();
  if (ticking) clearInterval(ticking);
  jest.useRealTimers();
});
async function wait(ms: number) {
  for (let t = 0; t < ms; t += 50) {
    await jest.advanceTimersByTimeAsync(50);
    await host.settle();
  }
}

interface Open { saved?: unknown; savedAt?: string | null; progress?: object; audio?: string | null; mapAt?: string; book?: object; late?: Promise<unknown> }
async function open(phrases: any[] | null, { saved = 0, audio = 'https://x/a.mp3', mapAt = '2026-12-01T00:00:00Z', savedAt = '2026-12-02T00:00:00Z', book = {}, progress, late }: Open = {}) {
  mockGet.mockImplementation((url: string) => {
    if (late && url.endsWith('/sync-map')) return late;
    if (url.endsWith('/sync-map')) return phrases ? Promise.resolve({ phrases, updatedAt: mapAt }) : Promise.reject(new Error('404'));
    if (url.endsWith('/progress')) return Promise.resolve(progress ?? { id: 'p1', phraseIndex: saved, updatedAt: savedAt });
    if (url.endsWith('/fragments')) return Promise.resolve([]);
    return Promise.resolve({ audioStreamKey: 'books/raw-key.mp3', audioStreamUrl: audio, textFileUrl: 't.txt', ...book });
  });
  (global as any).fetch = jest.fn().mockResolvedValue({ text: () => Promise.resolve('one\n\ntwo') });
  host = new HookHost(BookReader as any, { bookId: 'b1', bookTitle: 'T' });
  mounted = true;
  await host.settle();
  if (list().ref) list().ref.current = { scrollToIndex: mockScrollToIndex, scrollToOffset: mockScrollToOffset };
}
const list = () => elements(host.tree).find((e) => e.type === 'FlatList');
const bar = () => elements(host.tree).find((e) => e.type === AudioPlayerBar);
/** The bar's own controls, rendered from the props the screen passes. */
function controls() {
  const barHost = new HookHost(AudioPlayerBar as any, bar().props);
  const t = elements(barHost.tree).filter((e) => e.type === 'TouchableOpacity');
  return { back: t[0], play: t[1], forward: t[2], speed: t[3], text: textOf(barHost.tree) };
}
const press = (which: 'back' | 'play' | 'forward' | 'speed') => {
  const b = controls()[which];
  if (!b.props.disabled) b.props.onPress();
  host.flush();
};
const tap = (i: number) => { list().props.renderItem({ item: list().props.data[i], index: i }).props.onPress(); host.flush(); };
const highlighted = () => list().props.data
  .map((item: any, index: number) => ({ index, el: list().props.renderItem({ item, index }) }))
  .filter(({ el }: any) => elements(el).some((e) => Array.isArray(e.props.style) && e.props.style.some((s: any) => s && s.backgroundColor === '#DBEAFE')))
  .map(({ index }: any) => index);
const tabs = () => {
  const el = elements(host.tree).find((e) => e.type === ReadingModeTabs);
  if (!el) return null;
  const t = elements(new HookHost(ReadingModeTabs as any, el.props).tree).filter((e) => e.type === 'TouchableOpacity');
  return Object.fromEntries(READING_MODES.map((m, i) => [m, t[i].props])) as Record<ReadingMode, any>;
};
const shownMode = () => READING_MODES.find((m) => tabs()?.[m].accessibilityState.selected);
const select = (m: ReadingMode) => { const p = tabs()![m]; if (!p.disabled) p.onPress(); host.flush(); };
const sheet = () => elements(host.tree).find((e) => e.type === StartListeningSheet)!.props;
const sheetText = () => textOf(new HookHost(StartListeningSheet as any, sheet()).tree);
const choose = (c: StartChoice) => {
  expect(sheet().visible).toBe(true);
  expect(sheet().choices).toContain(c);
  sheet().onChoose(c);
  host.flush();
};
/** Opens a listening mode from the beginning and pauses there. */
async function startAudio(mode: ReadingMode = 'hybrid') {
  select(mode);
  if (sheet().visible) choose('beginning');
  await wait(400);
  if (bar().props.isPlaying) press('play');
  await wait(50);
}
/** Opens a listening mode with one of the offered choices, playing. */
async function listenFrom(choice: StartChoice, mode: ReadingMode = 'hybrid') {
  select(mode);
  choose(choice);
  await wait(400);
}
const close = async () => { bar().props.onClose(); host.flush(); await wait(400); };
const playing = () => [...mockNative.players.values()].some((p) => p.shouldPlay);
const seeks = () => mockNative.calls.filter(([c, s]) => c === 'set' && 'positionMillis' in s).map(([, s]) => s.positionMillis / 1000);
const posted = () => mockPost.mock.calls.filter(([url]) => url === '/books/b1/progress').map(([, b]) => b.phraseIndex);
const loads = () => mockNative.calls.filter(([c]) => c === 'load');

describe('playback authority', () => {
  it('opens one player, with the signed address and not the storage key', async () => {
    await open(BOOK);
    expect(loads()).toHaveLength(0); // text only until asked
    await startAudio();
    expect(loads().map(([, l]) => l.source.uri)).toEqual(['https://x/a.mp3']);
    expect(mockNative.players.size).toBe(1);
  });

  it('closing the player and leaving the screen release it', async () => {
    await open(BOOK);
    await startAudio();
    press('play');
    await wait(500);
    await close();
    expect(mockNative.players.size).toBe(0);
    await startAudio();
    leave();
    await jest.advanceTimersByTimeAsync(3000);
    expect(mockNative.players.size).toBe(0);
  });

  it('recovers a player that died silently, on one new player at the same place', async () => {
    await open(BOOK);
    await startAudio();
    tap(3);
    press('play');
    await wait(1500);
    const [key] = [...mockNative.players.keys()];
    mockNative.kill(key);
    await wait(3500);
    expect(loads()).toHaveLength(2);
    expect(mockNative.players.size).toBe(1);
    expect(seeks()[1]).toBeGreaterThan(15.5);
    expect(controls().play.props.children).toBeDefined();
  });

  it('gives up after bounded attempts, says so, and play tries again', async () => {
    await open(BOOK);
    mockNative.failLoad = true;
    await startAudio();
    await wait(500);
    expect(loads()).toHaveLength(4);
    expect(controls().text).toContain(es.reader.playbackFailed);
    mockNative.failLoad = false;
    press('play');
    await wait(500);
    expect(controls().text).not.toContain(es.reader.playbackFailed);
    expect([...mockNative.players.values()][0].shouldPlay).toBe(true);
  });
});

describe('phrase selection in hybrid mode', () => {
  it.each([
    ['narrated', 3, [15]],
    ['unmatched resolves to the preceding narrated phrase (D-1)', 4, [15]],
    ['heading resolves to the next narrated phrase (U-4)', 7, [21]],
    ['trailing unmatched goes to the last narrated phrase', 12, [27]],
    ['unmatched before the first narrated phrase (U-1): no seek', 0, []],
    ['trailing heading (Q-N1): no seek', 11, []],
  ])('%s', async (_n, i, want) => {
    await open(BOOK);
    await startAudio();
    tap(i);
    await wait(400);
    expect(seeks()).toEqual(want);
  });

  it('a legitimate zero-second phrase is a valid target', async () => {
    await open(ZERO);
    await startAudio();
    tap(3);
    await wait(400);
    tap(1);
    await wait(400);
    expect(seeks()).toEqual([6, 0]);
    expect(highlighted()).toEqual([1]);
  });

  it('an invalid canonical identity issues no seek', async () => {
    await open([n(0, 1, 3), { ...n(1, 3, 6), index: 1.5 }, n(2, 6, 9)]);
    await startAudio();
    tap(1);
    await wait(200);
    expect(seeks()).toEqual([]);
  });
});

describe('hybrid transport', () => {
  it('rapid presses add up before the engine has answered (SC-2)', async () => {
    mockNative.seekMs = 800;
    await open(BOOK);
    await startAudio();
    tap(2);
    press('forward');
    press('forward');
    expect(seeks()).toEqual([12, 18, 24]); // 2 -> 5 -> 9
    press('back');
    expect(seeks()[3]).toBe(18);
    await wait(1500);
    expect(highlighted()).toEqual([5]);
  });

  it('moves across the chapter boundary and stops at the ends', async () => {
    await open(BOOK);
    await startAudio();
    const state = () => [controls().back.props.disabled, controls().forward.props.disabled];
    expect(state()).toEqual([true, true]); // before narration
    tap(3);
    await wait(400);
    press('forward');
    await wait(400);
    expect(seeks()).toEqual([15, 21]);
    press('forward');
    await wait(400);
    expect(state()).toEqual([false, true]);
    press('forward');
    expect(seeks()).toHaveLength(3);
    expect(controls().back.props.accessibilityLabel).toBe(es.reader.backTwoPhrases);
  });

  it('follows a step made while paused, once', async () => {
    await open(BOOK);
    await startAudio();
    tap(3);
    await wait(400);
    press('forward');
    await wait(1000);
    expect(mockScrollToIndex.mock.calls.map(([a]) => a.index)).toEqual([8]);
  });

  it('keeps 15 s skips for a book without a map, whose text still renders', async () => {
    mockNative.durationMillis = 100000;
    await open(null);
    expect(list().props.data).toEqual(['one', 'two']);
    await startAudio('audio-only');
    press('play');
    await wait(5000);
    expect(controls().text).toContain('15▶');
    expect(controls().text).toContain(es.reader.noSyncWarning);
    press('forward');
    expect(seeks()[0]).toBeGreaterThan(19);
    expect(controls().forward.props.accessibilityLabel).toBe(es.reader.forwardSeconds(15));
    press('back');
    expect(seeks()[1]).toBeCloseTo(seeks()[0] - 15);
  });

  it('applies the five rates', async () => {
    await open(BOOK);
    await startAudio();
    for (let i = 0; i < 5; i++) { press('speed'); await wait(50); }
    expect(mockNative.calls.filter(([c, s]) => c === 'set' && 'rate' in s).map(([, s]) => s.rate)).toEqual([1.25, 1.5, 2, 0.75, 1]);
  });
});

describe('highlight', () => {
  it('lights nothing before narration, and compares positions, not canonical indexes', async () => {
    await open(BOOK.map((p) => ({ ...p, index: p.index + 100 })));
    await startAudio();
    press('play');
    await wait(5000);
    expect(highlighted()).toEqual([]);
    await wait(8000);
    expect(highlighted()).toEqual([2]);
  });

  it('a lost position clears the highlight, says so, and saves nothing', async () => {
    await open(BOOK);
    await startAudio();
    tap(3);
    await wait(4000);
    expect(posted()).toEqual([3]);
    const real = mockNative.setStatusForSound;
    mockNative.setStatusForSound = (key: number, s: any) => ('positionMillis' in s ? new Promise(() => {}) : real(key, s));
    tap(10);
    expect(highlighted()).toEqual([3]);
    await wait(14000);
    expect(highlighted()).toEqual([]);
    expect(controls().text).toContain(es.reader.positionLost);
    select('audio-only'); // there is no phrase to tap here
    expect(controls().text).toContain(es.reader.seekFailed);
    select('hybrid');
    expect(highlighted()).toEqual([]);
    expect(controls().text).toContain('15▶');
    await wait(5000);
    expect(posted()).toEqual([3]);
  });
});

describe('starting where the user was reading (PA-I1-01)', () => {
  it.each([
    ['newer than the map, as a late write from an old map is', {}],
    ['older than the map', { mapAt: '2026-12-03T00:00:00Z' }],
    ['exactly as old as the map', { mapAt: '2026-12-02T00:00:00Z' }],
    ['undated', { savedAt: null }],
    ['with dates that are no dates', { savedAt: 'x', mapAt: 'y' }],
  ])('a place from an earlier visit, %s, has to be checked by the user', async (_n, over) => {
    await open(BOOK, { saved: 5, ...over });
    select('hybrid');
    await wait(5000);
    expect(sheet().visible).toBe(true);
    expect(sheetText()).toContain(es.reader.placeNeedsReview);
    expect(sheetText()).toContain('n5'); // the phrase itself, to be read
    expect(loads()).toHaveLength(0); // nothing can play: from 0:00 it would soon replace the place
    expect(posted()).toEqual([]);
  });

  it.each([
    ['narrated', BOOK, 5, 'n5', [18]],
    ['unmatched', BOOK, 4, 'n3', [15]],
    ['heading', BOOK, 7, 'n8', [21]],
    ['zero-second phrase reached from an unmatched one', [n(0, 0, 3), u(1), n(2, 3, 6)], 1, 'n0', [0]],
    ['phrase 0 itself', [n(0, 0, 3), n(1, 3, 6)], 0, 'n0', [0]],
  ])('confirming a saved place starts at the phrase that was shown: %s', async (_n, map, saved, text, want) => {
    await open(map, { saved });
    select('hybrid');
    expect(sheet().readingExcerpt).toBe(text);
    choose('reading');
    await wait(400);
    expect(seeks()).toEqual(want);
    expect(playing()).toBe(true);
  });

  it.each([
    ['past the end of the map', BOOK, { saved: 99 }],
    ['with nothing narrated after it', BOOK, { saved: 11 }],
    ['not a number', BOOK, { saved: '5' }],
    ['never saved', [n(0, 0, 3), n(1, 3, 6)], { progress: { phraseIndex: 0 } }],
  ])('a place that is %s is not offered, and moves nothing', async (_n, map, over) => {
    await open(map, over);
    select('hybrid');
    expect(sheet().choices).toEqual(['pick', 'beginning']);
    expect(sheetText()).not.toContain(es.reader.placeNeedsReview);
    await wait(700);
    expect(mockScrollToIndex.mock.calls.every(([a]) => a.index === 11)).toBe(true); // never the nearest phrase
    expect(posted()).toEqual([]);
  });

  it('declining: by closing the question, by another phrase, or from the beginning', async () => {
    await open(BOOK, { saved: 5 });
    select('hybrid');
    sheet().onCancel();
    host.flush();
    await wait(4000);
    expect(posted()).toEqual([]);
    select('hybrid');
    expect(sheetText()).toContain(es.reader.placeNeedsReview); // still not confirmed
    choose('pick');
    tap(9);
    await wait(400);
    expect(seeks()).toEqual([24]);
    leave();
    mockNative.calls = [];
    await open(BOOK, { saved: 5 });
    await listenFrom('beginning');
    expect(seeks()).toEqual([]);
    expect(playing()).toBe(true);
  });

  it('a place of this visit is offered without a warning, whether tapped or reached by scrolling', async () => {
    await open(BOOK, { saved: 3 });
    tap(9);
    select('hybrid');
    expect(sheet().readingExcerpt).toBe('n9');
    expect(sheetText()).not.toContain(es.reader.placeNeedsReview);
    sheet().onCancel();
    host.flush();
    list().props.onScrollBeginDrag();
    list().props.onViewableItemsChanged({ viewableItems: [{ item: list().props.data[5] }] });
    select('hybrid');
    expect(sheet().readingExcerpt).toBe('n5');
    expect(sheetText()).not.toContain(es.reader.placeNeedsReview);
    choose('reading');
    await wait(400);
    expect(seeks()).toEqual([18]);
  });

  it('a place reached in a map that was replaced since has to be checked', async () => {
    let arrive: (m: unknown) => void = () => {};
    mockLoadChapter.mockResolvedValue({ bookId: 'b1', chapterIndex: 0, phrases: BOOK });
    await open(BOOK, { late: new Promise((r) => { arrive = r; }) });
    tap(9); // while only the downloaded copy is there
    arrive({ phrases: BOOK.map((p) => ({ ...p })) }); // equal, but another map
    await wait(100);
    select('hybrid');
    expect(sheet().readingExcerpt).toBe('n9');
    expect(sheetText()).toContain(es.reader.placeNeedsReview);
  });

  const said = () => textOf(host.tree).includes(es.reader.textPlaceUnconfirmed);

  it.each(['a tap', 'scrolling by hand'])('the text says its place is not confirmed, until %s (Q-R1-1)', async (act) => {
    await open(BOOK, { saved: 5 });
    await wait(700);
    expect(mockScrollToIndex.mock.calls.map(([a]) => a.index)).toEqual([5]);
    list().props.onViewableItemsChanged({ viewableItems: [{ item: list().props.data[5] }] }); // scrolled there by itself
    host.flush();
    await wait(4000);
    expect(said()).toBe(true);
    expect(loads()).toHaveLength(0);
    expect(posted()).toEqual([]);
    select('hybrid');
    expect(said()).toBe(false); // the question says it there
    sheet().onCancel();
    host.flush();
    expect(said()).toBe(true);
    if (act === 'a tap') tap(8);
    else {
      list().props.onScrollBeginDrag();
      list().props.onViewableItemsChanged({ viewableItems: [{ item: list().props.data[8] }] });
      host.flush();
    }
    expect(said()).toBe(false);
    await wait(3100);
    expect(posted()).toEqual([8]);
  });

  it.each([['at the beginning', { saved: 0 }], ['of a book never opened', { progress: { phraseIndex: 0 } }], ['that names no phrase here', { saved: 99 }]])(
    'and says nothing for a place %s', async (_n, over) => {
      await open(BOOK, over);
      expect(said()).toBe(false);
    });

  it('another book is another reader', () => {
    const { tree } = new HookHost(ReaderScreen as any, {});
    expect(tree.type).toBe(BookReader);
    expect(tree.key).toBe('b1');
    expect(tree.props).toEqual({ bookId: 'b1', bookTitle: 'T' });
  });
});

describe('progress writes', () => {
  it('opening a book or the player saves nothing', async () => {
    await open(BOOK);
    await startAudio();
    await wait(8000);
    expect(posted()).toEqual([]);
  });

  it('a tap in hybrid mode saves where the audio really landed, and only then', async () => {
    mockNative.seekMs = 2500;
    await open(BOOK);
    await startAudio();
    tap(4); // unmatched: the audio goes to 3
    await wait(2400);
    expect(mockSaveProgress).not.toHaveBeenCalled();
    await wait(4000);
    expect(posted()).toEqual([3]);
  });

  it('a tap while reading without audio still saves the tapped phrase', async () => {
    await open(BOOK, { audio: null });
    expect(tabs()).toBeNull();
    tap(4);
    await wait(3100);
    expect(posted()).toEqual([4]);
    expect(loads()).toHaveLength(0);
  });

  it('a place the server accepted is not queued to be sent again', async () => {
    await open(BOOK);
    tap(3);
    await wait(3100);
    expect(mockSaveProgress).toHaveBeenCalledWith(expect.objectContaining({ phraseIndex: 3, synced: false }));
    expect(mockMarkSynced).toHaveBeenCalledWith({ account: expect.any(String), bookId: 'b1', intentId: mockSaveProgress.mock.calls[0][0].intentId });
  });

  it('a place the server did not get stays queued', async () => {
    mockPost.mockRejectedValue(new Error('offline'));
    await open(BOOK);
    tap(3);
    await wait(3100);
    expect(mockSaveProgress).toHaveBeenCalledTimes(1);
    expect(mockMarkSynced).not.toHaveBeenCalled();
  });

  it('an answer to an older save does not mark a newer one as sent', async () => {
    let answer: () => void = () => {};
    mockPost.mockImplementationOnce(() => new Promise<void>((r) => { answer = r; })).mockRejectedValueOnce(new Error('offline'));
    await open(BOOK);
    tap(3);
    await wait(3100);
    tap(5);
    await wait(3100);
    expect(posted()).toEqual([3]); // one at a time
    answer();
    await wait(100);
    const [first, second] = mockSaveProgress.mock.calls.map(([p]) => p);
    expect(second.phraseIndex).toBe(5);
    expect(mockMarkSynced.mock.calls.map(([p]) => p.intentId)).toEqual([first.intentId]);
  });

  it('leaving sends the last confirmed place at once, and nothing later', async () => {
    await open(BOOK);
    await startAudio();
    tap(9);
    await wait(500);
    expect(posted()).toEqual([]);
    leave();
    await jest.advanceTimersByTimeAsync(0);
    expect(posted()).toEqual([9]);
    await jest.advanceTimersByTimeAsync(20000);
    expect(posted()).toEqual([9]);
  });
});

describe('reading places by a tap (K-1)', () => {
  it('text without audio is a place; a heading means the text after it; an unsafe identity is never sent', async () => {
    const list = BOOK.map((p) => (p.index === 5 ? { ...p, index: '5' } : p));
    await open(list as any, { audio: null });
    for (const i of [4, 5, 7, 12]) { tap(i); await wait(3100); }
    expect(posted()).toEqual([4, 8, 12]);
  });

  it('the first place asked for cannot be reached (K-2): silence, a notice, nothing saved; play tries again there', async () => {
    await open(BOOK);
    await startAudio();
    const real = mockNative.setStatusForSound;
    mockNative.setStatusForSound = (key: number, s: any) => ('positionMillis' in s ? new Promise(() => {}) : real(key, s));
    tap(9);
    press('play');
    await wait(8000);
    expect([...mockNative.players.values()].some((p) => p.shouldPlay)).toBe(false);
    expect(controls().text).toContain(es.reader.startFailed);
    expect(posted()).toEqual([]);
    mockNative.setStatusForSound = real;
    press('play');
    await wait(400);
    expect(seeks().at(-1)).toBe(24);
    expect(highlighted()).toEqual([9]);
    expect(controls().text).not.toContain(es.reader.startFailed);
  });
});

it('the speed button names the rate', async () => {
  await open(BOOK);
  await startAudio();
  const names = [];
  for (let i = 0; i < 5; i++) { names.push(controls().speed.props.accessibilityLabel); press('speed'); await wait(50); }
  expect(names).toEqual([1, 1.25, 1.5, 2, 0.75].map(es.reader.speed));
  expect(seeks()).toEqual([]);
});

describe('reading modes (E-1A-M1)', () => {
  it('a book without audio is readable and shows no mode selector', async () => {
    await open(BOOK, { audio: null });
    expect(tabs()).toBeNull();
    expect(bar()).toBeUndefined();
    expect(list().props.data).toHaveLength(BOOK.length);
  });

  it('a book with audio and no map offers reading and audio only', async () => {
    await open(null);
    expect(shownMode()).toBe('text-only');
    expect(tabs()!.hybrid).toMatchObject({ disabled: true, accessibilityState: { disabled: true }, accessibilityHint: es.reader.modes.unavailable });
    tabs()!.hybrid.onPress(); // even if a press got through
    host.flush();
    expect(shownMode()).toBe('text-only');
    expect(sheet().visible).toBe(false);
    select('audio-only'); // one possible start: no question
    expect(sheet().visible).toBe(false);
    await wait(400);
    expect(playing()).toBe(true);
    expect(shownMode()).toBe('audio-only');
  });

  it('a map without usable times does not count as synchronization', async () => {
    await open([u(0), h(1), u(2)]);
    expect(tabs()!.hybrid.disabled).toBe(true);
    expect(tabs()!['audio-only'].disabled).toBe(false);
  });

  it('a book with audio and no text opens as audio only', async () => {
    await open(null, { book: { textFileUrl: null } });
    await wait(400);
    expect(shownMode()).toBe('audio-only');
    expect(tabs()!['text-only'].disabled).toBe(true);
    expect(bar().props.onClose).toBeUndefined();
    expect(playing()).toBe(false);
    press('play');
    await wait(500);
    expect(playing()).toBe(true);
  });

  it('offers all three for a synchronized book, and reading creates no player', async () => {
    await open(BOOK);
    expect(READING_MODES.map((m) => tabs()![m].disabled)).toEqual([false, false, false]);
    tap(3);
    await wait(500);
    expect(highlighted()).toEqual([]);
    expect(loads()).toHaveLength(0);
  });

  it('switches between hybrid and audio only on the same player, while playing', async () => {
    await open(BOOK);
    await startAudio();
    tap(3);
    press('play');
    await wait(1000);
    select('audio-only');
    await wait(1000);
    expect(highlighted()).toEqual([]);
    expect(controls().text).toContain('15▶');
    expect(playing()).toBe(true);
    select('hybrid');
    await wait(1500);
    expect(controls().text).toContain('▶▶');
    expect(highlighted()).toEqual([5]);
    expect(seeks()).toEqual([15]);
    expect(loads()).toHaveLength(1);
    expect(mockNative.players.size).toBe(1);
  });

  it('switching while paused keeps it paused, and shows the phrase again', async () => {
    await open(BOOK);
    await startAudio();
    tap(3);
    await wait(400);
    select('audio-only');
    await wait(400);
    mockScrollToIndex.mockClear();
    select('hybrid');
    await wait(400);
    expect(playing()).toBe(false);
    expect(highlighted()).toEqual([3]);
    expect(mockScrollToIndex.mock.calls.map(([a]) => a.index)).toEqual([3]);
  });

  it('a pending seek survives hybrid to audio only, and is dropped by reading (P-E)', async () => {
    mockNative.seekMs = 1500;
    await open(BOOK);
    await startAudio();
    tap(9);
    select('audio-only');
    await wait(5000);
    expect(seeks()).toEqual([24]);
    expect(bar().props.position).toBeCloseTo(24);
    expect(posted()).toEqual([]); // it landed in audio only: reading has not moved
    tap(3);
    select('text-only');
    await wait(5000);
    expect(mockNative.players.size).toBe(0);
    expect(posted()).toEqual([]);
    select('hybrid');
    expect(sheet().heardSeconds).toBeCloseTo(24); // not the 15 s nobody reached
  });

  it('audio only never moves the reading place, and reading never moves the audio place', async () => {
    await open(BOOK, { saved: 3 });
    await listenFrom('reading', 'audio-only');
    await wait(8000);
    expect(posted()).toEqual([]);
    await close();
    tap(9);
    await wait(3100);
    expect(posted()).toEqual([9]);
    select('audio-only');
    expect(sheet().choices).toEqual(['heard', 'reading', 'pick', 'beginning']);
    expect(sheet().heardSeconds).toBeGreaterThan(22);
    expect(sheet().heardSeconds).toBeLessThan(24.5);
    expect(sheet().readingExcerpt).toBe('n9');
  });

  it('skips 15 s and not phrases in audio only, also with a map', async () => {
    mockNative.durationMillis = 100000;
    await open(BOOK);
    await startAudio('audio-only');
    press('forward');
    await wait(400);
    expect(seeks()[0]).toBeGreaterThanOrEqual(15);
    expect(seeks()[0]).toBeLessThan(16);
  });
});

describe('returning from reading to listening (D-3)', () => {
  it('resumes the last heard position, and then reading follows again', async () => {
    await open(BOOK);
    await startAudio();
    tap(3);
    press('play');
    await wait(1500);
    await close();
    tap(9);
    await wait(3100);
    mockPost.mockClear();
    await listenFrom('heard');
    expect(seeks()[1]).toBeGreaterThan(15.9);
    expect(seeks()[1]).toBeLessThan(17);
    await wait(3500);
    expect(playing()).toBe(true);
    expect(posted()[0]).toBeLessThan(6);
  });

  it('opening or cancelling the question changes nothing', async () => {
    await open(BOOK, { saved: 3 });
    select('audio-only');
    sheet().onCancel();
    host.flush();
    await wait(4000);
    expect(shownMode()).toBe('text-only');
    expect(sheet().visible).toBe(false);
    expect(loads()).toHaveLength(0);
    expect(mockSaveProgress).not.toHaveBeenCalled();
  });

  it.each(['hybrid', 'audio-only'] as const)('picks a phrase in the text, then opens %s there', async (mode) => {
    await open(BOOK);
    select(mode);
    choose('pick');
    expect(shownMode()).toBe(mode);
    expect(textOf(host.tree)).toContain(es.reader.start.pickBanner);
    tap(0); // nothing narrated to start from: keep waiting
    expect(loads()).toHaveLength(0);
    tap(4);
    await wait(400);
    expect(seeks()).toEqual([15]);
    expect(playing()).toBe(true);
    expect(textOf(host.tree)).not.toContain(es.reader.start.pickBanner);
    await wait(3100);
    expect(posted()).toEqual(mode === 'hybrid' ? [expect.any(Number)] : []);
  });

  it('picking can be abandoned without writing anything', async () => {
    await open(BOOK);
    select('hybrid');
    choose('pick');
    select('text-only');
    expect(textOf(host.tree)).not.toContain(es.reader.start.pickBanner);
    await wait(4000);
    expect(mockSaveProgress).not.toHaveBeenCalled();
    expect(loads()).toHaveLength(0);
  });

  it('from the beginning plays from the beginning, also after listening', async () => {
    await open(BOOK);
    await startAudio();
    tap(9);
    await wait(400);
    await close();
    mockNative.calls = [];
    await listenFrom('beginning');
    expect(seeks()).toEqual([]);
    expect(playing()).toBe(true);
  });

  it('a book heard to the end does not offer to continue', async () => {
    await open(BOOK);
    await startAudio();
    tap(10);
    press('play');
    await wait(4500);
    expect(playing()).toBe(false);
    await close();
    select('audio-only');
    expect(sheet().choices).not.toContain('heard');
  });

  it('a start chosen before the source failed is kept for the retry', async () => {
    await open(BOOK, { saved: 5 });
    mockNative.failLoad = true;
    await listenFrom('reading');
    await wait(500);
    expect(controls().text).toContain(es.reader.playbackFailed);
    mockNative.failLoad = false;
    press('play');
    await wait(500);
    expect(seeks()).toEqual([18]);
  });

  it('after closing and reopening the book only the reading place is known', async () => {
    await open(BOOK);
    await startAudio();
    tap(9);
    await wait(400);
    leave();
    await jest.advanceTimersByTimeAsync(3100);
    expect(posted()).toEqual([9]); // confirmed before leaving
    expect(mockNative.players.size).toBe(0);
    await open(BOOK, { saved: 9 });
    select('audio-only');
    expect(sheet().choices).toEqual(['reading', 'pick', 'beginning']);
  });
});

describe('the text keeps its place', () => {
  const drag = () => { list().props.onScrollBeginDrag(); };
  const see = (...i: number[]) => { list().props.onViewableItemsChanged({ viewableItems: i.map((x) => ({ item: list().props.data[x] })) }); host.flush(); };

  it('scrolling by hand while reading moves the reading place; automatic scrolling does not', async () => {
    await open(BOOK, { saved: 5 });
    await wait(700);
    see(3, 4, 5);
    await wait(3100);
    expect(posted()).toEqual([]);
    drag();
    see(6, 7, 8); // 6 is only a paragraph break
    await wait(3100);
    expect(posted()).toEqual([7]);
  });

  it('looking around for a phrase to start from, or while listening, saves nothing', async () => {
    await open(BOOK);
    select('audio-only');
    choose('pick');
    drag();
    see(8, 9);
    await wait(3100);
    tap(3);
    await wait(400);
    press('play');
    select('hybrid');
    await wait(3500);
    mockPost.mockClear();
    drag();
    see(8, 9);
    await wait(3100);
    expect(posted()).toEqual([]);
  });

  it('audio only covers the text without removing it, and hides it from assistive technology', async () => {
    await open(BOOK);
    await startAudio();
    const mounted = list();
    select('audio-only');
    expect(list().props.data).toBe(mounted.props.data);
    const wrapper = elements(host.tree).find((e) => e.props.importantForAccessibility === 'no-hide-descendants' && elements(e).some((x) => x.type === 'FlatList'));
    expect(wrapper?.props.accessibilityElementsHidden).toBe(true);
    const header = () => elements(mockNavigation.setOptions.mock.calls.at(-1)[0].headerRight()).map((e) => e.props.accessibilityLabel);
    expect(header()).not.toContain(es.reader.selectionMode);
    select('hybrid');
    expect(header()).toContain(es.reader.selectionMode);
  });

  it('closing the player returns to the narrated phrase, not to where the book was opened', async () => {
    await open(BOOK, { saved: 2 });
    await wait(700);
    await startAudio();
    tap(9);
    await wait(400);
    mockScrollToIndex.mockClear();
    await close();
    await wait(1000);
    expect(mockScrollToIndex.mock.calls.map(([a]) => a.index)).toEqual([9]);
  });

  it('reaches a phrase the list has not laid out yet, and gives up after bounded attempts', async () => {
    await open(BOOK, { saved: 9 });
    mockScrollToIndex.mockImplementation(({ index }) => list().props.onScrollToIndexFailed({ index, averageItemLength: 30, highestMeasuredFrameIndex: 3 }));
    await wait(3000);
    expect(mockScrollToOffset.mock.calls[0][0]).toEqual({ offset: 270, animated: false });
    expect(mockScrollToOffset).toHaveBeenCalledTimes(8);
    mockScrollToIndex.mockReset();
  });
});

describe('downloaded books', () => {
  const copy = (map: any[]) => mockLoadChapter.mockResolvedValue({ bookId: 'b1', chapterIndex: 0, phrases: map });

  it('offer all modes when the copy is the current text, with the current times', async () => {
    copy(BOOK.map((p) => ({ ...p, startTime: p.startTime && p.startTime + 1 })));
    await open(BOOK, { saved: 5 });
    expect(tabs()!.hybrid.disabled).toBe(false);
    await listenFrom('reading');
    expect(seeks()).toEqual([18]);
  });

  it('do not follow the audio when the text has changed since, and say why', async () => {
    copy(BOOK.map((p) => (p.index === 5 ? { ...p, text: 'old' } : p)));
    await open(BOOK);
    expect(textOf(list().props.renderItem({ item: list().props.data[5], index: 5 }))).toBe('old');
    expect(tabs()!.hybrid.disabled).toBe(true);
    await startAudio('audio-only');
    expect(controls().text).toContain(es.reader.downloadOutdated);
  });

  it('stay readable without a connection', async () => {
    copy(BOOK);
    mockGet.mockReset();
    const realOpen = open;
    await realOpen(BOOK, { audio: null });
    expect(list().props.data).toHaveLength(BOOK.length);
    expect(tabs()).toBeNull();
  });
});

describe('restrictions and interruptions', () => {
  it('a book the server refuses shows no text, no modes and no player', async () => {
    mockGet.mockRejectedValue(Object.assign(new Error('403'), { status: 403 }));
    host = new HookHost(BookReader as any, { bookId: 'b1', bookTitle: 'T' });
    mounted = true;
    await host.settle();
    expect(textOf(host.tree)).toContain(es.reader.errorBook);
    expect(tabs()).toBeNull();
    expect(loads()).toHaveLength(0);
  });

  it('a downloaded book the server now refuses offers no audio', async () => {
    mockLoadChapter.mockResolvedValue({ phrases: BOOK });
    mockGet.mockRejectedValue(Object.assign(new Error('403'), { status: 403 }));
    host = new HookHost(BookReader as any, { bookId: 'b1', bookTitle: 'T' });
    mounted = true;
    await host.settle();
    expect(list().props.data).toHaveLength(BOOK.length);
    expect(tabs()).toBeNull();
  });

  it('background: playback that went on while no status arrived is followed, not mistaken for a jump', async () => {
    mockNative.durationMillis = 100000;
    await open([...BOOK, n(13, 30, 40), n(14, 40, 60)]);
    await startAudio();
    tap(3);
    press('play');
    await wait(1000);
    const [p] = [...mockNative.players.values()];
    const push = mockNative.push.bind(mockNative);
    mockNative.push = () => {}; // the app is suspended, the engine is not
    await wait(20000);
    mockNative.push = push;
    await wait(500);
    expect(p.position).toBeGreaterThan(35000);
    expect(highlighted()).toEqual([13]);
    await wait(3100);
    expect(posted().at(-1)).toBe(13);
  });

  it('the system pausing the audio keeps mode and place', async () => {
    await open(BOOK);
    await startAudio('audio-only');
    press('play');
    await wait(2000);
    const [[key, p]] = [...mockNative.players];
    p.shouldPlay = false;
    mockNative.push(key);
    await wait(500);
    expect(bar().props.isPlaying).toBe(false);
    expect(shownMode()).toBe('audio-only');
    press('play');
    await wait(500);
    expect(playing()).toBe(true);
    expect(seeks()).toEqual([]);
    expect(loads()).toHaveLength(1);
  });

  it('says so when another app holds the audio, also without a map', async () => {
    await open(null);
    await startAudio('audio-only');
    mockNative.refusePlay = true;
    press('play');
    await wait(400);
    expect(controls().text).toContain(es.reader.playBlocked);
  });
});

it.each([0, 150, 300, 800])('a phone that is busy for %s ms when the audio lands does not make it jump back', async (ms) => {
  mockNative.durationMillis = 600000;
  await open(BOOK, { saved: 5 });
  stallAtLanding(mockNative, ms);
  await listenFrom('reading');
  await wait(5000);
  expect(seeks()).toEqual([18]);
  expect(highlighted()).toEqual([8]);
});

describe('changing between reading and listening, as on web (I-4)', () => {
  it('the cases are the same file as on web', () => {
    const web = path.resolve(__dirname, '../../../../web/tests/unit/app/reader/transition-vectors.json');
    expect(fs.readFileSync(path.join(__dirname, 'transition-vectors.json'))).toEqual(fs.readFileSync(web));
  });

  it.each(VECTORS.vectors)('$name', async (v) => {
    const position = () => { const [key] = [...mockNative.players.keys()]; return mockNative.status(key).positionMillis / 1000; };
    await open(BOOK);
    select('hybrid');
    choose('pick');
    if (v.heard !== null) {
      tap(v.heard);
      await wait(1500);
      if (v.from === 'audio-only') { select('audio-only'); await wait(100); }
    }
    const was = v.heard === null ? 0 : position();
    if (v.arrives === 'late') mockNative.seekMs = 1500;
    const real = mockNative.setStatusForSound;
    if (v.arrives === 'never') mockNative.setStatusForSound = (key: number, s: any) => ('positionMillis' in s ? new Promise(() => {}) : real(key, s));
    if (v.jump !== null) { tap(v.jump); await wait(v.heard === null ? 300 : 0); }
    select(v.to as ReadingMode);
    await wait(3500);
    expect(playing()).toBe(!v.silent);
    v.neverSaved.forEach((i) => expect(posted()).not.toContain(i));
    if (v.to !== 'text-only') { expect(position()).toBeGreaterThan(27); return; }
    expect(mockNative.players.size).toBe(0);
    expect(highlighted()).toEqual([]);
    mockNative.setStatusForSound = real;
    mockNative.seekMs = 100;
    select('hybrid');
    expect(sheet().visible).toBe(true); // D-3: always asked
    expect(sheet().choices.includes('heard')).toBe(v.remembered);
    expect(playing()).toBe(false);
    if (!v.remembered) return;
    choose('heard');
    await wait(1000);
    expect(playing()).toBe(true);
    expect(position()).toBeGreaterThan(was - 0.3);
    expect(position()).toBeLessThan(was + 3);
  });
});

describe('a place in text that has no audio, by scrolling (K-1)', () => {
  const PLAIN = Array.from({ length: 12 }, (_, i) => (i % 6 === 0 ? h(i) : n(i, 0, 0)));
  const scrollTo = async (from: number, byHand = true) => {
    if (byHand) list().props.onScrollBeginDrag();
    list().props.onViewableItemsChanged({ viewableItems: list().props.data.slice(from, from + 4).map((item: any, k: number) => ({ item, index: from + k })) });
    await wait(3100);
  };

  it('forwards and back; a heading means the text after it; scrolling by itself saves nothing', async () => {
    await open(PLAIN, { audio: null, progress: { phraseIndex: 0 } });
    await scrollTo(4, false);
    expect(posted()).toEqual([]);
    for (const i of [3, 8, 2, 6]) await scrollTo(i);
    expect(posted()).toEqual([3, 8, 2, 7]);
  });

  it('an identity that cannot be trusted is neither sent nor replaced by its position', async () => {
    await open(PLAIN.map((p) => ([3, 4].includes(p.index) ? { ...p, index: p.index === 3 ? '3' : 2 } : p)) as any, { audio: null });
    await scrollTo(3); // 3 is text, and 4 repeats 2
    expect(posted()).toEqual([5]);
  });
});

describe('the first place asked for cannot be reached (K-2)', () => {
  it('a saved place survives, nothing plays from the beginning, and play tries the same place', async () => {
    await open(BOOK, { saved: 9 });
    const real = mockNative.setStatusForSound;
    mockNative.setStatusForSound = (key: number, s: any) => ('positionMillis' in s ? new Promise(() => {}) : real(key, s));
    await listenFrom('reading');
    await wait(8000);
    expect(playing()).toBe(false);
    expect(controls().text).toContain(es.reader.startFailed);
    expect(highlighted()).toEqual([]);
    expect(posted()).toEqual([]);
    mockNative.setStatusForSound = real;
    press('play');
    await wait(3000);
    expect(seeks().at(-1)).toBe(24);
    expect(playing()).toBe(true);
    expect(posted()).toEqual([9]);
  });

  it('a source that cannot be opened: play still means the start that was chosen', async () => {
    await open(BOOK, { saved: 9 });
    mockNative.failLoad = true;
    await listenFrom('reading');
    await wait(1500);
    expect(controls().text).toContain(es.reader.playbackFailed);
    mockNative.failLoad = false;
    press('play');
    await wait(600);
    expect(seeks()).toEqual([24]);
    expect(highlighted()).toEqual([9]);
    const first = mockNative.calls.findIndex(([c, s]) => c === 'set' && s.shouldPlay);
    expect(mockNative.calls.slice(0, first).some(([c, s]) => c === 'set' && 'positionMillis' in s)).toBe(true); // no sound before the jump
  });
});
});

it('every new message exists in both languages and differs', () => {
  (['audioLoading', 'noSyncWarning', 'positionLost', 'playbackFailed', 'placeNeedsReview', 'textPlaceUnconfirmed', 'playBlocked', 'seekFailed', 'startFailed', 'downloadOutdated'] as const).forEach((k) => {
    expect(en.reader[k]).toBeTruthy();
    expect(es.reader[k]).toBeTruthy();
    expect(es.reader[k]).not.toBe(en.reader[k]);
  });
});
