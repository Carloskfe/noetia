/**
 * HTMLMediaElement adapter for the seek controller (NEM-027 E-1A-S1). Web only.
 *
 * Each adapter creates its own element and never shares it. Positions pass through unchanged: the
 * existing 250 ms reader offset (UX-4) is deliberately absent here.
 */
import type { CreateMedia, MediaAdapter, MediaEventType } from './contracts';
import type { SeekController } from './seek-controller';

const EVENTS: ReadonlyArray<[string, MediaEventType]> = [
  ['loadedmetadata', 'ready'],
  ['seeking', 'seeking'],
  ['seeked', 'seeked'],
  ['timeupdate', 'observed'],
  ['playing', 'playing'],
  ['waiting', 'waiting'],
  ['pause', 'paused'],
  ['ended', 'ended'],
  ['error', 'error'],
];

const HAVE_FUTURE_DATA = 3;

export function createWebMedia(createElement: () => HTMLAudioElement = () => new Audio()): CreateMedia {
  return (url, emit): MediaAdapter => {
    const el = createElement();
    let released = false;
    // WebKit may resume without a `playing` event, ever. Then movement says it, or nothing would be saved.
    let announced = false;
    let last: number | null = null;
    const noticeMovement = () => {
      if (announced || el.paused || el.seeking) return;
      const moved = last !== null && el.currentTime > last;
      last = el.currentTime;
      if (!moved) return;
      announced = true;
      emit('playing');
    };
    const listeners = EVENTS.map(([name, type]) => [name, () => {
      if (type === 'playing') announced = true;
      if (type === 'paused' || type === 'ended') announced = false;
      if (type === 'paused' || type === 'ended' || type === 'seeking') last = null;
      if (type === 'observed') noticeMovement();
      emit(type);
    }] as const);
    return {
      start() {
        for (const [name, listener] of listeners) el.addEventListener(name, listener);
        el.preload = 'metadata';
        el.src = url;
      },
      position: () => el.currentTime,
      duration: () => el.duration,
      paused: () => el.paused,
      ended: () => el.ended,
      seeking: () => el.seeking,
      stalled: () => !el.paused && !el.ended && !el.seeking && el.readyState < HAVE_FUTURE_DATA,
      play: () => Promise.resolve(el.play()),
      pause: () => el.pause(),
      seek: (seconds) => {
        el.currentTime = seconds;
      },
      setRate: (rate) => {
        el.defaultPlaybackRate = rate; // loading a source resets playbackRate to this
        el.playbackRate = rate;
      },
      release() {
        if (released) return;
        released = true;
        for (const [name, listener] of listeners) el.removeEventListener(name, listener);
        el.pause(); // also rejects a pending play() with AbortError
        el.removeAttribute('src');
        el.load(); // aborts fetching and frees the decoder
      },
    };
  };
}

/**
 * Routes hardware keys, lock-screen and OS media commands through the controller (Q-R2-3). Returns a
 * function that removes the handlers. Commands a browser handles without calling a handler surface
 * as an unrequested `seeking` event, which the controller treats as an unverified position.
 */
export function bindMediaSession(
  controller: Pick<SeekController, 'play' | 'pause' | 'requestTime' | 'skipTime'>,
  skipSeconds: number,
  session: MediaSession | undefined = typeof navigator === 'undefined' ? undefined : navigator.mediaSession,
): () => void {
  if (!session) return () => {};
  const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
    ['play', () => controller.play()],
    ['pause', () => controller.pause()],
    ['seekto', (d) => void controller.requestTime(d.seekTime ?? NaN, 'external')],
    ['seekbackward', (d) => void controller.skipTime(-(d.seekOffset ?? skipSeconds), 'external')],
    ['seekforward', (d) => void controller.skipTime(d.seekOffset ?? skipSeconds, 'external')],
  ];
  const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
    try {
      session.setActionHandler(action, handler);
    } catch {
      // this browser does not support the action
    }
  };
  handlers.forEach(([action, handler]) => set(action, handler));
  return () => handlers.forEach(([action]) => set(action, null));
}
