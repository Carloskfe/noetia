/**
 * NEM-027 E-1A-NI: the real ReaderScreen with the real useAudioPlayer hook and the
 * real AudioPlayerBar. Every setPositionAsync call is recorded, so "no seek" is observed.
 */
import { HookHost, elements, textOf } from '../../helpers/hook-host';

const mockScrollToIndex = jest.fn();
const mockSetPosition = jest.fn().mockResolvedValue({});
let mockStatus: (s: any) => void = () => {};
jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator', FlatList: 'FlatList', Modal: 'Modal', SafeAreaView: 'SafeAreaView',
  Text: 'Text', TextInput: 'TextInput', TouchableOpacity: 'TouchableOpacity', View: 'View',
  StyleSheet: { create: (s: unknown) => s },
}));
jest.mock('expo-av', () => ({
  Audio: {
    setAudioModeAsync: jest.fn().mockResolvedValue({}),
    Sound: class {
      setOnPlaybackStatusUpdate = (cb: any) => { mockStatus = cb; };
      loadAsync = jest.fn().mockResolvedValue({});
      playAsync = jest.fn().mockResolvedValue({});
      pauseAsync = jest.fn().mockResolvedValue({});
      setRateAsync = jest.fn().mockResolvedValue({});
      unloadAsync = jest.fn().mockResolvedValue({});
      setPositionAsync = (ms: number) => mockSetPosition(ms);
    },
  },
}));
const mockNavigation = { setOptions: jest.fn(), goBack: jest.fn() };
jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ params: { bookId: 'b1', bookTitle: 'T' } }),
  useNavigation: () => mockNavigation,
}));
const mockGet = jest.fn();
const mockPost = jest.fn().mockResolvedValue({});
jest.mock('../../../src/api/client', () => ({ apiClient: { get: (u: string) => mockGet(u), post: (...a: any[]) => mockPost(...a), patch: jest.fn() } }));
const mockSaveProgress = jest.fn().mockResolvedValue(undefined);
jest.mock('../../../src/offline/progress-storage', () => ({ saveProgress: (p: any) => mockSaveProgress(p) }));
jest.mock('../../../src/offline/book-storage', () => ({ loadChapter: jest.fn().mockResolvedValue(null) }));

import { ReaderScreen } from '../../../src/screens/reader/ReaderScreen';
import { AudioPlayerBar } from '../../../src/components/AudioPlayerBar';
import { es } from '../../../src/i18n/es';

const n = (index: number, s: number, e: number) => ({ index, text: `n${index}`, type: 'text', startTime: s, endTime: e });
const u = (index: number) => ({ index, text: `u${index}`, type: 'text', startTime: 0, endTime: 0, exception: true });
const h = (index: number) => ({ index, text: `h${index}`, type: 'heading', startTime: 0, endTime: 0 });
const br = (index: number) => ({ index, text: '', type: 'paragraph-break', startTime: 0, endTime: 0 });
// Same book as the web integration spec. Narrated: 2 3 5 8 9 10.
const BOOK = [u(0), h(1), n(2, 12, 15), n(3, 15, 18), u(4), n(5, 18, 21), br(6), h(7), n(8, 21, 24), n(9, 24, 27), n(10, 27, 30), h(11), u(12)];
const ZERO = [h(0), n(1, 0, 3), n(2, 3, 6), n(3, 6, 9)];

let host: HookHost<any>;
const seeks = () => mockSetPosition.mock.calls.map(([ms]) => ms / 1000);

beforeEach(() => {
  jest.useFakeTimers();
  [mockScrollToIndex, mockSetPosition, mockPost, mockSaveProgress].forEach((m) => m.mockClear());
});
afterEach(() => { host.unmount(); jest.useRealTimers(); });

