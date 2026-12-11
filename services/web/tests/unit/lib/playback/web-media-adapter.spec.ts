/** NEM-027 E-1A-S1: HTMLMediaElement adapter. Real engines are qualified separately (see the report). */
import { bindMediaSession, createWebMedia } from '../../../../lib/playback/web-media-adapter';

function element() {
  const el = document.createElement('audio');
  const log: string[] = [];
  const state = { currentTime: 0, paused: true, ended: false, seeking: false, readyState: 4, duration: 60 };
  for (const k of Object.keys(state) as Array<keyof typeof state>) {
    Object.defineProperty(el, k, { configurable: true, get: () => state[k], set: (v) => { log.push(`${k}=${v}`); (state as any)[k] = v; } });
  }
  el.play = jest.fn(() => { log.push('play'); state.paused = false; return Promise.resolve(); });
  el.pause = jest.fn(() => { log.push('pause'); state.paused = true; });
  el.load = jest.fn(() => { log.push(`load src=${el.getAttribute('src')}`); });
  return { el, log, state };
}
function setup() {
  const e = element();
  const events: string[] = [];
  const media = createWebMedia(() => e.el)('a.mp3', (t) => events.push(t));
  return { ...e, media, events };
}

describe('createWebMedia', () => {
  it('attaches before loading and translates every event', () => {
    const t = setup();
    t.el.dispatchEvent(new Event('loadedmetadata'));
    expect(t.events).toEqual([]);
    t.media.start();
    expect(t.el.getAttribute('src')).toBe('a.mp3');
    ['loadedmetadata', 'seeking', 'seeked', 'timeupdate', 'playing', 'waiting', 'pause', 'ended', 'error'].forEach((n) => t.el.dispatchEvent(new Event(n)));
    expect(t.events).toEqual(['ready', 'seeking', 'seeked', 'observed', 'playing', 'waiting', 'paused', 'ended', 'error']);
  });

  it('an engine that resumes without saying so is noticed by its movement, once', () => {
    const t = setup();
    t.media.start();
    const tick = (at: number) => { t.state.currentTime = at; t.el.dispatchEvent(new Event('timeupdate')); };
    const says = () => t.events.filter((e) => e === 'playing').length;
    tick(5);
    tick(6); // paused: the position changed, but nothing plays
    expect(says()).toBe(0);
    t.state.paused = false;
    tick(6);
    expect(says()).toBe(0); // not moved yet
    tick(6.2);
    tick(6.4);
    expect(says()).toBe(1);
    expect(t.events.slice(-3)).toEqual(['playing', 'observed', 'observed']);
    t.el.dispatchEvent(new Event('pause'));
    tick(9);
    t.el.dispatchEvent(new Event('seeking')); // a jump is not movement
    tick(30);
    expect(says()).toBe(1);
    tick(30.2);
    expect(says()).toBe(2);
    t.el.dispatchEvent(new Event('pause'));
    t.el.dispatchEvent(new Event('playing'));
    tick(31);
    tick(32);
    expect(says()).toBe(3); // the engine said it itself
  });

  it('passes positions through unchanged: no offset', () => {
    const t = setup();
    t.media.seek(12.345);
    expect(t.log).toEqual(['currentTime=12.345']);
    expect(t.media.position()).toBe(12.345);
    expect(t.media.duration()).toBe(60);
  });

  it('keeps the rate across a source load', () => {
    const t = setup();
    t.media.setRate(1.5);
    expect([t.el.playbackRate, t.el.defaultPlaybackRate]).toEqual([1.5, 1.5]);
  });

  it('is stalled only when it should be playing and has no data', () => {
    const t = setup();
    t.state.readyState = 2;
    expect(t.media.stalled()).toBe(false);
    t.state.paused = false;
    expect(t.media.stalled()).toBe(true);
    t.state.seeking = true;
    expect(t.media.stalled()).toBe(false);
    t.state.seeking = false;
    t.state.ended = true;
    expect(t.media.stalled()).toBe(false);
    expect([t.media.paused(), t.media.ended(), t.media.seeking()]).toEqual([false, true, false]);
  });

  it('releases once, in order, and says nothing afterwards', async () => {
    const t = setup();
    t.media.start();
    await t.media.play();
    t.media.pause();
    t.log.length = 0;
    t.media.release();
    t.media.release();
    expect(t.log).toEqual(['pause', 'load src=null']);
    t.el.dispatchEvent(new Event('timeupdate'));
    t.el.dispatchEvent(new Event('error'));
    expect(t.events).toEqual([]);
  });

  it('creates its own element by default', () => {
    expect(() => createWebMedia()('a.mp3', () => {})).not.toThrow();
  });
});

describe('bindMediaSession', () => {
  const controller = () => ({ play: jest.fn(), pause: jest.fn(), requestTime: jest.fn(), skipTime: jest.fn() });

  it('routes every command through the controller', () => {
    const handlers: Record<string, any> = {};
    const session = { setActionHandler: (a: string, h: any) => { handlers[a] = h; } } as unknown as MediaSession;
    const c = controller();
    const unbind = bindMediaSession(c, 10, session);
    handlers.play();
    handlers.pause();
    handlers.seekto({ seekTime: 42 });
    handlers.seekto({});
    handlers.seekbackward({});
    handlers.seekforward({ seekOffset: 30 });
    expect(c.play).toHaveBeenCalledTimes(1);
    expect(c.pause).toHaveBeenCalledTimes(1);
    expect(c.requestTime.mock.calls).toEqual([[42, 'external'], [NaN, 'external']]); // NaN is refused, never 0
    expect(c.skipTime.mock.calls).toEqual([[-10, 'external'], [30, 'external']]);
    unbind();
    expect(Object.values(handlers)).toEqual([null, null, null, null, null]);
  });

  it('tolerates unsupported actions and browsers without media sessions', () => {
    const session = { setActionHandler: () => { throw new TypeError('unsupported'); } } as unknown as MediaSession;
    expect(() => bindMediaSession(controller(), 10, session)()).not.toThrow();
    expect(() => bindMediaSession(controller(), 10)()).not.toThrow();
  });
});
