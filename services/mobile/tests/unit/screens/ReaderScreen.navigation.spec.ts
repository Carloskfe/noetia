/**
 * NEM-027 E-1A-I1 and I1-R1, SIMULATED mobile qualification: the real ReaderScreen, playback hook, controller,
 * expo-av adapter and player bar, over the installed expo-av Sound class and a fake native module
 * (expo-sound.ts). No device or emulator is involved.
 */
import { HookHost, elements, textOf } from '../../helpers/hook-host';
import { createSoundFactory, FakeNative } from '../lib/playback/expo-sound';

const mockScrollToIndex = jest.fn();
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
jest.mock('../../../src/offline/book-storage', () => ({ loadChapter: jest.fn().mockResolvedValue(null) }));

import { BookReader, ReaderScreen } from '../../../src/screens/reader/ReaderScreen';
import { AudioPlayerBar } from '../../../src/components/AudioPlayerBar';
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
let host: HookHost<any>;
let mounted = false;
let ticking: ReturnType<typeof setInterval> | null = null;

beforeEach(() => {
  jest.useFakeTimers();
  mockToken = `h.${Buffer.from(JSON.stringify({ sub: `00000000-0000-4000-8000-${String((visit += 1)).padStart(12, '0')}` })).toString('base64url')}.s`; // writers outlive a reader: no test may inherit one
  mockNative = new FakeNative('android');
  mockNative.durationMillis = 30000;
  [mockScrollToIndex, mockPost, mockSaveProgress, mockMarkSynced].forEach((m) => m.mockClear());
  mockPost.mockResolvedValue({});
  // The fake engine plays on by itself and reports every 250 ms, as configured by the adapter.
  ticking = setInterval(() => {
    for (const [key, p] of mockNative.players) {
      if (!p.shouldPlay || p.buffering || p.interrupted) continue;
      p.position = Math.min(mockNative.durationMillis, p.position + 250 * p.rate);
      const done = p.position >= mockNative.durationMillis;
      if (done) p.shouldPlay = false;
      mockNative.push(key, done ? { didJustFinish: true } : {});
    }
  }, 250);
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

interface Open { saved?: unknown; savedAt?: string | null; progress?: object; audio?: string | null; mapAt?: string; book?: object }
async function open(phrases: any[] | null, { saved = 0, audio = 'https://x/a.mp3', mapAt = '2026-12-01T00:00:00Z', savedAt = '2026-12-02T00:00:00Z', book = {}, progress }: Open = {}) {
  mockGet.mockImplementation((url: string) => {
    if (url.endsWith('/sync-map')) return phrases ? Promise.resolve({ phrases, updatedAt: mapAt }) : Promise.reject(new Error('404'));
    if (url.endsWith('/progress')) return Promise.resolve(progress ?? { id: 'p1', phraseIndex: saved, updatedAt: savedAt });
    if (url.endsWith('/fragments')) return Promise.resolve([]);
    return Promise.resolve({ audioStreamKey: 'books/raw-key.mp3', audioStreamUrl: audio, textFileUrl: 't.txt', ...book });
  });
  (global as any).fetch = jest.fn().mockResolvedValue({ text: () => Promise.resolve('one\n\ntwo') });
  host = new HookHost(BookReader as any, { bookId: 'b1', bookTitle: 'T' });
  mounted = true;
  await host.settle();
  if (list().ref) list().ref.current = { scrollToIndex: mockScrollToIndex };
}
const list = () => elements(host.tree).find((e) => e.type === 'FlatList');
const bar = () => elements(host.tree).find((e) => e.type === AudioPlayerBar);
/** The bar's own controls, rendered from the props the screen passes. */
function controls() {
  const barHost = new HookHost(AudioPlayerBar as any, bar().props);
  const t = elements(barHost.tree).filter((e) => e.type === 'TouchableOpacity');
  return { back: t[0], play: t[1], forward: t[2], speed: t[3], text: textOf(barHost.tree) };
}
const button = (key: 'startHere' | 'fromStart') => elements(host.tree).find((e) => e.props.accessibilityRole === 'button' && textOf(e) === es.reader[key]);
const pressButton = (key: 'startHere' | 'fromStart') => { button(key).props.onPress(); host.flush(); };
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
const audioButton = () => elements(host.tree).find((e) => e.props.accessibilityLabel === es.reader.audioMode);
async function startAudio() {
  audioButton().props.onPress();
  host.flush();
  await wait(400);
}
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
    bar().props.onClose();
    await wait(200);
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
    await startAudio();
    press('play');
    await wait(5000);
    expect(controls().text).toContain('15▶');
    expect(controls().text).toContain(es.reader.noSyncWarning);
    press('forward');
    expect(seeks()[0]).toBeGreaterThan(19);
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
    expect(controls().text).toContain('15▶');
    await wait(5000);
    expect(posted()).toEqual([3]);
  });
});

