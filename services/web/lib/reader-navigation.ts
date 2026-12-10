/**
 * Reader navigation decisions: what a transport control does in each reading
 * mode (NEM-027 E-1A-NI). Pure; no media access.
 *
 * MIRRORED FILE, byte-identical at:
 *   services/web/lib/reader-navigation.ts
 *   services/mobile/src/lib/reader-navigation.ts
 * Platform differences (view names, skip interval) live in each app's reader-mode.ts.
 */
import type { NavigationDirection, NavigationTarget, PhraseNavigator } from './phrase-navigation';

/**
 * text-only   reading, no transport controls, no dependency on audio or a sync map
 * hybrid      text and audio together; controls move by narrated phrases
 * audio-only  text hidden; controls skip by time
 */
export type ReadingMode = 'text-only' | 'hybrid' | 'audio-only';

/** Only 'seek-phrase' carries a target; there is no fallback time to seek to. */
export type TransportAction =
  | { action: 'seek-phrase'; target: NavigationTarget }
  | { action: 'skip-time' }
  | { action: 'none' };

export interface TransportControls {
  kind: 'phrase' | 'time' | 'none';
  backward: boolean;
  forward: boolean;
}

/** `position` is the observed playback phrase (array position), or -1 before narration begins. */
export function decideTransport(
  navigator: PhraseNavigator,
  mode: ReadingMode,
  position: number,
  direction: NavigationDirection,
): TransportAction {
  if (mode === 'text-only') return { action: 'none' };
  const outcome = navigator.stepNarrated(position, direction, mode);
  switch (outcome.kind) {
    case 'target':
      return { action: 'seek-phrase', target: outcome.target };
    case 'time-skip':
    case 'unavailable': // P-D: no narrated phrase, so only time skipping makes sense
      return { action: 'skip-time' };
    case 'no-movement':
    case 'invalid':
      return { action: 'none' };
  }
}

/** Which controls to show, and which directions are enabled (P-B, P-D, UX-8). */
export function transportControls(
  navigator: PhraseNavigator,
  mode: ReadingMode,
  position: number,
): TransportControls {
  if (mode === 'text-only') return { kind: 'none', backward: false, forward: false };
  const a = navigator.availability(position, mode);
  // 'none' here means hybrid with no current phrase: keep the controls, disabled.
  return { kind: a.controls === 'time' ? 'time' : 'phrase', backward: a.backward, forward: a.forward };
}

/**
 * Landing time for a time skip, or null when there is nowhere to go.
 *
 * An unknown duration (0/NaN before metadata) must not act as a clamp, or a
 * forward skip would land on 0; and a duration shorter than the current position
 * (stale header on concatenated MP3s) must not turn a forward skip into a rewind.
 */
export function timeSkipTarget(
  position: number,
  direction: NavigationDirection,
  intervalSeconds: number,
  duration: number,
): number | null {
  if (!Number.isFinite(position) || position < 0) return null;
  if (direction < 0) return position > 0 ? Math.max(0, position - intervalSeconds) : null;
  const wanted = position + intervalSeconds;
  const landing = Number.isFinite(duration) && duration > 0 ? Math.min(duration, wanted) : wanted;
  return landing > position ? landing : null;
}
