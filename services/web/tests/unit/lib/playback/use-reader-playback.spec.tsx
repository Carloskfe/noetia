/**
 * NEM-027 E-1A-I1: the playback hook on the QUALIFIED path, which only fixtures can take today: a
 * bundle with a descriptor, and a saved place that carries the identity it was saved against.
 */
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { SimAudio } from '../../app/reader/sim-audio';
import { createPhraseNavigator } from '../../../../lib/phrase-navigation';
import type { BundleDescriptor, EligiblePosition, SavedReference } from '../../../../lib/playback/contracts';
import { assessSavedPlace, noticeFor, playbackBundle } from '../../../../lib/playback/reader-playback';
import { ReaderPlayback, useReaderPlayback } from '../../../../lib/playback/use-reader-playback';
import { createWebMedia } from '../../../../lib/playback/web-media-adapter';

(global as any).IS_REACT_ACT_ENVIRONMENT = true;

const DESCRIPTOR: BundleDescriptor = {
  bundleId: 'B1', assetId: 'a', assetSha256: 's', mapVersion: 'm', phraseSet: 'P', timelineId: 'T', qualifiedDurationSeconds: 30,
};
const PHRASES = [
  { index: 0, type: 'heading', startTime: 0, endTime: 0 },
  { index: 1, startTime: 2, endTime: 6 },
  { index: 2, startTime: 6, endTime: 12 },
  { index: 3, startTime: 12, endTime: 30 },
];
const navigator = createPhraseNavigator(PHRASES);
const target = (position: number) => ({ position, phraseIndex: position, startTime: PHRASES[position].startTime });

const bundle = playbackBundle(navigator, PHRASES, DESCRIPTOR);
const createMedia = createWebMedia();

let root: Root;
let current: ReaderPlayback;
let offers: EligiblePosition[];
const wait = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

function Probe({ restore }: { restore: SavedReference | null }) {
  current = useReaderPlayback({
    url: 'a.mp3', bundle, navigator, mode: 'hybrid', rate: 1, skipSeconds: 10, createMedia, restore,
    refreshUrl: async () => 'b.mp3', onEligiblePosition: (p) => offers.push(p),
  });
  return null;
}
async function mount(restore: SavedReference | null) {
  act(() => root.render(<Probe restore={restore} />));
  await wait(500);
}

beforeEach(() => {
  jest.useFakeTimers();
  SimAudio.install();
  offers = [];
  root = createRoot(document.createElement('div'));
});
afterEach(() => {
  act(() => root.unmount());
  jest.useRealTimers();
});

it('restores a place saved against exactly this bundle, and names its phrase set', async () => {
  await mount({ descriptor: { ...DESCRIPTOR }, stream: 'audio', seconds: 7 });
  expect(SimAudio.now.seeks).toEqual([7]);
  expect(current.snapshot).toMatchObject({ origin: 'confirmed_seek', highlight: { position: 2 }, accuracy: 'unqualified' });
  expect(offers[0]).toMatchObject({ bundleId: 'B1', phraseIndex: 2, phraseSet: 'P' });
});

it.each([
  ['another bundle', { ...DESCRIPTOR, bundleId: 'OLD' }],
  ['another phrase set', { ...DESCRIPTOR, phraseSet: 'OLD' }],
  ['no identity at all', null],
])('a place saved against %s is kept, not followed, and nothing starts playing instead', async (_n, descriptor) => {
  const saved: SavedReference = { descriptor, stream: 'audio', seconds: 7 };
  await mount(saved);
  expect(current.snapshot.state).toBe('RECONCILIATION_REQUIRED');
  expect(current.snapshot.historicalReference).toBe(saved);
  act(() => current.goTo(target(2), true));
  act(() => current.play());
  await wait(500);
  expect(SimAudio.now.seeks).toEqual([]);
  expect(SimAudio.now.audible).toBe(false);
  expect(offers).toEqual([]);
});

it('a target that is not in this map is refused, and nothing starts playing from elsewhere', async () => {
  await mount(null);
  act(() => current.goTo({ position: 9, phraseIndex: 9, startTime: 20 }, true));
  await wait(500);
  expect(SimAudio.now.seeks).toEqual([]);
  expect(SimAudio.now.audible).toBe(false);
});

it('assesses saved places', () => {
  const at = (saved: number, savedAt: any, map: any) => assessSavedPlace(navigator, saved, savedAt, map);
  expect(at(0, 'x', 'x')).toBe('none');
  expect(at(2, '2026-01-02', '2026-01-01')).toBe('ready');
  expect(at(2, '2026-01-01', '2026-01-01')).toBe('ready');
  expect(at(2, '2026-01-01', '2026-01-02')).toBe('review');
  expect(at(2, undefined, '2026-01-02')).toBe('review');
  expect(at(2, '2026-01-01', null)).toBe('review');
  expect(at(2, 'this-visit', null)).toBe('ready');
  expect(at(9, '2026-01-02', '2026-01-01')).toBe('lost');
});

it('says nothing before there is a source', () => {
  expect(noticeFor({ ...({} as any), state: 'IDLE', synchronization: 'unavailable' })).toBeNull();
});
