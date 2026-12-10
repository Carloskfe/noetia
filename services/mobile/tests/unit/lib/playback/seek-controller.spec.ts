/**
 * NEM-027 E-1A-S1: seek controller, logical guarantees on a fake engine. Scenarios and expected values
 * come from the E-1A-R2 specification and the mission brief, not from running the controller.
 * Mirrored on web and mobile (only import paths differ).
 */
import * as fs from 'fs';
import * as path from 'path';
import * as C from '../../../../src/lib/playback/seek-controller';
import { EligiblePosition, NarratedPhrase, PLAYBACK_RATES, PlaybackBundle, SavedReference } from '../../../../src/lib/playback/contracts';
import { EngineFaults, FakeClock, FakeEngine } from './fake-engine';

const REPO = path.resolve(__dirname, '../../../../../..');

// Narrated: 2 s, 4 s, 7 s, 9.5 s. Canonical indexes deliberately differ from array positions.
const N: NarratedPhrase[] = [
  { position: 2, phraseIndex: 102, startTime: 2 },
  { position: 4, phraseIndex: 104, startTime: 4 },
  { position: 5, phraseIndex: 105, startTime: 7 },
  { position: 6, phraseIndex: 106, startTime: 9.5 },
];
const bundle = (over: Partial<PlaybackBundle['descriptor']> = {}, narrated: PlaybackBundle['narrated'] = N): PlaybackBundle => ({
  descriptor: {
    bundleId: 'B1', assetId: 'a1', assetSha256: 's'.repeat(64), mapVersion: 'm1', phraseSet: 'P1',
    timelineId: 'T1', qualifiedDurationSeconds: 600, ...over,
  },
  narrated,
});
const saved = (seconds: number, over = {}): SavedReference => ({ descriptor: bundle(over).descriptor, stream: 'audio', seconds });

type Offer = EligiblePosition & { trigger: string };

function setup(options: Partial<C.SeekControllerOptions> = {}, plan: EngineFaults[] = []) {
  const clock = new FakeClock();
  const offers: Offer[] = [];
  const trace: Array<[string, any]> = [];
  const controller = new C.SeekController({
    clock,
    createMedia: (url, emit) => new FakeEngine(clock, url, emit, plan[clock.engines.length] ?? plan[plan.length - 1] ?? {}),
    onEligiblePosition: (p, trigger) => offers.push({ ...p, trigger }),
    onTrace: (e, d) => trace.push([e, d]),
    ...options,
  });
  const engine = () => clock.engines[clock.engines.length - 1];
  const traced = (name: string) => trace.filter(([e]) => e === name);
  return { clock, offers, trace, traced, controller, engine, snap: () => controller.snapshot() };
}
async function ready(options: Partial<C.SeekControllerOptions> = {}, plan: EngineFaults[] = [], b = bundle()) {
  const t = setup(options, plan);
  t.controller.load('a.mp3', b);
  await t.clock.advance(0.1);
  return t;
}
/** At most one audible engine, and the controller never touches a released one. */
function assertSingleOwner(clock: FakeClock) {
  const audible = clock.engines.filter((e) => e.audible);
  expect(audible.length).toBeLessThanOrEqual(1);
  if (audible.length) expect(audible[0]).toBe(clock.engines[clock.engines.length - 1]);
  clock.engines.forEach((e) => expect(e.callsAfterRelease).toBe(0));
  clock.engines.slice(0, -1).forEach((e) => expect(e.released).toBe(true));
}

describe('mirrored files', () => {
  it.each(['contracts.ts', 'compatibility.ts', 'seek-controller.ts'])('%s is byte-identical', (f) => {
    const a = fs.readFileSync(path.join(REPO, 'services/web/lib/playback', f));
    expect(a.equals(fs.readFileSync(path.join(REPO, 'services/mobile/src/lib/playback', f)))).toBe(true);
  });
});

