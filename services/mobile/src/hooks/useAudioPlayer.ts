import { Audio, AVPlaybackStatus } from 'expo-av';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { NavigationDirection, NavigationTarget } from '../lib/phrase-navigation';
import { timeSkipTarget } from '../lib/reader-navigation';
import { TIME_SKIP_SECONDS } from '../lib/reader-mode';

export interface SyncPhrase {
  index: number;
  startTime: number;
  endTime: number;
  type?: string;
}

export interface AudioPlayerState {
  isLoaded: boolean;
  isLoading: boolean;
  isPlaying: boolean;
  position: number;
  duration: number;
  speed: number;
  activePhraseIndex: number;
  error: string | null;
}

/**
 * Array index of the phrase being narrated at `positionSecs`, or -1 before the
 * first narrated phrase begins (UX-7: nothing is highlighted then).
 *
 * 'heading' / 'paragraph-break' phrases carry startTime === endTime === 0 and
 * are interleaved with the timed text phrases. Because their startTime is 0 they
 * always satisfy `startTime <= position`, so the naive "last index with
 * startTime <= position" drifts onto the marker sitting after the real phrase —
 * the highlight lands on the next/empty phrase or blinks. Skip zero-duration
 * markers so only timed phrases are considered; "last started" keeps the current
 * phrase highlighted through inter-phrase gaps. Exported for unit testing.
 */
export function findActivePhraseIndex(phrases: SyncPhrase[], positionSecs: number): number {
  let idx = -1;
  for (let i = 0; i < phrases.length; i++) {
    const p = phrases[i];
    if ((p.endTime ?? 0) <= (p.startTime ?? 0)) continue; // skip zero-duration markers
    if ((p.startTime ?? 0) > positionSecs) break;         // timed phrases are sorted
    idx = i;                                              // last timed phrase started
  }
  return idx;
}

/**
 * True full-book audio length for the progress bar and seek clamps.
 *
 * Multi-chapter audio is byte-concatenated from per-chapter MP3s, so the merged
 * file keeps the FIRST chapter's VBR/Xing duration header — expo-av then reports
 * durationMillis as ~one chapter. That both shrinks the scrubber AND (via the
 * seekTo/skipTime clamps) blocks seeking past chapter 1. The sync map's last
 * phrase end is the real length, so use whichever is larger.
 */
export function effectiveDuration(rawDuration: number, phrases: SyncPhrase[]): number {
  const lastEnd = phrases.length ? (phrases[phrases.length - 1].endTime ?? 0) : 0;
  return Math.max(rawDuration || 0, lastEnd);
}

export function useAudioPlayer(audioUrl: string | null, phrases: SyncPhrase[]) {
  const soundRef = useRef<Audio.Sound | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeedState] = useState(1.0);
  const [activePhraseIndex, setActivePhraseIndex] = useState(-1);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (phrases.length === 0) return;
    setActivePhraseIndex(findActivePhraseIndex(phrases, position));
  }, [position, phrases]);

  useEffect(() => {
    if (!audioUrl) return;
    const url: string = audioUrl;

    let sound: Audio.Sound | null = null;
    let cancelled = false;

    async function load() {
      setIsLoading(true);
      setError(null);
      try {
        await Audio.setAudioModeAsync({
          playsInSilentModeIOS: true,
          staysActiveInBackground: true,
        });
        sound = new Audio.Sound();
        sound.setOnPlaybackStatusUpdate((status: AVPlaybackStatus) => {
          if (cancelled || !status.isLoaded) return;
          setPosition(status.positionMillis / 1000);
          setDuration(status.durationMillis ? status.durationMillis / 1000 : 0);
          setIsPlaying(status.isPlaying);
        });
        await sound.loadAsync({ uri: url }, { shouldPlay: false });
        if (!cancelled) {
          soundRef.current = sound;
          setIsLoaded(true);
        }
      } catch {
        if (!cancelled) setError('No se pudo cargar el audio.');
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    load();

    return () => {
      cancelled = true;
      sound?.unloadAsync().catch(() => {});
      soundRef.current = null;
      setIsLoaded(false);
      setIsPlaying(false);
      setPosition(0);
      setDuration(0);
    };
  }, [audioUrl]);

  const play = useCallback(async () => {
    await soundRef.current?.playAsync();
  }, []);

  const pause = useCallback(async () => {
    await soundRef.current?.pauseAsync();
  }, []);

  // audio.durationMillis under-reports on concatenated multi-chapter MP3s — use
  // the true full-book length for the bar and the seek clamps.
  const effDuration = effectiveDuration(duration, phrases);

  const seekTo = useCallback(async (secs: number) => {
    const clamped = Math.max(0, Math.min(secs, effDuration));
    await soundRef.current?.setPositionAsync(clamped * 1000);
  }, [effDuration]);

  const skipTime = useCallback(async (direction: NavigationDirection) => {
    const landing = timeSkipTarget(position, direction, TIME_SKIP_SECONDS, effDuration);
    if (landing !== null) await soundRef.current?.setPositionAsync(landing * 1000);
  }, [position, effDuration]);

  const setSpeed = useCallback(async (rate: number) => {
    setSpeedState(rate);
    await soundRef.current?.setRateAsync(rate, true);
  }, []);

  // Takes a resolved target, not a phrase: an unmatched phrase's startTime is 0,
  // which would restart the book.
  const seekToTarget = useCallback(async (target: NavigationTarget) => {
    await soundRef.current?.setPositionAsync(target.startTime * 1000);
  }, []);

  return {
    isLoaded, isLoading, isPlaying, position, duration: effDuration, speed,
    activePhraseIndex, error,
    play, pause, seekTo, skipTime, setSpeed, seekToTarget,
  };
}
