/**
 * NEM-027 E-1A-I1: the real web reader page, mounted, with the real controller and web adapter.
 * Replaced: the network, the router, decorative components, and the audio element (sim-audio.ts).
 * Numbers in test names refer to the mission's scenario list (section 12).
 */
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { SimAudio } from './sim-audio';

const mockApi = jest.fn();
jest.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApi(...a) }));
const mockRouter = { replace: jest.fn() }; // stable, as in Next: the page's data effect depends on it
jest.mock('next/navigation', () => ({ useParams: () => ({ id: 'b1' }), useRouter: () => mockRouter }));
jest.mock('@/components/ReaderTopBar', () => ({
  __esModule: true,
  default: (p: any) => (
    <>
      <button data-testid="mode-toggle" onClick={p.onModeToggle} />
      <button data-testid="chapters" onClick={p.onChaptersToggle} />
    </>
  ),
}));
jest.mock('@/components/ReaderTutorial', () => ({ __esModule: true, default: () => null, hasSeenReaderTutorial: () => true }));
jest.mock('@/components/AudioTutorial', () => ({ __esModule: true, default: () => null }));
jest.mock('@/lib/tutorial-flags', () => ({ hasSeenAudioTutorial: () => true }));
const mockHeartbeat = jest.fn();
jest.mock('@/lib/use-reading-heartbeat', () => ({ useReadingHeartbeat: (...a: unknown[]) => mockHeartbeat(...a) }));

import ReaderPage from '@/app/(reader)/reader/[id]/page';
import { en } from '@/lib/i18n/en';
import { es } from '@/lib/i18n/es';

(global as any).IS_REACT_ACT_ENVIRONMENT = true;

const n = (index: number, s: number, e: number) => ({ index, text: `n${index}`, type: 'text', startTime: s, endTime: e });
const u = (index: number) => ({ index, text: `u${index}`, type: 'text', startTime: 0, endTime: 0, exception: true });
const h = (index: number) => ({ index, text: `h${index}`, type: 'heading', startTime: 0, endTime: 0 });
const br = (index: number) => ({ index, text: '', type: 'paragraph-break', startTime: 0, endTime: 0 });

// Unmatched preface, two chapters, un-narrated appendix. Narrated: 2 3 5 8 9 10.
const BOOK = [u(0), h(1), n(2, 12, 15), n(3, 15, 18), u(4), n(5, 18, 21), br(6), h(7), n(8, 21, 24), n(9, 24, 27), n(10, 27, 30), h(11), u(12)];
const ZERO = [h(0), n(1, 0, 3), n(2, 3, 6), n(3, 6, 9)];
const SAVED_AT = '2026-12-02T00:00:00Z';

let container: HTMLDivElement;
let root: Root;
let mounted = false;
let scrolled: Element[];

beforeEach(() => {
  jest.useFakeTimers();
  SimAudio.install();
  mockHeartbeat.mockClear();
  localStorage.clear();
  localStorage.setItem('access_token', 'x');
  localStorage.setItem('reader-layout', 'scroll');
  scrolled = [];
  Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this); } as any;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  mounted = true;
});
const leave = () => { if (mounted) act(() => root.unmount()); mounted = false; };
afterEach(() => {
  leave();
  container.remove();
  jest.useRealTimers();
});

const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

