/**
 * Seek-controller contracts (NEM-027 E-1A-S1).
 *
 * MIRRORED FILE: contracts.ts, compatibility.ts and seek-controller.ts exist byte-identically in
 *   services/web/lib/playback/ and services/mobile/src/lib/playback/
 * Only the media adapter differs per platform. Architecture: PR #99 at 38191ec (E-1A-R2).
 */

/** Approved playback rates. Canonical positions are never rescaled by rate. */
export const PLAYBACK_RATES: readonly number[] = [0.75, 1, 1.25, 1.5, 2];

export type ControllerMode = 'hybrid' | 'audio-only';

/** Full identity of a playback bundle. A saved reference carries all of it, not just an id. */
export interface BundleDescriptor {
  bundleId: string;
  assetId: string;
  assetSha256: string;
  mapVersion: string;
  phraseSet: string;
  timelineId: string | null;
  qualifiedDurationSeconds: number;
}

/**
 * A narrated phrase, as resolved by the navigation component. `position` is the array position and
 * `phraseIndex` the validated canonical index; the two are never interchangeable.
 */
export interface NarratedPhrase {
  position: number;
  phraseIndex: number;
  startTime: number;
}

export interface PlaybackBundle {
  descriptor: BundleDescriptor;
  /** In map order. `null` = synchronization unavailable (no map, or an incompatible one). */
  narrated: readonly NarratedPhrase[] | null;
}

/** A position saved against an exact bundle. */
export interface SavedReference {
  descriptor: BundleDescriptor;
  stream: 'audio' | 'reading';
  seconds: number | null;
}

// ── media adapter ────────────────────────────────────────────────────────────

/**
 * What an adapter may report. Events are triggers: the controller re-reads the adapter's state and
 * never trusts an event alone.
 */
export type MediaEventType =
  | 'ready' // metadata known; position and duration readable
  | 'seeking' // the engine began a seek
  | 'seeked' // the engine reports that no seek is in flight (not proof of where it landed)
  | 'observed' // the position was sampled
  | 'playing'
  | 'waiting'
  | 'paused'
  | 'ended'
  | 'error';

/** One adapter owns exactly one source and one engine object. It is never reused. */
export interface MediaAdapter {
  /** Begin loading. Called once, after the controller has taken ownership. */
  start(): void;
  position(): number;
  /** Engine-reported duration; NaN when unknown. It may be wrong (stale MP3 headers). */
  duration(): number;
  paused(): boolean;
  ended(): boolean;
  seeking(): boolean;
  /** True when playback is wanted but the engine has no data to play. */
  stalled(): boolean;
  play(): Promise<void>;
  pause(): void;
  seek(seconds: number): void;
  setRate(rate: number): void;
  /**
   * Detach every listener, stop playback and free the engine object. Idempotent; emits nothing
   * afterwards. Resolves once the old engine can no longer be heard; never rejects.
   */
  release(): Promise<void> | void;
}

export type CreateMedia = (url: string, emit: (type: MediaEventType) => void) => MediaAdapter;

/** Injected so that tests control time. Seconds for `now`, milliseconds for `setTimeout`. */
export interface PlaybackClock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

// ── controller outputs ───────────────────────────────────────────────────────

export type PlaybackState =
  | 'IDLE'
  | 'LOADING'
  | 'READY'
  | 'PLAYING'
  | 'PAUSED'
  | 'STALLED'
  | 'ENDED'
  | 'SEEK_UNCONFIRMED'
  | 'RECONCILIATION_REQUIRED'
  | 'PLAYBACK_FAILED'
  | 'DESTROYED';

export type SeekLayer = 'none' | 'pending' | 'confirmed' | 'unconfirmed' | 'cancelled';

/**
 * 'phrase'   a navigation target (P-E can cancel it)
 * 'time'     scrub or time skip
 * 'external' a media-key, lock-screen or OS command routed through the controller
 * 'restore'  a saved position; 'recovery' the controller returning to its last legitimate position;
 * 'replay'   play pressed after the end
 */
export type SeekReason = 'phrase' | 'time' | 'external' | 'restore' | 'recovery' | 'replay';

export type SeekRefusal =
  | 'destroyed'
  | 'not_ready'
  | 'reconciliation_required'
  | 'playback_failed'
  | 'invalid_target';

export type SeekResult = { accepted: true; request: number } | { accepted: false; reason: SeekRefusal };

/** Where the trust in the current position comes from; null = unverified. */
export type PositionOrigin = 'natural_start' | 'confirmed_seek' | null;

/** No compensation model is approved, so accuracy is always reported as unqualified. */
export type Accuracy = 'unqualified';

export type Synchronization =
  | 'available'
  /** Temporary (UX-1): the last legitimate highlight is kept. */
  | 'uncertain'
  /** Persistent (UX-2): audio only, no highlight, show the notice. */
  | 'unavailable';

/** Reasons a position may not be persisted. Empty = eligible. */
export type EligibilityBlock =
  | 'destroyed'
  | 'source_not_ready'
  | 'state'
  | 'position_unverified'
  | 'seek_pending'
  | 'buffering'
  | 'no_progress_yet';

/**
 * A position the caller MAY persist. The controller never writes anything itself.
 * `streams` lists the only streams it may move: audio-only listening never moves reading (PD-5).
 */
export interface EligiblePosition {
  streams: readonly ('reading' | 'audio')[];
  seconds: number;
  bundleId: string;
  /** Both null, or both set. Null means no phrase association exists; nothing is fabricated. */
  phraseIndex: number | null;
  phraseSet: string | null;
  origin: Exclude<PositionOrigin, null>;
  accuracy: Accuracy;
  mode: ControllerMode;
}

export type EligibleTrigger = 'confirmed' | 'continuous' | 'paused' | 'ended';

/** The five layers stay separate: none of them may be inferred from another. */
export interface PlaybackSnapshot {
  state: PlaybackState;
  mode: ControllerMode;
  /** Layer 1. */
  sourceReady: boolean;
  /** Layer 2: last raw engine position. For the scrubber; never persist it. */
  enginePosition: number | null;
  /** Layer 3. */
  seek: SeekLayer;
  pendingTarget: number | null;
  /** The phrase a pending request aims at, so that quick phrase steps can add up. */
  pendingPhrase: NarratedPhrase | null;
  /** Layer 4. */
  accuracy: Accuracy;
  /** Layer 5. */
  eligibility: { eligible: boolean; blocks: readonly EligibilityBlock[] };
  origin: PositionOrigin;
  /** Estimated canonical position, held during uncertainty. */
  estimate: number | null;
  /** Phrase to highlight, or null. */
  highlight: NarratedPhrase | null;
  synchronization: Synchronization;
  wantsPlay: boolean;
  /** The engine refused play() (autoplay policy). A user gesture is needed. */
  playBlocked: boolean;
  rate: number;
  recoveryAttempts: number;
  /** Set when a saved position could not be restored. Preserved verbatim, never reinterpreted. */
  historicalReference: SavedReference | null;
}
