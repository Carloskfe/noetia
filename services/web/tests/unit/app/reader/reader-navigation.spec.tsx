/**
 * NEM-027 E-1A-NI: the real web reader page, mounted, driven by clicks.
 * Only the network, the router and decorative components are replaced. Every
 * write to audio.currentTime is recorded, so "no seek" is observed, not inferred.
 */
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';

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
jest.mock('@/lib/use-reading-heartbeat', () => ({ useReadingHeartbeat: () => {} }));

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

let container: HTMLDivElement;
let root: Root;
let seeks: number[];
let clock: number;
let paused: boolean;
let scrolled: Element[];
const play = jest.fn();

beforeEach(() => {
  jest.useFakeTimers();
  localStorage.clear();
  localStorage.setItem('access_token', 'x');
  localStorage.setItem('reader-layout', 'scroll');
  seeks = [];
  clock = 0;
  paused = true;
  scrolled = [];
  play.mockReset();
  const M = HTMLMediaElement.prototype;
  Object.defineProperty(M, 'currentTime', { configurable: true, get: () => clock, set: (v: number) => { seeks.push(v); clock = v; } });
  Object.defineProperty(M, 'paused', { configurable: true, get: () => paused });
  Object.defineProperty(M, 'readyState', { configurable: true, get: () => 1 });
  Object.defineProperty(M, 'duration', { configurable: true, get: () => 30 });
  M.play = (() => { paused = false; play(); return Promise.resolve(); }) as any;
  M.pause = () => { paused = true; };
  Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this); } as any;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  jest.useRealTimers();
});

async function open(phrases: any[] | null, saved = 0, over: object = {}) {
  mockApi.mockReset();
  mockApi.mockImplementation((url: string, init?: any) => {
    if (init?.method === 'POST') return Promise.resolve({});
    if (url.endsWith('/sync-map')) return phrases ? Promise.resolve({ phrases }) : Promise.reject(new Error('404'));
    if (url.endsWith('/progress')) return Promise.resolve({ phraseIndex: saved });
    if (url.endsWith('/fragments')) return Promise.resolve([]);
    return Promise.resolve({ id: 'b1', title: 'T', author: 'A', audioStreamUrl: 'a.mp3', audioFileUrl: null, textFileUrl: null, isFree: false, ...over });
  });
  await act(async () => { root.render(<ReaderPage />); });
  await act(async () => {});
}
const click = (el: Element | null | undefined) => {
  if (!el) throw new Error('element not found');
  act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
};
const phrase = (i: number) => container.querySelector(`[data-phrase-index="${i}"]`);
const labels = (key: 'backTwoPhrases' | 'forwardTwoPhrases' | 'rewind10' | 'forward10') => [en.reader.audio[key], es.reader.audio[key]];
const byLabel = (key: Parameters<typeof labels>[0]) =>
  Array.from(container.querySelectorAll('button')).filter((b) => labels(key).includes(b.getAttribute('aria-label') ?? ''));
const byText = (key: 'fromStart' | 'tapWhereReading' | 'soloAudio' | 'viewText' | 'moveHere' | 'createQuote' | 'openInReading' | 'goToAudio') =>
  Array.from(container.querySelectorAll('button')).find((b) => [en.reader.audio[key], es.reader.audio[key]].includes((b.textContent ?? '').trim()));
const resumeButton = (i: number) =>
  Array.from(container.querySelectorAll('button')).find((b) =>
    [en.reader.audio.continueFromPhrase(i + 1), es.reader.audio.continueFromPhrase(i + 1)].includes((b.textContent ?? '').trim()));
/** Playback reaches `t`: the element reports it, as a browser would. */
const playbackAt = (t: number) => act(() => {
  clock = t;
  container.querySelector('audio')!.dispatchEvent(new Event('timeupdate'));
});
const highlighted = () => Array.from(container.querySelectorAll('.bg-sky-300')).map((e) => Number(e.getAttribute('data-phrase-index')));
const progressWrites = () => mockApi.mock.calls.filter(([url, i]) => url.endsWith('/progress') && i?.method === 'POST').map(([, i]) => JSON.parse(i.body).phraseIndex);
const hybrid = () => click(container.querySelector('[data-testid="mode-toggle"]'));

