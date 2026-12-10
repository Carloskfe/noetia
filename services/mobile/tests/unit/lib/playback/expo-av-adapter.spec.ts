/**
 * NEM-027 E-1A-S1: expo-av adapter over the real, installed Sound class and a fake native module
 * (see expo-sound.ts). This is not device evidence.
 */
import { createExpoMedia } from '../../../../src/lib/playback/expo-av-adapter';
import { SeekController } from '../../../../src/lib/playback/seek-controller';
import type { EligiblePosition, PlaybackBundle } from '../../../../src/lib/playback/contracts';
import { createSoundFactory, FakeNative } from './expo-sound';

const bundle: PlaybackBundle = {
  descriptor: { bundleId: 'B', assetId: 'a', assetSha256: 's', mapVersion: 'm', phraseSet: 'P', timelineId: 'T', qualifiedDurationSeconds: 60 },
  narrated: [{ position: 1, phraseIndex: 1, startTime: 2.3456 }, { position: 3, phraseIndex: 3, startTime: 20 }],
};

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const run = (ms: number) => jest.advanceTimersByTimeAsync(ms);

function adapter(native: FakeNative) {
  const events: string[] = [];
  const media = createExpoMedia(createSoundFactory(native))('https://x/a.mp3', (t) => events.push(t));
  return { media, events };
}
function controlled(native: FakeNative) {
  const offers: EligiblePosition[] = [];
  const trace: string[] = [];
  const controller = new SeekController({
    createMedia: createExpoMedia(createSoundFactory(native)),
    clock: { now: () => Date.now() / 1000, setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (h) => clearTimeout(h as any) },
    onEligiblePosition: (p) => offers.push(p),
    onTrace: (e) => trace.push(e),
  });
  return { controller, offers, trace, snap: () => controller.snapshot() };
}
/** Native playback advancing, with periodic status. */
async function playFor(native: FakeNative, key: number, ms: number) {
  for (let t = 0; t < ms; t += 250) {
    await run(250);
    const p = native.players.get(key);
    if (p?.shouldPlay && !p.buffering) p.position += 250 * p.rate;
    native.push(key);
  }
}

