/**
 * Client-side seek controller (NEM-027 E-1A-S1). Not used by any reader yet.
 *
 * MIRRORED FILE (see contracts.ts). Implements the E-1A-R2 state machine (PR #99 at 38191ec) over a
 * platform media adapter. Differences from the reference model are listed, with reasons, in
 * docs/reports/nem027-e1a-s1-20261205/contracts.md section 7.
 *
 * Rules that everything below serves:
 *  - One authoritative engine object. A replaced one is detached, stopped and released, and nothing
 *    it does later can change state.
 *  - An event is a trigger to re-read the engine, never proof by itself.
 *  - Only a controller request whose own `seeking` was seen, that landed within tolerance and stayed
 *    there for a settle window, is confirmed. Continuous playback never confirms a seek.
 *  - Command and observation mappings are the identity: no offset, no compensation.
 *  - The controller writes nothing. It reports positions that a caller MAY persist.
 */
import { timeSkipTarget } from '../reader-navigation';
import { NO_RELATIONS, RelationRegistry, resolveRestore } from './compatibility';
import {
  ControllerMode,
  CreateMedia,
  EligibilityBlock,
  EligiblePosition,
  EligibleTrigger,
  MediaAdapter,
  MediaEventType,
  NarratedPhrase,
  PLAYBACK_RATES,
  PlaybackBundle,
  PlaybackClock,
  PlaybackSnapshot,
  PlaybackState,
  PositionOrigin,
  SavedReference,
  SeekLayer,
  SeekReason,
  SeekResult,
} from './contracts';

// Provisional controller mechanics from E-1A-R2. They decide when a seek is *logically* complete and
// say nothing about how accurately the decoded audio landed.
export const LANDING_TOLERANCE_S = 0.1;
export const SETTLE_S = 0.15;
export const CONFIRM_TIMEOUT_S = 3;
export const BUFFER_TIMEOUT_S = 10;
export const MAX_REISSUES = 1;
export const MAX_RECOVERIES = 3;
export const JUMP_TOLERANCE_S = 0.3;
export const PERSIST_EVERY_S = 5;

/** A `seeking` event belongs to our request when the engine is already at the commanded position. */
const ATTRIBUTION_S = 0.01;
/** Closer to the end than this, there is nothing left to play. */
const END_S = 0.05;
/** Uninterrupted progress that proves a recovered source works, so the attempt count may reset. */
const STABLE_PROGRESS_S = 5;
/**
 * Playing, yet the position has not moved for this long: out of data. Only movement decides, because
 * engines misreport both ways: Firefox can claim enough data while stuck, and WebKit can claim none
 * while it plays normally. A claim of no data only shortens the wait.
 */
const STUCK_S = 1;
const STUCK_WITHOUT_DATA_S = 0.35;
const SEEK_TICK_MS = 50;
const PLAYING_TICK_MS = 250;

/** `saved` must prove it belongs to this bundle; `session` is our own position in the source being reopened. */
type Restore = { kind: 'saved'; reference: SavedReference } | { kind: 'session'; seconds: number };

interface PendingSeek {
  id: number;
  target: number;
  reason: SeekReason;
  phrase: NarratedPhrase | null;
  issuedAt: number;
  ownSeekingSeen: boolean;
  reissues: number;
  settledAt: number | null;
  landedAt: number;
  /** The engine was playing at some point since it settled, so the position may have moved on. */
  moved: boolean;
}

export interface SeekControllerOptions {
  createMedia: CreateMedia;
  clock?: PlaybackClock;
  mode?: ControllerMode;
  relations?: RelationRegistry;
  onChange?: (snapshot: PlaybackSnapshot) => void;
  /** A position the caller may persist. Never called for an unconfirmed or unverified position. */
  onEligiblePosition?: (position: EligiblePosition, trigger: EligibleTrigger) => void;
  /** Supplies a fresh URL for recovery (presigned URLs expire). Defaults to reusing the same one. */
  refreshUrl?: () => Promise<string>;
  /** Diagnostics: why an event, callback or command was ignored, and state decisions. */
  onTrace?: (event: string, detail?: unknown) => void;
}

