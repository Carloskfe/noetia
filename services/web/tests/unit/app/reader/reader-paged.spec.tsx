/**
 * NEM-027 E-1A-UAT-R1 (K-1): what the reader page saves when the page view reports a page. The page view itself is
 * tested in PagedReader.spec.tsx, and both together in real browsers; here it is replaced by a probe.
 */
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { SimAudio } from './sim-audio';

const mockApi = jest.fn();
jest.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => mockApi(...a) }));
const mockRouter = { replace: jest.fn() };
jest.mock('next/navigation', () => ({ useParams: () => ({ id: 'b1' }), useRouter: () => mockRouter }));
jest.mock('@/components/ReaderTopBar', () => ({ __esModule: true, default: (p: any) => <button data-testid="mode" onClick={p.onModeToggle} /> }));
jest.mock('@/components/ReaderTutorial', () => ({ __esModule: true, default: () => null, hasSeenReaderTutorial: () => true }));
jest.mock('@/components/AudioTutorial', () => ({ __esModule: true, default: () => null }));
jest.mock('@/lib/tutorial-flags', () => ({ hasSeenAudioTutorial: () => true }));
jest.mock('@/lib/use-reading-heartbeat', () => ({ useReadingHeartbeat: () => {} }));
const mockPaged: { props: any } = { props: null };
jest.mock('@/components/PagedReader', () => ({ __esModule: true, default: (p: any) => { mockPaged.props = p; return null; } }));

import ReaderPage from '@/app/(reader)/reader/[id]/page';

(global as any).IS_REACT_ACT_ENVIRONMENT = true;
const text = (index: unknown, over = {}) => ({ index, text: `t${index}`, type: 'text', startTime: 0, endTime: 0, ...over });
const BOOK = [text(0, { type: 'heading' }), text(1), text(2, { startTime: 3, endTime: 9 }), text('3'), text(4)];
let root: Root;
let visit = 0;
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const writes = () => mockApi.mock.calls.filter(([url, i]) => url.endsWith('/progress') && i?.method === 'POST').map(([, i]) => JSON.parse(i.body).phraseIndex);
const page = async (position: number, turned: boolean) => { act(() => mockPaged.props.onPagePhraseChange(position, turned)); await wait(2500); };

beforeEach(async () => {
  jest.useFakeTimers();
  SimAudio.install();
  localStorage.clear();
  localStorage.setItem('access_token', `h.${btoa(JSON.stringify({ sub: `10000000-0000-4000-8000-${String(visit += 1).padStart(12, '0')}` }))}.s`);
  mockApi.mockReset();
  mockApi.mockImplementation((url: string, init?: any) => {
    if (init?.method === 'POST') return Promise.resolve({});
    if (url.endsWith('/sync-map')) return Promise.resolve({ phrases: BOOK });
    if (url.endsWith('/progress')) return Promise.resolve({ phraseIndex: 0 });
    if (url.endsWith('/fragments')) return Promise.resolve([]);
    return Promise.resolve({ id: 'b1', title: 'T', author: 'A', audioStreamUrl: 'a.mp3', audioFileUrl: null, textFileUrl: null, isFree: false });
  });
  root = createRoot(document.createElement('div'));
  await act(async () => { root.render(<ReaderPage />); });
  await wait(100);
});
afterEach(() => { act(() => root.unmount()); jest.useRealTimers(); });

it('a page the user turned to is saved, with or without audio, forwards and back', async () => {
  for (const i of [1, 4, 2]) await page(i, true);
  expect(writes()).toEqual([1, 4, 2]);
});

it('a page that came with a new layout is not, also after the user has turned one', async () => {
  await page(1, false);
  expect(writes()).toEqual([]);
  await page(4, true);
  act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' })); });
  await page(1, false);
  expect(writes()).toEqual([4]);
});

it('tells the page view which phrases can be a place', () => {
  expect(BOOK.map((_, i) => mockPaged.props.canBePlace(i))).toEqual([false, true, true, false, true]);
});

it('a page turned while listening is not a reading place', async () => {
  act(() => mockPaged.props.onPhraseClick(1));
  await wait(2500);
  const before = writes();
  act(() => (root as any)._internalRoot.containerInfo.querySelector('[data-testid="mode"]').click());
  await page(4, true);
  expect(writes()).toEqual(before);
});
