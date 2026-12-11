// In-page scenarios for engine-qualify.mjs. Expected values come from the mission brief, section 11.
import * as C from './seek-controller.js';
import { bindMediaSession, createWebMedia } from './web-media-adapter.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Phrases every 2 s from 3 s on, so 0-3 s is before narration. Canonical index = position + 100.
const PHRASES = Array.from({ length: 28 }, (_, i) => ({ position: i + 1, phraseIndex: i + 101, startTime: 3 + i * 2 }));
const bundle = (over = {}, narrated = PHRASES) => ({
  descriptor: { bundleId: 'B1', assetId: 'a', assetSha256: 's', mapVersion: 'm', phraseSet: 'P', timelineId: 'T', qualifiedDurationSeconds: 60, ...over },
  narrated,
});
let ids = 0;
const url = (file, q = '') => `/${file}?id=${++ids}${q}`;

function rig(options = {}) {
  const elements = [];
  const offers = [];
  const trace = [];
  const t0 = performance.now();
  const controller = new C.SeekController({
    createMedia: createWebMedia(() => {
      const a = new Audio();
      a.volume = 0.01;
      elements.push(a);
      for (const n of ['loadedmetadata', 'seeking', 'seeked', 'playing', 'waiting', 'pause', 'ended', 'error', 'emptied', 'stalled']) {
        a.addEventListener(n, () => trace.push([Math.round(performance.now() - t0), `el${elements.indexOf(a)}:${n}`, a.currentTime]));
      }
      return a;
    }),
    onEligiblePosition: (p, trigger) => offers.push({ ...p, trigger }),
    onTrace: (e, d) => trace.push([Math.round(performance.now() - t0), e, d]),
    ...options,
  });
  const snap = () => controller.snapshot();
  const until = async (test, ms = 8000) => {
    const end = performance.now() + ms;
    while (performance.now() < end) {
      if (test(snap())) return true;
      await sleep(20);
    }
    return false;
  };
  const el = () => elements[elements.length - 1];
  const traced = (n) => trace.filter(([, e]) => e === n);
  const silentOld = () => elements.slice(0, -1).every((a) => a.paused && !a.hasAttribute('src'));
  return { controller, elements, offers, trace, traced, snap, until, el, silentOld };
}
async function opened(options, file = 'tone60.mp3', b = bundle(), q = '') {
  const r = rig(options);
  r.controller.load(url(file, q), b);
  r.isReady = await r.until((s) => s.sourceReady);
  return r;
}
const near = (a, b, tol = C.LANDING_TOLERANCE_S) => Math.abs(a - b) <= tol;