describe('continuous playback without a seek', () => {
  it('is ready at the start, with nothing sought and nothing eligible', async () => {
    const t = await ready();
    expect(t.snap()).toMatchObject({
      state: 'READY', sourceReady: true, enginePosition: 0, seek: 'none', origin: 'natural_start',
      accuracy: 'unqualified', eligibility: { eligible: false, blocks: ['no_progress_yet'] },
    });
    expect(t.engine().commands).toEqual([]);
    expect(t.offers).toEqual([]);
  });

  it('highlights nothing before the first narrated phrase, then follows natural transitions', async () => {
    const t = await ready();
    t.controller.play();
    const at: Array<number | null> = [];
    for (const until of [1, 2.7, 5, 8, 10.5]) {
      await t.clock.advance(until - (t.clock.time - 0.1));
      at.push(t.snap().highlight?.position ?? null);
    }
    expect(at).toEqual([null, 2, 4, 5, 6]);
    expect(t.engine().commands).toEqual([]);
    const early = t.offers.filter((o) => o.seconds < 2);
    expect(early.length).toBeGreaterThan(0);
    early.forEach((o) => expect(o).toMatchObject({ phraseIndex: null, phraseSet: null, streams: ['audio'] }));
    expect(t.offers.map((o) => o.phraseIndex)).toEqual(expect.arrayContaining([102, 104, 105, 106]));
  });

  it('pauses, offers once, and stays still', async () => {
    const t = await ready();
    t.controller.play();
    await t.clock.advance(3);
    t.controller.pause();
    await t.clock.advance(0.1);
    const count = t.offers.length;
    const { estimate } = t.snap();
    expect(t.offers[count - 1].trigger).toBe('paused');
    await t.clock.advance(10);
    expect(t.snap()).toMatchObject({ state: 'PAUSED', estimate });
    expect(t.offers).toHaveLength(count);
    expect(t.clock.pendingTimers).toBe(0);
  });

  it('freezes during buffering, reports a long stall, and resumes without a false jump', async () => {
    const t = await ready();
    t.controller.play();
    await t.clock.advance(2.8);
    t.engine().starved = true;
    await t.clock.advance(0.7);
    const before = t.snap();
    expect(before).toMatchObject({ synchronization: 'uncertain', eligibility: { blocks: ['buffering'] }, highlight: { position: 2 } });
    const count = t.offers.length;
    await t.clock.advance(C.BUFFER_TIMEOUT_S + 0.3);
    expect(t.snap()).toMatchObject({ state: 'STALLED', highlight: { position: 2 } });
    expect(t.offers).toHaveLength(count);
    t.engine().starved = false;
    await t.clock.advance(0.6);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', eligibility: { eligible: true } });
    expect(t.traced('unexplained_jump')).toEqual([]);
  });

  it.each(PLAYBACK_RATES.map((r) => [r]))('plays at %s× without rescaling targets or false jumps', async (rate) => {
    const t = await ready();
    t.controller.setRate(rate);
    t.controller.play();
    await t.clock.advance(4.05);
    expect(t.snap().estimate).toBeGreaterThan(4 * rate - 0.6 * rate);
    expect(t.traced('unexplained_jump')).toEqual([]);
    t.controller.requestTime(100);
    expect(t.engine().commands).toEqual([100]);
    await t.clock.advance(0.5);
    expect(t.snap().seek).toBe('confirmed');
  });

  it('rejects an unsupported rate', async () => {
    const t = await ready();
    expect(() => t.controller.setRate(3)).toThrow(RangeError);
  });

  it('ends, offers the end, and restarts only when asked', async () => {
    const t = await ready({}, [{ duration: 12 }], bundle({ qualifiedDurationSeconds: 12 }));
    t.controller.play();
    await t.clock.advance(13);
    expect(t.snap()).toMatchObject({ state: 'ENDED', wantsPlay: false });
    expect(t.offers[t.offers.length - 1]).toMatchObject({ seconds: 12, phraseIndex: 106 });
    await t.clock.advance(5);
    expect(t.engine().commands).toEqual([]);
    t.controller.play();
    await t.clock.advance(1);
    expect(t.engine().commands).toEqual([0]);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', origin: 'confirmed_seek' });
  });

  it('an engine that claims to have no data while it plays is not believed (found in WebKit)', async () => {
    const t = await ready();
    t.engine().stalled = () => !t.engine().isPaused;
    t.controller.play();
    await t.clock.advance(5);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', highlight: { position: 4 }, eligibility: { eligible: true } });
    expect(t.offers.map((o) => o.phraseIndex)).toContain(104);
  });

  it('a landing without data is not offered until the audio moves', async () => {
    const t = await ready();
    t.controller.play();
    await t.clock.advance(1);
    const e = t.engine();
    const n = t.offers.length;
    t.controller.requestTime(50);
    await t.clock.advance(0.05);
    e.isSeeking = false; // claims to have landed
    e.emit('seeked');
    e.starved = true;
    await t.clock.advance(3);
    expect(t.offers).toHaveLength(n);
    e.starved = false;
    await t.clock.advance(1);
    expect(t.offers[t.offers.length - 1].seconds).toBeGreaterThan(49.9);
  });

  it('notices an engine that runs out of data without any event (found in Firefox)', async () => {
    const t = await ready();
    t.controller.play();
    await t.clock.advance(2.8);
    const e = t.engine();
    (e as any).emit = () => {}; // no waiting, no timeupdate
    e.stalled = () => false; // and it claims to have data
    e.starved = true;
    await t.clock.advance(0.7);
    expect(t.snap().eligibility.eligible).toBe(true); // an ordinary gap between samples
    await t.clock.advance(0.8);
    expect(t.snap().eligibility.blocks).toEqual(['buffering']);
    await t.clock.advance(C.BUFFER_TIMEOUT_S);
    expect(t.snap().state).toBe('STALLED');
    e.starved = false;
    await t.clock.advance(0.5);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', eligibility: { eligible: true } });
  });

  it('play after a paused seek to the end starts again (found in Chromium)', async () => {
    const t = await ready({}, [{ duration: 12 }], bundle({ qualifiedDurationSeconds: 12 }));
    t.controller.requestTime(12);
    await t.clock.advance(0.5);
    expect(t.snap().state).toBe('PAUSED');
    t.controller.play();
    await t.clock.advance(1);
    expect(t.engine().commands).toEqual([12, 0]);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', seek: 'confirmed' });
  });

  it('a short engine duration is not mistaken for the end of the book', async () => {
    const t = await ready({}, [{ duration: 60 }]);
    t.controller.requestTime(60);
    await t.clock.advance(0.5);
    t.controller.play();
    await t.clock.advance(0.1);
    expect(t.engine().commands).toEqual([60]);
  });

  it('does not flag statuses delivered in a burst after the app was busy', async () => {
    const t = await ready();
    t.controller.setRate(2);
    t.controller.play();
    await t.clock.advance(1);
    const e = t.engine();
    const from = e.pos;
    e.starved = false;
    e.step = () => {}; // events held back while 3 s pass
    await t.clock.advance(3);
    for (let i = 1; i <= 6; i++) {
      e.pos = from + i;
      e.emit('observed');
    }
    expect(t.traced('unexplained_jump')).toEqual([]);
    expect(t.snap().estimate).toBeCloseTo(from + 6);
  });

  it('plays audio only, inventing nothing, when synchronization is unavailable', async () => {
    const t = await ready({}, [], bundle({}, null));
    t.controller.play();
    await t.clock.advance(11);
    expect(t.snap()).toMatchObject({ synchronization: 'unavailable', highlight: null, state: 'PLAYING' });
    expect(t.offers.length).toBeGreaterThan(1);
    t.offers.forEach((o) => expect(o).toMatchObject({ streams: ['audio'], phraseIndex: null, phraseSet: null }));
  });

  it.each([
    ['fractional index', { position: 2, phraseIndex: 1.5, startTime: 2 }],
    ['NaN start', { position: 2, phraseIndex: 1, startTime: NaN }],
    ['negative position', { position: -1, phraseIndex: 1, startTime: 2 }],
  ])('treats a malformed timeline (%s) as no synchronization', async (_n, p) => {
    const t = await ready({}, [], bundle({}, [p]));
    expect(t.snap().synchronization).toBe('unavailable');
  });

  it('never moves the reading stream in audio-only mode (PD-5)', async () => {
    const t = await ready({ mode: 'audio-only' });
    t.controller.play();
    await t.clock.advance(5);
    t.controller.requestTime(8);
    await t.clock.advance(0.5);
    expect(t.offers.length).toBeGreaterThan(2);
    t.offers.forEach((o) => expect(o.streams).toEqual(['audio']));
  });
});