async function open(phrases: any[] | null, { saved = 0, audio = 'a.mp3' as string | null } = {}) {
  mockGet.mockImplementation((url: string) => {
    if (url.endsWith('/sync-map')) return phrases ? Promise.resolve({ phrases }) : Promise.reject(new Error('404'));
    if (url.endsWith('/progress')) return Promise.resolve({ phraseIndex: saved });
    if (url.endsWith('/fragments')) return Promise.resolve([]);
    return Promise.resolve({ audioStreamKey: audio, textFileUrl: 't.txt' });
  });
  (global as any).fetch = jest.fn().mockResolvedValue({ text: () => Promise.resolve('one\n\ntwo') });
  host = new HookHost(ReaderScreen as any, {});
  await host.settle();
  list().ref && (list().ref.current = { scrollToIndex: mockScrollToIndex });
}
const list = () => elements(host.tree).find((e) => e.type === 'FlatList');
const bar = () => elements(host.tree).find((e) => e.type === AudioPlayerBar);
/** The bar's own two skip buttons, rendered from the props the screen passes. */
function skipButtons() {
  const barHost = new HookHost(AudioPlayerBar as any, bar().props);
  const t = elements(barHost.tree).filter((e) => e.type === 'TouchableOpacity');
  return { back: t[0], forward: t[2] };
}
const press = (which: 'back' | 'forward') => {
  const b = skipButtons()[which];
  if (!b.props.disabled) b.props.onPress();
  host.flush();
};
const tap = (i: number) => { list().props.renderItem({ item: list().props.data[i], index: i }).props.onPress(); host.flush(); };
const highlighted = () => list().props.data
  .map((item: any, index: number) => ({ index, el: list().props.renderItem({ item, index }) }))
  .filter(({ el }: any) => elements(el).some((e) => Array.isArray(e.props.style) && e.props.style.some((s: any) => s && s.backgroundColor === '#DBEAFE')))
  .map(({ index }: any) => index);
async function startAudio() {
  elements(host.tree).find((e) => e.props.accessibilityLabel === es.reader.audioMode).props.onPress();
  await host.settle();
}
function playbackAt(seconds: number, isPlaying = true, durationSeconds = 30) {
  mockStatus({ isLoaded: true, positionMillis: seconds * 1000, durationMillis: durationSeconds * 1000, isPlaying });
  host.flush();
}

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
    playbackAt(20);
    tap(i);
    expect(seeks()).toEqual(want);
  });

  it('a legitimate zero-second phrase is a valid target', async () => {
    await open(ZERO);
    await startAudio();
    playbackAt(7);
    tap(1);
    expect(seeks()).toEqual([0]);
  });

  it('an invalid canonical identity issues no seek', async () => {
    await open([n(0, 1, 3), { ...n(1, 3, 6), index: 1.5 }, n(2, 6, 9)]);
    await startAudio();
    tap(1);
    expect(seeks()).toEqual([]);
  });
});

describe('hybrid transport', () => {
  it('moves two narrated phrases across the chapter boundary, both ways', async () => {
    await open(BOOK);
    await startAudio();
    playbackAt(16);
    press('forward');
    expect(seeks()).toEqual([21]);
    playbackAt(21);
    press('back');
    expect(seeks()).toEqual([21, 15]);
  });

  it('disables each exhausted direction, and both before narration begins', async () => {
    await open(BOOK);
    await startAudio();
    const state = () => [skipButtons().back.props.disabled, skipButtons().forward.props.disabled];
    playbackAt(5); expect(state()).toEqual([true, true]);
    playbackAt(13); expect(state()).toEqual([true, false]);
    playbackAt(16); expect(state()).toEqual([false, false]);
    playbackAt(29); expect(state()).toEqual([false, true]);
  });

  it('labels the phrase controls', async () => {
    await open(BOOK);
    await startAudio();
    expect(skipButtons().back.props.accessibilityLabel).toBe(es.reader.backTwoPhrases);
    expect(skipButtons().forward.props.accessibilityLabel).toBe(es.reader.forwardTwoPhrases);
  });

  it('does nothing while the audio is not loaded', async () => {
    await open(BOOK);
    elements(host.tree).find((e) => e.props.accessibilityLabel === es.reader.audioMode).props.onPress();
    host.flush(); // mode is on, loading has not finished
    expect(skipButtons().forward.props.disabled).toBe(true);
  });

  it('follows a step made while paused, once', async () => {
    await open(BOOK);
    await startAudio();
    playbackAt(16, false);
    press('forward');
    playbackAt(21, false);
    expect(mockScrollToIndex.mock.calls.map(([a]) => a.index)).toEqual([8]);
    playbackAt(24, false);
    expect(mockScrollToIndex).toHaveBeenCalledTimes(1);
  });
});