export const scenarios = {
  async '01 fresh playback without an initial seek'(ok) {
    const r = await opened();
    ok('ready', r.isReady);
    ok('nothing eligible before progress', r.offers.length === 0 && !r.snap().eligibility.eligible, r.snap().eligibility);
    r.controller.play();
    ok('progresses', await r.until((s) => s.estimate > 1.5), r.snap().estimate);
    ok('no highlight before the first narrated phrase', r.snap().highlight === null, r.snap().highlight);
    ok('natural origin, eligible, no seek issued', r.snap().origin === 'natural_start' && r.snap().eligibility.eligible && r.traced('request').length === 0, r.snap());
    ok('early positions carry no phrase', r.offers.length > 0 && r.offers.every((o) => o.phraseIndex === null && o.streams.length === 1), r.offers);
    return r;
  },
  async '02 natural progression and pause'(ok) {
    const r = await opened();
    r.controller.play();
    ok('first phrase', await r.until((s) => s.highlight?.position === 1));
    ok('next phrase', await r.until((s) => s.highlight?.position === 2));
    r.controller.pause();
    ok('paused', await r.until((s) => s.state === 'PAUSED'), r.snap().state);
    const n = r.offers.length;
    const at = r.snap().estimate;
    await sleep(1500);
    ok('still while paused', r.offers.length === n && r.snap().estimate === at);
    r.controller.play();
    ok('resumes', await r.until((s) => s.state === 'PLAYING' && s.estimate > at + 0.5), r.snap());
    ok('no false jump', r.traced('unexplained_jump').length === 0);
    return r;
  },
  async '03 rapidly superseded seeks'(ok) {
    const r = await opened();
    r.controller.play();
    await r.until((s) => s.estimate > 0.5);
    for (const t of [40, 10, 50, 20]) { r.controller.requestTime(t); await sleep(15); }
    ok('confirmed', await r.until((s) => s.seek === 'confirmed'));
    ok('only the last request', r.traced('confirmed').length === 1 && r.traced('confirmed')[0][2].target === 20, r.traced('confirmed'));
    ok('no other position offered', r.offers.every((o) => o.seconds < 22), r.offers.map((o) => o.seconds));
    r.controller.requestTime(30); r.controller.requestTime(35); r.controller.requestTime(33); // same task
    ok('same-task burst', await r.until((s) => s.seek === 'confirmed') && near(r.traced('confirmed')[1][2].target, 33), r.traced('confirmed'));
    return r;
  },
  async '04 nearby, repeated, forward and backward targets'(ok) {
    const r = await opened();
    for (const t of [20, 20, 20.05, 19.97, 45, 5]) {
      r.controller.requestTime(t);
      const done = await r.until((s) => s.seek !== 'pending', 4000);
      ok(`confirmed ${t}`, done && r.snap().seek === 'confirmed' && near(r.snap().estimate, t), [r.snap().seek, r.snap().estimate]);
    }
    r.controller.requestTime(30); await sleep(5); r.controller.requestTime(30.04);
    ok('in-flight neighbours confirm the newer', await r.until((s) => s.seek === 'confirmed') && r.traced('confirmed').at(-1)[2].target === 30.04, r.traced('confirmed').at(-1));
    ok('no retry was needed', r.traced('reissue').length === 0);
    return r;
  },
  async '05 events delayed by a blocked page'(ok) {
    const r = await opened();
    r.controller.play();
    await r.until((s) => s.estimate > 0.5);
    r.controller.requestTime(25);
    const block = performance.now() + 700;
    while (performance.now() < block); // events queue up meanwhile
    ok('confirmed', await r.until((s) => s.seek === 'confirmed', 2500), r.snap());
    ok('without a retry', r.traced('reissue').length === 0, r.traced('landing_mismatch'));
    const again = performance.now() + 1500;
    while (performance.now() < again);
    await sleep(700);
    ok('no false jump after a long block', r.traced('unexplained_jump').length === 0, r.traced('unexplained_jump'));
    return r;
  },
  async '06 source replacement during playback'(ok) {
    const r = await opened();
    r.controller.play();
    await r.until((s) => s.estimate > 1);
    const old = r.el();
    r.controller.load(url('tone60.mp3'), bundle({ bundleId: 'B2' }));
    ok('old element silent and detached at once', old.paused && !old.hasAttribute('src') && r.silentOld());
    ok('new source ready', await r.until((s) => s.sourceReady));
    ok('fresh state', r.snap().estimate === 0 && r.snap().seek === 'none' && !r.snap().wantsPlay, r.snap());
    const before = old.currentTime;
    await sleep(800);
    ok('old element does not advance', old.currentTime === before && old.paused);
    ok('old position kept as history', r.snap().historicalReference?.descriptor.bundleId === 'B1' && r.snap().historicalReference.seconds > 0.5);
    return r;
  },
  async '07 source replacement during a pending seek'(ok) {
    const r = await opened();
    r.controller.requestTime(50);
    r.controller.load(url('tone60.mp3'), bundle({ bundleId: 'B2' }));
    await r.until((s) => s.sourceReady);
    await sleep(800);
    ok('request dropped', r.snap().seek === 'none' && r.traced('confirmed').length === 0 && r.offers.length === 0, r.snap());
    ok('old element silent', r.silentOld());
    return r;
  },
  async '08 source replacement during a pending play'(ok) {
    const r = await opened();
    r.controller.play();
    r.controller.load(url('tone60.mp3'), bundle({ bundleId: 'B2' }));
    await r.until((s) => s.sourceReady);
    await sleep(800);
    ok('nothing plays', r.elements.every((a) => a.paused) && r.snap().state === 'READY', r.snap().state);
    ok('stale promise ignored', r.traced('stale_play_rejection').length + r.traced('stale_play_resolution').length === 1, r.trace.slice(-8));
    return r;
  },
  async '09a buffering and recovery'(ok) {
    const r = await opened({}, 'tone60.wav', bundle(), '&stallAt=500000&stallMs=10000'); // data stops after about 5.7 s of WAV
    r.controller.play();
    const stalled = await r.until((s) => s.eligibility.blocks.includes('buffering') && s.estimate > 3, 15000);
    ok('buffering seen', stalled, r.snap());
    const held = r.snap().highlight?.position;
    const n = r.offers.length;
    await sleep(300);
    ok('highlight held, nothing offered', r.snap().highlight?.position === held && r.offers.length === n);
    ok('resumes', await r.until((s) => s.eligibility.eligible && s.estimate > 7, 12000), r.snap());
    ok('no false jump', r.traced('unexplained_jump').length === 0);
    return r;
  },
  async '09b recovery exhaustion'(ok) {
    const r = rig();
    r.controller.load(url('tone60.mp3', '&fail=1'), bundle());
    r.controller.play();
    ok('gives up', await r.until((s) => s.state === 'PLAYBACK_FAILED', 20000), r.snap().state);
    ok('bounded', r.elements.length === 1 + C.MAX_RECOVERIES, r.elements.length);
    ok('all released', r.elements.every((a) => a.paused && !a.hasAttribute('src')));
    const n = r.elements.length;
    await sleep(1000);
    ok('stays stopped', r.elements.length === n);
    return r;
  },
  async '09c recovery resumes at the legitimate position'(ok) {
    const r = await opened();
    r.controller.play();
    await r.until((s) => s.estimate > 3.5);
    const was = r.snap().estimate;
    r.el().dispatchEvent(new Event('error')); // synthetic trigger, real replacement element
    ok('resumes playing', await r.until((s) => s.state === 'PLAYING' && s.origin === 'confirmed_seek'), r.snap());
    ok('from where the user was', r.snap().estimate >= was - 0.1 && r.snap().estimate < was + 1.5, [was, r.snap().estimate]);
    ok('old element silent', r.silentOld());
    return r;
  },
  async '10 disposal'(ok) {
    const r = await opened();
    const id = new URL(r.el().src).searchParams.get('id');
    r.controller.play();
    await r.until((s) => s.estimate > 0.5);
    const old = r.el();
    r.controller.requestTime(40);
    r.controller.destroy();
    ok('silent at once', old.paused && !old.hasAttribute('src'));
    const n = r.trace.length;
    await sleep(1200);
    ok('controller says nothing more', r.trace.slice(n).every(([, e]) => String(e).startsWith('el') || e === 'stale_play_rejection'), r.trace.slice(n));
    ok('source released', old.networkState === 0, old.networkState); // the reset is asynchronous
    ok('network connection closed', Number(await (await fetch(`/open?id=${id}`)).text()) === 0);
    ok('commands refused', r.controller.requestTime(1).reason === 'destroyed');
    return r;
  },
  async '11 mode change keeps a compatible request'(ok) {
    const r = await opened();
    r.controller.play();
    await r.until((s) => s.estimate > 0.5);
    r.controller.requestPhrase(PHRASES[9]);
    ok('retained', r.controller.setMode('audio-only') === 'retained');
    ok('confirmed', await r.until((s) => s.seek === 'confirmed'));
    ok('audio stream only', r.offers.at(-1).streams.join() === 'audio', r.offers.at(-1));
    r.controller.requestTime(30);
    ok('time request retained into hybrid', r.controller.setMode('hybrid') === 'retained' && (await r.until((s) => s.seek === 'confirmed')));
    return r;
  },
  async '12a external seek'(ok) {
    const r = await opened();
    r.controller.play();
    await r.until((s) => s.estimate > 3.5);
    r.el().currentTime = 40; // as native controls would
    ok('unverified', await r.until((s) => s.origin === null), r.snap());
    const n = r.offers.length;
    await sleep(2500);
    ok('nothing offered, no highlight, audio continues', r.offers.length === n && r.snap().highlight === null && !r.el().paused, r.snap());
    r.controller.requestTime(r.el().currentTime, 'external');
    ok('a controller request restores trust', await r.until((s) => s.origin === 'confirmed_seek') && r.snap().estimate > 40, r.snap());
    return r;
  },
  async '12b external play and pause'(ok) {
    const r = await opened();
    await r.el().play();
    ok('followed', await r.until((s) => s.state === 'PLAYING' && s.wantsPlay));
    r.el().pause();
    ok('followed', await r.until((s) => s.state === 'PAUSED' && !s.wantsPlay));
    return r;
  },
  async '12c media session handlers'(ok) {
    const r = await opened();
    const handlers = {};
    const real = navigator.mediaSession;
    ok('media session available', Boolean(real));
    if (!real) return r;
    const unbind = bindMediaSession(r.controller, 10, { setActionHandler: (a, h) => { real.setActionHandler(a, h); handlers[a] = h; } });
    ok('actions accepted by the browser', ['play', 'pause', 'seekto', 'seekbackward', 'seekforward'].every((a) => typeof handlers[a] === 'function'), Object.keys(handlers));
    handlers.seekto({ action: 'seekto', seekTime: 25 });
    ok('seekto confirmed as a request', await r.until((s) => s.seek === 'confirmed') && near(r.snap().estimate, 25), r.snap());
    handlers.seekbackward({ action: 'seekbackward' });
    await r.until((s) => s.seek === 'pending', 500);
    ok('seekbackward', await r.until((s) => s.seek === 'confirmed') && near(r.snap().estimate, 15), r.snap().estimate);
    unbind();
    return r;
  },
  async '13 five playback rates'(ok) {
    const r = await opened();
    for (const rate of [0.75, 1, 1.25, 1.5, 2]) {
      r.controller.setRate(rate);
      r.controller.requestTime(10);
      ok(`${rate}x confirms the unscaled target`, await r.until((s) => s.seek === 'confirmed') && near(r.snap().estimate, 10, 0.6), r.snap().estimate);
      r.controller.play();
      await r.until((s) => s.state === 'PLAYING');
      const a = r.el().currentTime; const t = performance.now();
      await sleep(2000);
      const speed = (r.el().currentTime - a) / ((performance.now() - t) / 1000);
      ok(`${rate}x really plays at that rate`, Math.abs(speed / rate - 1) < 0.1, speed);
      r.controller.pause();
      await r.until((s) => s.state === 'PAUSED');
    }
    r.controller.play();
    await r.until((s) => s.state === 'PLAYING');
    for (const rate of [2, 0.75, 1.5]) { r.controller.setRate(rate); await sleep(700); }
    ok('no false jump across live rate changes', r.traced('unexplained_jump').length === 0, r.traced('unexplained_jump'));
    return r;
  },
  async '14 near the end of the file'(ok) {
    const r = await opened({}, 'tone6.mp3', bundle({ qualifiedDurationSeconds: 6 }));
    r.controller.play();
    await r.until((s) => s.estimate > 0.5);
    r.controller.requestTime(5.8);
    ok('ends', await r.until((s) => s.state === 'ENDED', 6000), r.snap());
    ok('confirmed, no retry', r.snap().seek === 'confirmed' && r.traced('reissue').length === 0, r.trace.slice(-14));
    await sleep(800);
    ok('no restart loop', r.snap().state === 'ENDED' && r.el().paused && !r.snap().wantsPlay);
    r.controller.requestTime(99);
    ok('clamped to the end', await r.until((s) => s.seek !== 'pending', 8000) && r.snap().seek === 'confirmed', r.snap());
    r.controller.play();
    ok('play after the end restarts as a request', await r.until((s) => s.state === 'PLAYING' && s.seek === 'confirmed' && s.estimate < 3), r.snap());
    return r;
  },
  async '15 synchronization unavailable'(ok) {
    const r = await opened({}, 'tone60.mp3', bundle({}, null));
    r.controller.play();
    ok('plays', await r.until((s) => s.estimate > 5.5, 9000));
    ok('reported, no highlight', r.snap().synchronization === 'unavailable' && r.snap().highlight === null);
    ok('audio only, no phrase', r.offers.length > 1 && r.offers.every((o) => o.phraseIndex === null && o.streams.join() === 'audio'), r.offers);
    return r;
  },
  async '16 no fabricated zero target'(ok) {
    const r = await opened();
    r.controller.requestTime(30);
    await r.until((s) => s.seek === 'confirmed');
    for (const bad of [NaN, undefined, null, Infinity]) ok(`refuses ${bad}`, r.controller.requestTime(bad).accepted === false);
    await sleep(300);
    ok('position untouched', near(r.el().currentTime, 30));
    r.controller.load(url('tone60.mp3'), bundle({ bundleId: 'B2' }), { descriptor: bundle().descriptor, stream: 'audio', seconds: 30 });
    ok('unknown bundle needs reconciliation', await r.until((s) => s.state === 'RECONCILIATION_REQUIRED'));
    ok('no seek, reference kept', r.el().currentTime === 0 && r.snap().historicalReference.seconds === 30 && r.traced('request').length === 1);
    return r;
  },
  async '17 nothing eligible from an unconfirmed seek'(ok) {
    const r = await opened({}, 'tone6.mp3', bundle({ qualifiedDurationSeconds: 60 })); // qualified duration is wrong on purpose
    r.controller.requestTime(40); // the engine can only reach about 6 s
    // K-2: nothing had been heard, so there is nowhere to return to. The start is not a substitute.
    ok('gives up in silence', await r.until((s) => r.traced('unconfirmed').length === 1 && s.positionLost && s.retryTarget === 40, 12000), r.snap());
    r.el().dispatchEvent(new Event('seeked')); await sleep(1500);
    ok('no request of its own, nothing heard, nothing offered', r.traced('request').length === 1 && r.el().paused && r.offers.length === 0 && r.snap().eligibility.eligible === false, [r.traced('request'), r.offers]);
    r.controller.requestTime(2); r.controller.play();
    ok('another place works at once', await r.until((s) => s.seek === 'confirmed' && s.estimate > 2.3 && !s.positionLost, 8000), r.snap());
    return r;
  },
  async '18 recovery after a P-E cancellation'(ok) {
    const r = await opened({ mode: 'audio-only' });
    r.controller.play();
    await r.until((s) => s.estimate > 5.2);
    const was = r.snap().estimate;
    r.controller.requestPhrase({ position: 999, phraseIndex: 999, startTime: 50 });
    const how = r.controller.setMode('hybrid');
    ok('cancelled and unverified', how === 'cancelled' && r.snap().origin === null && !r.snap().eligibility.eligible, how);
    ok('trust returns without the user', await r.until((s) => s.origin === 'confirmed_seek', 4000), r.snap());
    ok('at the last legitimate position', r.snap().estimate >= was - 0.1 && r.snap().estimate < was + 1.5, [was, r.snap().estimate]);
    ok('still playing, highlighted', !r.el().paused && r.snap().highlight !== null, r.snap());
    await sleep(800);
    ok('the cancelled target was never offered', r.offers.every((o) => o.seconds < 10), r.offers.map((o) => o.seconds));
    return r;
  },
  // Evidence for UX-4, not a pass/fail criterion of the controller.
  async 'X1 existing 250 ms offset compared with identity'(ok) {
    const r = await opened();
    const rows = [];
    const at = (t) => PHRASES.filter((p) => p.startTime <= t).at(-1)?.position ?? null;
    for (const p of PHRASES.slice(0, 12)) {
      for (const [kind, cmd, shift] of [['identity', p.startTime, 0], ['legacy', p.startTime + 0.25, -0.25]]) {
        r.controller.requestTime(cmd);
        await r.until((s) => s.seek !== 'pending', 4000);
        const reported = r.el().currentTime;
        rows.push({ phrase: p.position, kind, commanded: cmd, reported, error: reported - cmd, plainHighlight: at(reported + shift) });
      }
    }
    r.comparison = rows;
    ok('all confirmed', rows.length === 24 && r.traced('confirmed').length === 24);
    ok('paused landings resolve to the sought phrase either way', rows.every((x) => x.plainHighlight === x.phrase), rows.filter((x) => x.plainHighlight !== x.phrase));
    return r;
  },
};

export async function run(name) {
  const checks = [];
  const ok = (what, pass, got) => checks.push(pass ? { what, ok: true } : { what, ok: false, got: got === undefined ? null : JSON.parse(JSON.stringify(got)) });
  let r;
  try {
    r = await scenarios[name](ok);
  } catch (e) {
    return { checks, error: String(e?.stack ?? e).slice(0, 400) };
  }
  const failed = checks.some((c) => !c.ok);
  const out = { checks, comparison: r.comparison, trace: JSON.parse(JSON.stringify(failed ? r.trace.slice(-120) : r.trace.filter(([, e]) => !/observation|stale_event/.test(e)).slice(0, 60))) };
  r.controller.destroy();
  return out;
}
