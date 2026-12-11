/**
 * NEM-027 E-1A-UAT-R1: the first place the user asks for (K-2), and going back to reading while something is under
 * way (I-4). Numbers refer to the brief, section 6. Expected values come from the brief, not from the controller.
 * Mirrored on web and mobile (only import paths differ).
 */
import * as C from '../../../../src/lib/playback/seek-controller';
import type { EligiblePosition, NarratedPhrase, PlaybackBundle, SavedReference } from '../../../../src/lib/playback/contracts';
import { noticeFor } from '../../../../src/lib/playback/reader-playback';
import { EngineFaults, FakeClock, FakeEngine } from './fake-engine';

// The first phrase begins at second zero, as in most real maps.
const N: NarratedPhrase[] = [0, 4, 9, 16, 30].map((startTime, i) => ({ position: i + 1, phraseIndex: i + 1, startTime }));
const FAR = N[3];
const descriptor = { bundleId: 'B', assetId: 'a', assetSha256: 's', mapVersion: 'm', phraseSet: 'P', timelineId: 'T', qualifiedDurationSeconds: 600 };
const LEGACY: PlaybackBundle = { descriptor: null, unqualifiedDurationSeconds: 600, narrated: N };
const QUALIFIED: PlaybackBundle = { descriptor, narrated: N };
const NEVER = 1e9;

async function ready(faults: EngineFaults = {}, b = LEGACY, restore: SavedReference | null = null) {
  const clock = new FakeClock();
  const offers: EligiblePosition[] = [];
  const trace: string[] = [];
  const controller = new C.SeekController({
    clock,
    createMedia: (url, emit) => new FakeEngine(clock, url, emit, faults),
    refreshUrl: async () => 'fresh',
    onEligiblePosition: (p) => offers.push(p),
    onTrace: (e) => trace.push(e),
  });
  const heardAt: number[] = [];
  const highlighted: number[] = [];
  const engine = () => clock.engines[clock.engines.length - 1];
  const t = {
    clock, controller, offers, trace, engine, faults, heardAt, highlighted,
    snap: () => controller.snapshot(),
    /** Time passes; what can be heard and seen is written down. */
    async pass(seconds: number) {
      for (let i = 0; i < seconds * 10; i += 1) {
        await clock.advance(0.1);
        const e = engine();
        if (e.audible && !e.isSeeking && !e.starved) heardAt.push(e.pos);
        const h = controller.snapshot().highlight;
        if (h) highlighted.push(h.position);
      }
    },
    start(target: NarratedPhrase) { controller.requestPhrase(target); controller.play(); },
  };
  controller.load('first', b, restore);
  await t.pass(0.2);
  return t;
}
const silentFailure = (t: Awaited<ReturnType<typeof ready>>) => {
  expect(t.snap()).toMatchObject({ positionLost: true, retryTarget: FAR.startTime, wantsPlay: false, legitimate: null, highlight: null, eligibility: { eligible: false } });
  expect(noticeFor(t.snap())).toBe('seek-failed');
  expect(t.engine().audible).toBe(false);
  expect(t.offers).toEqual([]);
  expect(t.engine().commands).not.toContain(0);
};

