/**
 * Deterministic fake engine and clock for the controller tests (logical guarantees only). Written
 * from the HTMLMediaElement event order, not from the controller. Mirrored on web and mobile.
 */
import type { MediaAdapter, MediaEventType, PlaybackClock } from '../../../../src/lib/playback/contracts';

const STEP = 0.01;

export class FakeClock implements PlaybackClock {
  time = 0;
  private tasks: Array<{ at: number; id: number; fn: () => void }> = [];
  private ids = 0;
  engines: FakeEngine[] = [];

  now = () => this.time;
  setTimeout = (fn: () => void, ms: number) => {
    this.tasks.push({ at: this.time + ms / 1000, id: ++this.ids, fn });
    return this.ids;
  };
  clearTimeout = (id: unknown) => {
    this.tasks = this.tasks.filter((t) => t.id !== id);
  };
  get pendingTimers() {
    return this.tasks.length;
  }

  async advance(seconds: number) {
    const end = this.time + seconds;
    while (this.time < end - 1e-9) {
      this.time = Math.round((this.time + STEP) * 1000) / 1000;
      this.engines.forEach((e) => e.step(STEP));
      const due = this.tasks.filter((t) => t.at <= this.time + 1e-9).sort((a, b) => a.at - b.at || a.id - b.id);
      this.tasks = this.tasks.filter((t) => !due.includes(t));
      due.forEach((t) => t.fn());
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    }
  }
}

export interface EngineFaults {
  failOnLoad?: boolean;
  dropSeeked?: boolean;
  duplicateEvents?: boolean;
  /** Where a seek really lands. */
  landing?: (target: number) => number;
  refusePlay?: string;
  duration?: number;
  latency?: number;
  /** Delay before this engine's release() is complete. */
  releaseAfter?: number;
}

export class FakeEngine implements MediaAdapter {
  pos = 0;
  rate = 1;
  isPaused = true;
  isEnded = false;
  isSeeking = false;
  starved = false;
  released = false;
  started = false;
  callsAfterRelease = 0;
  commands: number[] = [];
  private seekDone = 0;
  private target = 0;
  private sampled = 0;
  private wasStarved = false;
  private abortPlay: ((e: unknown) => void) | null = null;

  constructor(
    readonly clock: FakeClock,
    readonly url: string,
    /** Public so tests can deliver late events from a released engine. */
    readonly emit: (t: MediaEventType) => void,
    readonly faults: EngineFaults,
  ) {
    clock.engines.push(this);
  }

  get audible() {
    return !this.isPaused && !this.released;
  }
  private use() {
    if (this.released) this.callsAfterRelease += 1;
    return !this.released;
  }
  private fire(type: MediaEventType, delay = 0) {
    const send = () => {
      if (this.released) return;
      this.emit(type);
      if (this.faults.duplicateEvents) this.emit(type);
    };
    this.clock.setTimeout(send, delay * 1000);
  }

  start() {
    this.started = true;
    this.fire(this.faults.failOnLoad ? 'error' : 'ready', 0.02);
  }
  position = () => this.pos;
  duration = () => this.faults.duration ?? 600;
  paused = () => this.isPaused;
  ended = () => this.isEnded;
  seeking = () => this.isSeeking;
  stalled = () => !this.isPaused && !this.isSeeking && this.starved;

  play() {
    if (!this.use()) return Promise.reject(new Error('released'));
    if (this.faults.refusePlay) {
      return Promise.reject(Object.assign(new Error('refused'), { name: this.faults.refusePlay }));
    }
    this.isPaused = false;
    this.isEnded = false;
    return new Promise<void>((resolve, reject) => {
      this.abortPlay = reject;
      this.clock.setTimeout(() => {
        if (this.abortPlay !== reject) return;
        this.abortPlay = null;
        this.emit('playing');
        resolve();
      }, 50);
    });
  }
  pause() {
    if (!this.use()) return;
    this.halt();
    this.fire('paused');
  }
  private halt() {
    this.isPaused = true;
    this.abortPlay?.(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    this.abortPlay = null;
  }
  seek(seconds: number) {
    if (!this.use()) return;
    this.commands.push(seconds);
    this.moveTo(seconds);
  }
  /** A seek nobody asked the controller for. */
  externalSeek(seconds: number) {
    this.moveTo(seconds);
  }
  private moveTo(seconds: number) {
    this.target = Math.min(seconds, this.duration());
    this.pos = this.target;
    this.isSeeking = true;
    this.isEnded = false;
    this.seekDone = this.clock.time + (this.faults.latency ?? 0.05);
    this.fire('seeking');
  }
  setRate(rate: number) {
    if (this.use()) this.rate = rate;
  }
  release() {
    if (this.released) return undefined;
    this.halt();
    this.released = true;
    const delay = this.faults.releaseAfter;
    if (delay === undefined) return undefined;
    return new Promise<void>((resolve) => void this.clock.setTimeout(resolve, delay * 1000));
  }

  step(dt: number) {
    if (this.released || !this.started) return;
    if (this.isSeeking && !this.starved && this.clock.time >= this.seekDone - 1e-9) {
      this.isSeeking = false;
      this.pos = this.faults.landing ? this.faults.landing(this.target) : this.target;
      if (!this.faults.dropSeeked) this.fire('seeked');
    }
    if (this.isPaused || this.isSeeking) return;
    if (this.starved !== this.wasStarved) {
      this.wasStarved = this.starved;
      this.fire(this.starved ? 'waiting' : 'playing');
    }
    if (this.starved) return;
    this.pos = Math.min(this.duration(), this.pos + dt * this.rate);
    this.sampled += dt;
    if (this.sampled >= 0.25 - 1e-9) {
      this.sampled = 0;
      this.fire('observed');
    }
    if (this.pos >= this.duration()) {
      this.isPaused = true;
      this.isEnded = true;
      this.fire('paused');
      this.fire('ended');
    }
  }
}
