/**
 * Connects the navigation component, the seek controller and the readers (NEM-027 E-1A-I1). Pure.
 *
 * MIRRORED FILE (see contracts.ts).
 */
import type { PhraseNavigator } from '../phrase-navigation';
import { ReadingMode, TransportControls, transportControls } from '../reader-navigation';
import { isValidDescriptor, sameDescriptor } from './compatibility';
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
export type PlaybackNotice = 'no-sync' | 'position-lost' | 'seek-failed' | 'failed' | null;

export function noticeFor(snapshot: PlaybackSnapshot): PlaybackNotice {
  if (snapshot.state === 'IDLE' || snapshot.state === 'DESTROYED') return null;
  if (snapshot.state === 'PLAYBACK_FAILED') return 'failed';
  if (snapshot.retryTarget !== null) return 'seek-failed';
  if (snapshot.positionLost) return 'position-lost';
  return snapshot.synchronization === 'unavailable' ? 'no-sync' : null;
}

/** A reading place, and what is known about the phrase list its index refers to. */
export type ReadingPlace =
  /** Reached during this visit, in exactly this loaded map. */
  | { index: unknown; source: PlaybackBundle }
  /** From the server. The legacy API names no phrase list, so `identity` is null. */
  | { index: unknown; identity: BundleDescriptor | null };

/**
 * The place a progress response describes, kept exactly as received. Without a record the endpoint
 * answers a bare index 0; a record at phrase 0 also carries its id or its date.
 */
export function historicalPlace(response: unknown): ReadingPlace | null {
  if (response === null || typeof response !== 'object') return null;
  const r = response as { phraseIndex?: unknown; id?: unknown; updatedAt?: unknown };
  const recorded = Boolean(r.id) || Boolean(r.updatedAt);
  if (!recorded && (r.phraseIndex === 0 || r.phraseIndex === undefined || r.phraseIndex === null)) return null;
  return { index: r.phraseIndex, identity: null };
}

/**
 * What a place may be used for (PA-I1-01).
 *  none        nothing was saved
 *  current     reached during this visit in the map that is loaded now
 *  verified    from an earlier visit, with the identity of the same phrase list
 *  unverified  from an earlier visit, without an identity: it resolves here, but may be another phrase.
 *              Only the user can decide to go there, and that is a new choice, not a confirmation
 *  invalid     it names no phrase here from which narration can be reached, or it belongs to another list
 *
 * Dates take no part in this. The server dates a write when it arrives, so a late write from an old
 * map is newer than the new map.
 */
export type PlaceStanding = 'none' | 'current' | 'verified' | 'unverified' | 'invalid';

export function assessPlace(navigator: PhraseNavigator, place: ReadingPlace | null, loaded: PlaybackBundle): PlaceStanding {
  if (place === null) return 'none';
  if (navigator.resolveSavedIndex(place.index).kind !== 'target') return 'invalid';
  if ('source' in place) return place.source === loaded ? 'current' : 'unverified';
  if (place.identity === null) return 'unverified';
  return hasIdentityOf(place.identity, loaded) ? 'verified' : 'invalid';
}

const hasIdentityOf = (identity: BundleDescriptor | null, loaded: PlaybackBundle): boolean =>
  isValidDescriptor(identity) && isValidDescriptor(loaded.descriptor) && sameDescriptor(identity, loaded.descriptor);

/** Where to open the text: the phrase that has this index in this list, or null. Never the nearest one. */
export function textPosition(phrases: readonly { index?: unknown }[], place: ReadingPlace | null): number | null {
  const index = place?.index;
  return typeof index === 'number' && Number.isInteger(index) && index >= 0 && phrases[index]?.index === index ? index : null;
}

/**
 * The text stands at a place from an earlier visit that nobody can confirm (Q-R1-1): say so. Not at the
 * beginning, where every book opens, and not once the user has reached a place in this visit.
 */
export function textPlaceUnconfirmed(phrases: readonly { index?: unknown }[], place: ReadingPlace | null, loaded: PlaybackBundle): boolean {
  return place !== null && 'identity' in place && (textPosition(phrases, place) ?? 0) > 0 && !hasIdentityOf(place.identity, loaded);
}