describe('resuming (PA-I1-01)', () => {
  it.each([
    ['newer than the map, as a late write from an old map is', {}],
    ['older than the map', { mapAt: '2026-12-03T00:00:00Z' }],
    ['exactly as old as the map', { mapAt: '2026-12-02T00:00:00Z' }],
    ['undated', { savedAt: null }],
    ['with dates that are no dates', { savedAt: 'x', mapAt: 'y' }],
  ])('a place from an earlier visit, %s, has to be checked by the user', async (_n, over) => {
    await open(BOOK, { saved: 5, ...over });
    await startAudio();
    await wait(5000);
    expect(seeks()).toEqual([]);
    expect(posted()).toEqual([]);
    expect(textOf(host.tree)).toContain(es.reader.placeNeedsReview);
    expect(textOf(host.tree)).toContain('n5'); // the phrase itself, to be read
    expect(controls().play.props.disabled).toBe(true); // from 0:00 it would soon replace the place
  });

  it.each([
    ['narrated', BOOK, 5, 'n5', [18]],
    ['unmatched', BOOK, 4, 'n3', [15]],
    ['heading', BOOK, 7, 'n8', [21]],
    ['zero-second phrase reached from an unmatched one', [n(0, 0, 3), u(1), n(2, 3, 6)], 1, 'n0', [0]],
    ['phrase 0 itself', [n(0, 0, 3), n(1, 3, 6)], 0, 'n0', [0]],
  ])('confirming a saved place starts at the phrase that was shown: %s', async (_n, map, saved, text, want) => {
    await open(map, { saved });
    await startAudio();
    expect(textOf(host.tree)).toContain(text);
    pressButton('startHere');
    await wait(400);
    expect(seeks()).toEqual(want);
    expect([...mockNative.players.values()][0].shouldPlay).toBe(true);
    expect(textOf(host.tree)).not.toContain(es.reader.placeNeedsReview);
  });

  it.each([
    ['past the end of the map', BOOK, { saved: 99 }],
    ['with nothing narrated after it', BOOK, { saved: 11 }],
    ['not a number', BOOK, { saved: '5' }],
    ['never saved', [n(0, 0, 3), n(1, 3, 6)], { progress: { phraseIndex: 0 } }],
  ])('a place that is %s is not offered, and moves nothing', async (_n, map, over) => {
    await open(map, over);
    await startAudio();
    expect(button('startHere')).toBeUndefined();
    expect(controls().play.props.disabled).toBe(false);
    expect(seeks()).toEqual([]);
    await wait(700);
    expect(mockScrollToIndex.mock.calls.every(([a]) => a.index === 11)).toBe(true); // never the nearest phrase
  });

  it('declining: from the beginning, by another phrase, or by closing', async () => {
    await open(BOOK, { saved: 5 });
    await startAudio();
    bar().props.onClose();
    await wait(5000);
    expect(posted()).toEqual([]);
    await startAudio();
    tap(9);
    await wait(400);
    expect(seeks()).toEqual([24]);
    expect(button('startHere')).toBeUndefined();
    leave();
    mockNative.calls = [];
    await open(BOOK, { saved: 5 });
    await startAudio();
    pressButton('fromStart');
    await wait(400);
    expect(seeks()).toEqual([]);
    expect([...mockNative.players.values()][0].shouldPlay).toBe(true);
  });

  it('reopening the player goes to the place of this visit without asking', async () => {
    await open(BOOK, { saved: 3 });
    await startAudio();
    tap(9);
    await wait(500);
    bar().props.onClose();
    await wait(200);
    await startAudio();
    expect(button('startHere')).toBeUndefined();
    expect(seeks()).toEqual([24, 24]);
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
    expect(audioButton()).toBeUndefined();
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

it('every new message exists in both languages and differs', () => {
  (['audioLoading', 'noSyncWarning', 'startFailed', 'positionLost', 'playbackFailed', 'placeNeedsReview', 'playBlocked'] as const).forEach((k) => {
    expect(en.reader[k]).toBeTruthy();
    expect(es.reader[k]).toBeTruthy();
    expect(es.reader[k]).not.toBe(en.reader[k]);
  });
});