describe('seek confirmation', () => {
  it('commands the exact target and confirms after settling', async () => {
    const t = await ready();
    expect(t.controller.requestPhrase(N[2])).toEqual({ accepted: true, request: 1 });
    expect(t.engine().commands).toEqual([7]);
    expect(t.snap()).toMatchObject({ seek: 'pending', pendingTarget: 7, pendingPhrase: N[2], eligibility: { eligible: false } });
    await t.clock.advance(0.1);
    expect(t.snap().seek).toBe('pending'); // engine says done; the settle window is still open
    await t.clock.advance(0.2);
    expect(t.snap()).toMatchObject({ seek: 'confirmed', pendingPhrase: null, estimate: 7, origin: 'confirmed_seek', accuracy: 'unqualified', highlight: { position: 5 } });
    expect(t.offers).toEqual([expect.objectContaining({ seconds: 7, phraseIndex: 105, phraseSet: 'P1', streams: ['reading', 'audio'], trigger: 'confirmed' })]);
  });

  it('a zero-second target is an ordinary target', async () => {
    const t = await ready();
    t.controller.requestTime(50);
    await t.clock.advance(0.5);
    t.controller.requestTime(0);
    await t.clock.advance(0.5);
    expect(t.snap()).toMatchObject({ seek: 'confirmed', estimate: 0, highlight: null });
  });

  it('keeps the last legitimate highlight while uncertain (UX-1)', async () => {
    const t = await ready({}, [{ latency: 1 }]);
    t.controller.play();
    await t.clock.advance(2.8);
    t.controller.requestTime(9.6);
    await t.clock.advance(0.5);
    expect(t.snap()).toMatchObject({ synchronization: 'uncertain', highlight: { position: 2 } });
  });

  it('a pending seek alone makes an otherwise eligible position ineligible', async () => {
    const t = await ready({}, [{ latency: 1 }]);
    t.controller.play();
    await t.clock.advance(2);
    expect(t.snap().eligibility).toEqual({ eligible: true, blocks: [] });
    t.controller.requestTime(30);
    expect(t.snap().eligibility).toEqual({ eligible: false, blocks: ['seek_pending'] });
    expect(t.controller.eligiblePosition()).toBeNull();
  });

  it('only the latest of several rapid requests is confirmed', async () => {
    const t = await ready({}, [{ latency: 0.2 }]);
    t.controller.requestTime(100);
    await t.clock.advance(0.05);
    t.controller.requestTime(200);
    await t.clock.advance(0.05);
    t.controller.requestTime(50);
    await t.clock.advance(1);
    expect(t.traced('confirmed').map(([, d]) => d.id)).toEqual([3]);
    expect(t.offers.map((o) => o.seconds)).toEqual([50]);
  });

  it.each([['forward', 10, 300], ['backward', 300, 10], ['repeated', 20, 20], ['near-identical', 20, 20.05]])(
    '%s seeks end at the last target', async (_n, first, second) => {
      const t = await ready();
      t.controller.requestTime(first);
      await t.clock.advance(0.5);
      t.controller.requestTime(second);
      await t.clock.advance(0.5);
      expect(t.snap()).toMatchObject({ seek: 'confirmed', estimate: second });
    },
  );

  it('near-identical requests in flight never confirm the older one', async () => {
    const t = await ready({}, [{ latency: 0.2 }]);
    t.controller.requestTime(20);
    await t.clock.advance(0.1);
    t.controller.requestTime(20.05);
    await t.clock.advance(1);
    expect(t.traced('confirmed').map(([, d]) => d.id)).toEqual([2]);
    expect(t.snap().estimate).toBe(20.05);
  });

  it('continuous observations never confirm a seek', async () => {
    const t = await ready({}, [{ dropSeeked: true }]);
    t.controller.play();
    await t.clock.advance(1);
    t.controller.requestTime(1.3);
    await t.clock.advance(2);
    expect(t.traced('observation_during_seek').length).toBeGreaterThan(0);
    expect(t.snap().seek).toBe('pending');
    await t.clock.advance(2 * C.CONFIRM_TIMEOUT_S);
    // Q-S1-3: one bounded retry, then one return to where the user was, itself retried once.
    expect(t.snap()).toMatchObject({ seek: 'pending', origin: null });
    const [, , back] = t.engine().commands;
    expect(back).toBeLessThan(1.1);
    expect(t.offers.some((o) => o.trigger === 'confirmed')).toBe(false);
    const n = t.offers.length;
    await t.clock.advance(20);
    expect(t.snap()).toMatchObject({ seek: 'unconfirmed', state: 'SEEK_UNCONFIRMED', synchronization: 'unavailable', positionLost: true, highlight: null });
    expect(t.engine().commands).toEqual([1.3, 1.3, back, back]);
    expect(t.offers).toHaveLength(n);
  });

  it('a landing elsewhere is never confirmed', async () => {
    const t = await ready({}, [{ landing: (x) => x + 0.2 }]);
    t.controller.requestTime(30);
    await t.clock.advance(10);
    expect(t.traced('landing_mismatch').length).toBeGreaterThan(0);
    await t.clock.advance(10);
    expect(t.snap()).toMatchObject({ seek: 'unconfirmed', estimate: 0, positionLost: true });
    expect(t.offers).toEqual([]);
  });

  it('confirms a playing seek whose events a busy page handled late', async () => {
    const t = await ready();
    t.controller.play();
    await t.clock.advance(1);
    t.controller.requestTime(30);
    const e = t.engine();
    const emit = e.emit;
    const held: string[] = [];
    (e as any).emit = (type: string) => held.push(type);
    await t.clock.advance(0.6); // lands at once, plays on; the page is blocked
    (e as any).emit = emit;
    held.forEach((type) => emit(type as any));
    await t.clock.advance(0.3);
    expect(t.snap().seek).toBe('confirmed');
    expect(e.commands).toEqual([30]);
  });

  it('a seeked without our own seeking is ignored', async () => {
    const t = await ready({}, [{ dropSeeked: true, latency: 5 }]);
    t.controller.requestTime(30);
    t.engine().emit('seeked');
    expect(t.traced('seeked_before_own_seeking')).toHaveLength(1);
  });

  it('duplicated events change nothing', async () => {
    const t = await ready({}, [{ duplicateEvents: true }]);
    t.controller.requestTime(30);
    await t.clock.advance(0.5);
    expect(t.offers).toHaveLength(1);
    expect(t.snap()).toMatchObject({ seek: 'confirmed', estimate: 30 });
  });

  it('confirms near the end of the file even if playback finishes first', async () => {
    const t = await ready({}, [{ duration: 12 }], bundle({ qualifiedDurationSeconds: 12 }));
    t.controller.play();
    await t.clock.advance(1);
    t.controller.requestTime(11.88);
    await t.clock.advance(2);
    expect(t.snap()).toMatchObject({ seek: 'confirmed', state: 'ENDED' });
    expect(t.engine().commands).toEqual([11.88]);
  });

  it('clamps to the qualified duration, and never to a shorter engine duration', async () => {
    const t = await ready({}, [{ duration: 60 }]); // stale header: one chapter
    t.controller.requestTime(9999);
    expect(t.engine().commands).toEqual([600]);
    await t.clock.advance(10);
    // The engine stopped at 60, which is not where the user went, so it returned to the start. Nobody
    // had listened there, so it must not count as progress and overwrite a saved position.
    expect(t.engine().commands).toEqual([600, 600, 0]);
    expect(t.snap()).toMatchObject({ seek: 'confirmed', estimate: 0, origin: 'natural_start', eligibility: { eligible: false } });
    expect(t.offers).toEqual([]);
  });

  it.each([[NaN], [Infinity], ['5' as any], [undefined as any], [null as any]])('refuses the target %p', async (x) => {
    const t = await ready();
    expect(t.controller.requestTime(x)).toEqual({ accepted: false, reason: 'invalid_target' });
    expect(t.engine().commands).toEqual([]);
  });

  it('refuses requests before the source is ready', () => {
    const t = setup();
    expect(t.controller.requestTime(5)).toEqual({ accepted: false, reason: 'not_ready' });
    t.controller.load('a.mp3', bundle());
    expect(t.controller.requestTime(5)).toEqual({ accepted: false, reason: 'not_ready' });
  });

  it('refuses a phrase that is not in the loaded map while its text is shown', async () => {
    const t = await ready();
    expect(t.controller.requestPhrase({ ...N[0], phraseIndex: 2 })).toEqual({ accepted: false, reason: 'invalid_target' });
  });

  it('a landing a few milliseconds short still belongs to the requested phrase', async () => {
    const t = await ready({}, [{ landing: (x) => x - 0.02 }]);
    t.controller.requestPhrase(N[2]);
    await t.clock.advance(0.5);
    expect(t.snap()).toMatchObject({ estimate: 6.98, highlight: { position: 5 } });
    t.controller.requestTime(7); // a time request gets no such association
    await t.clock.advance(0.5);
    expect(t.snap()).toMatchObject({ estimate: 6.98, highlight: { position: 4 } });
  });

  it('time skips add up while one is in flight', async () => {
    const t = await ready({}, [{ latency: 0.3 }]);
    t.controller.requestTime(100);
    await t.clock.advance(1);
    t.controller.skipTime(10);
    t.controller.skipTime(10);
    t.controller.skipTime(-500);
    expect(t.engine().commands.slice(1)).toEqual([110, 120, 0]);
  });
});