describe('the first place asked for cannot be reached (K-2)', () => {
  it('(1, 2, 4, 5, 13, 14, 15) it ends in silence, at no other place, with a notice, and nothing to save', async () => {
    const t = await ready({ latency: NEVER });
    t.start(FAR);
    await t.pass(30);
    silentFailure(t);
    expect(t.engine().commands).toEqual([16, 16]); // the request and its one repetition
    expect(t.heardAt).toEqual([]);
    expect(t.highlighted).toEqual([]);
  });

  it('(1, 11) data that arrives after the failure starts nothing and confirms nothing', async () => {
    const t = await ready({ latency: 9 });
    t.start(FAR);
    await t.pass(7);
    silentFailure(t);
    await t.pass(20);
    silentFailure(t);
    expect(t.heardAt).toEqual([]);
  });

  it('play asks for exactly the same place again, and goes on from there', async () => {
    const faults: EngineFaults = { latency: NEVER };
    const t = await ready(faults);
    t.start(FAR);
    await t.pass(10);
    faults.latency = 0.05;
    t.controller.play();
    await t.pass(6);
    expect(t.engine().commands).toEqual([16, 16, 16]);
    expect(Math.min(...t.heardAt)).toBeGreaterThanOrEqual(16);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', positionLost: false, retryTarget: null, highlight: { position: FAR.position } });
    expect(noticeFor(t.snap())).toBeNull();
    expect(new Set(t.offers.map((o) => o.phraseIndex))).toEqual(new Set([FAR.phraseIndex]));
  });

  it('(12) every retry is bounded and ends the same way; none of them happens by itself', async () => {
    const t = await ready({ latency: NEVER });
    t.start(FAR);
    for (let i = 1; i <= 5; i += 1) {
      await t.pass(20);
      silentFailure(t);
      expect(t.engine().commands).toHaveLength(2 * i);
      t.controller.play();
    }
    expect(t.clock.engines).toHaveLength(1);
  });

  it('another phrase can be chosen instead, also at second zero (8)', async () => {
    const faults: EngineFaults = { latency: NEVER };
    const t = await ready(faults);
    t.start(FAR);
    await t.pass(10);
    faults.latency = 0.05;
    t.start(N[0]);
    await t.pass(2);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', positionLost: false, highlight: { position: 1 }, origin: 'confirmed_seek' });
    expect(t.offers[0]).toMatchObject({ phraseIndex: 1, origin: 'confirmed_seek' });
  });

  it('a time step counts from the place that failed, not from where the engine stands', async () => {
    const t = await ready({ latency: NEVER });
    t.start(FAR);
    await t.pass(10);
    t.engine().pos = 0;
    t.controller.skipTime(10);
    expect(t.snap().pendingTarget).toBe(26);
  });

  it('(9, 11) the source fails during the first request: the new one goes to the same place, the old one is ignored', async () => {
    const faults: EngineFaults = { latency: NEVER };
    const t = await ready(faults);
    t.start(FAR);
    await t.pass(1);
    const old = t.engine();
    faults.latency = 0.05;
    old.emit('error');
    await t.pass(3);
    (['seeking', 'seeked', 'observed', 'playing', 'ended'] as const).forEach((e) => old.emit(e));
    await t.pass(1);
    expect(t.clock.engines).toHaveLength(2);
    expect(t.engine().commands).toEqual([16]);
    expect(Math.min(...t.heardAt)).toBeGreaterThanOrEqual(16);
    expect(t.offers.every((o) => o.seconds >= 16)).toBe(true);
  });

  it('(9) the source fails after the failed request: still that place, and still silent', async () => {
    const faults: EngineFaults = { latency: NEVER };
    const t = await ready(faults);
    t.start(FAR);
    await t.pass(10);
    faults.latency = 0.05;
    t.engine().emit('error');
    await t.pass(3);
    expect(t.engine().commands).toEqual([16]);
    expect(t.heardAt).toEqual([]);
    t.controller.play();
    await t.pass(1);
    expect(Math.min(...t.heardAt)).toBeGreaterThanOrEqual(16);
  });

  it('(12) when every source fails, playback gives up, and trying again still means that place', async () => {
    const faults: EngineFaults = { latency: NEVER };
    const t = await ready(faults);
    t.start(FAR);
    await t.pass(1);
    faults.failOnLoad = true;
    t.engine().emit('error');
    await t.pass(5);
    expect(t.snap()).toMatchObject({ state: 'PLAYBACK_FAILED', wantsPlay: false, historicalReference: { seconds: 16 } });
    expect(t.offers).toEqual([]);
    Object.assign(faults, { failOnLoad: false, latency: 0.05 });
    t.controller.retry();
    await t.pass(2);
    expect(t.engine().commands).toEqual([16]);
    expect(Math.min(...t.heardAt)).toBeGreaterThanOrEqual(16);
  });

  it('after giving up, another place can be chosen, playing or not', async () => {
    const faults: EngineFaults = {};
    const t = await ready(faults);
    t.start(FAR);
    await t.pass(1);
    faults.failOnLoad = true;
    t.engine().emit('error');
    await t.pass(5);
    faults.failOnLoad = false;
    t.heardAt.length = 0;
    expect(t.controller.retry(4, false)).toBe(true);
    await t.pass(2);
    expect(t.snap()).toMatchObject({ highlight: { position: 2 }, wantsPlay: false });
    expect(t.heardAt).toEqual([]);
  });

  it('(4) a saved reference is history until it is confirmed: kept when restoring fails, and not a place to return to', async () => {
    const reference: SavedReference = { descriptor, stream: 'audio', seconds: 16 };
    const faults: EngineFaults = { latency: NEVER };
    const t = await ready(faults, QUALIFIED, reference);
    t.controller.play();
    await t.pass(10);
    expect(t.snap()).toMatchObject({ historicalReference: reference, legitimate: null, retryTarget: 16, wantsPlay: false });
    expect(t.heardAt).toEqual([]);
    t.controller.load('next', LEGACY);
    expect(t.snap().historicalReference).toEqual(reference);
  });
});

