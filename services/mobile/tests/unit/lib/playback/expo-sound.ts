/**
 * Runs the INSTALLED expo-av Sound class (build/Audio/Sound.js, 14.0.7) over a fake native module.
 * The fake follows the native sources shipped in the package:
 *   android  SimpleExoPlayerData.java: seekTo() is accepted at once, the position reads as the target,
 *            and the player buffers before it is ready again; a fatal error removes the player silently.
 *   ios      EXAVPlayerData.m: the seek promise settles on completion; a newer seek rejects the older
 *            one with "Seeking interrupted."; a fatal error emits ExponentAV.onError.
 * Only native behaviour is simulated; the JavaScript under the adapter is the real one.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import type { SoundLike } from '../../../../src/lib/playback/expo-av-adapter';

type Listener = (payload: any) => void;

export class FakeNative {
  listeners: Record<string, Set<Listener>> = {};
  players = new Map<number, any>();
  keys = 0;
  calls: Array<[string, any]> = [];
  /** When set, native load waits for this promise. */
  loadGate: Promise<void> | null = null;
  failLoad = false;
  refusePlay = false;
  seekMs = 100;
  durationMillis = 60000;

  constructor(readonly platform: 'ios' | 'android') {}

  emit(name: string, payload: any) {
    [...(this.listeners[name] ?? [])].forEach((l) => l(payload));
  }
  status(key: number) {
    const p = this.players.get(key);
    return {
      isLoaded: true, positionMillis: p.position, durationMillis: this.durationMillis, shouldPlay: p.shouldPlay,
      isPlaying: p.shouldPlay && !p.buffering && !p.interrupted, isBuffering: p.buffering, rate: p.rate, didJustFinish: false,
    };
  }
  push(key: number, over = {}) {
    if (this.players.has(key)) this.emit('didUpdatePlaybackStatus', { key, status: { ...this.status(key), ...over } });
  }

  loadForSound = async (source: any, status: any) => {
    this.calls.push(['load', { source, status }]);
    if (this.loadGate) await this.loadGate;
    if (this.failLoad) throw new Error('E_LOAD_ERROR');
    const key = ++this.keys;
    this.players.set(key, { position: 0, shouldPlay: status.shouldPlay, buffering: false, interrupted: false, rate: 1, seek: 0 });
    return [key, this.status(key)];
  };
  unloadForSound = async (key: number) => {
    this.calls.push(['unload', key]);
    if (!this.players.delete(key)) throw new Error('Player does not exist.');
    return { isLoaded: false };
  };
  getStatusForSound = async (key: number) => {
    if (!this.players.has(key)) throw new Error('Player does not exist.');
    return this.status(key);
  };
  setStatusForSound = async (key: number, status: any) => {
    this.calls.push(['set', status]);
    const p = this.players.get(key);
    if (!p) throw new Error('Player does not exist.');
    if (status.shouldPlay && this.refusePlay) throw new Error('AudioFocusNotAcquiredException');
    if ('shouldPlay' in status) p.shouldPlay = status.shouldPlay;
    if ('rate' in status) p.rate = status.rate;
    if ('positionMillis' in status) {
      const id = ++p.seek;
      p.position = status.positionMillis;
      if (this.platform === 'android') {
        p.buffering = true;
        setTimeout(() => {
          if (p.seek !== id) return;
          p.buffering = false;
          this.push(key);
        }, this.seekMs);
      } else {
        await new Promise((r) => setTimeout(r, this.seekMs));
        if (p.seek !== id) throw new Error('Seeking interrupted.');
      }
    }
    return this.status(key);
  };

  /** The player dies after loading. */
  kill(key: number) {
    this.players.delete(key);
    if (this.platform === 'ios') this.emit('ExponentAV.onError', { key, error: 'decode' });
  }
}

/**
 * Lets the fake engine play by itself. The position is a function of time, as in a real player, and is
 * reported every 250 ms as the adapter configures. Nothing plays while a seek is under way.
 */