describe('external movement', () => {
  it('an external seek makes the position unverified until a controller seek', async () => {
    const t = await ready();
    t.controller.play();
    await t.clock.advance(3);
    t.engine().externalSeek(200);
    await t.clock.advance(0.5);
    const n = t.offers.length;
    expect(t.snap()).toMatchObject({ origin: null, highlight: null, state: 'PLAYING', synchronization: 'uncertain' });
    await t.clock.advance(6);
    expect(t.offers).toHaveLength(n);
    t.controller.requestTime(50, 'external');
    await t.clock.advance(0.5);
    expect(t.snap()).toMatchObject({ origin: 'confirmed_seek', seek: 'confirmed' });
  });

  it('an external seek while paused is not trusted either', async () => {
    const t = await ready();
    t.controller.requestTime(20);
    await t.clock.advance(0.5);
    const n = t.offers.length;
    t.engine().externalSeek(25);
    await t.clock.advance(0.2);
    t.engine().emit('observed');
    expect(t.snap()).toMatchObject({ origin: null, highlight: null, estimate: 20, eligibility: { blocks: ['position_unverified'] } });
    expect(t.offers).toHaveLength(n);
  });

  it.each([[40], [-2]])('an unexplained jump of %s s is not trusted', async (by) => {
    const t = await ready();
    t.controller.play();
    await t.clock.advance(3);
    t.engine().pos += by;
    await t.clock.advance(0.5);
    expect(t.traced('unexplained_jump')).toHaveLength(1);
    expect(t.snap().eligibility.blocks).toContain('position_unverified');
  });

  it('follows play and pause issued outside the controller', async () => {
    const t = await ready();
    void t.engine().play();
    await t.clock.advance(1);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', wantsPlay: true });
    t.engine().pause();
    await t.clock.advance(0.1);
    expect(t.snap()).toMatchObject({ state: 'PAUSED', wantsPlay: false });
  });

  it('a late pause event does not undo a newer play', async () => {
    const t = await ready();
    t.controller.play();
    await t.clock.advance(1);
    t.controller.pause();
    t.controller.play();
    const n = t.offers.length;
    await t.clock.advance(0.02); // the pause event has arrived; `playing` has not
    expect(t.snap()).toMatchObject({ state: 'PLAYING', wantsPlay: true });
    expect(t.offers).toHaveLength(n);
    await t.clock.advance(1);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', wantsPlay: true });
  });
});