describe('phrase selection', () => {
  it.each([
    ['narrated', 3, 15.25],
    ['unmatched resolves to the preceding narrated phrase (D-1)', 4, 15.25],
    ['heading resolves to the next narrated phrase (U-4)', 7, 21.25],
  ])('%s', async (_n, i, seconds) => {
    await open(BOOK);
    click(phrase(i));
    expect(seeks).toEqual([seconds]);
  });

  it.each([
    ['unmatched before the first narrated phrase (U-1)', 0],
    ['trailing heading (Q-N1)', 11],
  ])('%s issues no seek', async (_n, i) => {
    await open(BOOK);
    clock = 20;
    click(phrase(i));
    expect(seeks).toEqual([]);
    expect(clock).toBe(20);
  });

  it('a trailing unmatched phrase goes to the last narrated phrase, not to 0', async () => {
    await open(BOOK);
    click(phrase(12));
    expect(seeks).toEqual([27.25]);
  });

  it('a legitimate zero-second phrase is a valid target', async () => {
    await open(ZERO);
    clock = 7;
    click(phrase(1));
    expect(seeks).toEqual([0.25]);
  });

  it('an invalid canonical identity issues no seek', async () => {
    await open([n(0, 1, 3), { ...n(1, 3, 6), index: '1' }, n(2, 6, 9)]);
    click(phrase(1));
    expect(seeks).toEqual([]);
  });

  it('while playing, asks to confirm the resolved phrase, and only when there is one', async () => {
    await open(BOOK);
    paused = false;
    click(phrase(0));
    expect(byText('moveHere')).toBeUndefined();
    click(phrase(4));
    expect(seeks).toEqual([]);
    click(byText('moveHere'));
    expect(seeks).toEqual([15.25]);
  });
});

describe('hybrid transport', () => {
  it('moves two narrated phrases across the chapter boundary, both ways', async () => {
    await open(BOOK);
    hybrid();
    playbackAt(16); // phrase 3
    click(byLabel('forwardTwoPhrases')[0]);
    expect(seeks).toEqual([21.25]); // 3 -> (5) -> 8
    click(byLabel('backTwoPhrases')[0]);
    expect(seeks).toEqual([21.25, 15.25]);
  });

  it('a second press before the next timeupdate continues from the first', async () => {
    await open(BOOK);
    hybrid();
    playbackAt(13);
    click(byLabel('forwardTwoPhrases')[0]);
    click(byLabel('forwardTwoPhrases')[0]);
    expect(seeks).toEqual([18.25, 24.25]); // 2 -> 5 -> 9
  });

  it('disables each exhausted direction, and both before narration begins', async () => {
    await open(BOOK);
    hybrid();
    const state = () => [byLabel('backTwoPhrases')[0].disabled, byLabel('forwardTwoPhrases')[0].disabled];
    playbackAt(5);
    expect(state()).toEqual([true, true]);
    playbackAt(13);
    expect(state()).toEqual([true, false]);
    playbackAt(16);
    expect(state()).toEqual([false, false]);
    playbackAt(29);
    expect(state()).toEqual([false, true]);
  });

  it('highlights nothing before the first narrated phrase', async () => {
    await open(BOOK);
    hybrid();
    playbackAt(5);
    expect(highlighted()).toEqual([]);
    playbackAt(13);
    expect(highlighted()).toEqual([2]);
  });

  it('falls back to 10 s skips when nothing is narrated (P-D)', async () => {
    await open([h(0), u(1)]);
    hybrid();
    playbackAt(12);
    expect(byLabel('forwardTwoPhrases')).toEqual([]);
    click(byLabel('forward10')[0]);
    click(byLabel('rewind10')[0]);
    expect(seeks).toEqual([22, 12]);
    expect(byText('tapWhereReading')).toBeUndefined();
  });
});

describe('mode transitions', () => {
  it('hybrid -> audio-only -> hybrid switches the controls, and issues no seek itself', async () => {
    await open(BOOK);
    hybrid();
    playbackAt(16);
    click(byText('soloAudio'));
    expect(seeks).toEqual([]);
    click(byLabel('forward10')[0]); // first in the DOM: the audio-only view
    expect(seeks).toEqual([26]);
    click(byText('viewText'));
    playbackAt(26);
    click(byLabel('backTwoPhrases')[0]); // 9 -> (8) -> 5
    expect(seeks).toEqual([26, 18.25]);
  });

  it('audio-only works before narration begins', async () => {
    await open(BOOK);
    hybrid();
    click(byText('soloAudio'));
    playbackAt(1);
    click(byLabel('forward10')[0]);
    expect(seeks).toEqual([11]);
  });
});