describe.each(['ios', 'android'] as const)('on %s', (platform) => {
  it('loads silently, then reports ready with position and duration', async () => {
    const native = new FakeNative(platform);
    const t = adapter(native);
    t.media.start();
    await run(0);
    expect(native.calls[0][1].status).toMatchObject({ shouldPlay: false });
    expect(t.events).toEqual(['ready']);
    expect([t.media.position(), t.media.duration(), t.media.paused()]).toEqual([0, 60, true]);
  });

  it('confirms a paused seek through the controller, with exact tolerance and no offset', async () => {
    const native = new FakeNative(platform);
    const t = controlled(native);
    t.controller.load('a', bundle);
    await run(10);
    t.controller.requestPhrase(bundle.narrated![0]);
    const [, command] = native.calls[native.calls.length - 1];
    expect(command).toMatchObject({ positionMillis: 2346, seekMillisToleranceBefore: 0, seekMillisToleranceAfter: 0 });
    await run(50);
    expect(t.snap().seek).toBe('pending');
    await run(450);
    expect(t.snap()).toMatchObject({ seek: 'confirmed', estimate: 2.346, highlight: { position: 1 } });
    expect(t.offers).toHaveLength(1);
  });

  it('does not take command acceptance for a landing', async () => {
    const native = new FakeNative(platform);
    native.seekMs = 1500;
    const t = controlled(native);
    t.controller.load('a', bundle);
    await run(10);
    t.controller.requestTime(30);
    await run(1400);
    expect(t.snap()).toMatchObject({ seek: 'pending', eligibility: { eligible: false } });
    await run(400);
    expect(t.snap().seek).toBe('confirmed');
  });

  it('confirms only the latest of two rapid seeks', async () => {
    const native = new FakeNative(platform);
    const t = controlled(native);
    t.controller.load('a', bundle);
    await run(10);
    t.controller.requestTime(30);
    await run(40);
    t.controller.requestTime(10);
    await run(1000);
    expect(t.offers.map((o) => o.seconds)).toEqual([10]);
    expect(native.players.size).toBe(1); // an interrupted seek is not an error
  });

  it('plays, seeks while playing, pauses, and keeps the states straight', async () => {
    const native = new FakeNative(platform);
    const t = controlled(native);
    t.controller.load('a', bundle);
    await run(10);
    t.controller.play();
    await playFor(native, 1, 3000);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', highlight: { position: 1 }, origin: 'natural_start' });
    t.controller.requestTime(20);
    await playFor(native, 1, 1000);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', seek: 'confirmed', highlight: { position: 3 }, wantsPlay: true });
    t.controller.pause();
    await run(300);
    expect(t.snap()).toMatchObject({ state: 'PAUSED', wantsPlay: false });
    expect(t.trace).not.toContain('unexplained_jump');
  });

  it('applies the rate chosen before and after loading', async () => {
    const native = new FakeNative(platform);
    const t = adapter(native);
    t.media.setRate(1.5);
    t.media.start();
    await run(0);
    t.media.setRate(2);
    await run(0);
    expect(native.calls.filter(([c, s]) => c === 'set' && s.rate).map(([, s]) => s.rate)).toEqual([1.5, 2]);
  });

  it('ends once, and stays ended', async () => {
    const native = new FakeNative(platform);
    const t = adapter(native);
    t.media.start();
    await run(0);
    await t.media.play();
    native.players.get(1).shouldPlay = false;
    native.push(1, { didJustFinish: true });
    await run(200);
    native.push(1);
    expect(t.events.filter((e) => e === 'ended')).toHaveLength(1);
    expect([t.media.ended(), t.media.paused()]).toEqual([true, true]);
    t.media.seek(0);
    expect(t.media.ended()).toBe(false);
  });

  it('detects a player that died while playing, and recovers on a new one', async () => {
    const native = new FakeNative(platform);
    const t = controlled(native);
    t.controller.load('a', bundle);
    await run(10);
    t.controller.play();
    await playFor(native, 1, 3000);
    native.kill(1);
    await run(3000); // Android says nothing; the probe has to notice
    expect(t.trace.filter((e) => e === 'recover')).toHaveLength(1);
    expect(native.players.size).toBe(1);
    expect(native.calls.filter(([c, s]) => c === 'set' && 'positionMillis' in s).map(([, s]) => s.positionMillis)).toEqual([3000]);
  });

  it('does not mistake a phone call for a dead player', async () => {
    const native = new FakeNative(platform);
    native.refusePlay = true;
    const t = controlled(native);
    t.controller.load('a', bundle);
    await run(10);
    t.controller.play();
    await run(100);
    expect(t.snap()).toMatchObject({ playBlocked: true, wantsPlay: false, recoveryAttempts: 0, state: 'READY' });
  });

  it('follows an interruption by the OS, and its automatic resume', async () => {
    const native = new FakeNative(platform);
    const t = controlled(native);
    t.controller.load('a', bundle);
    await run(10);
    t.controller.play();
    await playFor(native, 1, 500);
    native.players.get(1).interrupted = true;
    native.push(1);
    expect(t.snap()).toMatchObject({ state: 'PAUSED', wantsPlay: false });
    await run(5000);
    native.players.get(1).interrupted = false;
    native.push(1);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', wantsPlay: true });
  });

  it('reports buffering, not a pause, when data runs out', async () => {
    const native = new FakeNative(platform);
    const t = controlled(native);
    t.controller.load('a', bundle);
    await run(10);
    t.controller.play();
    await playFor(native, 1, 500);
    native.players.get(1).buffering = true;
    native.push(1);
    await run(800);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', wantsPlay: true, eligibility: { blocks: ['buffering'] } });
    await run(11000);
    expect(t.snap().state).toBe('STALLED');
    native.players.get(1).buffering = false;
    native.push(1);
    expect(t.snap().state).toBe('PLAYING');
  });

  it('unloads the old player before loading the next', async () => {
    const native = new FakeNative(platform);
    const t = controlled(native);
    t.controller.load('a', bundle);
    await run(10);
    t.controller.play();
    await run(100);
    t.controller.load('b', bundle);
    await run(100);
    expect(native.calls.filter(([c]) => c !== 'set').map(([c]) => c)).toEqual(['load', 'unload', 'load']);
    expect([...native.players.keys()]).toEqual([2]);
    expect(t.snap()).toMatchObject({ state: 'READY', estimate: 0 });
  });

  it('a source released while loading is unloaded when loading finishes', async () => {
    const native = new FakeNative(platform);
    let open: () => void = () => {};
    native.loadGate = new Promise((r) => { open = r; });
    const t = adapter(native);
    t.media.start();
    await run(0);
    expect(t.media.release()).toBeUndefined();
    open();
    await run(10);
    expect(native.players.size).toBe(0);
    expect(t.events).toEqual([]);
  });

  it('a failed load is an error, reported once', async () => {
    const native = new FakeNative(platform);
    native.failLoad = true;
    const t = adapter(native);
    t.media.start();
    await run(10);
    expect(t.events).toEqual(['error']);
  });
});

it('an unload that never answers does not block the next source', async () => {
  const native = new FakeNative('ios');
  native.unloadForSound = () => new Promise(() => {});
  const t = controlled(native);
  t.controller.load('a', bundle);
  await run(10);
  t.controller.load('b', bundle);
  await run(1900);
  expect(t.snap().state).toBe('LOADING');
  await run(200);
  expect(t.snap().state).toBe('READY');
});

it('a seek command that fails on a living player is retried by the controller, not treated as fatal', async () => {
  const native = new FakeNative('ios');
  const t = controlled(native);
  t.controller.load('a', bundle);
  await run(10);
  const real = native.setStatusForSound;
  native.setStatusForSound = jest.fn().mockRejectedValueOnce(new Error('busy')).mockImplementation(real);
  t.controller.requestTime(20);
  await run(4000);
  expect(t.snap()).toMatchObject({ seek: 'confirmed', recoveryAttempts: 0 });
});