describe('P-E: mode changes during a pending seek', () => {
  const stray: NarratedPhrase = { position: 99, phraseIndex: 99, startTime: 300 };

  it('keeps a compatible phrase request, and then offers audio only', async () => {
    const t = await ready({}, [{ latency: 0.3 }]);
    t.controller.requestPhrase(N[1]);
    expect(t.controller.setMode('audio-only')).toBe('retained');
    await t.clock.advance(1);
    expect(t.snap()).toMatchObject({ seek: 'confirmed', estimate: 4 });
    expect(t.offers[0].streams).toEqual(['audio']);
  });

  it('keeps a time request, and the latest one only', async () => {
    const t = await ready({ mode: 'audio-only' }, [{ latency: 0.3 }]);
    t.controller.requestTime(100);
    t.controller.requestTime(8);
    expect(t.controller.setMode('hybrid')).toBe('retained');
    await t.clock.advance(1);
    expect(t.snap()).toMatchObject({ seek: 'confirmed', estimate: 8, highlight: { position: 5 } });
  });

  it('reports no pending request', async () => {
    const t = await ready();
    expect(t.controller.setMode('audio-only')).toBe('unchanged');
    expect(t.controller.setMode('audio-only')).toBe('unchanged');
  });

  it('cancels an incompatible request and returns to the last legitimate position by itself', async () => {
    const t = await ready({ mode: 'audio-only' }, [{ latency: 0.3 }]);
    t.controller.play();
    await t.clock.advance(5);
    const legitimate = t.snap().estimate as number;
    const n = t.offers.length;
    t.controller.requestPhrase(stray);
    await t.clock.advance(0.1);
    expect(t.controller.setMode('hybrid')).toBe('cancelled');
    expect(t.snap()).toMatchObject({ origin: null, eligibility: { eligible: false }, pendingTarget: legitimate });
    await t.clock.advance(1);
    expect(t.snap()).toMatchObject({ seek: 'confirmed', origin: 'confirmed_seek', state: 'PLAYING' });
    expect(t.snap().highlight?.position).toBe(4);
    expect(t.engine().commands).toEqual([300, legitimate]);
    t.offers.slice(n).forEach((o) => expect(o.seconds).toBeLessThan(10));
  });

  it('a recovery that fails is bounded, and releases the highlight instead of freezing', async () => {
    const t = await ready({ mode: 'audio-only' }, [{ dropSeeked: true }]);
    t.controller.play();
    await t.clock.advance(3);
    t.controller.requestPhrase(stray);
    t.controller.setMode('hybrid');
    await t.clock.advance(20);
    expect(t.snap()).toMatchObject({ seek: 'unconfirmed', highlight: null, origin: null, pendingTarget: null });
    expect(t.engine().commands).toHaveLength(3); // 300, then back, then one retry
    expect(t.engine().audible).toBe(true);
    expect(t.offers.some((o) => o.seconds > 100)).toBe(false);
  });

  it('makes no recovery seek when nothing was ever legitimate', async () => {
    const t = setup({ mode: 'audio-only' });
    t.controller.load('a.mp3', bundle());
    await t.clock.advance(0.1);
    (t.controller as any).lastLegitimate = null;
    t.controller.requestPhrase(stray);
    t.controller.setMode('hybrid');
    await t.clock.advance(1);
    expect(t.engine().commands).toEqual([300]);
    expect(t.snap()).toMatchObject({ seek: 'cancelled', origin: null });
  });
});

