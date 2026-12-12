/**
 * NEM-027 E-1A-I1, SIMULATED mobile: the playback hook on the QUALIFIED path, which only fixtures can
 * take today, over the installed expo-av class and a fake native module.
 */
import { HookHost } from '../../../helpers/hook-host';
import { createPhraseNavigator } from '../../../../src/lib/phrase-navigation';
import type { BundleDescriptor, EligiblePosition, SavedReference } from '../../../../src/lib/playback/contracts';
import { createExpoMedia } from '../../../../src/lib/playback/expo-av-adapter';
import { playbackBundle } from '../../../../src/lib/playback/reader-playback';
import { ReaderPlayback, useReaderPlayback } from '../../../../src/lib/playback/use-reader-playback';
import { createSoundFactory, FakeNative, playContinuously } from './expo-sound';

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
let native: FakeNative;
let host: HookHost<any>;
let offers: EligiblePosition[];

async function wait(ms: number) {
  for (let t = 0; t < ms; t += 50) {
    await jest.advanceTimersByTimeAsync(50);
    await host.settle();
  }
}
async function mount(restore: SavedReference | null): Promise<ReaderPlayback> {
  const createMedia = createExpoMedia(createSoundFactory(native));
  const refreshUrl = async () => 'b.mp3';
  host = new HookHost((p: any) => useReaderPlayback(p), {
    url: 'a.mp3', bundle, navigator, mode: 'hybrid', rate: 1, skipSeconds: 15, createMedia, restore, refreshUrl,
    onEligiblePosition: (p: EligiblePosition) => offers.push(p),
  });
  await wait(600);
  return host.tree;
}
const seeks = () => native.calls.filter(([c, s]) => c === 'set' && 'positionMillis' in s).map(([, s]) => s.positionMillis / 1000);
const audible = () => [...native.players.values()].some((p) => p.shouldPlay);

beforeEach(() => {
  jest.useFakeTimers();
  native = new FakeNative('ios');
  offers = [];
});
afterEach(() => {
  host.unmount();
  jest.useRealTimers();
});

it('restores a place saved against exactly this bundle', async () => {
  const p = await mount({ descriptor: { ...DESCRIPTOR }, stream: 'audio', seconds: 7 });
  expect(seeks()).toEqual([7]);
  expect(p.snapshot).toMatchObject({ origin: 'confirmed_seek', highlight: { position: 2 } });
  expect(offers[0]).toMatchObject({ bundleId: 'B1', phraseIndex: 2, phraseSet: 'P' });
});

it('keeps a place saved against another phrase set, without following it', async () => {
  const saved: SavedReference = { descriptor: { ...DESCRIPTOR, phraseSet: 'OLD' }, stream: 'audio', seconds: 7 };
  const p = await mount(saved);
  expect(p.snapshot).toMatchObject({ state: 'RECONCILIATION_REQUIRED', historicalReference: saved });
  p.goTo(target(2), true);
  await wait(300);
  expect(seeks()).toEqual([]);
  expect(audible()).toBe(false);
});

it('a target that is not in this map is refused, and nothing starts playing from elsewhere', async () => {
  const p = await mount(null);
  p.goTo({ position: 9, phraseIndex: 9, startTime: 20 }, true);
  await wait(300);
  expect(seeks()).toEqual([]);
  expect(audible()).toBe(false);
});

it('a player that stays while the text is read never moves the reading place (I16)', async () => {
  const ticking = playContinuously(native);
  await mount(null);
  host.tree.play();
  await wait(4000);
  expect(offers.at(-1)!.streams).toContain('reading');
  offers.length = 0;
  host.update({ mode: 'text-only' });
  await wait(3000);
  clearInterval(ticking);
  expect(audible()).toBe(false);
  expect(offers.length).toBeGreaterThan(0); // where the audio stopped
  offers.forEach((o) => expect(o.streams).toEqual(['audio']));
});

it('a phrase chosen before the source is ready is carried out once it is (shared hook, I14)', async () => {
  let open!: () => void;
  native.loadGate = new Promise<void>((r) => { open = r; });
  const createMedia = createExpoMedia(createSoundFactory(native));
  host = new HookHost((p: any) => useReaderPlayback(p), {
    url: 'a.mp3', bundle, navigator, mode: 'hybrid', rate: 1, skipSeconds: 15, createMedia, restore: null, refreshUrl: async () => 'b.mp3',
    onEligiblePosition: (p: EligiblePosition) => offers.push(p),
  });
  await wait(100);
  host.tree.goTo(target(2), false);
  await wait(100);
  expect(seeks()).toEqual([]);
  open(); await wait(600);
  expect(seeks()).toEqual([6]);
});


it('release destroys the player at once, not at the next render; nothing afterwards creates or starts one (SEC-01-I2)', async () => {
  const ticking = playContinuously(native);
  try {
    const p = await mount(null);
    p.play(); await wait(1000);
    expect(audible()).toBe(true);
    host.tree.release();
    expect(native.calls.at(-1)).toEqual(['unload', 1]); // in the same call
    const after = native.calls.length;
    p.play(); p.goTo(target(2), true); p.scrub(9); p.step(1); p.playFromStart(); host.tree.toggle();
    await wait(3000);
    expect(native.players.size).toBe(0);
    expect(native.calls.slice(after).filter(([c, s]) => c === 'load' || (c === 'set' && s.shouldPlay))).toEqual([]);
    expect(host.tree.snapshot.wantsPlay).toBe(false);
  } finally {
    clearInterval(ticking);
  }
});
