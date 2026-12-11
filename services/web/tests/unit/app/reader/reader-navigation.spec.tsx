/**
 * NEM-027 E-1A-I1, I1-R1 and E-1A-R2: the real web reader page, mounted, with the real controller and web adapter.
 * Replaced: the network, the router, decorative components, and the audio element (sim-audio.ts).
 * Numbers in test names refer to the mission's scenario list (section 12).
 */
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import * as fs from 'fs';
import * as path from 'path';
import { SimAudio } from './sim-audio';
import VECTORS from './transition-vectors.json';

const mockApi = jest.fn();
jest.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApi(...a) }));
const mockBook = { id: 'b1' };
const mockRouter = { replace: jest.fn() }; // stable, as in Next: the page's data effect depends on it
jest.mock('next/navigation', () => ({ useParams: () => ({ id: mockBook.id }), useRouter: () => mockRouter }));
jest.mock('@/components/ReaderTopBar', () => ({
  __esModule: true,
  default: (p: any) => (
    <>
      <button data-testid="mode-toggle" onClick={p.onModeToggle} />
      <button data-testid="chapters" onClick={p.onChaptersToggle} />
      <button data-testid="larger" onClick={p.onFontIncrease} />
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

let visit = 0;
/** A token as the API issues it, for a generated account id. */
const tokenFor = (account: number, iat = 0) => `h.${btoa(JSON.stringify({ sub: `00000000-0000-4000-8000-${String(account).padStart(12, '0')}`, iat }))}.s`;
let container: HTMLDivElement;
let root: Root;
let mounted = false;
let scrolled: Element[];

beforeEach(() => {
  jest.useFakeTimers();
  SimAudio.install();
  mockHeartbeat.mockClear();
  localStorage.clear();
  localStorage.setItem('access_token', tokenFor(visit += 1)); // writers outlive a reader: no test may inherit one
  mockBook.id = 'b1';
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

interface Open { saved?: unknown; progress?: object; mapAt?: string | null; savedAt?: string | null; book?: object }
async function open(phrases: any[] | null, { saved = 0, mapAt = '2026-12-01T00:00:00Z', savedAt = SAVED_AT, book = {}, progress }: Open = {}) {
  mockApi.mockReset();
  mockApi.mockImplementation((url: string, init?: any) => {
    if (init?.method === 'POST') return Promise.resolve({});
    if (url.endsWith('/sync-map')) return phrases ? Promise.resolve({ phrases, updatedAt: mapAt }) : Promise.reject(new Error('404'));
    if (url.endsWith('/progress')) return Promise.resolve(progress ?? { id: 'p1', phraseIndex: saved, updatedAt: savedAt });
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
  | 'closePanel' | 'textPlaceUnconfirmed' | 'soloAudio' | 'viewText' | 'moveHere' | 'createQuote' | 'openInReading' | 'goToAudio' | 'positionLost' | 'playbackFailed' | 'noSyncWarning' | 'placeNeedsReview' | 'seekFailed';
const copy = (key: Key) => [en.reader.audio[key], es.reader.audio[key]] as string[];
const buttons = () => Array.from(container.querySelectorAll('button'));
const byLabel = (key: Key) => buttons().filter((b) => copy(key).includes(b.getAttribute('aria-label') ?? ''));
const byText = (key: Key) => buttons().find((b) => copy(key).includes((b.textContent ?? '').trim()));
const shown = (key: Key) => copy(key).some((c) => container.textContent?.includes(c));
const resumeButton = (i: number) => buttons().find((b) =>
  [en.reader.audio.continueFromPhrase(i + 1), es.reader.audio.continueFromPhrase(i + 1)].includes((b.textContent ?? '').trim()));
/** The choice for a place from an earlier visit: it names the phrase and quotes it. */
const checkButton = (i: number) => buttons().find((b) =>
  [en.reader.audio.startAtPhrase(i + 1), es.reader.audio.startAtPhrase(i + 1)].some((label) => (b.textContent ?? '').startsWith(label)));
const continueButton = () => buttons().find((b) => /^(Continuar escuchando|Continue listening) · /.test((b.textContent ?? '').trim()));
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
/** Opens Escucha Activa with the question still open: the next tap on a phrase answers it. */
const ask = () => toggleMode();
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
    ask();
    click(phrase(i));
    await wait(400);
    expect(seeks()).toEqual([seconds]);
  });

  it.each([
    ['unmatched before the first narrated phrase (U-1)', 0],
    ['trailing heading (Q-N1)', 11],
  ])('%s issues no seek', async (_n, i) => {
    await open(BOOK);
    ask();
    click(phrase(i));
    await wait(400);
    expect(seeks()).toEqual([]);
  });

  it('a legitimate zero-second phrase is a valid target', async () => {
    await open(ZERO);
    await listenFrom(3);
    click(phrase(1)); click(byText('moveHere'));
    await wait(400);
    expect(seeks()).toEqual([6, 0]);
    expect(highlighted()).toEqual([1]);
  });

  it('an invalid canonical identity issues no seek', async () => {
    await open([n(0, 1, 3), { ...n(1, 3, 6), index: '1' }, n(2, 6, 9)]);
    ask();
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
    ask();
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

describe('reading the text alone (Q-I1-2)', () => {
  it.each(['Escucha Activa', 'audio only'])('from %s: the audio pauses, keeps its place and its player, and is not highlighted', async (view) => {
    await open(BOOK);
    await listenFrom(3);
    await wait(1500);
    if (view === 'audio only') click(byText('soloAudio'));
    toggleMode();
    expect(SimAudio.now.audible).toBe(false);
    expect(highlighted()).toEqual([]);
    const at = SimAudio.now.pos;
    expect(at).toBeGreaterThan(16);
    await wait(8000);
    expect(SimAudio.now.pos).toBe(at);
    expect(SimAudio.all).toHaveLength(1);
    expect(writes()).toEqual([3]); // nothing after what was read while listening
  });

  it.each(['closePanel', 'question', 'tap'])('by every way back: %s', async (way) => {
    await open(BOOK);
    if (way === 'closePanel') {
      await listenFrom(3);
      click(byLabel('closePanel')[0]);
    } else {
      toggleMode();
      if (way === 'tap') click(byText('tapWhereReading'));
      click(buttons().find((b) => [en.reader.audio.cancel, es.reader.audio.cancel].includes((b.textContent ?? '').trim())));
    }
    click(phrase(9));
    await wait(1600);
    expect(SimAudio.now.audible).toBe(false);
    expect(seeks()).toEqual(way === 'closePanel' ? [15] : []);
    expect(writes().at(-1)).toBe(9);
  });

  it('a tap says where the reader is; the audio keeps its own place', async () => {
    await open(BOOK);
    await listenFrom(3);
    toggleMode();
    click(phrase(9));
    await wait(1600);
    expect(writes()).toEqual([3, 9]);
    expect(seeks()).toEqual([15]);
    toggleMode();
    expect(continueButton()).toBeDefined();
    expect(resumeButton(9)).toBeDefined();
  });

  it('the context menu moves no audio either', async () => {
    await open(BOOK);
    act(() => { phrase(9)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
    await wait(300);
    expect(seeks()).toEqual([]);
  });

  it('a seek still under way lands in silence, and does not move the reading place', async () => {
    SimAudio.latencyMs = 1500;
    await open(BOOK);
    await listenFrom(3);
    await wait(2000);
    click(phrase(9)); click(byText('moveHere'));
    toggleMode();
    const before = writes();
    await wait(6000);
    expect(SimAudio.now.audible).toBe(false);
    expect(writes()).toEqual(before);
    expect(before).not.toContain(9);
  });

  it('a choice made before the audio was ready is dropped', async () => {
    await open(BOOK);
    leave();
    root = createRoot(container);
    mounted = true;
    await act(async () => { root.render(<ReaderPage />); });
    await act(async () => {});
    ask();
    click(phrase(3));
    toggleMode();
    await wait(1000);
    expect(seeks()).toEqual([]);
    expect(SimAudio.now.audible).toBe(false);
  });

  it('nothing outside the page starts it again, nor while the user is being asked', async () => {
    const keys: Record<string, (d: object) => void> = {};
    Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: { setActionHandler: (a: string, f: any) => { keys[a] = f; } } });
    await open(BOOK);
    await listenFrom(3);
    toggleMode();
    const external = () => act(() => { keys.play({}); keys.seekforward({}); keys.seekto({ seekTime: 2 }); });
    external();
    await wait(300);
    expect(SimAudio.now.audible).toBe(false);
    act(() => { void SimAudio.now.el.play(); }); // the system, without asking us
    await wait(300);
    expect(SimAudio.now.audible).toBe(false);
    toggleMode(); // the question
    external();
    await wait(300);
    expect(SimAudio.now.audible).toBe(false);
    expect(seeks()).toEqual([15]);
    click(continueButton());
    await wait(300);
    act(() => { keys.pause({}); });
    expect(SimAudio.now.audible).toBe(false);
    external();
    await wait(300);
    expect(SimAudio.now.audible).toBe(true);
    delete (navigator as any).mediaSession;
  });
});

describe('returning from reading to listening (D-3, Q-M1-1)', () => {
  const choices = () => [continueButton(), byText('tapWhereReading'), buttons().find((b) => /frase \d+|phrase \d+/.test(b.textContent ?? '')), byText('fromStart')].map(Boolean);

  it('asks every time, and offers only what exists', async () => {
    await open(BOOK);
    toggleMode();
    expect(choices()).toEqual([false, true, false, true]); // never listened, never read
    click(phrase(3));
    await wait(1500);
    toggleMode();
    toggleMode();
    expect(choices()).toEqual([true, true, true, true]);
    expect(SimAudio.now.audible).toBe(false);
    click(continueButton());
    await wait(300);
    toggleMode();
    toggleMode();
    expect(choices()).toEqual([true, true, true, true]);
  });

  it('continues where the audio was heard last, without moving it', async () => {
    await open(BOOK);
    await listenFrom(3);
    await wait(1500);
    toggleMode();
    const at = SimAudio.now.pos;
    click(phrase(9));
    toggleMode();
    click(continueButton());
    expect(SimAudio.now.pos).toBeCloseTo(at);
    await wait(300);
    expect(SimAudio.now.audible).toBe(true);
    expect(seeks()).toEqual([15]);
  });

  it('goes back there when the player has been moved by something else', async () => {
    await open(BOOK);
    await listenFrom(3);
    await wait(1500);
    toggleMode();
    await wait(300);
    act(() => SimAudio.now.moveTo(2));
    await wait(300);
    toggleMode();
    click(continueButton());
    await wait(300);
    expect(seeks().at(-1)).toBeGreaterThan(16);
    expect(seeks().at(-1)).toBeLessThan(18);
    expect(SimAudio.now.audible).toBe(true);
  });

  it('a position nobody vouched for is not what was heard last', async () => {
    await open(BOOK);
    await listenFrom(3);
    await wait(1500);
    act(() => SimAudio.now.moveTo(25)); // not our request
    await wait(1000);
    toggleMode();
    toggleMode();
    click(continueButton());
    await wait(300);
    expect(seeks().at(-1)).toBeGreaterThanOrEqual(15);
    expect(seeks().at(-1)).toBeLessThan(17.5);
  });

  it('starts at the phrase where the user is reading', async () => {
    await open(BOOK);
    await listenFrom(3);
    toggleMode();
    click(phrase(9));
    toggleMode();
    click(resumeButton(9));
    await wait(300);
    expect(seeks()).toEqual([15, 24]);
  });

  it('a book heard to its end has nothing to continue', async () => {
    await open(BOOK);
    await listenFrom(10);
    await wait(4000);
    toggleMode();
    toggleMode();
    expect(continueButton()).toBeUndefined();
  });

  it('an audiobook without a map asks as well', async () => {
    await open(null);
    toggleMode();
    expect(choices()).toEqual([false, false, false, true]);
    click(byText('fromStart'));
    await wait(3000);
    toggleMode();
    toggleMode();
    expect(choices()).toEqual([true, false, false, true]);
  });

  it('until the answer, no control plays or moves the audio', async () => {
    await open(BOOK);
    toggleMode();
    const panel = () => Array.from(container.querySelectorAll('aside button, aside input')) as HTMLButtonElement[];
    const waiting = () => panel().filter((b) => b.disabled).map((b) => b.getAttribute('aria-label') ?? 'position');
    expect(waiting()).toHaveLength(4); // back, play, forward, position
    click(byText('tapWhereReading'));
    expect(waiting()).toHaveLength(4);
    click(phrase(3));
    await wait(300);
    expect(waiting()).toEqual([]);
  });
});

describe('the text opened at a place from an earlier visit (Q-R1-1)', () => {
  it('says that nobody can confirm it, moves no audio, saves nothing, and is gone once the user acts', async () => {
    await open(BOOK, { saved: 5 });
    expect(scrolled).toEqual([phrase(5)]);
    expect(shown('textPlaceUnconfirmed')).toBe(true);
    act(() => { window.dispatchEvent(new Event('scroll')); });
    await wait(5000);
    expect(seeks()).toEqual([]);
    expect(writes()).toEqual([]);
    click(phrase(8));
    expect(shown('textPlaceUnconfirmed')).toBe(false);
    await wait(1600);
    expect(writes()).toEqual([8]);
  });

  it('also where nothing is narrated, and no longer once listening has begun', async () => {
    await open(BOOK, { saved: 11 });
    expect(shown('textPlaceUnconfirmed')).toBe(true);
    await listenFrom(3);
    toggleMode();
    expect(shown('textPlaceUnconfirmed')).toBe(false);
  });

  it.each([['at the beginning', { saved: 0 }], ['of a book never opened', { progress: { phraseIndex: 0 } }], ['that names no phrase here', { saved: 99 }]])(
    'says nothing for a place %s: the text opens at its beginning', async (_n, over) => {
      await open(BOOK, over);
      expect(shown('textPlaceUnconfirmed')).toBe(false);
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

  it('an engine that resumes without a playing event (WebKit) goes on saving, and can still be silenced', async () => {
    await open(BOOK);
    await listenFrom(3);
    await wait(1000);
    click(byLabel('pause')[0]);
    await wait(3000);
    SimAudio.faults.silentResume = true;
    click(byLabel('play')[0]);
    await wait(9000);
    expect(writes().at(-1)).toBeGreaterThanOrEqual(8);
    toggleMode();
    await wait(300);
    act(() => { void SimAudio.now.el.play(); }); // the system, unannounced
    await wait(1000);
    expect(SimAudio.now.audible).toBe(false);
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
    click(byText('goToAudio')); // a return from reading: the user is asked here too
    expect(SimAudio.now.audible).toBe(false);
    click(continueButton());
    await wait(200);
    expect(seeks()).toEqual([]);
    expect(SimAudio.now.audible).toBe(true);
  });
});

describe('saved places (26, PA-I1-01)', () => {
  // The server dates a write when it arrives. None of these dates may make the place trusted.
  it.each([
    ['newer than the map, as a late write from an old map is', {}],
    ['older than the map', { mapAt: '2026-12-03T00:00:00Z' }],
    ['exactly as old as the map', { mapAt: SAVED_AT }],
    ['undated', { savedAt: null }],
    ['next to an undated map', { mapAt: null }],
    ['with dates that are no dates', { savedAt: 'yesterday', mapAt: '???' }],
  ])('a place from an earlier visit, %s, has to be checked by the user', async (_n, over) => {
    await open(BOOK, { saved: 5, ...over });
    await wait(3000);
    toggleMode();
    expect(shown('placeNeedsReview')).toBe(true);
    expect(resumeButton(5)).toBeUndefined();
    expect(checkButton(5)?.textContent).toContain('n5'); // the phrase itself, to be read
    await wait(3000);
    expect(seeks()).toEqual([]);
    expect(writes()).toEqual([]);
  });

  it.each([['narrated', 5, 5, 18], ['unmatched', 4, 3, 15], ['heading', 7, 8, 21]])(
    'confirming a %s place starts at the phrase that was shown', async (_n, saved, shownPhrase, seconds) => {
      await open(BOOK, { saved });
      toggleMode();
      expect(checkButton(shownPhrase)?.textContent).toContain(`n${shownPhrase}`);
      click(checkButton(shownPhrase));
      await wait(400);
      expect(seeks()).toEqual([seconds]);
      expect(SimAudio.now.audible).toBe(true);
      await wait(2100);
      expect(writes()).toEqual([shownPhrase]); // a new place of this visit, on the user's decision
      toggleMode();
      toggleMode();
      expect(shown('placeNeedsReview')).toBe(false);
    });

  it('declining changes nothing, and the place stays available', async () => {
    await open(BOOK, { saved: 5 });
    toggleMode();
    click(buttons().filter((b) => [en.reader.audio.cancel, es.reader.audio.cancel].includes((b.textContent ?? '').trim()))[0]);
    await wait(5000);
    expect(seeks()).toEqual([]);
    expect(writes()).toEqual([]);
    expect(SimAudio.now.audible).toBe(false);
    toggleMode();
    expect(checkButton(5)).toBeDefined();
  });

  it('play waits for the decision, or 0:00 would soon replace the place', async () => {
    await open(BOOK, { saved: 5 });
    toggleMode();
    const panelButton = (key: Key) => byLabel(key).find((b) => b.closest('aside')) as HTMLButtonElement;
    expect(panelButton('play').disabled).toBe(true);
    click(byText('fromStart'));
    await wait(300);
    expect(SimAudio.now.audible).toBe(true);
    expect(panelButton('pause').disabled).toBe(false);
  });

  it.each([
    ['past the end of the map', BOOK, 99],
    ['with nothing narrated after it', BOOK, 11],
    ['that does not match the canonical index', BOOK.map((p) => ({ ...p, index: p.index + 100 })), 5],
    ['negative', BOOK, -1],
    ['that is not a number', BOOK, '5'],
  ])('does not offer a place %s, opens no text there, and leaves it on the server', async (_n, map, saved) => {
    await open(map, { saved });
    expect(scrolled).toEqual(saved === 11 ? [phrase(11)] : []);
    toggleMode();
    expect(shown('placeNeedsReview')).toBe(false);
    expect(byText('fromStart')).toBeDefined();
    await wait(5000);
    expect(writes()).toEqual([]);
  });

  it('a place at phrase 0 is a place; the bare 0 of a book never opened is not', async () => {
    const first = [n(0, 0, 3), n(1, 3, 6)];
    await open(first, { saved: 0 });
    toggleMode();
    click(checkButton(0));
    await wait(400);
    expect(seeks()).toEqual([0]);
    leave();
    root = createRoot(container);
    mounted = true;
    await open(first, { progress: { phraseIndex: 0 } });
    toggleMode();
    expect(checkButton(0)).toBeUndefined();
    expect(shown('placeNeedsReview')).toBe(false);
  });

  it('a place reached during this visit needs no check', async () => {
    await open(BOOK, { saved: 3 });
    await listenFrom(8);
    toggleMode();
    toggleMode();
    expect(shown('placeNeedsReview')).toBe(false);
    expect(checkButton(3)).toBeUndefined();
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

  it('a button around the text is not reading; touching the text is', async () => {
    await open(BOOK, { saved: 5 });
    const scroll = () => act(() => { window.dispatchEvent(new Event('scroll')); });
    act(() => { container.querySelector('[data-testid="chapters"]')!.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    scroll(); // the text was laid out again
    await wait(3000);
    expect(writes()).toEqual([]);
    act(() => { phrase(3)!.dispatchEvent(new Event('touchstart', { bubbles: true })); });
    scroll();
    await wait(3000);
    expect(writes()).toHaveLength(1);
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

  it('a first jump that fails does not overwrite the saved place, whatever the engine does later (K-2)', async () => {
    await open(ZERO, { saved: 2 });
    SimAudio.faults.stuckAt = (t) => t === 6;
    ask();
    click(phrase(3));
    await wait(12000);
    expect(seeks()).toEqual([6, 6]);
    expect(SimAudio.now.audible).toBe(false);
    expect(highlighted()).toEqual([]);
    ['seeked', 'timeupdate', 'playing'].forEach((e) => act(() => SimAudio.now.fire(e)));
    await wait(5000);
    expect(writes()).toEqual([]);
    expect(SimAudio.now.audible).toBe(false);
  });
});

describe('the first place asked for cannot be reached (K-2)', () => {
  const stuck = async (over: Open = {}) => {
    await open(BOOK, { saved: 9, ...over });
    SimAudio.faults.stuckAt = (t) => t === 24;
    toggleMode();
    click(checkButton(9));
    await wait(8000);
  };

  it('says so, offers the same place again, and play goes there', async () => {
    await stuck();
    expect(shown('seekFailed')).toBe(true);
    expect(shown('positionLost')).toBe(false);
    expect(byLabel('play')).not.toHaveLength(0);
    expect(writes()).toEqual([]);
    SimAudio.faults.stuckAt = undefined;
    click(byLabel('play')[0]);
    await wait(2600);
    expect(seeks()).toEqual([24, 24, 24]);
    expect(SimAudio.now.audible).toBe(true);
    expect(highlighted()).toEqual([9]);
    expect(shown('seekFailed')).toBe(false);
    expect(writes()).toEqual([9]);
  });

  it('another phrase can be chosen at once', async () => {
    await stuck();
    click(phrase(3));
    click(byLabel('play')[0]);
    await wait(2500);
    expect(seeks().at(-1)).toBe(15);
    expect(writes()).toEqual([3]);
  });

  it('going back to reading and returning asks again, with the saved place unharmed', async () => {
    await stuck();
    toggleMode();
    toggleMode();
    expect(shown('seekFailed')).toBe(false);
    expect(continueButton()).toBeUndefined(); // nothing was heard
    expect(checkButton(9)).toBeDefined();
    click(byText('fromStart'));
    await wait(14600);
    expect(SimAudio.now.audible).toBe(true);
    expect(highlighted()).toEqual([2]); // the beginning, because it was asked for
    expect(writes()).toEqual([2]);
  });
});

describe('a place in text that has no audio (K-1)', () => {
  const PLAIN = Array.from({ length: 12 }, (_, i) => (i % 6 === 0 ? h(i) : { ...n(i, 0, 0) }));
  /** Lays the phrases out 100 px apart and scrolls by hand. */
  const scrollTo = async (top: number) => {
    container.querySelectorAll<HTMLElement>('[data-phrase-index]').forEach((e) => {
      e.getBoundingClientRect = () => ({ bottom: 100 * (Number(e.dataset.phraseIndex) + 1) - top + 64 }) as DOMRect;
    });
    act(() => { window.dispatchEvent(new Event('wheel')); window.dispatchEvent(new Event('scroll')); });
    await wait(2500);
  };

  it('a book without audio: scrolling saves, forwards and back; headings are passed over', async () => {
    await open(PLAIN, { book: { audioStreamUrl: null }, progress: { phraseIndex: 0 } });
    expect(writes()).toEqual([]);
    await scrollTo(350);
    await scrollTo(850);
    await scrollTo(210);
    await scrollTo(650);
    expect(writes()).toEqual([3, 8, 2, 7]);
  });

  it('unmatched text in a synchronized book', async () => {
    await open(BOOK);
    await scrollTo(450);
    expect(writes()).toEqual([4]);
  });

  it('the automatic scroll and a larger font save nothing, also after the user has read', async () => {
    await open(PLAIN, { saved: 8, book: { audioStreamUrl: null } });
    expect(scrolled).toContain(phrase(8));
    const layout = () => act(() => { window.dispatchEvent(new Event('scroll')); });
    layout();
    await wait(2500);
    expect(writes()).toEqual([]);
    await scrollTo(350);
    expect(writes()).toEqual([3]);
    click(container.querySelector('[data-testid="larger"]'));
    container.querySelectorAll<HTMLElement>('[data-phrase-index]').forEach((e) => { e.getBoundingClientRect = () => ({ bottom: 900 }) as DOMRect; });
    layout();
    await wait(2500);
    expect(writes()).toEqual([3]);
  });

  it('an identity that cannot be trusted is neither sent nor replaced', async () => {
    const list = PLAIN.map((p) => (p.index === 3 || p.index === 9 ? { ...p, index: String(p.index) } : p));
    await open(list as any, { book: { audioStreamUrl: null }, progress: { phraseIndex: 0 } });
    click(phrase(3));
    await wait(2500);
    expect(writes()).toEqual([]);
    await scrollTo(350);
    expect(writes()).toEqual([4]); // the next phrase on the screen that has one
  });

  it('a tap on a heading means the text after it, on the last one nothing', async () => {
    await open(BOOK);
    click(phrase(7));
    await wait(2500);
    expect(writes()).toEqual([8]);
    click(phrase(11)); // followed by unmatched text
    await wait(2500);
    expect(writes()).toEqual([8, 12]);
  });

  it('a book that is only a text file can be read, and no number is invented for it', async () => {
    (global as any).fetch = jest.fn().mockResolvedValue({ text: () => Promise.resolve('uno\n\ndos') });
    await open(null, { book: { audioStreamUrl: null, textFileUrl: 't.txt' } });
    expect(container.textContent).toContain('uno');
    await scrollTo(300);
    expect(writes()).toEqual([]);
  });
});

describe('changing between reading and listening, as on mobile (I-4)', () => {
  it('the cases are the same file as on mobile, once mobile has three modes', () => {
    const other = path.resolve(__dirname, '../../../../../mobile/tests/unit/screens/transition-vectors.json');
    if (fs.existsSync(other)) expect(fs.readFileSync(other)).toEqual(fs.readFileSync(path.join(__dirname, 'transition-vectors.json')));
  });

  it.each(VECTORS.vectors)('$name', async (v) => {
    await open(BOOK);
    toggleMode();
    if (v.heard === null) {
      SimAudio.latencyMs = v.arrives === 'late' ? 1500 : 50;
      click(byText('tapWhereReading'));
    } else {
      click(byText('tapWhereReading'));
      click(phrase(v.heard));
      await wait(1200);
      if (v.from === 'audio-only') click(byText('soloAudio'));
      SimAudio.latencyMs = v.arrives === 'late' ? 1500 : 50;
    }
    const was = SimAudio.now.pos;
    if (v.arrives === 'never') SimAudio.faults.stuckAt = () => true;
    if (v.jump !== null) { click(phrase(v.jump)); if (v.heard !== null) click(byText('moveHere')); }
    if (v.to === 'text-only') toggleMode(); else click(byText('soloAudio'));
    await wait(3500);
    expect(SimAudio.now.audible).toBe(!v.silent);
    v.neverSaved.forEach((i) => expect(writes()).not.toContain(i));
    if (v.to !== 'text-only') { expect(SimAudio.now.pos).toBeGreaterThan(27); return; }
    expect(highlighted()).toEqual([]);
    SimAudio.faults.stuckAt = undefined;
    toggleMode();
    expect(byText('fromStart')).toBeDefined(); // D-3: always asked
    expect(SimAudio.now.audible).toBe(false);
    expect(Boolean(continueButton())).toBe(v.remembered);
    if (!v.remembered) return;
    click(continueButton());
    await wait(1000 + SimAudio.latencyMs);
    expect(SimAudio.now.audible).toBe(true);
    expect(SimAudio.now.pos).toBeGreaterThan(was - 0.3);
    expect(SimAudio.now.pos).toBeLessThan(was + 3);
  });
});

describe('order of progress writes (PA-I1-03)', () => {
  /** Answers progress requests by hand. */
  function holdWrites() {
    const held: Array<{ phraseIndex: number; url: string; ok: () => void; fail: () => void }> = [];
    const real = mockApi.getMockImplementation()!;
    mockApi.mockImplementation((url: string, init?: any, opts?: any) => {
      if (init?.method !== 'POST' || !url.endsWith('/progress')) return real(url, init, opts);
      return new Promise((resolve, reject) => {
        held.push({ phraseIndex: JSON.parse(init.body).phraseIndex, url, ok: () => resolve({}), fail: () => reject(new Error('offline')) });
      });
    });
    return held;
  }
  const answer = (run: () => void) => act(async () => { run(); await jest.advanceTimersByTimeAsync(0); });
  const changeBook = async (id: string) => {
    mockBook.id = id;
    await act(async () => { root.render(<ReaderPage />); });
    await wait(100);
  };

  it('a newer place waits for the request under way, and then only the newest is sent', async () => {
    await open(BOOK);
    const held = holdWrites();
    await listenFrom(8);
    await wait(2000);
    expect(held.map((h) => h.phraseIndex)).toEqual([8]);
    click(phrase(9)); click(byText('moveHere'));
    await wait(2500);
    click(phrase(3)); click(byText('moveHere')); // backward, and newest
    await wait(2500);
    expect(held).toHaveLength(1);
    await answer(held[0].ok);
    expect(held.map((h) => h.phraseIndex)).toEqual([8, 3]);
  });

  it('a failed place is sent again with the next one, or when the connection returns', async () => {
    await open(BOOK);
    const held = holdWrites();
    await listenFrom(3);
    toggleMode();
    await answer(held[0].fail);
    expect(held).toHaveLength(1);
    act(() => { window.dispatchEvent(new Event('online')); });
    expect(held.map((h) => h.phraseIndex)).toEqual([3, 3]);
  });

  it('listening to reading: what was heard is sent at once, and the new layout is not a reading movement', async () => {
    await open(BOOK);
    await listenFrom(8);
    toggleMode();
    act(() => { window.dispatchEvent(new Event('scroll')); }); // the text is laid out again
    await wait(5000);
    expect(writes()).toEqual([8]);
  });

  it('reading to listening: the place read just before is kept, and is not sent after a newer one', async () => {
    await open(BOOK);
    Element.prototype.getBoundingClientRect = function (this: Element) { return { bottom: this.getAttribute('data-phrase-index') === '5' ? 100 : 0 } as DOMRect; };
    act(() => { window.dispatchEvent(new Event('wheel')); window.dispatchEvent(new Event('scroll')); });
    await wait(350);
    await listenFrom(9);
    await wait(5000);
    const sent = writes();
    expect(sent[0]).toBe(5);
    expect(sent.slice(1).every((i) => i >= 9)).toBe(true);
    delete (Element.prototype as any).getBoundingClientRect;
  });

  it('another book: the old place goes to the old book, and nothing of it reaches the new one', async () => {
    await open(BOOK);
    const held = holdWrites();
    await listenFrom(8);
    await changeBook('b2');
    expect(SimAudio.all.filter((a) => a.audible)).toEqual([]);
    expect(shown('positionLost')).toBe(false);
    await wait(5000);
    expect(held.map((h) => [h.url, h.phraseIndex])).toEqual([['/books/b1/progress', 8]]);
    toggleMode();
    expect(resumeButton(8)).toBeUndefined();
  });

  it('another book without a map does not keep the old text', async () => {
    await open(BOOK);
    const real = mockApi.getMockImplementation()!;
    mockApi.mockImplementation((url: string, init?: any) => (url === '/books/b2/sync-map' ? Promise.reject(new Error('404')) : real(url, init)));
    await changeBook('b2');
    expect(phrase(3)).toBeNull();
  });

  it('a book change while the user is asked about a place drops the question', async () => {
    await open(BOOK, { saved: 5 });
    toggleMode();
    expect(checkButton(5)).toBeDefined();
    await changeBook('b2');
    expect(shown('placeNeedsReview')).toBe(false);
    expect(seeks()).toEqual([]);
    expect(writes()).toEqual([]);
  });

  it('another account signed in meanwhile does not receive the place', async () => {
    await open(BOOK);
    await listenFrom(8);
    localStorage.setItem('access_token', tokenFor(999999));
    leave();
    await jest.advanceTimersByTimeAsync(5000);
    expect(writes()).toEqual([]);
  });

  it('a reader that was left records nothing more', async () => {
    await open(BOOK);
    await listenFrom(8);
    leave();
    const sent = writes().length;
    await jest.advanceTimersByTimeAsync(20000);
    act(() => { window.dispatchEvent(new Event('scroll')); window.dispatchEvent(new Event('pagehide')); });
    await jest.advanceTimersByTimeAsync(5000);
    expect(writes()).toHaveLength(sent);
  });
});

describe('playback speed (PA-I1-02)', () => {
  const speeds = () => Array.from(container.querySelectorAll('[role="group"]')).find((g) =>
    [en.reader.audio.speedGroup, es.reader.audio.speedGroup].includes(g.getAttribute('aria-label') ?? ''))!.querySelectorAll('button');

  it.each(['Escucha Activa', 'audio only'])('%s: all five can be chosen, the chosen one is marked, and nothing is sought', async (view) => {
    await open(BOOK);
    await listenFrom(3);
    if (view === 'audio only') click(byText('soloAudio'));
    const before = [...seeks()];
    expect(Array.from(speeds()).map((b) => b.textContent)).toEqual(['0.75×', '1×', '1.25×', '1.5×', '2×']);
    for (let i = 4; i >= 0; i -= 1) {
      click(speeds()[i]);
      await wait(200);
      const rate = [0.75, 1, 1.25, 1.5, 2][i];
      expect(SimAudio.now.el.playbackRate).toBe(rate);
      expect(Array.from(speeds()).map((b) => b.getAttribute('aria-pressed') === 'true')).toEqual([0, 1, 2, 3, 4].map((k) => k === i));
      expect([en.reader.audio.speed(rate), es.reader.audio.speed(rate)]).toContain(speeds()[i].getAttribute('aria-label'));
      expect(localStorage.getItem('reader-speed') ?? String(rate)).toBe(String(rate));
    }
    expect(seeks()).toEqual(before);
    if (view !== 'audio only') expect(highlighted()).toHaveLength(1); // the position is still trusted
    expect(SimAudio.all).toHaveLength(1);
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
    (['positionLost', 'seekFailed', 'playbackFailed', 'placeNeedsReview', 'noSyncWarning', 'textPlaceUnconfirmed'] as const).forEach((k) => {
      expect(en.reader.audio[k]).toBeTruthy();
      expect(es.reader.audio[k]).toBeTruthy();
      expect(es.reader.audio[k]).not.toBe(en.reader.audio[k]);
    });
  });
});