describe('ownership', () => {
  it('replacing a playing source silences it first', async () => {
    const t = await ready();
    t.controller.play();
    await t.clock.advance(2.8);
    t.controller.load('b.mp3', bundle({ bundleId: 'B2' }));
    assertSingleOwner(t.clock);
    await t.clock.advance(1);
    expect(t.snap()).toMatchObject({ state: 'READY', estimate: 0, highlight: null, wantsPlay: false, seek: 'none' });
    expect(t.snap().historicalReference).toMatchObject({ descriptor: { bundleId: 'B1' } });
    expect(t.snap().historicalReference?.seconds).toBeGreaterThan(2);
  });

  it('does not start the new source until the old one is silent', async () => {
    const t = await ready({}, [{ releaseAfter: 0.5 }, {}]);
    t.controller.load('b.mp3', bundle());
    await t.clock.advance(0.3);
    expect(t.engine().started).toBe(false);
    await t.clock.advance(0.4);
    expect(t.snap().state).toBe('READY');
  });

  it('never starts a source that was itself replaced while waiting', async () => {
    const t = await ready({}, [{ releaseAfter: 0.5 }, {}, {}]);
    t.controller.load('b.mp3', bundle());
    t.controller.load('c.mp3', bundle());
    await t.clock.advance(1);
    expect(t.clock.engines.map((e) => e.started)).toEqual([true, false, true]);
    assertSingleOwner(t.clock);
  });

  it('ignores everything a replaced engine says', async () => {
    const t = await ready();
    t.controller.play();
    await t.clock.advance(1);
    const old = t.engine();
    t.controller.load('b.mp3', bundle());
    await t.clock.advance(0.2);
    const before = t.snap();
    (['ready', 'seeking', 'seeked', 'observed', 'playing', 'waiting', 'paused', 'ended', 'error'] as const).forEach((e) => old.emit(e));
    expect(t.snap()).toEqual(before);
    expect(t.traced('stale_event').length).toBeGreaterThanOrEqual(9);
  });

  it('a pending play on a replaced source cannot start the new one', async () => {
    const t = await ready();
    t.controller.play();
    t.controller.load('b.mp3', bundle());
    await t.clock.advance(1);
    expect(t.traced('stale_play_rejection')).toHaveLength(1);
    expect(t.clock.engines.some((e) => e.audible)).toBe(false);
  });

  it('replacing the source drops a pending seek', async () => {
    const t = await ready({}, [{ latency: 1 }]);
    t.controller.requestTime(100);
    t.controller.load('b.mp3', bundle());
    await t.clock.advance(2);
    expect(t.snap()).toMatchObject({ seek: 'none', pendingTarget: null });
    expect(t.offers).toEqual([]);
  });

  it('plays once ready when play was pressed while loading', async () => {
    const t = setup();
    t.controller.load('a.mp3', bundle());
    t.controller.play();
    await t.clock.advance(0.5);
    expect(t.snap().state).toBe('PLAYING');
  });

  it('is inert after destroy', async () => {
    const t = await ready({}, [{ latency: 1 }]);
    t.controller.play();
    t.controller.requestTime(50);
    t.controller.destroy();
    t.controller.destroy();
    await t.clock.advance(3);
    expect(t.snap()).toMatchObject({ state: 'DESTROYED', highlight: null });
    expect(t.controller.requestTime(5)).toEqual({ accepted: false, reason: 'destroyed' });
    expect(t.controller.load('x', bundle())).toBe(false);
    t.controller.play();
    expect(t.clock.engines).toHaveLength(1);
    expect(t.clock.pendingTimers).toBe(0);
    assertSingleOwner(t.clock);
  });

  it('reports a refused play as needing a gesture, without retrying', async () => {
    const t = await ready({}, [{ refusePlay: 'NotAllowedError' }]);
    t.controller.play();
    await t.clock.advance(1);
    expect(t.snap()).toMatchObject({ playBlocked: true, wantsPlay: false, state: 'READY' });
  });
});

describe('recovery', () => {
  it('resumes playing from where the user legitimately was', async () => {
    const t = await ready();
    t.controller.play();
    await t.clock.advance(5);
    const was = t.snap().estimate as number;
    t.engine().emit('error');
    await t.clock.advance(1);
    expect(t.clock.engines).toHaveLength(2);
    expect(t.engine().commands).toEqual([was]);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', origin: 'confirmed_seek' });
    assertSingleOwner(t.clock);
  });

  it('keeps the latest intent when the source fails during a seek', async () => {
    const t = await ready({}, [{ latency: 1 }, {}]);
    t.controller.requestTime(250);
    t.engine().emit('error');
    await t.clock.advance(1);
    expect(t.engine().commands).toEqual([250]);
  });

  it('keeps a saved position when the source fails before it could be restored', async () => {
    const t = setup({}, [{ failOnLoad: true }, {}]);
    t.controller.load('a.mp3', bundle(), saved(120));
    await t.clock.advance(1);
    expect(t.snap()).toMatchObject({ seek: 'confirmed', estimate: 120 });
  });

  it('does not recover to an unverified position', async () => {
    const t = await ready();
    t.controller.requestTime(20);
    await t.clock.advance(0.5);
    t.engine().externalSeek(400);
    await t.clock.advance(0.5);
    t.engine().emit('error');
    await t.clock.advance(0.5);
    expect(t.engine().commands).toEqual([20]);
  });

  it('gives up after three attempts, silently and without losing the position', async () => {
    const t = setup({}, [{ failOnLoad: true }]);
    t.controller.load('a.mp3', bundle(), saved(77));
    t.controller.play();
    await t.clock.advance(5);
    expect(t.clock.engines).toHaveLength(1 + C.MAX_RECOVERIES);
    expect(t.snap()).toMatchObject({ state: 'PLAYBACK_FAILED', wantsPlay: false, highlight: null, historicalReference: { seconds: 77 } });
    expect(t.controller.requestTime(1)).toEqual({ accepted: false, reason: 'playback_failed' });
    t.controller.play();
    expect(t.clock.engines.every((e) => e.released)).toBe(true);
    expect(t.offers).toEqual([]);
  });

  it('is bounded even when every attempt lands and then fails', async () => {
    const t = await ready();
    t.controller.play();
    await t.clock.advance(6);
    for (let i = 0; i < 10 && t.snap().state !== 'PLAYBACK_FAILED'; i++) {
      t.engine().emit('error');
      await t.clock.advance(1);
    }
    expect(t.clock.engines).toHaveLength(1 + C.MAX_RECOVERIES);
  });

  it('forgives earlier failures after sustained playback', async () => {
    const t = await ready();
    t.controller.play();
    await t.clock.advance(1);
    t.engine().emit('error');
    await t.clock.advance(8);
    expect(t.snap().recoveryAttempts).toBe(0);
  });

  it('can be loaded again after giving up', async () => {
    const t = setup({}, [{ failOnLoad: true }, { failOnLoad: true }, { failOnLoad: true }, { failOnLoad: true }, {}]);
    t.controller.load('a.mp3', bundle());
    await t.clock.advance(1);
    expect(t.snap().state).toBe('PLAYBACK_FAILED');
    t.controller.load('a.mp3', bundle());
    await t.clock.advance(1);
    expect(t.snap().state).toBe('READY');
  });

  it('uses a refreshed URL, and the old one when refreshing fails', async () => {
    const refreshUrl = jest.fn().mockResolvedValueOnce('fresh.mp3').mockRejectedValueOnce(new Error('offline'));
    const t = await ready({ refreshUrl });
    t.controller.play();
    await t.clock.advance(1);
    t.engine().emit('error');
    await t.clock.advance(1);
    expect(t.engine().url).toBe('fresh.mp3');
    expect(t.snap().state).toBe('PLAYING');
    t.engine().emit('error');
    await t.clock.advance(1);
    expect(t.engine().url).toBe('fresh.mp3');
  });

  it('ignores a refreshed URL that arrives after the source was replaced', async () => {
    let deliver: (u: string) => void = () => {};
    const t = await ready({ refreshUrl: () => new Promise((r) => { deliver = r; }) });
    t.engine().emit('error');
    t.controller.load('b.mp3', bundle());
    deliver('late.mp3');
    await t.clock.advance(1);
    expect(t.engine().url).toBe('b.mp3');
  });
});

