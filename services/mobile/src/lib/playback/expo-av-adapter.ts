/**
 * expo-av adapter for the seek controller (NEM-027 E-1A-S1). Mobile only.
 *
 * Written against the installed expo-av 14.0.7 sources, whose semantics are not those of a browser:
 *  - There are no seek events. On iOS setPositionAsync resolves when the player has landed, and
 *    rejects with "Seeking interrupted" when a newer seek replaces it. On Android it resolves as
 *    soon as the command is accepted; the position already reads as the target while ExoPlayer is
 *    still buffering. So `seeked` is reported only after the promise resolves AND a status shows the
 *    player is no longer buffering.
 *  - iOS seeks with unlimited tolerance unless told otherwise, so zero tolerance is requested. That
 *    asks for the exact position; it is not a correction.
 *  - After a fatal Android playback error the native player is removed and JavaScript is not told.
 *    A probe while playing detects it.
 *  - unloadAsync() does nothing while loadAsync() is running, so a release during loading has to
 *    unload once the load finishes.
 *  - Status is pushed, not read: position() is the latest reported value. A status identical to one
 *    pushed less than 100 ms earlier is dropped, so after a seek the status is asked for.
 *  - A rejected command does not mean the player is gone (Android refuses to play during a call), so
 *    the player is asked before it is declared failed.
 *  - The OS may pause playback (call, other app) and iOS resumes it by itself.
 */
import type { CreateMedia, MediaAdapter } from './contracts';

/** The parts of AVPlaybackStatus used here. */
export interface SoundStatus {
  isLoaded: boolean;
  error?: string;
  positionMillis?: number;
  durationMillis?: number;
  shouldPlay?: boolean;
  isPlaying?: boolean;
  isBuffering?: boolean;
  didJustFinish?: boolean;
}

/** The parts of Audio.Sound used here. */
export interface SoundLike {
  setOnPlaybackStatusUpdate(callback: (status: SoundStatus) => void): void;
  loadAsync(source: { uri: string }, initialStatus: Record<string, unknown>): Promise<unknown>;
  getStatusAsync(): Promise<SoundStatus>;
  playAsync(): Promise<unknown>;
  pauseAsync(): Promise<unknown>;
  setPositionAsync(
    millis: number,
    tolerance: { toleranceMillisBefore: number; toleranceMillisAfter: number },
  ): Promise<SoundStatus>;
  setRateAsync(rate: number, shouldCorrectPitch: boolean): Promise<unknown>;
  unloadAsync(): Promise<unknown>;
}

const STATUS_INTERVAL_MS = 250;
const PROBE_MS = 2000;
/** A native unload that never answers must not block the next source. */
const UNLOAD_LIMIT_MS = 2000;
const EXACT = { toleranceMillisBefore: 0, toleranceMillisAfter: 0 };

const isInterruptedSeek = (error: unknown) => /interrupted/i.test((error as Error | null)?.message ?? '');

export function createExpoMedia(createSound: () => SoundLike): CreateMedia {
  return (url, emit): MediaAdapter => {
    const sound = createSound();
    let loaded = false;
    let released = false;
    let failed = false;
    let status: SoundStatus = { isLoaded: false };
    let wanted = false;
    let finished = false; // didJustFinish is true in a single status only
    let rate = 1;
    let commands = 0;
    /** The latest seek: in flight until accepted by the engine, then until it stops buffering. */
    let seek: { id: number; accepted: boolean } | null = null;
    let probe: ReturnType<typeof setInterval> | null = null;

    const fail = () => {
      if (released || failed) return;
      failed = true;
      stopProbe();
      emit('error');
    };
    const checkAlive = () =>
      sound.getStatusAsync().then((s) => {
        if (!s.isLoaded) fail();
      }, fail);
    const command = (run: () => Promise<unknown>) => void run().catch(checkAlive);

    const stopProbe = () => {
      if (probe !== null) clearInterval(probe);
      probe = null;
    };
    const startProbe = () => {
      if (probe === null) probe = setInterval(() => void checkAlive(), PROBE_MS);
    };

    const onStatus = (next: SoundStatus) => {
      if (released) return;
      if (!next.isLoaded) {
        if (loaded || next.error) fail();
        return;
      }
      const before = status;
      status = next;
      if (!loaded) return; // 'ready' is reported by load()
      if (seek?.accepted && (next.isPlaying || !next.isBuffering)) {
        seek = null;
        emit('seeked');
      }
      if (next.isPlaying && !before.isPlaying) {
        wanted = true;
        finished = false;
        startProbe();
        emit('playing');
      } else if (!next.isPlaying && before.isPlaying && !next.didJustFinish) {
        if (next.shouldPlay && (next.isBuffering || seek)) emit('waiting');
        else {
          wanted = false; // our pause, or the OS took the audio away
          stopProbe();
          emit('paused');
        }
      }
      if (next.didJustFinish) {
        finished = true;
        wanted = false;
        stopProbe();
        emit('ended');
      } else {
        emit('observed');
      }
    };

    return {
      start() {
        sound.setOnPlaybackStatusUpdate(onStatus);
        sound
          .loadAsync({ uri: url }, { shouldPlay: false, progressUpdateIntervalMillis: STATUS_INTERVAL_MS })
          .then(() => {
            loaded = true;
            if (released) return void sound.unloadAsync().catch(() => {});
            if (rate !== 1) command(() => sound.setRateAsync(rate, true));
            emit('ready');
          }, fail);
      },
      position: () => (status.positionMillis ?? 0) / 1000,
      duration: () => (status.durationMillis ? status.durationMillis / 1000 : NaN),
      paused: () => !wanted && !status.isPlaying,
      ended: () => finished,
      seeking: () => seek !== null,
      stalled: () => wanted && seek === null && !status.isPlaying && Boolean(status.isBuffering),
      async play() {
        wanted = true;
        startProbe();
        try {
          await sound.playAsync();
        } catch {
          wanted = false;
          stopProbe();
          await checkAlive();
          // Alive but refused: another app or a call holds the audio. Same meaning as in a browser.
          throw Object.assign(new Error('playback refused'), { name: failed ? 'AbortError' : 'NotAllowedError' });
        }
      },
      pause() {
        wanted = false;
        stopProbe();
        command(() => sound.pauseAsync());
      },
      seek(seconds) {
        const id = ++commands;
        seek = { id, accepted: false };
        // Reads as the target while in flight, as a media element does.
        status = { ...status, positionMillis: seconds * 1000 };
        finished = false;
        emit('seeking');
        // The status a seek returns was taken when it landed. A busy app reads it late, and the next
        // status would then look like a jump. So ask where the player is now.
        sound.setPositionAsync(Math.round(seconds * 1000), EXACT).then(() => sound.getStatusAsync()).then(
          (result) => {
            if (released || seek?.id !== id) return;
            seek.accepted = true;
            onStatus(result);
          },
          (error) => {
            if (!isInterruptedSeek(error)) void checkAlive();
          },
        );
      },
      setRate(next) {
        rate = next;
        if (loaded) command(() => sound.setRateAsync(next, true));
      },
      release() {
        if (released) return undefined;
        released = true;
        stopProbe();
        // onStatus ignores everything from here on, and unloading removes the native subscriptions.
        if (!loaded) return undefined; // silent; start() unloads it when loading finishes
        return new Promise<void>((resolve) => {
          const limit = setTimeout(resolve, UNLOAD_LIMIT_MS);
          sound.unloadAsync().catch(() => {}).then(() => {
            clearTimeout(limit);
            resolve();
          });
        });
      },
    };
  };
}
