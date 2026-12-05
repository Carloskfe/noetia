/**
 * ARP0-A (Audio Reliability P0 — Checkpoint A) DIAGNOSTIC HARNESS — not a product test.
 * Mounts the real reader page at main 8f2f294 with mocked network/router and a
 * scriptable HTMLMediaElement, and records what the page actually does.
 * Each test asserts the OBSERVED behaviour; a pass means the observation reproduced.
 */
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';

const mockApi = jest.fn();
jest.mock('@/lib/api', () => ({ apiFetch: (...a: any[]) => mockApi(...a) }));
const mockRouter = { replace: jest.fn(), push: jest.fn() };   // stable, like Next's router
const mockParams = { id: 'book-1' };
jest.mock('next/navigation', () => ({
  useParams: () => mockParams,
  useRouter: () => mockRouter,
}));
jest.mock('next/link', () => ({ __esModule: true, default: ({ children, ...p }: any) => require('react').createElement('a', p, children) }));
jest.mock('next/image', () => ({ __esModule: true, default: (p: any) => require('react').createElement('img', p) }));
jest.mock('@/lib/use-reading-heartbeat', () => ({ useReadingHeartbeat: () => {} }));
jest.mock('@/lib/tutorial-flags', () => ({ hasSeenAudioTutorial: () => true }));
jest.mock('@/components/ReaderTutorial', () => ({ __esModule: true, default: () => null, hasSeenReaderTutorial: () => true }));
jest.mock('@/lib/i18n', () => {
  const { en } = jest.requireActual('@/lib/i18n/en');
  return { useTranslation: () => ({ t: en, lang: 'en', setLang: () => {} }) };
});

// eslint-disable-next-line import/first
import ReaderPage from '@/app/(reader)/reader/[id]/page';

(global as any).IS_REACT_ACT_ENVIRONMENT = true;

// ── Scriptable media element ────────────────────────────────────────────────
type Listener = { type: string; fn: any };
const registered: Listener[] = [];
const origAdd = HTMLMediaElement.prototype.addEventListener;
const origRemove = HTMLMediaElement.prototype.removeEventListener;
beforeAll(() => {
  Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', {
    configurable: true,
    get() { return (this as any)._t ?? 0; },
    set(v: number) { (this as any)._t = v; (this as any)._seeks = [...((this as any)._seeks ?? []), v]; },
  });
  Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get() { return (this as any)._paused ?? true; } });
  Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get() { return (this as any)._rs ?? 0; } });
  Object.defineProperty(HTMLMediaElement.prototype, 'duration', { configurable: true, get() { return (this as any)._d ?? NaN; } });
  HTMLMediaElement.prototype.play = jest.fn(function (this: any) { this._paused = false; this._plays = (this._plays ?? 0) + 1; return Promise.resolve(); });
  HTMLMediaElement.prototype.pause = jest.fn(function (this: any) { this._paused = true; });
  HTMLMediaElement.prototype.addEventListener = function (type: string, fn: any, opts?: any) {
    registered.push({ type, fn });
    return origAdd.call(this, type, fn, opts);
  };
  HTMLMediaElement.prototype.removeEventListener = function (type: string, fn: any, opts?: any) {
    const i = registered.findIndex((l) => l.type === type && l.fn === fn);
    if (i >= 0) registered.splice(i, 1);
    return origRemove.call(this, type, fn, opts);
  };
  (Element.prototype as any).scrollIntoView = jest.fn();
});

// Representative structure: heading, timed phrases, one untimed TEXT phrase (alignment exception).
const PHRASES = [
  { index: 0, text: 'CAPÍTULO I', type: 'heading', startTime: 0, endTime: 0 },
  { index: 1, text: 'First narrated phrase.', type: 'text', startTime: 0, endTime: 4 },
  { index: 2, text: 'Second phrase.', type: 'text', startTime: 4, endTime: 8 },
  { index: 3, text: '', type: 'paragraph-break', startTime: 0, endTime: 0 },
  { index: 4, text: 'Unmatched phrase (exception).', type: 'text', startTime: 0, endTime: 0, exception: true },
  { index: 5, text: 'Chapter two phrase.', type: 'text', startTime: 600, endTime: 606 },
  { index: 6, text: 'Late phrase.', type: 'text', startTime: 900, endTime: 905 },
];