const systemClock: PlaybackClock = {
  now: () => (typeof performance === 'undefined' ? Date.now() : performance.now()) / 1000,
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

function usableTimeline(bundle: PlaybackBundle): readonly NarratedPhrase[] | null {
  const list = bundle.narrated;
  if (!list || list.length === 0) return null;
  const ok = list.every(
    (p) =>
      Number.isInteger(p.position) && p.position >= 0 &&
      (p.phraseIndex === null || (Number.isInteger(p.phraseIndex) && p.phraseIndex >= 0)) &&
      Number.isFinite(p.startTime) && p.startTime >= 0,
  );
  return ok ? list.map((p) => ({ ...p })) : null;
}

export class SeekController {
  private readonly options: SeekControllerOptions;
  private readonly clock: PlaybackClock;
  private timer: unknown = null;

  // ownership
  private media: MediaAdapter | null = null;
  private epoch = 0;
  private url = '';
  private bundle: PlaybackBundle | null = null;
  private timeline: readonly NarratedPhrase[] | null = null;

  // source-dependent state, cleared by resetPosition()
  private sourceReady = false;
  private enginePosition: number | null = null;
  private pending: PendingSeek | null = null;
  private seekLayer: SeekLayer = 'none';
  private estimate: number | null = null;
  private origin: PositionOrigin = null;
  private originPosition = 0;
  private progressed = false;
  private enginePlaying = false;
  private bufferingSince: number | null = null;
  /** Upper envelope of (position - rate * time), and the last position, for the jump check. */
  private baseline: { lead: number; position: number } | null = null;
  private lastMoved: { position: number; at: number } | null = null;
  private highlight: NarratedPhrase | null = null;
  private highlightHeld = false;
  /** The phrase a confirmed request aimed at; it owns the highlight if the landing fell just short. */
  private landingPhrase: NarratedPhrase | null = null;
  private lastOffered: { seconds: number; phraseIndex: number | null } | null = null;
  private restoring: Restore | null = null;
  private positionLost = false;
  /** The request that failed before anything had been heard. Only the user may try it again. */
  private failedRequest: { seconds: number; reason: SeekReason; phrase: NarratedPhrase | null } | null = null;

  // survives source replacement
  private state: PlaybackState = 'IDLE';
  private mode: ControllerMode;
  private rate = 1;
  private wantsPlay = false;
  private playBlocked = false;
  private requests = 0;
  private recoveryAttempts = 0;
  /**
   * The last position the user earned: one that was really played, or a request of theirs that was confirmed.
   * Where an engine happens to stand when it opens is not one (K-2). Seconds in the current bundle; it never
   * outlives that bundle except as `historicalReference`.
   */
  private lastLegitimate: number | null = null;
  /** The saved reference being restored, until it is confirmed. It is history, not a place to return to. */
  private unconfirmedReference: SavedReference | null = null;
  private failedAt: Restore | null = null;
  private historicalReference: SavedReference | null = null;

  constructor(options: SeekControllerOptions) {
    this.options = options;
    this.clock = options.clock ?? systemClock;
    this.mode = options.mode ?? 'hybrid';
  }

  // ── lifecycle ──────────────────────────────────────────────────────────────

  /** Replace the source. `restore` must carry the full descriptor it was saved against. */
  load(url: string, bundle: PlaybackBundle, restore: SavedReference | null = null): boolean {
    if (this.state === 'DESTROYED') return this.refuse('destroyed');
    this.wantsPlay = false;
    this.recoveryAttempts = 0;
    this.historicalReference = restore === null ? this.reference(this.lastLegitimate) ?? this.unconfirmedReference : null;
    this.unconfirmedReference = restore;
    this.lastLegitimate = null;
    this.failedAt = null;
    this.open(url, bundle, restore && { kind: 'saved', reference: restore });
    return true;
  }

  /**
   * Try again after PLAYBACK_FAILED: from where playback was lost, or from another place the user chose.
   * Only on an explicit user action.
   */
  retry(seconds: number | null = null, play = true): boolean {
    if (this.state !== 'PLAYBACK_FAILED') return this.refuse('not_failed');
    this.recoveryAttempts = 0;
    this.wantsPlay = play;
    this.reopen(seconds === null ? this.failedAt : { kind: 'session', seconds });
    return true;
  }

  private reference(seconds: number | null): SavedReference | null {
    return seconds === null || !this.bundle ? null : { descriptor: this.bundle.descriptor, stream: 'audio', seconds };
  }

  destroy(): void {
    if (this.state === 'DESTROYED') return;
    this.closeMedia();
    this.resetPosition();
    this.wantsPlay = false;
    this.setState('DESTROYED');
    this.stopTimer();
    this.changed();
  }

  private open(url: string, bundle: PlaybackBundle, restore: Restore | null): void {
    const released = this.closeMedia();
    this.resetPosition();
    this.url = url;
    this.bundle = bundle;
    this.timeline = usableTimeline(bundle);
    this.restoring = restore;
    const epoch = this.epoch;
    const media = this.options.createMedia(url, (type) => this.onMediaEvent(epoch, type));
    this.media = media;
    this.setState('LOADING');
    // The old engine must be silent before the new one may become audible.
    if (released) void released.then(() => this.whenOwned(epoch, 'stale_start', () => this.startMedia(media)));
    else this.startMedia(media);
    this.changed();
  }

  private startMedia(media: MediaAdapter): void {
    media.start();
    if (this.rate !== 1) media.setRate(this.rate);
  }

  /** Authority first, then the engine: whatever the old object does next is already ignored. */
  private closeMedia(): Promise<void> | void {
    const media = this.media;
    this.media = null;
    this.epoch += 1;
    return media?.release();
  }

  private whenOwned(epoch: number, why: string, run: () => void): void {
    if (epoch === this.epoch && this.state !== 'DESTROYED') run();
    else this.trace(why);
  }

  private resetPosition(): void {
    this.sourceReady = false;
    this.enginePosition = null;
    this.pending = null;
    this.seekLayer = 'none';
    this.estimate = null;
    this.origin = null;
    this.originPosition = 0;
    this.progressed = false;
    this.enginePlaying = false;
    this.bufferingSince = null;
    this.baseline = null;
    this.lastMoved = null;
    this.highlight = null;
    this.highlightHeld = false;
    this.landingPhrase = null;
    this.lastOffered = null;
    this.restoring = null;
    this.positionLost = false;
    this.failedRequest = null;
    this.playBlocked = false;
  }

  // ── commands ───────────────────────────────────────────────────────────────

  /** Seek to a canonical time: scrub, time skip, or an external command. */
  requestTime(seconds: number, reason: 'time' | 'external' = 'time'): SeekResult {
    return this.request(seconds, reason, null);
  }

  /** Seek to a resolved navigation target. There is no fallback time for a missing target. */
  requestPhrase(target: NarratedPhrase): SeekResult {
    return this.request(target.startTime, 'phrase', { ...target });
  }

  /**
   * Relative skip from where the user is or has just asked to be, so quick presses add up. Refused
   * when there is nowhere to go, so that pressing back at the start is not taken for listening there.
   */
  skipTime(deltaSeconds: number, reason: 'time' | 'external' = 'time'): SeekResult {
    const from = this.pending?.target ?? this.failedRequest?.seconds ?? this.media?.position() ?? NaN;
    const landing = timeSkipTarget(from, deltaSeconds < 0 ? -1 : 1, Math.abs(deltaSeconds), this.knownDuration() ?? 0);
    return this.request(landing ?? NaN, reason, null);
  }

  private request(seconds: number, reason: SeekReason, phrase: NarratedPhrase | null): SeekResult {
    const media = this.media;
    if (!media || !this.bundle || !this.sourceReady) {
      const reasons = { DESTROYED: 'destroyed', PLAYBACK_FAILED: 'playback_failed' } as const;
      const why = reasons[this.state as keyof typeof reasons] ?? 'not_ready';
      this.refuse(why);
      return { accepted: false, reason: why };
    }
    if (this.state === 'RECONCILIATION_REQUIRED') {
      this.refuse('reconciliation_required');
      return { accepted: false, reason: 'reconciliation_required' };
    }
    // A phrase from another map must not be followed by time alone while its text is on screen.
    if (!Number.isFinite(seconds) || (phrase && this.mode === 'hybrid' && !this.inTimeline(phrase))) {
      this.refuse('invalid_target');
      return { accepted: false, reason: 'invalid_target' };
    }
    // Clamp to the qualified duration, not the engine's: a stale MP3 header may report one chapter,
    // and clamping to it would confirm a position nobody asked for.
    const target = Math.min(Math.max(0, seconds), this.knownDuration() ?? Infinity);
    this.requests += 1;
    this.pending = {
      id: this.requests,
      target,
      reason,
      phrase,
      issuedAt: this.clock.now(),
      ownSeekingSeen: false,
      reissues: 0,
      settledAt: null,
      landedAt: 0,
      moved: false,
    };
    this.failedRequest = null;
    this.seekLayer = 'pending';
    this.highlightHeld = true;
    this.trace('request', { id: this.requests, target, reason });
    media.seek(target);
    this.schedule();
    this.changed();
    return { accepted: true, request: this.requests };
  }

  play(): void {
    if (this.state === 'DESTROYED' || this.state === 'PLAYBACK_FAILED' || this.state === 'RECONCILIATION_REQUIRED') {
      this.refuse('play');
      return;
    }
    if (this.sourceReady && !this.pending && this.origin === null && !this.resumeRequest()) {
      this.refuse('no_position');
      return;
    }
    this.wantsPlay = true;
    // A pending restore starts playback itself once confirmed, so nothing is heard from the wrong place.
    if (this.sourceReady && this.pending?.reason !== 'restore') {
      // Play at the end means play again. Engines differ (Chromium does not restart after a paused
      // seek to the end), so make it our own request, which can also be confirmed.
      if (!this.pending && this.atEnd()) this.request(0, 'replay', null);
      this.playMedia();
    }
    this.changed();
  }

  /**
   * Play pressed where the position is unknown. After a failed first request: try exactly that one again.
   * After a cancelled one: go back to where the user was. False: there is neither, so nothing may be heard.
   */
  private resumeRequest(): boolean {
    const failed = this.failedRequest;
    if (failed) return this.request(failed.seconds, failed.reason === 'restore' ? 'time' : failed.reason, failed.phrase).accepted;
    if (this.seekLayer !== 'cancelled') return true; // lost or moved by others: audio may go on (UX-2)
    return this.lastLegitimate !== null && this.request(this.lastLegitimate, 'recovery', null).accepted;
  }

  /** Judged on the qualified duration: the engine's own may be one chapter of a longer book. */
  private atEnd(): boolean {
    const end = this.knownDuration() ?? Infinity;
    // Not `>=`: past an unqualified length the header was wrong, and play must not restart the book.
    return this.state === 'ENDED' || Math.abs((this.media?.position() ?? 0) - end) <= END_S;
  }

  /** Qualified if possible. Otherwise the longest credible value: a short one would cut the book. */
  private knownDuration(): number | null {
    if (!this.bundle) return null;
    if (this.bundle.descriptor) return this.bundle.descriptor.qualifiedDurationSeconds;
    const engine = this.sourceReady ? this.media?.duration() ?? 0 : 0;
    const longest = Math.max(Number.isFinite(engine) ? engine : 0, this.bundle.unqualifiedDurationSeconds ?? 0);
    return longest > 0 ? longest : null;
  }

  pause(): void {
    this.wantsPlay = false;
    if (this.sourceReady) this.media?.pause();
    this.changed();
  }

  private playMedia(): void {
    const media = this.media;
    if (!media) return;
    const epoch = this.epoch;
    const started = media.play();
    this.schedule(); // data may be missing from the very start
    started.then(
      () => this.whenOwned(epoch, 'stale_play_resolution', () => {
        this.playBlocked = false;
        this.changed();
      }),
      (error: unknown) => this.whenOwned(epoch, 'stale_play_rejection', () => {
        const name = (error as { name?: string } | null)?.name;
        this.trace('play_rejected', name);
        if (name !== 'NotAllowedError') return; // aborted by a pause, or followed by an error event
        this.wantsPlay = false;
        this.playBlocked = true;
        this.changed();
      }),
    );
  }

  setRate(rate: number): void {
    if (!PLAYBACK_RATES.includes(rate)) throw new RangeError(`unsupported playback rate ${rate}`);
    this.rate = rate;
    this.media?.setRate(rate);
    if (this.media && this.baseline) this.rebase();
    this.changed();
  }

  /**
   * P-E. A pending seek survives a mode change only if its source, bundle, target and the new mode
   * are still compatible. The source and bundle always are: replacing them drops the request.
   *
   * After a cancellation the engine may already have moved, so its position is not trusted. The
   * controller returns once to the last legitimate position, through the ordinary seek rules. The
   * cancelled target is neither confirmed nor retried.
   */
  setMode(mode: ControllerMode): 'unchanged' | 'retained' | 'cancelled' {
    if (mode === this.mode) return 'unchanged';
    this.mode = mode;
    const p = this.pending;
    if (!p || this.compatibleWithMode(p, mode)) {
      this.changed();
      return p ? 'retained' : 'unchanged';
    }
    this.cancelPending(p);
    if (this.lastLegitimate !== null) this.request(this.lastLegitimate, 'recovery', null);
    else this.silence();
    this.changed();
    return 'cancelled';
  }

  /**
   * The user goes back to the text alone (I-4). The player stays, silent. Whatever was on its way is void, as if
   * the player had been released: it is neither confirmed nor remembered, and its late events mean nothing.
   */
  suspend(): void {
    if (this.state === 'DESTROYED') return;
    const back: Restore | null = this.lastLegitimate === null ? null : { kind: 'session', seconds: this.lastLegitimate };
    // Still opening, or given up: what it was opening for is void too. A saved reference stays, as history.
    if (this.restoring?.kind === 'session') this.restoring = back;
    if (this.failedAt) this.failedAt = back;
    this.failedRequest = null;
    this.positionLost = false;
    if (this.pending) this.cancelPending(this.pending);
    else if (this.origin === null && this.sourceReady) this.seekLayer = 'cancelled';
    this.silence();
    this.changed();
  }

  private cancelPending(p: PendingSeek): void {
    this.trace('intent_cancelled', p.id);
    this.pending = null;
    this.seekLayer = 'cancelled';
    this.distrustPosition();
  }

  private silence(): void {
    this.wantsPlay = false;
    if (this.sourceReady) this.media?.pause();
  }

  /** UX-2 and Q-S1-3: audio may go on, without highlight or persistence, until a seek is confirmed. */
  private losePosition(): void {
    this.trace('position_lost');
    this.distrustPosition();
    this.positionLost = true;
    this.setState('SEEK_UNCONFIRMED');
  }

  private compatibleWithMode(p: PendingSeek, mode: ControllerMode): boolean {
    return p.phrase === null || mode !== 'hybrid' || this.inTimeline(p.phrase);
  }

  private inTimeline(phrase: NarratedPhrase): boolean {
    return Boolean(
      this.timeline?.some(
        (n) => n.position === phrase.position && n.phraseIndex === phrase.phraseIndex && n.startTime === phrase.startTime,
      ),
    );
  }

  // ── engine events ──────────────────────────────────────────────────────────

  private onMediaEvent(epoch: number, type: MediaEventType): void {
    this.whenOwned(epoch, 'stale_event', () => {
      const media = this.media;
      if (!media) return;
      if (type === 'error') return this.recover();
      if (type === 'ready') return this.sourceReady ? this.trace('duplicate_ready') : this.onReady(media);
      if (!this.sourceReady) return this.trace('event_before_ready', type);
      this.enginePosition = media.position();
      this.updateBuffering(media);
      switch (type) {
        case 'seeking':
          this.onSeeking(media);
          break;
        case 'seeked':
          this.onSeeked(media);
          break;
        case 'observed':
          if (this.pending) this.trace('observation_during_seek');
          else this.observe(media);
          break;
        case 'playing':
          if (media.paused()) break; // superseded by a later pause
          this.enginePlaying = true;
          this.wantsPlay = true; // also covers play issued by the OS
          this.playBlocked = false;
          this.rebase();
          if (!this.pending && this.state !== 'SEEK_UNCONFIRMED') this.setState('PLAYING');
          this.schedule();
          break;
        case 'waiting':
          break; // updateBuffering already read the truth
        case 'paused':
          if (!media.paused()) break; // superseded by a later play
          if (!media.ended()) this.wantsPlay = false;
          this.stopped(media, 'PAUSED', 'paused');
          break;
        case 'ended':
          this.wantsPlay = false;
          this.stopped(media, 'ENDED', 'ended');
          break;
      }
      this.changed();
    });
  }

  private onReady(media: MediaAdapter): void {
    this.sourceReady = true;
    this.enginePosition = media.position();
    this.setState('READY');
    const restore = this.restoring;
    this.restoring = null;
    if (restore) {
      let seconds: number;
      if (restore.kind === 'session') seconds = restore.seconds;
      else {
        const outcome = resolveRestore(
          this.options.relations ?? NO_RELATIONS, restore.reference, (this.bundle as PlaybackBundle).descriptor,
        );
        if (outcome.kind !== 'restore') {
          this.trace('reconciliation_required', outcome.reason);
          this.historicalReference = outcome.historicalReference;
          this.wantsPlay = false;
          this.setState('RECONCILIATION_REQUIRED');
          this.changed();
          return;
        }
        seconds = outcome.seconds;
      }
      this.request(seconds, 'restore', null);
    } else {
      this.trust('natural_start', media.position());
    }
    if (this.wantsPlay && !this.pending) this.playMedia();
    this.changed();
  }

  private onSeeking(media: MediaAdapter): void {
    const p = this.pending;
    if (!p) {
      // Nobody asked the controller. Playback continues, but where it is cannot be vouched for.
      this.trace('external_seek');
      this.distrustPosition();
      return;
    }
    if (p.settledAt !== null) {
      p.settledAt = null;
      this.trace('settle_interrupted');
    }
    // Handled late by a busy page, our own seek may already have landed and played on.
    const landed = !media.seeking() && this.consistent(media, p.target, p.issuedAt, !media.paused());
    if (landed || Math.abs(media.position() - p.target) <= ATTRIBUTION_S) p.ownSeekingSeen = true;
    else this.trace('foreign_seeking');
  }

  private onSeeked(media: MediaAdapter): void {
    const p = this.pending;
    if (!p) return this.trace('seeked_without_request');
    if (!p.ownSeekingSeen) return this.trace('seeked_before_own_seeking');
    if (media.seeking()) return this.trace('newer_seek_in_flight');
    if (p.settledAt !== null) return;
    // A playing engine has moved on by the time a busy page handles the event.
    if (!this.consistent(media, p.target, p.issuedAt, !media.paused())) return this.trace('landing_mismatch', media.position());
    p.settledAt = this.clock.now();
    p.landedAt = media.position();
    p.moved = !media.paused();
  }

  /** Is the engine where it would be if it had been at `from` at time `since`? */
  private consistent(media: MediaAdapter, from: number, since: number, moving: boolean): boolean {
    const ahead = media.position() - from;
    const allowance = moving ? (this.clock.now() - since) * this.rate : 0;
    return ahead >= -LANDING_TOLERANCE_S && ahead <= allowance + LANDING_TOLERANCE_S;
  }

  private observe(media: MediaAdapter): void {
    if (this.origin === null || this.bufferingSince !== null) return;
    const position = media.position();
    if (this.enginePlaying && this.baseline) {
      const lead = position - this.clock.now() * this.rate;
      if (position < this.baseline.position - JUMP_TOLERANCE_S || lead > this.baseline.lead + JUMP_TOLERANCE_S) {
        this.trace('unexplained_jump', { from: this.baseline.position, to: position });
        this.distrustPosition();
        return;
      }
      this.baseline = { lead: Math.max(lead, this.baseline.lead), position };
    }
    this.estimate = position;
    if (position > this.originPosition) this.progressed = true;
    if (position - this.originPosition >= STABLE_PROGRESS_S) this.recoveryAttempts = 0;
    this.updateHighlight();
    this.rememberLegitimate();
    if (this.enginePlaying) this.offer('continuous');
  }

  private stopped(media: MediaAdapter, state: 'PAUSED' | 'ENDED', trigger: EligibleTrigger): void {
    this.enginePlaying = false;
    if (this.pending) return;
    if (this.state !== 'SEEK_UNCONFIRMED') this.setState(state);
    this.observe(media);
    this.offer(trigger);
  }

  private updateBuffering(media: MediaAdapter): void {
    const stalled = this.stuck(media);
    if (stalled && this.bufferingSince === null) {
      this.bufferingSince = this.clock.now();
    } else if (!stalled && this.bufferingSince !== null) {
      // The baseline stays: a stall only puts playback behind it, and statuses held back while the
      // app was busy arrive in a burst that a fresh baseline would mistake for a jump.
      this.bufferingSince = null;
      if (this.state === 'STALLED') this.setState(media.paused() ? 'PAUSED' : 'PLAYING');
    }
  }

  private stuck(media: MediaAdapter): boolean {
    if (this.pending || media.paused() || media.ended() || media.seeking()) {
      this.lastMoved = null;
      return false;
    }
    const position = media.position();
    if (this.lastMoved?.position !== position) this.lastMoved = { position, at: this.clock.now() };
    return this.clock.now() - this.lastMoved.at >= (media.stalled() ? STUCK_WITHOUT_DATA_S : STUCK_S);
  }

  // ── time-driven transitions ────────────────────────────────────────────────

  /**
   * Runs while a seek is pending, so nothing waits forever, and slowly while playing, because an
   * engine may run out of data without saying so: Firefox can stop with no `waiting`, no
   * `timeupdate` and a readyState that still claims enough data.
   */
  private tick(): void {
    const media = this.media;
    if (!media || !this.sourceReady) return;
    const now = this.clock.now();
    const wasBuffering = this.bufferingSince !== null;
    this.updateBuffering(media);
    if (wasBuffering !== (this.bufferingSince !== null)) this.changed();
    if (this.bufferingSince !== null && now - this.bufferingSince >= BUFFER_TIMEOUT_S && this.state === 'PLAYING') {
      this.setState('STALLED');
      this.changed();
    }
    const p = this.pending;
    if (!p) return;
    if (!media.paused()) p.moved = p.settledAt !== null || p.moved;
    if (p.settledAt !== null && now - p.settledAt >= SETTLE_S) {
      if (!media.seeking() && this.consistent(media, p.landedAt, p.settledAt, p.moved)) this.confirm(media, p);
      else {
        p.settledAt = null;
        this.trace('settle_inconsistent');
      }
      return;
    }
    const limit = this.bufferingSince !== null ? BUFFER_TIMEOUT_S : CONFIRM_TIMEOUT_S;
    if (now - p.issuedAt < limit) return;
    if (p.reissues < MAX_REISSUES) {
      p.reissues += 1;
      p.issuedAt = now;
      p.ownSeekingSeen = false;
      p.settledAt = null;
      this.trace('reissue', p.id);
      media.seek(p.target);
    } else {
      this.giveUp(p);
    }
  }

  private confirm(media: MediaAdapter, p: PendingSeek): void {
    this.pending = null;
    this.seekLayer = 'confirmed';
    this.trace('confirmed', { id: p.id, target: p.target, landed: p.landedAt });
    this.landingPhrase = p.phrase;
    if (p.reason !== 'recovery' && p.reason !== 'restore') this.recoveryAttempts = 0;
    this.enginePosition = media.position();
    this.unconfirmedReference = null;
    this.trust('confirmed_seek', media.position());
    if (media.ended()) this.setState('ENDED');
    else this.setState(media.paused() ? 'PAUSED' : 'PLAYING');
    // An engine may report a landing where it has no data yet. Then the first movement vouches for it.
    if (!media.stalled()) this.offer('confirmed');
    if (p.reason === 'restore' && this.wantsPlay) this.playMedia();
    this.changed();
  }

  private giveUp(p: PendingSeek): void {
    this.trace('unconfirmed', p.id);
    this.pending = null;
    this.seekLayer = 'unconfirmed';
    this.origin = null;
    if (p.reason === 'recovery') this.losePosition();
    else if (p.reason !== 'restore' && this.lastLegitimate !== null) {
      // Q-S1-3: go back by ourselves. UX-1 keeps the legitimate highlight meanwhile.
      this.request(this.lastLegitimate, 'recovery', null);
    } else {
      // K-2: nothing was heard yet, so there is nowhere to return to. The start of the book is not a substitute.
      this.failedRequest = { seconds: p.target, reason: p.reason, phrase: p.phrase };
      if (this.unconfirmedReference) this.historicalReference = this.unconfirmedReference;
      this.silence();
      this.losePosition();
    }
    this.changed();
  }

  private schedule(): void {
    this.stopTimer();
    if (!this.pending && (this.media?.paused() ?? true)) return;
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      this.tick();
      this.schedule();
    }, this.pending ? SEEK_TICK_MS : PLAYING_TICK_MS);
  }

  private stopTimer(): void {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  // ── recovery ───────────────────────────────────────────────────────────────

  private recover(): void {
    // The latest intent wins, also one that failed or was not carried out yet; then where the user was.
    const intent = this.pending && this.pending.reason !== 'recovery' ? this.pending.target : this.failedRequest?.seconds ?? null;
    const seconds = intent ?? (this.restoring ? null : this.lastLegitimate);
    const target: Restore | null = seconds === null ? this.restoring : { kind: 'session', seconds };
    this.recoveryAttempts += 1;
    this.trace('recover', { attempt: this.recoveryAttempts, seconds });
    if (this.recoveryAttempts > MAX_RECOVERIES) {
      void this.closeMedia();
      this.resetPosition();
      this.failedAt = target;
      this.historicalReference = target?.kind === 'saved' ? target.reference : this.reference(target?.seconds ?? null) ?? this.unconfirmedReference;
      this.wantsPlay = false;
      this.setState('PLAYBACK_FAILED');
      this.changed();
      return;
    }
    this.reopen(target);
  }

  /** Reopen the same bundle, with a fresh URL if one can be had. The wish to play is kept. */
  private reopen(target: Restore | null): void {
    const bundle = this.bundle as PlaybackBundle;
    if (!this.options.refreshUrl) return this.open(this.url, bundle, target);
    // Silence the failed engine now; the new one waits for its URL.
    void this.closeMedia();
    this.resetPosition();
    this.restoring = target;
    this.setState('LOADING');
    this.changed();
    const epoch = this.epoch;
    const previous = this.url;
    this.options.refreshUrl().catch(() => previous).then((url) =>
      this.whenOwned(epoch, 'stale_url', () => this.open(url, bundle, this.restoring))); // it may be void by now
  }

  // ── position, highlight, eligibility ───────────────────────────────────────

  private trust(origin: 'natural_start' | 'confirmed_seek', position: number): void {
    this.origin = origin;
    this.originPosition = position;
    this.estimate = position;
    this.progressed = false;
    this.highlightHeld = false;
    this.positionLost = false;
    this.rebase();
    this.updateHighlight();
    this.rememberLegitimate();
  }

  private distrustPosition(): void {
    this.origin = null;
    this.highlight = null;
    this.highlightHeld = false;
    this.landingPhrase = null;
  }

  private rebase(): void {
    const media = this.media;
    if (!media) return;
    const position = media.position();
    this.baseline = { lead: position - this.clock.now() * this.rate, position };
  }

  private rememberLegitimate(): void {
    if (this.estimate !== null && !this.unheardStart()) this.lastLegitimate = this.estimate;
  }

  /** The engine opened here by itself, and nothing has been played yet. */
  private unheardStart(): boolean {
    return this.origin === 'natural_start' && !this.progressed;
  }

  /** UX-7: the last narrated phrase that has begun, in map order; none before the first. */
  private updateHighlight(): void {
    if (this.highlightHeld) return;
    if (!this.timeline || this.origin === null || this.estimate === null || this.unheardStart()) {
      this.highlight = null;
      return;
    }
    const aimed = this.landingPhrase;
    if (aimed && this.estimate < aimed.startTime && aimed.startTime - this.estimate <= LANDING_TOLERANCE_S) {
      this.highlight = aimed;
      return;
    }
    this.landingPhrase = null;
    this.highlight = this.phraseAt(this.estimate);
  }

  private phraseAt(seconds: number): NarratedPhrase | null {
    let current: NarratedPhrase | null = null;
    for (const p of this.timeline ?? []) {
      if (p.startTime > seconds) break;
      current = p;
    }
    return current;
  }

  private eligibilityBlocks(): EligibilityBlock[] {
    const blocks: EligibilityBlock[] = [];
    if (this.state === 'DESTROYED') blocks.push('destroyed');
    if (!this.sourceReady) blocks.push('source_not_ready');
    if (!['READY', 'PLAYING', 'PAUSED', 'ENDED'].includes(this.state)) blocks.push('state');
    if (this.origin === null || this.estimate === null) blocks.push('position_unverified');
    if (this.pending) blocks.push('seek_pending');
    if (this.bufferingSince !== null) blocks.push('buffering');
    if (this.unheardStart()) blocks.push('no_progress_yet');
    return blocks;
  }

  /** The current position in persistable form, or null when it is not eligible. */
  eligiblePosition(): EligiblePosition | null {
    if (this.eligibilityBlocks().length > 0) return null;
    const descriptor = (this.bundle as PlaybackBundle).descriptor;
    const phrase = this.highlight?.phraseIndex == null ? null : this.highlight;
    return {
      streams: this.mode === 'hybrid' && phrase ? ['reading', 'audio'] : ['audio'],
      seconds: this.estimate as number,
      bundleId: descriptor?.bundleId ?? null,
      phraseIndex: phrase ? phrase.phraseIndex : null,
      phraseSet: phrase ? descriptor?.phraseSet ?? null : null,
      origin: this.origin as Exclude<PositionOrigin, null>,
      accuracy: 'unqualified',
      mode: this.mode,
    };
  }

  private offer(trigger: EligibleTrigger): void {
    const position = this.eligiblePosition();
    if (!position) return;
    const last = this.lastOffered;
    if (last && last.phraseIndex === position.phraseIndex) {
      const distance = Math.abs(position.seconds - last.seconds);
      if (distance === 0 || (trigger === 'continuous' && distance < PERSIST_EVERY_S)) return;
    }
    this.lastOffered = { seconds: position.seconds, phraseIndex: position.phraseIndex };
    this.options.onEligiblePosition?.(position, trigger);
  }

  // ── output ─────────────────────────────────────────────────────────────────

  snapshot(): PlaybackSnapshot {
    const blocks = this.eligibilityBlocks();
    return {
      state: this.state,
      mode: this.mode,
      sourceReady: this.sourceReady,
      enginePosition: this.enginePosition,
      seek: this.seekLayer,
      pendingTarget: this.pending?.target ?? null,
      pendingPhrase: this.pending?.phrase ?? null,
      accuracy: 'unqualified',
      eligibility: { eligible: blocks.length === 0, blocks },
      origin: this.origin,
      estimate: this.estimate,
      highlight: this.highlight,
      logicalPhrase: this.pending ? this.pending.phrase ?? this.phraseAt(this.pending.target)
        : this.unheardStart() ? this.phraseAt(this.estimate as number) : this.highlight,
      durationSeconds: this.knownDuration() ?? 0,
      positionLost: this.positionLost,
      retryTarget: this.failedRequest?.seconds ?? null,
      legitimate: this.lastLegitimate,
      synchronization: !this.timeline || this.positionLost
        ? 'unavailable'
        : this.origin === null || this.pending || this.bufferingSince !== null
          ? 'uncertain'
          : 'available',
      wantsPlay: this.wantsPlay,
      playBlocked: this.playBlocked,
      rate: this.rate,
      recoveryAttempts: this.recoveryAttempts,
      historicalReference: this.historicalReference,
    };
  }

  private setState(state: PlaybackState): void {
    this.state = state;
  }

  private changed(): void {
    this.options.onChange?.(this.snapshot());
  }

  private trace(event: string, detail?: unknown): void {
    this.options.onTrace?.(event, detail);
  }

  private refuse(why: string): false {
    this.trace('refused', why);
    return false;
  }
}
