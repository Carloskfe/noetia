/**
 * The reader's only way to play audio (NEM-027 E-1A-I1). Owns one SeekController per loaded source.
 *
 * MIRRORED FILE (see contracts.ts). The platform supplies `createMedia`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NavigationDirection, NavigationTarget, PhraseNavigator } from '../phrase-navigation';
import { decideTransport, ReadingMode } from '../reader-navigation';
import type { CreateMedia, EligiblePosition, PlaybackBundle, PlaybackSnapshot, SavedReference } from './contracts';
import { effectiveMode, stepPosition } from './reader-playback';
import { SeekController } from './seek-controller';

export interface ReaderPlaybackOptions {
  /** null: no audio, or audio not wanted yet. Nothing is created. */
  url: string | null;
  /** Memoize it: a new object means a new source. */
  bundle: PlaybackBundle;
  navigator: PhraseNavigator;
  mode: ReadingMode;
  rate: number;
  skipSeconds: number;
  createMedia: CreateMedia;
  refreshUrl: () => Promise<string>;
  /** A position that may be persisted. Never called for an unconfirmed or unverified one. */
  onEligiblePosition: (position: EligiblePosition) => void;
  /** Qualification fixtures only: the production API cannot supply a reference with an identity. */
  restore?: SavedReference | null;
  /** Platform extras, such as media keys. Returns its own cleanup. */
  attach?: (controller: SeekController) => () => void;
}

export interface ReaderPlayback {
  snapshot: PlaybackSnapshot;
  /** Go to a resolved navigation target. There is no variant without one. */
  goTo: (target: NavigationTarget, play: boolean) => void;
  step: (direction: NavigationDirection) => void;
  scrub: (seconds: number) => void;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  /** The user asked for the beginning. Not a fallback. */
  playFromStart: () => void;
}

const IDLE: PlaybackSnapshot = new SeekController({
  createMedia: () => {
    throw new Error('no source');
  },
}).snapshot();

/** Reading with the text alone while audio goes on behind it: the audio must not move the reading place. */
const controllerMode = (mode: ReadingMode) => (mode === 'hybrid' ? 'hybrid' : 'audio-only');

export function useReaderPlayback(options: ReaderPlaybackOptions): ReaderPlayback {
  const { url, bundle, mode, rate } = options;
  const latest = useRef(options);
  latest.current = options;
  const controller = useRef<SeekController | null>(null);
  /** The latest request made before the source was ready. Only one: a newer one replaces it. */
  const waiting = useRef<{ target: NavigationTarget; play: boolean } | null>(null);
  const [snapshot, setSnapshot] = useState<PlaybackSnapshot>(IDLE);

  const goTo = useCallback((target: NavigationTarget, play: boolean) => {
    const c = controller.current;
    if (!c) return;
    const result = c.requestPhrase(target);
    if (!result.accepted) {
      if (result.reason === 'not_ready') waiting.current = { target, play };
      return; // refused for another reason: nothing moves, and nothing starts playing elsewhere
    }
    waiting.current = null;
    // In the same gesture: the engine stays silent until it has landed.
    if (play) c.play();
  }, []);

  useEffect(() => {
    if (!url) return undefined;
    const c = new SeekController({
      createMedia: latest.current.createMedia,
      mode: controllerMode(latest.current.mode),
      refreshUrl: () => latest.current.refreshUrl(),
      onEligiblePosition: (position) => latest.current.onEligiblePosition(position),
      onChange: (next) => {
        if (controller.current !== c) return;
        setSnapshot(next);
        // Not inside the controller's own transition.
        if (next.sourceReady && waiting.current) {
          void Promise.resolve().then(() => {
            const w = waiting.current;
            if (w && controller.current === c) goTo(w.target, w.play);
          });
        }
      },
    });
    controller.current = c;
    c.setRate(latest.current.rate);
    c.load(url, bundle, latest.current.restore ?? null);
    const detach = latest.current.attach?.(c);
    return () => {
      controller.current = null;
      waiting.current = null;
      detach?.();
      c.destroy();
      setSnapshot(IDLE);
    };
  }, [url, bundle, goTo]);

  useEffect(() => {
    controller.current?.setMode(controllerMode(mode));
  }, [mode]);

  useEffect(() => {
    controller.current?.setRate(rate);
  }, [rate]);

  const commands = useMemo(() => {
    const play = () => {
      const c = controller.current;
      if (c?.snapshot().state === 'PLAYBACK_FAILED') c.retry();
      else c?.play();
    };
    const pause = () => {
      if (waiting.current) waiting.current.play = false;
      controller.current?.pause();
    };
    return {
      play,
      pause,
      toggle: () => (controller.current?.snapshot().wantsPlay ? pause() : play()),
      scrub: (seconds: number) => void controller.current?.requestTime(seconds),
      playFromStart: () => {
        const c = controller.current;
        if (!c) return;
        waiting.current = null;
        const s = c.snapshot();
        const untouched = s.origin === 'natural_start' && s.estimate === 0 && s.seek === 'none';
        if (s.sourceReady && !untouched) c.requestTime(0);
        play();
      },
      step: (direction: NavigationDirection) => {
        const c = controller.current;
        if (!c) return;
        const s = c.snapshot(); // live, not the rendered one: presses can outrun rendering
        const { navigator, mode: view, skipSeconds } = latest.current;
        const decision = decideTransport(navigator, effectiveMode(view, s), stepPosition(s), direction);
        if (decision.action === 'seek-phrase') goTo(decision.target, false);
        else if (decision.action === 'skip-time') c.skipTime(direction * skipSeconds);
      },
    };
  }, [goTo]);

  return useMemo(() => ({ snapshot, goTo, ...commands }), [snapshot, goTo, commands]);
}