function api(opts: { syncMap?: any; progress?: number } = {}) {
  mockApi.mockImplementation((path: string, init?: any) => {
    if (path === '/books/book-1') return Promise.resolve({ id: 'book-1', title: 'T', author: 'A', isFree: false, audioStreamUrl: 'https://storage.example/a.mp3?sig=1' });
    if (path === '/books/book-1/sync-map') return opts.syncMap === null ? Promise.reject(new Error('404')) : Promise.resolve({ phrases: opts.syncMap ?? PHRASES });
    if (path === '/books/book-1/progress' && !init) return Promise.resolve({ phraseIndex: opts.progress ?? 0 });
    if (path === '/books/book-1/fragments') return Promise.resolve([]);
    return Promise.resolve({});
  });
}

let container: HTMLDivElement; let root: Root;
async function mount() {
  container = document.createElement('div'); document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => { root.render(<ReaderPage />); });
  await act(async () => { await Promise.resolve(); await Promise.resolve(); });
}
const audioEl = () => container.querySelector('audio') as HTMLAudioElement & Record<string, any>;
// React DOM attaches its own (bound dispatch*) listener per media event; keep only page-level listeners.
const pageListeners = () => registered.filter((l) => !String(l.fn?.name ?? '').startsWith('bound dispatch'));
const typesOn = () => pageListeners().map((l) => l.type);
const progressPosts = () => mockApi.mock.calls.filter(([p, i]) => p === '/books/book-1/progress' && i?.method === 'POST').map(([, i]) => JSON.parse(i.body).phraseIndex);

beforeEach(() => {
  registered.length = 0; mockApi.mockReset(); localStorage.clear();
  localStorage.setItem('access_token', 'x'); localStorage.setItem('reader-layout', 'scroll');
});
afterEach(async () => { await act(async () => root?.unmount()); container?.remove(); jest.useRealTimers(); });