export function playContinuously(native: FakeNative): ReturnType<typeof setInterval> {
  const advance = (p: any) => {
    const now = Date.now();
    const running = p.shouldPlay && !p.buffering && !p.interrupted && !p.seeking;
    if (running) p.position = Math.min(native.durationMillis, p.position + (now - (p.at ?? now)) * p.rate);
    p.at = now;
  };
  const status = native.status.bind(native);
  native.status = (key) => {
    advance(native.players.get(key));
    return status(key);
  };
  const set = native.setStatusForSound;
  native.setStatusForSound = async (key, next) => {
    const p = native.players.get(key);
    if (!p) return set(key, next);
    advance(p);
    if (!('positionMillis' in next)) return set(key, next);
    const id = (p.seeks = (p.seeks ?? 0) + 1);
    p.seeking = true;
    try {
      return await set(key, next);
    } finally {
      if (p.seeks === id) {
        p.seeking = false;
        p.at = Date.now();
      }
    }
  };
  return setInterval(() => {
    for (const [key, p] of native.players) {
      advance(p);
      if (!p.shouldPlay || p.buffering || p.interrupted) continue;
      const done = p.position >= native.durationMillis;
      if (done) p.shouldPlay = false;
      native.push(key, done ? { didJustFinish: true } : {});
    }
  }, 250);
}

/** The JavaScript thread is busy: whatever the native side sends meanwhile arrives afterwards, in order and unchanged. */
export function stallAtLanding(native: FakeNative, ms: number) {
  let busyUntil = 0;
  let done = false;
  const queue: Array<() => void> = [];
  const deliver = (run: () => void) => void (Date.now() < busyUntil ? queue.push(run) : run());
  const emit = native.emit.bind(native);
  native.emit = (name, payload) => deliver(() => emit(name, payload));
  const set = native.setStatusForSound;
  native.setStatusForSound = (key, next) => new Promise((resolve, reject) => {
    set(key, next).then((result) => {
      if ('positionMillis' in next && !done) {
        done = true;
        busyUntil = Date.now() + ms;
        setTimeout(() => {
          busyUntil = 0;
          queue.splice(0).forEach((run) => run());
        }, ms);
      }
      deliver(() => resolve(result));
    }, (error) => deliver(() => reject(error)));
  });
}

const BUILD = path.join(path.dirname(require.resolve('expo-av/package.json', { paths: [__dirname] })), 'build');

/** Load an ES module from the package as CommonJS, with the native boundary replaced. */
export function createSoundFactory(native: FakeNative): () => SoundLike {
  const cache: Record<string, any> = {};
  const stubs: Record<string, any> = {
    'expo-modules-core': {
      Platform: { OS: native.platform, select: (o: any) => o[native.platform] },
      UnavailabilityError: Error,
      EventEmitter: class {
        addListener(name: string, l: Listener) {
          (native.listeners[name] ??= new Set()).add(l);
          return { remove: () => native.listeners[name].delete(l) };
        }
      },
    },
    'expo-asset': { Asset: class {} },
  };
  const load = (file: string): any => {
    if (file.endsWith('ExponentAV.js')) return { __esModule: true, default: native };
    if (file.endsWith('/Audio.js')) return {}; // only types and constants are used from here
    if (cache[file]) return cache[file];
    const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    });
    const module = { exports: {} as any };
    cache[file] = module.exports;
    const req = (id: string) => {
      if (stubs[id]) return stubs[id];
      const base = path.resolve(path.dirname(file), id);
      return load(fs.existsSync(`${base}.js`) ? `${base}.js` : path.join(base, 'index.js'));
    };
    new Function('require', 'module', 'exports', outputText)(req, module, module.exports);
    cache[file] = module.exports;
    return module.exports;
  };
  const { Sound } = load(path.join(BUILD, 'Audio/Sound.js'));
  return () => new Sound();
}