interface Open { saved?: number; mapAt?: string | null; savedAt?: string | null; book?: object }
async function open(phrases: any[] | null, { saved = 0, mapAt = '2026-12-01T00:00:00Z', savedAt = SAVED_AT, book = {} }: Open = {}) {
  mockApi.mockReset();
  mockApi.mockImplementation((url: string, init?: any) => {
    if (init?.method === 'POST') return Promise.resolve({});
    if (url.endsWith('/sync-map')) return phrases ? Promise.resolve({ phrases, updatedAt: mapAt }) : Promise.reject(new Error('404'));
    if (url.endsWith('/progress')) return Promise.resolve({ phraseIndex: saved, updatedAt: savedAt });
    if (url.endsWith('/fragments')) return Promise.resolve([]);
    return Promise.resolve({ id: 'b1', title: 'T', author: 'A', audioStreamUrl: 'a.mp3', audioFileUrl: null, textFileUrl: null, isFree: false, ...book });
  });
  await act(async () => { root.render(<ReaderPage />); });
  await wait(100);
}
const click = (el: Element | null | undefined) => {
  if (!el) throw new Error('element not found');
  act(() => {
    el.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
};
type Key = 'backTwoPhrases' | 'forwardTwoPhrases' | 'rewind10' | 'forward10' | 'play' | 'pause' | 'fromStart' | 'tapWhereReading'
  | 'soloAudio' | 'viewText' | 'moveHere' | 'createQuote' | 'openInReading' | 'goToAudio' | 'positionLost' | 'playbackFailed' | 'noSyncWarning' | 'placeNeedsReview';
const copy = (key: Key) => [en.reader.audio[key], es.reader.audio[key]] as string[];
const buttons = () => Array.from(container.querySelectorAll('button'));
const byLabel = (key: Key) => buttons().filter((b) => copy(key).includes(b.getAttribute('aria-label') ?? ''));
const byText = (key: Key) => buttons().find((b) => copy(key).includes((b.textContent ?? '').trim()));
const shown = (key: Key) => copy(key).some((c) => container.textContent?.includes(c));
const resumeButton = (i: number) => buttons().find((b) =>
  [en.reader.audio.continueFromPhrase(i + 1), es.reader.audio.continueFromPhrase(i + 1)].includes((b.textContent ?? '').trim()));
const phrase = (i: number) => container.querySelector(`[data-phrase-index="${i}"]`);
const highlighted = () => Array.from(container.querySelectorAll('.bg-sky-300')).map((e) => Number(e.getAttribute('data-phrase-index')));
const writes = () => mockApi.mock.calls.filter(([url, i]) => url.endsWith('/progress') && i?.method === 'POST').map(([, i]) => JSON.parse(i.body).phraseIndex);
const toggleMode = () => click(container.querySelector('[data-testid="mode-toggle"]'));
const seeks = () => SimAudio.now.seeks;
const scrubTo = (seconds: number) => {
  const input = container.querySelector('aside input[type=range]') as HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(seconds));
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
/** Open Escucha Activa and dismiss the "where to start" card by choosing the given phrase. */
async function listenFrom(i: number) {
  toggleMode();
  click(byText('tapWhereReading'));
  click(phrase(i));
  await wait(400);
}
/** One audible element at most, and only the newest. */
const assertOneVoice = () => {
  const audible = SimAudio.all.filter((a) => a.audible);
  expect(audible.length).toBeLessThanOrEqual(1);
  if (audible.length) expect(audible[0]).toBe(SimAudio.now);
};

describe('single playback authority', () => {
  it('the page renders no audio element of its own, and creates exactly one player', async () => {
    await open(BOOK);
    expect(container.querySelector('audio')).toBeNull();
    expect(SimAudio.all).toHaveLength(1);
    await listenFrom(3);
    expect(SimAudio.all).toHaveLength(1);
  });

  it('(17) leaving the reader releases the player for good', async () => {
    await open(BOOK);
    await listenFrom(3);
    expect(SimAudio.now.audible).toBe(true);
    leave();
    expect(SimAudio.now.audible).toBe(false);
    expect(SimAudio.now.el.hasAttribute('src')).toBe(false);
    await jest.advanceTimersByTimeAsync(5000);
    expect(SimAudio.all).toHaveLength(1);
  });
});

describe('phrase selection (4, 5, 19, 21)', () => {
  it.each([
    ['narrated', 3, 15],
    ['unmatched resolves to the preceding narrated phrase (D-1)', 4, 15],
    ['heading resolves to the next narrated phrase (U-4)', 7, 21],
    ['trailing unmatched goes to the last narrated phrase', 12, 27],
  ])('%s: the exact stored time, without an offset', async (_n, i, seconds) => {
    await open(BOOK);
    click(phrase(i));
    await wait(400);
    expect(seeks()).toEqual([seconds]);
  });

  it.each([
    ['unmatched before the first narrated phrase (U-1)', 0],
    ['trailing heading (Q-N1)', 11],
  ])('%s issues no seek', async (_n, i) => {
    await open(BOOK);
    click(phrase(i));
    await wait(400);
    expect(seeks()).toEqual([]);
  });

  it('a legitimate zero-second phrase is a valid target', async () => {
    await open(ZERO);
    click(phrase(3));
    await wait(400);
    click(phrase(1));
    await wait(400);
    expect(seeks()).toEqual([6, 0]);
    expect(highlighted()).toEqual([1]);
  });

  it('an invalid canonical identity issues no seek', async () => {
    await open([n(0, 1, 3), { ...n(1, 3, 6), index: '1' }, n(2, 6, 9)]);
    click(phrase(1));
    await wait(400);
    expect(seeks()).toEqual([]);
  });

  it('while playing, asks to confirm the resolved phrase, and only when there is one', async () => {
    await open(BOOK);
    await listenFrom(8);
    click(phrase(0));
    expect(byText('moveHere')).toBeUndefined();
    click(phrase(4));
    expect(seeks()).toEqual([21]);
    click(byText('moveHere'));
    expect(seeks()).toEqual([21, 15]);
  });

  it('a choice made before the audio is ready is kept, and only the latest one', async () => {
    await open(BOOK);
    leave();
    root = createRoot(container);
    mounted = true;
    await act(async () => { root.render(<ReaderPage />); });
    await act(async () => {});
    click(phrase(3));
    click(phrase(8));
    expect(seeks()).toEqual([]);
    await wait(500);
    expect(seeks()).toEqual([21]);
  });
});

describe('hybrid transport (6, 7, 8, 11, 12)', () => {
  it('moves two narrated phrases across the chapter boundary, both ways', async () => {
    await open(BOOK);
    await listenFrom(3);
    click(byLabel('forwardTwoPhrases')[0]);
    await wait(400);
    click(byLabel('backTwoPhrases')[0]);
    await wait(400);
    expect(seeks()).toEqual([15, 21, 15]); // 3 -> (5) -> 8 -> (5) -> 3
  });

  it('rapid presses add up from the latest request, before any answer from the engine (SC-2)', async () => {
    await open(BOOK);
    await listenFrom(2);
    act(() => {
      byLabel('forwardTwoPhrases')[0].click();
      byLabel('forwardTwoPhrases')[0].click(); // same task: not even a render in between
    });
    expect(seeks()).toEqual([12, 18, 24]); // 2 -> 5 -> 9
    click(byLabel('backTwoPhrases')[0]);
    expect(seeks()[3]).toBe(18);
    await wait(400);
    expect(highlighted()).toEqual([5]);
  });

  it('a step during a pending scrub counts from where the scrub is going', async () => {
    await open(BOOK);
    await listenFrom(2);
    scrubTo(22); // phrase 8
    click(byLabel('backTwoPhrases')[0]);
    expect(seeks()).toEqual([12, 22, 15]);
  });

  it('disables exhausted directions, including while the last request is still in flight', async () => {
    await open(BOOK);
    await listenFrom(2);
    const state = () => [byLabel('backTwoPhrases')[0].disabled, byLabel('forwardTwoPhrases')[0].disabled];
    expect(state()).toEqual([true, false]);
    click(byLabel('forwardTwoPhrases')[0]);
    expect(state()).toEqual([false, false]);
    click(byLabel('forwardTwoPhrases')[0]);
    click(byLabel('forwardTwoPhrases')[0]);
    expect(state()).toEqual([false, true]); // at 10, not arrived yet
    expect(seeks()).toEqual([12, 18, 24, 27]);
  });

  it('(22) highlights nothing and steps nowhere before narration begins', async () => {
    await open(BOOK);
    toggleMode();
    click(byText('fromStart'));
    await wait(3000);
    expect(seeks()).toEqual([]); // from the start of a fresh source: no synthetic seek
    expect(highlighted()).toEqual([]);
    expect([byLabel('backTwoPhrases')[0].disabled, byLabel('forwardTwoPhrases')[0].disabled]).toEqual([true, true]);
    await wait(9500);
    expect(highlighted()).toEqual([2]);
  });

  it('falls back to 10 s skips when nothing is narrated (P-D)', async () => {
    await open([h(0), u(1)]);
    toggleMode();
    click(byText('fromStart'));
    await wait(12000);
    expect(byLabel('forwardTwoPhrases')).toEqual([]);
    expect(byText('tapWhereReading')).toBeUndefined();
    click(byLabel('forward10')[0]);
    const [first] = seeks();
    expect(first).toBeGreaterThan(21);
    click(byLabel('rewind10')[0]);
    expect(seeks()[1]).toBeCloseTo(first - 10);
    expect(shown('noSyncWarning')).toBe(true);
  });
});

describe('modes (1, 3, 10, 24)', () => {
  it('text-only reading works without audio: no player, no controls', async () => {
    await open(BOOK, { book: { audioStreamUrl: null } });
    expect(SimAudio.all).toHaveLength(0);
    click(phrase(3));
    click(phrase(7));
    expect(byLabel('forwardTwoPhrases')).toEqual([]);
  });

  it('renders plain text without a sync map', async () => {
    (global as any).fetch = jest.fn().mockResolvedValue({ text: () => Promise.resolve('Plain text') });
    await open(null, { book: { audioStreamUrl: null, textFileUrl: 't.txt' } });
    expect(container.textContent).toContain('Plain text');
  });

  it('audio-only listening never moves the reading place', async () => {
    await open(BOOK);
    await listenFrom(3);
    await wait(2500);
    const before = writes();
    expect(before).toEqual([3]);
    click(byText('soloAudio'));
    await wait(5000);
    expect(SimAudio.now.pos).toBeGreaterThan(21); // two phrases further
    expect(writes()).toEqual(before);
    click(byText('viewText'));
    await wait(4500);
    expect(writes()).toEqual([3, 9]); // text and audio together again
  });

  it('audio going on behind text-only reading does not move the reading place either', async () => {
    await open(BOOK);
    await listenFrom(3);
    await wait(2500);
    toggleMode(); // back to reading, audio continues
    const before = writes();
    await wait(8000);
    expect(SimAudio.now.audible).toBe(true);
    expect(writes()).toEqual(before);
  });

  it('a mode change keeps a compatible request in flight', async () => {
    SimAudio.latencyMs = 600;
    await open(BOOK);
    await listenFrom(2);
    await wait(1000);
    click(byLabel('forwardTwoPhrases')[0]);
    click(byText('soloAudio'));
    await wait(1000);
    expect(seeks()).toEqual([12, 18]);
    expect(SimAudio.now.pos).toBeGreaterThanOrEqual(18);
  });
});

describe('failure and degradation (15, 16, 20, 25)', () => {
  it('a seek that never lands returns by itself, and the target is never saved (Q-S1-3)', async () => {
    await open(BOOK);
    await listenFrom(3);
    await wait(2500);
    SimAudio.faults.stuckAt = (t) => t === 27;
    click(phrase(10));
    click(byText('moveHere'));
    await wait(7000);
    expect(seeks().slice(1, 3)).toEqual([27, 27]);
    expect(seeks()[3]).toBeLessThan(19);
    await wait(3000);
    expect(writes()).not.toContain(10);
    expect(shown('positionLost')).toBe(false);
  });

  it('when the return fails too: notice, no highlight, time skips, audio allowed, nothing saved', async () => {
    await open(BOOK);
    await listenFrom(3);
    await wait(2500);
    SimAudio.faults.stuckAt = () => true;
    click(phrase(10));
    click(byText('moveHere'));
    expect(highlighted()).toEqual([3]); // UX-1 while there is hope
    await wait(14000);
    expect(shown('positionLost')).toBe(true);
    expect(highlighted()).toEqual([]);
    expect(byLabel('forwardTwoPhrases')).toEqual([]);
    expect(byLabel('forward10').every((b) => !b.disabled)).toBe(true);
    const before = writes();
    SimAudio.now.seeking = false;
    await wait(5000);
    expect(writes()).toEqual(before);
    SimAudio.faults.stuckAt = undefined;
    click(phrase(5)); // the user resynchronizes
    click(byText('moveHere'));
    await wait(500);
    expect(shown('positionLost')).toBe(false);
    expect(highlighted()).toEqual([5]);
  });

  it('a source error resumes where the user was, on one new player with a fresh address', async () => {
    await open(BOOK);
    await listenFrom(3);
    await wait(1000);
    const first = SimAudio.now;
    act(() => first.fire('error'));
    await wait(800);
    expect(SimAudio.all).toHaveLength(2);
    expect(seeks()[0]).toBeCloseTo(first.pos, 0);
    expect(SimAudio.now.audible).toBe(true);
    expect(mockApi.mock.calls.filter(([url, i]) => url === '/books/b1' && !i)).toHaveLength(2);
    assertOneVoice();
  });

  it('gives up after bounded attempts, says so, and play tries again from the same place', async () => {
    await open(BOOK);
    await listenFrom(3);
    await wait(500);
    SimAudio.faults.failOnLoad = true;
    act(() => SimAudio.now.fire('error'));
    await wait(3000);
    expect(SimAudio.all).toHaveLength(4);
    expect(shown('playbackFailed')).toBe(true);
    expect(SimAudio.all.some((a) => a.audible)).toBe(false);
    SimAudio.faults.failOnLoad = false;
    click(byLabel('play')[0]);
    await wait(800);
    expect(shown('playbackFailed')).toBe(false);
    expect(seeks()[0]).toBeGreaterThanOrEqual(15);
    expect(SimAudio.now.audible).toBe(true);
  });

  it('buffering keeps the highlight and saves nothing; then playback goes on', async () => {
    await open(BOOK);
    await listenFrom(3);
    await wait(2500);
    SimAudio.now.starved = true;
    await wait(500);
    const before = writes();
    await wait(4000);
    expect(highlighted()).toEqual([3]);
    expect(writes()).toEqual(before);
    SimAudio.now.starved = false;
    await wait(1500);
    expect(highlighted()).toEqual([5]);
  });

  it('an external seek is not trusted: no highlight and no save until the next controller seek', async () => {
    await open(BOOK);
    await listenFrom(3);
    await wait(2500);
    const before = writes();
    act(() => SimAudio.now.moveTo(25));
    await wait(4000);
    expect(highlighted()).toEqual([]);
    expect(writes()).toEqual(before);
    expect(SimAudio.now.audible).toBe(true);
  });

  it('a refused play leaves the play button, not a false "playing" state', async () => {
    await open(BOOK);
    SimAudio.faults.refusePlay = true;
    toggleMode();
    click(byText('fromStart'));
    await wait(300);
    expect(byLabel('play').length).toBeGreaterThan(0);
    expect(byLabel('pause')).toEqual([]);
  });
});

describe('starting and ending (2, 13, 14, 18)', () => {
  it('pause and resume keep the place', async () => {
    await open(BOOK);
    await listenFrom(3);
    await wait(1000);
    click(byLabel('pause')[0]);
    await wait(100);
    const at = SimAudio.now.pos;
    await wait(5000);
    expect(SimAudio.now.pos).toBe(at);
    click(byLabel('play')[0]);
    await wait(1000);
    expect(SimAudio.now.pos).toBeGreaterThan(at + 0.5);
    expect(seeks()).toEqual([15]);
  });

  it('play after the end restarts from the beginning, as one explicit request (Q-S1-4)', async () => {
    await open(BOOK);
    await listenFrom(10);
    await wait(4000);
    expect(byLabel('play').length).toBeGreaterThan(0);
    expect(seeks()).toEqual([27]);
    click(byLabel('play')[0]);
    await wait(500);
    expect(seeks()).toEqual([27, 0]);
    expect(SimAudio.now.audible).toBe(true);
  });

  it.each([[0.75], [1], [1.25], [1.5], [2]])('plays at %s×, the rate restored from preferences', async (rate) => {
    localStorage.setItem('reader-speed', String(rate));
    await open(BOOK);
    await listenFrom(2);
    expect(SimAudio.now.el.playbackRate).toBe(rate);
    const at = SimAudio.now.pos;
    await wait(2000);
    expect(SimAudio.now.pos - at).toBeCloseTo(2 * rate, 0);
    expect(highlighted()).toHaveLength(1);
  });

  it('a quote marked before narration resumes in place, without a seek', async () => {
    await open(BOOK);
    toggleMode();
    click(byText('fromStart'));
    await wait(2000);
    click(byText('createQuote'));
    click(byText('openInReading'));
    await wait(200);
    expect(SimAudio.now.audible).toBe(false);
    click(byText('goToAudio'));
    await wait(200);
    expect(seeks()).toEqual([]);
    expect(SimAudio.now.audible).toBe(true);
  });
});

describe('saved places (26)', () => {
  it.each([['narrated', 5, 18], ['unmatched', 4, 15], ['heading', 7, 21]])('resumes a saved %s phrase', async (_n, saved, seconds) => {
    await open(BOOK, { saved });
    toggleMode();
    expect(shown('placeNeedsReview')).toBe(false);
    click(resumeButton(saved));
    await wait(400);
    expect(seeks()).toEqual([seconds]);
    expect(SimAudio.now.audible).toBe(true);
  });

  it.each([
    ['the map changed after it was saved', { mapAt: '2026-12-03T00:00:00Z' }],
    ['nobody knows when it was saved', { savedAt: null }],
    ['nobody knows when the map changed', { mapAt: null }],
  ])('asks the user to check the place when %s', async (_n, over) => {
    await open(BOOK, { saved: 5, ...over });
    toggleMode();
    expect(shown('placeNeedsReview')).toBe(true);
    expect(resumeButton(5)).toBeDefined();
    expect(seeks()).toEqual([]);
  });

  it.each([
    ['past the end of the map', BOOK, 99],
    ['with nothing narrated after it', BOOK, 11],
    ['that does not match the canonical index', BOOK.map((p) => ({ ...p, index: p.index + 100 })), 5],
  ])('does not offer a place %s, and leaves it on the server', async (_n, map, saved) => {
    await open(map, { saved });
    toggleMode();
    expect(resumeButton(saved)).toBeUndefined();
    expect(byText('fromStart')).toBeDefined();
    await wait(5000);
    expect(writes()).toEqual([]);
  });

  it('offers the place reached during this visit, not the one from loading', async () => {
    await open(BOOK, { saved: 3 });
    await listenFrom(8);
    await wait(2500);
    toggleMode();
    toggleMode();
    expect(resumeButton(3)).toBeUndefined();
    expect(resumeButton(8)).toBeDefined();
  });
});

describe('progress writes (23)', () => {
  it('opening a book saves nothing', async () => {
    await open(BOOK, { saved: 5 });
    act(() => { window.dispatchEvent(new Event('scroll')); }); // the automatic scroll to the saved phrase
    await wait(5000);
    expect(writes()).toEqual([]);
  });

  it('scrolling by the reader still saves', async () => {
    await open(BOOK);
    act(() => { window.dispatchEvent(new Event('wheel')); window.dispatchEvent(new Event('scroll')); });
    await wait(2000);
    expect(writes()).toHaveLength(1);
  });

  it('an unanswered request saves nothing; the confirmed place is saved', async () => {
    SimAudio.latencyMs = 2800;
    await open(BOOK);
    toggleMode();
    click(byText('tapWhereReading'));
    click(phrase(8));
    await wait(2500);
    expect(writes()).toEqual([]);
    await wait(2600);
    expect(writes()).toEqual([8]);
  });

  it('a seek before the end of a short visit is saved when leaving', async () => {
    await open(BOOK);
    await listenFrom(8);
    expect(writes()).toEqual([]);
    leave();
    expect(writes()).toEqual([8]);
  });

  it('the last confirmed place is saved when the page is closed', async () => {
    await open(BOOK);
    await listenFrom(8);
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    expect(writes()).toEqual([8]);
    expect(mockApi.mock.calls.find(([, i]) => i?.method === 'POST' && i.body)?.[1].keepalive).toBe(true);
  });

  it('plays, highlights and saves normally on an engine that always claims to have no data', async () => {
    await open(BOOK);
    Object.defineProperty(SimAudio.now.el, 'readyState', { get: () => 2 });
    await listenFrom(3);
    await wait(5500);
    expect(highlighted()).toEqual([5]);
    expect(writes()).toEqual([3, 5]);
  });

  it('short phrases do not postpone saving for ever', async () => {
    const quick = Array.from({ length: 25 }, (_, i) => n(i, i, i + 1));
    await open(quick);
    await listenFrom(0);
    await wait(9000);
    expect(writes().length).toBeGreaterThanOrEqual(3);
  });

  it('a failed return to the start of a book just opened does not overwrite the saved place', async () => {
    await open(ZERO, { saved: 2 });
    SimAudio.faults.stuckAt = (t) => t === 6;
    click(phrase(3));
    await wait(12000);
    expect(seeks()).toEqual([6, 6, 0]);
    expect(writes()).toEqual([]);
  });
});

describe('interface (27)', () => {
  it('chapter selection scrolls to the heading by canonical index, not array position', async () => {
    await open(BOOK.map((p) => ({ ...p, index: p.index + 100 })));
    click(container.querySelector('[data-testid="chapters"]'));
    click(Array.from(container.querySelectorAll('[role="dialog"] button')).find((b) => b.textContent?.includes('h7')));
    expect(scrolled[scrolled.length - 1]).toBe(phrase(7));
    expect(seeks()).toEqual([]);
  });

  it('every new message exists in both languages and differs', () => {
    (['positionLost', 'playbackFailed', 'placeNeedsReview', 'noSyncWarning'] as const).forEach((k) => {
      expect(en.reader.audio[k]).toBeTruthy();
      expect(es.reader.audio[k]).toBeTruthy();
      expect(es.reader.audio[k]).not.toBe(en.reader.audio[k]);
    });
  });
});