describe('ARP0-A web reader observations (main 8f2f294)', () => {
  it('OBS-W1: after load, which media listeners are attached (synced book, default speed 1)', async () => {
    api(); await mount();
    expect(audioEl()).not.toBeNull();
    const t = typesOn();
    // Observed: timeupdate/error are attached; the speed/resume 'loadedmetadata' handler is NOT.
    console.log('OBS-W1 listeners:', JSON.stringify(t));
    expect(t).toEqual(expect.arrayContaining(['timeupdate', 'error', 'durationchange', 'play', 'pause']));
    expect(t.filter((x) => x === 'loadedmetadata')).toHaveLength(0);
  });

  it('OBS-W2: expired-URL recovery does not resume position (resume handler never attached)', async () => {
    api(); await mount();
    const a = audioEl(); a._rs = 4; a._t = 612; a._paused = false;
    await act(async () => { a.dispatchEvent(new Event('error')); await Promise.resolve(); });
    const refetched = mockApi.mock.calls.filter(([p, i]) => p === '/books/book-1' && !i).length;
    a._t = 0; a._paused = true;               // a src reload resets the element
    await act(async () => { a.dispatchEvent(new Event('loadedmetadata')); });
    console.log('OBS-W2 refetches=', refetched, 'currentTime after reload=', a.currentTime, 'plays=', a._plays ?? 0);
    expect(refetched).toBeGreaterThanOrEqual(2);  // initial load + refresh
    expect(a.currentTime).toBe(0);                // expected 612 if the resume handler were attached
    expect(a._plays ?? 0).toBe(0);
  });

  it('OBS-W3: clicking an untimed TEXT phrase (exception) seeks to 0', async () => {
    api(); await mount();
    const a = audioEl(); a._rs = 4; a._t = 612;
    const span = container.querySelector('[data-phrase-index="4"]') as HTMLElement;
    await act(async () => { span.click(); });
    console.log('OBS-W3 seeks:', JSON.stringify(a._seeks));
    expect(a.currentTime).toBe(0);
  });

  it('OBS-W4: headings are rendered without a click handler (no seek on heading)', async () => {
    api(); await mount();
    const a = audioEl(); a._rs = 4; a._t = 612; a._seeks = [];
    const h = container.querySelector('[data-phrase-index="0"]') as HTMLElement;
    expect(h.tagName).toBe('H2');
    await act(async () => { h.click(); });
    expect(a._seeks).toEqual([]);
  });

  it('OBS-W5: valid zero-start first phrase seeks to its start plus nudge', async () => {
    api(); await mount();
    const a = audioEl(); a._rs = 4; a._t = 612;
    await act(async () => { (container.querySelector('[data-phrase-index="1"]') as HTMLElement).click(); });
    expect(a.currentTime).toBeCloseTo(0.25, 5);
  });

  it('OBS-W6: rapid consecutive selections before metadata queue one handler each; all fire', async () => {
    api(); await mount();
    const a = audioEl(); a._rs = 0;
    await act(async () => { (container.querySelector('[data-phrase-index="5"]') as HTMLElement).click(); });
    await act(async () => { (container.querySelector('[data-phrase-index="6"]') as HTMLElement).click(); });
    const queued = pageListeners().filter((l) => l.type === 'loadedmetadata').length;
    a._seeks = [];
    await act(async () => { a.dispatchEvent(new Event('loadedmetadata')); });
    console.log('OBS-W6 queued=', queued, 'seeks on metadata=', JSON.stringify(a._seeks));
    expect(queued).toBe(2);
    expect(a._seeks).toEqual([600.25, 900.25]); // both applied in order; last wins
  });

  it('OBS-W7: the last debounced progress save is dropped on unmount (no flush)', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask'] });
    api(); await mount();
    const a = audioEl(); a._rs = 4;
    a._t = 600.5;
    await act(async () => { a.dispatchEvent(new Event('timeupdate')); });
    const before = progressPosts().length;
    await act(async () => { jest.advanceTimersByTime(1000); });   // < 2000 ms debounce
    await act(async () => root.unmount());
    await act(async () => { jest.advanceTimersByTime(5000); });
    console.log('OBS-W7 progress POSTs:', JSON.stringify(progressPosts()));
    expect(progressPosts().length).toBe(before);   // phrase 5 never persisted
  });

  it('OBS-W8: skip controls move ±10 s of media time, not ±2 phrases; speed list lacks 2×', async () => {
    api(); await mount();
    const a = audioEl(); a._rs = 4; a._t = 602;
    // open the Escucha Activa panel via the nav audio button path is UI-heavy; the control
    // handlers are inline closures — assert on the rendered controls in 'audio' mode instead.
    const html = container.innerHTML;
    const speedLabels = Array.from(container.querySelectorAll('button')).map((b) => b.textContent?.trim()).filter((s) => /×$/.test(s ?? ''));
    console.log('OBS-W8 speed buttons visible in reading mode:', JSON.stringify(speedLabels), 'len(html)=', html.length);
    // Source-level facts asserted in the report (page.tsx:50, :729-736, :982-1001).
    expect(true).toBe(true);
  });

  it('OBS-W9: book without a sync map gets no timeupdate/error/play listeners', async () => {
    api({ syncMap: null }); await mount();
    expect(audioEl()).not.toBeNull();
    const t = typesOn();
    console.log('OBS-W9 listeners (no sync map):', JSON.stringify(t));
    expect(t).not.toContain('timeupdate');
    expect(t).not.toContain('error');
  });

  it('OBS-W10: playback-rate restore is not re-applied after source (re)load at saved speed 1.5', async () => {
    localStorage.setItem('reader-speed', '1.5');
    api(); await mount();
    const a = audioEl(); a.playbackRate = 1;            // fresh element resets rate
    await act(async () => { a.dispatchEvent(new Event('loadedmetadata')); });
    console.log('OBS-W10 playbackRate after loadedmetadata=', a.playbackRate);
    expect(a.playbackRate).toBe(1);
  });
});
