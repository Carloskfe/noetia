/**
 * Connects the navigation component, the seek controller and the readers (NEM-027 E-1A-I1). Pure.
 *
 * MIRRORED FILE (see contracts.ts).
 */
import type { PhraseNavigator } from '../phrase-navigation';
import { ReadingMode, TransportControls, transportControls } from '../reader-navigation';
import type { BundleDescriptor, NarratedPhrase, PlaybackBundle, PlaybackSnapshot } from './contracts';

interface TimedPhrase {
  startTime?: unknown;
  endTime?: unknown;
}

/**
 * The bundle for a loaded book. The production API supplies no descriptor, so readers pass none and
 * playback is unqualified. A descriptor is only ever given by qualification fixtures.
 */
export function playbackBundle(
  navigator: PhraseNavigator,
  phrases: readonly TimedPhrase[],
  descriptor: BundleDescriptor | null = null,
): PlaybackBundle {
  const narrated = navigator.narratedPositions.map((position): NarratedPhrase => {
    const own = navigator.resolveSelection(position);
    return own.kind === 'target'
      ? own.target
      : { position, phraseIndex: null, startTime: phrases[position].startTime as number };
  });
  const ends = phrases.map((p) => (typeof p.endTime === 'number' && Number.isFinite(p.endTime) ? p.endTime : 0));
  return {
    descriptor,
    narrated: narrated.length > 0 ? narrated : null,
    unqualifiedDurationSeconds: ends.reduce((a, b) => Math.max(a, b), 0),
  };
}

/** Phrase steps need to know where the audio is. Without that, only time skipping makes sense. */
export function effectiveMode(mode: ReadingMode, snapshot: PlaybackSnapshot): ReadingMode {
  return mode === 'hybrid' && snapshot.synchronization === 'unavailable' ? 'audio-only' : mode;
}

/** Steps count from the latest request still in flight, so quick presses add up (SC-2). */
export function stepPosition(snapshot: PlaybackSnapshot): number {
  return snapshot.logicalPhrase?.position ?? -1;
}

export function controlsFor(navigator: PhraseNavigator, mode: ReadingMode, snapshot: PlaybackSnapshot): TransportControls {
  return transportControls(navigator, effectiveMode(mode, snapshot), stepPosition(snapshot));
}

/** What to tell the user. Temporary uncertainty is not worth a message (UX-1). */
export type PlaybackNotice = 'no-sync' | 'position-lost' | 'failed' | null;

export function noticeFor(snapshot: PlaybackSnapshot): PlaybackNotice {
  if (snapshot.state === 'IDLE' || snapshot.state === 'DESTROYED') return null;
  if (snapshot.state === 'PLAYBACK_FAILED') return 'failed';
  if (snapshot.positionLost) return 'position-lost';
  return snapshot.synchronization === 'unavailable' ? 'no-sync' : null;
}

/**
 * Whether a place saved without a phrase-set identity still means the same phrase (UX-3).
 *  none    nothing was saved
 *  ready   the map has not changed since it was saved
 *  review  it changed, or nobody can tell: the user has to confirm the place
 *  lost    it names no phrase that can be resolved in this map
 */
export type SavedPlace = 'none' | 'ready' | 'review' | 'lost';

export function assessSavedPlace(
  navigator: PhraseNavigator,
  savedIndex: number,
  /** Server timestamps. 'this-visit': saved against the map that is loaded now. */
  savedAt: string | null | undefined,
  mapUpdatedAt: string | null | undefined,
): SavedPlace {
  if (!(savedIndex > 0)) return 'none';
  if (navigator.resolveSavedIndex(savedIndex).kind !== 'target') return 'lost';
  if (savedAt === 'this-visit') return 'ready';
  const saved = Date.parse(savedAt ?? '');
  const changed = Date.parse(mapUpdatedAt ?? '');
  return changed <= saved ? 'ready' : 'review'; // false for NaN
}