describe('restoring a saved position', () => {
  it('restores in the same bundle, and only then plays', async () => {
    const t = setup({}, [{ latency: 0.3 }]);
    t.controller.load('a.mp3', bundle(), saved(120));
    t.controller.play();
    await t.clock.advance(0.2);
    t.controller.play();
    expect(t.engine().audible).toBe(false);
    await t.clock.advance(1);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', origin: 'confirmed_seek' });
    expect(t.engine().commands).toEqual([120]);
  });

  it('requires reconciliation for another bundle: no seek, no sound, reference kept', async () => {
    const t = setup();
    const ref = saved(120, { bundleId: 'OLD' });
    t.controller.load('a.mp3', bundle(), ref);
    t.controller.play();
    await t.clock.advance(1);
    expect(t.snap()).toMatchObject({ state: 'RECONCILIATION_REQUIRED', wantsPlay: false, highlight: null });
    expect(t.snap().historicalReference).toBe(ref);
    expect(t.engine().commands).toEqual([]);
    expect(t.controller.requestTime(5)).toEqual({ accepted: false, reason: 'reconciliation_required' });
    t.controller.play();
    expect(t.engine().audible).toBe(false);
    expect(t.offers).toEqual([]);
  });
});

describe('bounded return after a failed seek (Q-S1-3)', () => {
  it('goes back by itself, keeps playing, and offers nothing from the failed target', async () => {
    const t = await ready({}, [{ landing: (x) => (x > 100 ? x + 1 : x) }]);
    t.controller.play();
    await t.clock.advance(5);
    t.controller.requestTime(300);
    expect(t.snap().highlight?.position).toBe(4); // UX-1
    await t.clock.advance(8);
    expect(t.snap()).toMatchObject({ seek: 'confirmed', origin: 'confirmed_seek', state: 'PLAYING', positionLost: false });
    expect(t.offers.every((o) => o.seconds < 20)).toBe(true);
  });

  it('recovers from a lost position with the next confirmed seek', async () => {
    const plan: EngineFaults = { dropSeeked: true };
    const t = await ready({}, [plan]);
    t.controller.requestTime(50);
    await t.clock.advance(20);
    expect(t.snap().positionLost).toBe(true);
    plan.dropSeeked = false;
    t.controller.requestPhrase(N[1]);
    await t.clock.advance(1);
    expect(t.snap()).toMatchObject({ positionLost: false, synchronization: 'available', highlight: { position: 4 } });
  });

  it('a source error on an unheard start does not turn the start into progress', async () => {
    const t = await ready();
    t.engine().emit('error');
    await t.clock.advance(1);
    expect(t.snap()).toMatchObject({ origin: 'natural_start', eligibility: { blocks: ['no_progress_yet'] } });
    expect(t.offers).toEqual([]);
  });
});

describe('logical position for stepping', () => {
  it('counts the request in flight, whatever kind it is', async () => {
    const t = await ready({}, [{ latency: 0.5 }]);
    expect(t.snap().logicalPhrase).toBeNull();
    t.controller.requestPhrase(N[1]);
    expect(t.snap().logicalPhrase).toEqual(N[1]);
    t.controller.requestTime(8);
    expect(t.snap().logicalPhrase?.position).toBe(5);
    t.controller.requestTime(1);
    expect(t.snap().logicalPhrase).toBeNull(); // before narration
  });

  it('stops counting a cancelled request at once', async () => {
    const t = await ready({ mode: 'audio-only' }, [{ latency: 0.5 }]);
    t.controller.play();
    await t.clock.advance(5);
    t.controller.requestPhrase({ position: 99, phraseIndex: 99, startTime: 300 });
    t.controller.setMode('hybrid');
    expect(t.snap().logicalPhrase?.position).toBe(4);
  });
});

