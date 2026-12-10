/**
 * NEM-027 E-1A-I1, SIMULATED mobile qualification: the real ReaderScreen, playback hook, controller,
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
jest.mock('../../../src/offline/progress-storage', () => ({ saveProgress: (p: any) => mockSaveProgress(p), markProgressSynced: (id: string) => mockMarkSynced(id) }));
jest.mock('../../../src/offline/book-storage', () => ({ loadChapter: jest.fn().mockResolvedValue(null) }));

import { ReaderScreen } from '../../../src/screens/reader/ReaderScreen';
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

let host: HookHost<any>;
let mounted = false;
let ticking: ReturnType<typeof setInterval> | null = null;

beforeEach(() => {
  jest.useFakeTimers();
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

interface Open { saved?: number; audio?: string | null; mapAt?: string; book?: object }
async function open(phrases: any[] | null, { saved = 0, audio = 'https://x/a.mp3', mapAt = '2026-12-01T00:00:00Z', book = {} }: Open = {}) {
  mockGet.mockImplementation((url: string) => {
    if (url.endsWith('/sync-map')) return phrases ? Promise.resolve({ phrases, updatedAt: mapAt }) : Promise.reject(new Error('404'));
    if (url.endsWith('/progress')) return Promise.resolve({ phraseIndex: saved, updatedAt: '2026-12-02T00:00:00Z' });
    if (url.endsWith('/fragments')) return Promise.resolve([]);
    return Promise.resolve({ audioStreamKey: 'books/raw-key.mp3', audioStreamUrl: audio, textFileUrl: 't.txt', ...book });
  });
  (global as any).fetch = jest.fn().mockResolvedValue({ text: () => Promise.resolve('one\n\ntwo') });
  host = new HookHost(ReaderScreen as any, {});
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

describe('resuming', () => {
  it.each([
    ['narrated', BOOK, 5, [18]],
    ['unmatched', BOOK, 4, [15]],
    ['heading', BOOK, 7, [21]],
    ['past the end of the map', BOOK, 99, []],
    ['with nothing narrated after it', BOOK, 11, []],
    ['zero-second phrase reached from an unmatched one', [n(0, 0, 3), u(1), n(2, 3, 6)], 1, [0]],
  ])('saved position: %s', async (_n, map, saved, want) => {
    await open(map, { saved });
    await startAudio();
    expect(seeks()).toEqual(want);
  });

  it('does not guess when the map changed after the place was saved', async () => {
    await open(BOOK, { saved: 5, mapAt: '2026-12-03T00:00:00Z' });
    await startAudio();
    expect(seeks()).toEqual([]);
    expect(controls().text).toContain(es.reader.placeNeedsReview);
    await wait(5000);
    expect(posted()).toEqual([]);
    tap(3);
    await wait(400);
    expect(controls().text).not.toContain(es.reader.placeNeedsReview);
  });

  it('reopening the player starts where the user got to, not where the book was opened', async () => {
    await open(BOOK, { saved: 3 });
    await startAudio();
    tap(9);
    await wait(500);
    bar().props.onClose();
    await wait(200);
    await startAudio();
    expect(seeks()).toEqual([15, 24, 24]);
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
    expect(mockMarkSynced).toHaveBeenCalledWith('b1');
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
    answer();
    await wait(100);
    expect(mockMarkSynced).not.toHaveBeenCalled();
  });
});

it('every new message exists in both languages and differs', () => {
  (['audioLoading', 'noSyncWarning', 'positionLost', 'playbackFailed', 'placeNeedsReview', 'playBlocked'] as const).forEach((k) => {
    expect(en.reader[k]).toBeTruthy();
    expect(es.reader[k]).toBeTruthy();
    expect(es.reader[k]).not.toBe(en.reader[k]);
  });
});