describe('starting playback', () => {
  it.each([
    ['narrated', 5, 18.25],
    ['unmatched', 4, 15.25],
    ['heading', 7, 21.25],
  ])('resumes a saved %s phrase', async (_n, saved, seconds) => {
    await open(BOOK, saved);
    hybrid();
    click(resumeButton(saved));
    expect(seeks).toEqual([seconds]);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['past the end of the map', BOOK, 99],
    ['with nothing narrated after it', BOOK, 11],
    ['that does not match the canonical index', BOOK.map((p) => ({ ...p, index: p.index + 100 })), 5],
  ])('does not offer to resume a saved position %s', async (_n, map, saved) => {
    await open(map, saved);
    hybrid();
    expect(resumeButton(saved)).toBeUndefined();
    expect(byText('fromStart')).toBeDefined();
    expect(seeks).toEqual([]);
  });

  it('tap-to-sync keeps waiting when the tapped phrase has no target', async () => {
    await open(BOOK);
    hybrid();
    click(byText('tapWhereReading'));
    click(phrase(0));
    expect(seeks).toEqual([]);
    expect(play).not.toHaveBeenCalled();
    click(phrase(1));
    expect(seeks).toEqual([12.25]);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('"from start" still goes to 0 because the user asked for it', async () => {
    await open(BOOK);
    hybrid();
    click(byText('fromStart'));
    expect(seeks).toEqual([0]);
  });

  it('a quote marked before narration resumes in place, without a seek', async () => {
    await open(BOOK);
    hybrid();
    playbackAt(5);
    click(byText('createQuote'));
    click(byText('openInReading'));
    click(byText('goToAudio'));
    expect(seeks).toEqual([]);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('a quote marked on a phrase returns to it', async () => {
    await open(BOOK);
    hybrid();
    playbackAt(16);
    click(byText('createQuote'));
    click(byText('openInReading'));
    click(byText('goToAudio'));
    expect(seeks).toEqual([15.25]);
  });
});

describe('persistence', () => {
  it('a navigation request writes nothing; only the observed position is saved', async () => {
    await open(BOOK);
    hybrid();
    playbackAt(16);
    act(() => { jest.advanceTimersByTime(2000); });
    expect(progressWrites()).toEqual([3]);
    click(byLabel('forwardTwoPhrases')[0]); // requested 8; the engine has reported nothing yet
    act(() => { jest.advanceTimersByTime(5000); });
    expect(progressWrites()).toEqual([3]);
    playbackAt(21.5);
    act(() => { jest.advanceTimersByTime(2000); });
    expect(progressWrites()).toEqual([3, 8]);
  });
});

describe('text-only reading', () => {
  it('renders and stays usable without an audio file', async () => {
    await open(BOOK, 0, { audioStreamUrl: null });
    expect(phrase(3)).not.toBeNull();
    click(phrase(3));
    click(phrase(7));
    expect(seeks).toEqual([]);
    expect(byLabel('forwardTwoPhrases')).toEqual([]);
  });

  it('renders plain text without a sync map', async () => {
    (global as any).fetch = jest.fn().mockResolvedValue({ text: () => Promise.resolve('Plain text') });
    await open(null, 0, { audioStreamUrl: null, textFileUrl: 't.txt' });
    await act(async () => {});
    expect(container.textContent).toContain('Plain text');
  });

  it('chapter selection scrolls to the heading by canonical index, not array position', async () => {
    await open(BOOK.map((p) => ({ ...p, index: p.index + 100 })));
    click(container.querySelector('[data-testid="chapters"]'));
    const item = Array.from(container.querySelectorAll('[role="dialog"] button')).find((b) => b.textContent?.includes('h7'));
    click(item);
    expect(scrolled[scrolled.length - 1]).toBe(phrase(7));
    expect(seeks).toEqual([]);
  });
});
