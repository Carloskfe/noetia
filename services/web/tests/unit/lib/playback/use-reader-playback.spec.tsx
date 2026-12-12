/**
 * NEM-027 E-1A-I1: the playback hook on the QUALIFIED path, which only fixtures can take today: a
 * bundle with a descriptor, and a saved place that carries the identity it was saved against.
 */
import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { SimAudio } from '../../app/reader/sim-audio';
import { createPhraseNavigator } from '../../../../lib/phrase-navigation';
import type { BundleDescriptor, EligiblePosition, SavedReference } from '../../../../lib/playback/contracts';
import { noticeFor, playbackBundle } from '../../../../lib/playback/reader-playback';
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

type Mode = 'text-only' | 'hybrid' | 'audio-only';
function Probe({ restore, mode = 'hybrid' }: { restore: SavedReference | null; mode?: Mode }) {
  current = useReaderPlayback({
    url: 'a.mp3', bundle, navigator, mode, rate: 1, skipSeconds: 10, createMedia, restore,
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

const change = (mode: Mode) => act(() => root.render(<Probe restore={null} mode={mode} />));

it('a player that stays while the text is read never moves the reading place (I16)', async () => {
  await mount(null);
  act(() => current.play());
  await wait(4000);
  expect(offers.at(-1)!.streams).toContain('reading');
  offers.length = 0;
  change('text-only');
  await wait(3000);
  expect(SimAudio.now.audible).toBe(false);
  expect(offers.length).toBeGreaterThan(0); // where the audio stopped
  offers.forEach((o) => expect(o.streams).toEqual(['audio']));
});

it('after giving up, a phrase, a time or the beginning is a new start there', async () => {
  for (const [choose, seconds] of [
    [() => current.goTo(target(3), true), 12], [() => { current.scrub(7); current.play(); }, 7], [() => current.playFromStart(), 0],
  ] as Array<[() => void, number]>) {
    SimAudio.install();
    root = createRoot(document.createElement('div'));
    await mount(null);
    act(() => current.goTo(target(2), true));
    await wait(500);
    SimAudio.faults.failOnLoad = true;
    act(() => SimAudio.now.fire('error'));
    await wait(3000);
    expect(current.snapshot.state).toBe('PLAYBACK_FAILED');
    SimAudio.faults.failOnLoad = false;
    act(choose);
    await wait(600);
    expect(SimAudio.now.seeks).toEqual([seconds]);
    expect(SimAudio.now.audible).toBe(true);
    act(() => root.unmount());
  }
  root = createRoot(document.createElement('div'));
});

it('a place chosen while the source could not be opened is where play begins, never the start of the book', async () => {
  SimAudio.faults.failOnLoad = true;
  act(() => root.render(<Probe restore={null} />));
  act(() => current.goTo(target(3), true));
  await wait(3000);
  expect(current.snapshot.state).toBe('PLAYBACK_FAILED');
  SimAudio.faults.failOnLoad = false;
  const heard: number[] = [];
  act(() => current.play());
  for (let i = 0; i < 20; i += 1) { await wait(50); if (SimAudio.now.audible && !SimAudio.now.seeking) heard.push(SimAudio.now.pos); }
  expect(heard.length).toBeGreaterThan(0);
  expect(Math.min(...heard)).toBeGreaterThanOrEqual(12);
});

it('says nothing before there is a source', () => {
  expect(noticeFor({ ...({} as any), state: 'IDLE', synchronization: 'unavailable' })).toBeNull();
});

it('release destroys the player at once, not at the next render; nothing afterwards creates or starts one (SEC-01-I2)', async () => {
  await mount(null);
  act(() => current.play()); await wait(500);
  expect(SimAudio.now.audible).toBe(true);
  const created = SimAudio.all.length;
  const p = current;
  p.release(); // outside act: nothing is rendered in between
  expect(SimAudio.now.audible).toBe(false);
  act(() => { p.play(); p.goTo(target(2), true); p.scrub(9); p.step(1); p.playFromStart(); p.toggle(); });
  await wait(3000);
  expect(SimAudio.all.length).toBe(created);
  expect(SimAudio.all.some((a) => !a.paused)).toBe(false);
  expect(current.snapshot.wantsPlay).toBe(false);
  expect(current.snapshot.sourceReady).toBe(false);
});