describe('what has been earned is returned to, what has not is not', () => {
  it('opening a book earns nothing and highlights nothing, although a phrase begins at zero', async () => {
    const t = await ready();
    expect(t.snap()).toMatchObject({ origin: 'natural_start', legitimate: null, highlight: null, logicalPhrase: { position: 1 } });
  });

  it('(7) playing from the beginning on request is ordinary playback', async () => {
    const t = await ready();
    t.controller.play();
    await t.pass(2);
    expect(t.engine().commands).toEqual([]);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', highlight: { position: 1 } });
    expect(t.snap().legitimate).toBeGreaterThan(1);
    expect(t.offers[0].phraseIndex).toBe(1);
  });

  it('(6) a later request that fails returns to what was really heard, and goes on', async () => {
    const faults: EngineFaults = {};
    const t = await ready(faults);
    t.controller.play();
    await t.pass(5);
    const was = t.snap().legitimate as number;
    expect(was).toBeGreaterThan(4);
    faults.latency = NEVER;
    t.controller.requestPhrase(N[4]);
    await t.pass(5);
    faults.latency = 0.05;
    await t.pass(3);
    expect(t.engine().commands).toEqual([30, 30, expect.closeTo(was, 1)]);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', highlight: { position: 2 }, positionLost: false });
    expect(t.snap().retryTarget).toBeNull();
    expect(t.snap().wantsPlay).toBe(true);
  });

  it('a source that fails before anything was heard starts again as it was: at the beginning, because nothing else was asked', async () => {
    const t = await ready();
    t.controller.play();
    t.engine().emit('error');
    await t.pass(2);
    expect(t.engine().commands).toEqual([]);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', origin: 'natural_start' });
  });

  it('the latest request wins over what was heard, also if the next source fails before it is ready', async () => {
    const faults: EngineFaults = {};
    const t = await ready(faults);
    t.controller.play();
    await t.pass(2);
    faults.latency = NEVER;
    t.controller.requestPhrase(N[4]);
    faults.failOnLoad = true;
    t.engine().emit('error');
    await t.clock.advance(0.03);
    Object.assign(faults, { failOnLoad: false, latency: 0.05 });
    await t.pass(3);
    expect(t.engine().commands).toEqual([30]);
  });
});

describe('going back to the text alone (I-4)', () => {
  async function heard(faults: EngineFaults = {}) {
    const t = await ready(faults);
    t.controller.play();
    await t.pass(5);
    return { t, was: t.snap().legitimate as number };
  }

  it('with nothing under way it only pauses', async () => {
    const { t } = await heard();
    t.controller.suspend();
    await t.pass(1);
    expect(t.snap()).toMatchObject({ state: 'PAUSED', wantsPlay: false, seek: 'none', eligibility: { eligible: true } });
    expect(t.engine().commands).toEqual([]);
  });

  it.each([['never', NEVER], ['late', 2], ['almost at once', 0.05]])('(3, 10) a jump under way is void, also when the engine gets there %s', async (_n, latency) => {
    const faults: EngineFaults = {};
    const { t, was } = await heard(faults);
    faults.latency = latency;
    t.controller.requestPhrase(N[4]);
    t.controller.suspend();
    const offers = t.offers.length;
    t.heardAt.length = 0;
    await t.pass(10);
    expect(t.snap()).toMatchObject({ seek: 'cancelled', pendingTarget: null, origin: null, highlight: null, wantsPlay: false, positionLost: false });
    expect(t.snap().legitimate).toBeCloseTo(was, 1);
    expect(t.offers).toHaveLength(offers);
    expect(t.heardAt).toEqual([]);
    expect(t.engine().commands).toEqual([30]); // no seek of its own either
  });

  it('play afterwards means where the user was, never the cancelled place', async () => {
    const { t, was } = await heard();
    t.controller.requestPhrase(N[4]);
    t.controller.suspend();
    await t.pass(1);
    t.heardAt.length = 0;
    t.controller.play();
    await t.pass(1);
    expect(t.engine().commands.at(-1)).toBeCloseTo(was, 1);
    expect(Math.max(...t.heardAt)).toBeLessThan(was + 2);
  });

  it('and where nothing was heard yet, play alone starts nothing', async () => {
    const t = await ready({ latency: 1 });
    t.start(FAR);
    t.controller.suspend();
    await t.pass(3);
    t.controller.play();
    await t.pass(2);
    expect(t.snap()).toMatchObject({ wantsPlay: false, legitimate: null });
    expect(t.heardAt).toEqual([]);
  });

  it('forgets a first place that had failed', async () => {
    const t = await ready({ latency: NEVER });
    t.start(FAR);
    await t.pass(10);
    t.controller.suspend();
    expect(t.snap()).toMatchObject({ retryTarget: null, positionLost: false });
    expect(noticeFor(t.snap())).toBeNull();
  });

  it('a source being reopened for a jump opens where the user was instead, and silently', async () => {
    const { t, was } = await heard();
    t.controller.requestPhrase(N[4]);
    t.engine().emit('error');
    t.controller.suspend();
    t.heardAt.length = 0;
    await t.pass(3);
    expect(t.engine().commands).toEqual([expect.closeTo(was, 1)]);
    expect(t.heardAt).toEqual([]);
    expect(t.offers.every((o) => o.seconds < 10)).toBe(true);
  });

  it('after giving up during a jump, trying again means where the user was', async () => {
    const faults: EngineFaults = {};
    const { t, was } = await heard(faults);
    t.controller.requestPhrase(N[4]);
    faults.failOnLoad = true;
    t.engine().emit('error');
    await t.pass(5);
    expect(t.snap().state).toBe('PLAYBACK_FAILED');
    t.controller.suspend();
    faults.failOnLoad = false;
    t.controller.retry();
    await t.pass(2);
    expect(t.engine().commands).toEqual([expect.closeTo(was, 1)]);
  });

  it('is inert after destroy', async () => {
    const t = await ready();
    t.controller.destroy();
    t.controller.suspend();
    expect(t.snap().state).toBe('DESTROYED');
    expect(t.engine().callsAfterRelease).toBe(0);
  });
});