describe('highlight (UX-7)', () => {
  it('lights nothing before the first narrated phrase', async () => {
    await open(BOOK);
    await startAudio();
    playbackAt(0); expect(highlighted()).toEqual([]);
    playbackAt(11.9); expect(highlighted()).toEqual([]);
    playbackAt(12); expect(highlighted()).toEqual([2]);
  });

  it('compares array positions, not canonical indexes', async () => {
    await open(BOOK.map((p) => ({ ...p, index: p.index + 100 })));
    await startAudio();
    playbackAt(16);
    expect(highlighted()).toEqual([3]);
  });
});

describe('time skipping (P-D, 15 s)', () => {
  it('is kept for a book with nothing narrated', async () => {
    await open([h(0), u(1)]);
    await startAudio();
    playbackAt(20, true, 100);
    expect(textOf(skipButtons().back)).toBe('◀15');
    expect(textOf(skipButtons().forward)).toBe('15▶');
    press('forward');
    press('back');
    expect(seeks()).toEqual([35, 5]);
  });

  it('is kept for a book without a sync map, whose text still renders', async () => {
    await open(null);
    expect(list().props.data).toEqual(['one', 'two']);
    await startAudio();
    playbackAt(20, true, 100);
    press('forward');
    expect(seeks()).toEqual([35]);
  });

  it('never jumps to 0 when the engine reports no duration', async () => {
    await open(null);
    await startAudio();
    playbackAt(20, true, 0);
    press('forward');
    expect(seeks()).toEqual([35]);
  });
});

describe('resuming on load', () => {
  it.each([
    ['narrated', BOOK, 5, [18]],
    ['unmatched', BOOK, 4, [15]],
    ['heading', BOOK, 7, [21]],
    ['unmatched before the first narrated phrase', BOOK, 0, []],
    ['past the end of the map', BOOK, 99, []],
    ['with nothing narrated after it', BOOK, 11, []],
    ['zero-second phrase reached from an unmatched one', [n(0, 0, 3), u(1), n(2, 3, 6)], 1, [0]],
  ])('saved position: %s', async (_n, map, saved, want) => {
    await open(map, { saved });
    await startAudio();
    expect(seeks()).toEqual(want);
  });
});

describe('persistence', () => {
  it('a phrase step writes no progress', async () => {
    await open(BOOK);
    await startAudio();
    playbackAt(16);
    press('forward');
    jest.advanceTimersByTime(10000);
    expect(mockSaveProgress).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('a tap still records the tapped text phrase, never the redirected audio target', async () => {
    await open(BOOK);
    await startAudio();
    tap(4); // audio goes to 3
    jest.advanceTimersByTime(3000);
    expect(mockPost.mock.calls).toEqual([['/books/b1/progress', { phraseIndex: 4 }]]);
  });
});

describe('mode transitions and text-only reading', () => {
  it('text-only taps never touch the audio, and leaving hybrid removes the controls', async () => {
    await open(BOOK);
    tap(3);
    expect(seeks()).toEqual([]);
    expect(bar()).toBeUndefined();
    await startAudio();
    expect(bar()).toBeDefined();
    bar().props.onClose();
    host.flush();
    expect(bar()).toBeUndefined();
    tap(5);
    expect(seeks()).toEqual([]);
  });

  it('a step left unanswered when the player closes does not scroll the next session', async () => {
    await open(BOOK);
    await startAudio();
    playbackAt(16, false);
    press('forward');
    bar().props.onClose();
    await host.settle();
    await startAudio();
    playbackAt(13, false);
    expect(mockScrollToIndex).not.toHaveBeenCalled();
  });

  it('works without an audio file', async () => {
    await open(BOOK, { audio: null });
    tap(3);
    jest.advanceTimersByTime(3000);
    expect(mockPost.mock.calls).toEqual([['/books/b1/progress', { phraseIndex: 3 }]]);
    expect(elements(host.tree).some((e) => e.props.accessibilityLabel === es.reader.audioMode)).toBe(false);
  });
});