describe('legacy playback without a descriptor', () => {
  const legacy: PlaybackBundle = { descriptor: null, narrated: N, unqualifiedDurationSeconds: 500 };

  it('plays and seeks, and labels what it offers as unbound', async () => {
    const t = await ready({}, [{ duration: 60 }], legacy);
    expect(t.snap().durationSeconds).toBe(500); // not the one-chapter header
    t.controller.requestPhrase(N[2]);
    await t.clock.advance(0.5);
    expect(t.offers[0]).toMatchObject({ phraseIndex: 105, phraseSet: null, bundleId: null, accuracy: 'unqualified' });
  });

  it('recovers within the session, but restores nothing saved earlier', async () => {
    const t = await ready({}, [], legacy);
    t.controller.requestTime(40);
    await t.clock.advance(0.5);
    t.engine().emit('error');
    await t.clock.advance(1);
    expect(t.snap()).toMatchObject({ estimate: 40, origin: 'confirmed_seek' });
    t.controller.load('b', legacy, { descriptor: null, stream: 'audio', seconds: 40 });
    await t.clock.advance(1);
    expect(t.snap()).toMatchObject({ state: 'RECONCILIATION_REQUIRED', historicalReference: { seconds: 40 } });
    expect(t.engine().commands).toEqual([]);
  });

  it('playing on past a wrong length does not restart the book', async () => {
    const t = await ready({}, [{ duration: 600 }], { descriptor: null, narrated: null });
    t.controller.requestTime(590);
    await t.clock.advance(0.5);
    t.engine().duration = () => 60; // the header turns out to describe one chapter
    t.controller.play();
    await t.clock.advance(1);
    expect(t.engine().commands).toEqual([590]);
  });

  it('does not clamp when no length is known', async () => {
    const t = await ready({}, [{ duration: NaN }], { descriptor: null, narrated: null });
    expect(t.snap().durationSeconds).toBe(0);
    t.controller.requestTime(70);
    expect(t.engine().commands).toEqual([70]);
  });
});

describe('a narrated phrase without a safe identity', () => {
  it('is highlighted but never associated with a position', async () => {
    const t = await ready({}, [], bundle({}, [N[0], { position: 4, phraseIndex: null, startTime: 4 }]));
    t.controller.requestTime(5);
    await t.clock.advance(0.5);
    expect(t.snap().highlight?.position).toBe(4);
    expect(t.offers[0]).toMatchObject({ streams: ['audio'], phraseIndex: null, phraseSet: null });
  });
});

describe('retry after giving up', () => {
  it('starts again from where playback was lost, only when asked', async () => {
    const plan: EngineFaults = {};
    const t = await ready({}, [plan]);
    t.controller.play();
    await t.clock.advance(6);
    expect(t.controller.retry()).toBe(false);
    const was = t.snap().estimate as number;
    plan.failOnLoad = true;
    t.engine().emit('error');
    await t.clock.advance(2);
    expect(t.snap().state).toBe('PLAYBACK_FAILED');
    plan.failOnLoad = false;
    expect(t.controller.retry()).toBe(true);
    await t.clock.advance(1);
    expect(t.snap()).toMatchObject({ state: 'PLAYING', wantsPlay: true });
    expect(t.engine().commands).toEqual([was]);
  });
});

describe('randomized operations', () => {
  it('never breaks ownership, order or eligibility over 100 seeds', async () => {
    for (let seed = 1; seed <= 100; seed++) {
      let s = seed;
      const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
      const t = setup({}, [{ latency: rnd() < 0.5 ? 0.05 : 0.3, duplicateEvents: rnd() < 0.3, dropSeeked: rnd() < 0.1 }]);
      t.controller.load('0', bundle());
      for (let k = 0; k < 30; k++) {
        const a = rnd();
        if (a < 0.25) t.controller.requestTime(rnd() * 600);
        else if (a < 0.35) t.controller.requestPhrase(N[Math.floor(rnd() * 4)]);
        else if (a < 0.5) t.controller.play();
        else if (a < 0.58) t.controller.pause();
        else if (a < 0.68) t.controller.load(String(k), bundle(), rnd() < 0.5 ? saved(rnd() * 500) : null);
        else if (a < 0.74) t.engine().emit('error');
        else if (a < 0.8) t.controller.setMode(rnd() < 0.5 ? 'hybrid' : 'audio-only');
        else if (a < 0.85) t.engine().starved = !t.engine().starved;
        else if (a < 0.88 && !t.engine().released) t.engine().externalSeek(rnd() * 600);
        else if (a < 0.885) t.controller.destroy();
        const before = t.offers.length;
        const wasPending = t.snap().pendingTarget !== null;
        await t.clock.advance([0.03, 0.1, 0.4][Math.floor(rnd() * 3)]);
        assertSingleOwner(t.clock);
        const now = t.snap();
        if (wasPending && now.pendingTarget !== null && now.seek === 'pending' && t.offers.length > before) {
          expect(t.offers.slice(before).some((o) => o.trigger === 'confirmed')).toBe(true);
        }
        if (now.origin === null) expect(now.eligibility.eligible).toBe(false);
        if (['LOADING', 'RECONCILIATION_REQUIRED', 'PLAYBACK_FAILED', 'DESTROYED'].includes(now.state)) expect(now.highlight).toBeNull();
      }
      const ids = t.traced('confirmed').map(([, d]) => d.id);
      expect(ids).toEqual([...ids].sort((x, y) => x - y));
      t.controller.destroy();
      await t.clock.advance(0.2);
      expect(t.clock.engines.every((e) => !e.audible)).toBe(true);
    }
  });
});
