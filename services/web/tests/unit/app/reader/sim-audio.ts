/**
 * A simulated HTMLAudioElement for mounting the real reader in jsdom, driven by fake timers. It
 * reproduces event order and timing, not decoding. Every position command is recorded, so "no seek"
 * is observed, not inferred. Real engines are qualified by the browser harness.
 */
export interface SimFaults {
  failOnLoad?: boolean;
  /** Seeks to these targets never complete. */
  stuckAt?: (target: number) => boolean;
  refusePlay?: boolean;
  /** Play works, but the engine never says `playing`. */
  silentResume?: boolean;
}

const STEP_MS = 50;

export class SimAudio {
  static all: SimAudio[] = [];
  static faults: SimFaults = {};
  static latencyMs = 50;
  static durationSeconds = 30;

  readonly el = document.createElement('audio');
  readonly seeks: number[] = [];
  pos = 0;
  paused = true;
  seeking = false;
  starved = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private sinceUpdate = 0;

  constructor() {
    SimAudio.all.push(this);
    const get = (name: string, read: () => unknown, write?: (v: any) => void) =>
      Object.defineProperty(this.el, name, { configurable: true, get: read, set: write });
    get('currentTime', () => this.pos, (v) => { this.seeks.push(v); this.moveTo(v); });
    get('duration', () => SimAudio.durationSeconds);
    get('paused', () => this.paused);
    get('ended', () => this.pos >= SimAudio.durationSeconds);
    get('seeking', () => this.seeking);
    get('readyState', () => (this.starved ? 2 : 4));
    this.el.play = () => {
      if (SimAudio.faults.refusePlay) return Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' }));
      this.paused = false;
      setTimeout(() => !this.paused && !SimAudio.faults.silentResume && this.fire('playing'), 10);
      return Promise.resolve();
    };
    this.el.pause = () => {
      if (this.paused) return;
      this.paused = true;
      setTimeout(() => this.fire('pause'), 0);
    };
    this.el.load = () => this.stop();
    setTimeout(() => {
      if (!this.el.hasAttribute('src')) return;
      this.fire(SimAudio.faults.failOnLoad ? 'error' : 'loadedmetadata');
      this.timer = setInterval(() => this.step(), STEP_MS);
    }, 20);
  }

  fire(name: string) {
    this.el.dispatchEvent(new Event(name));
  }
  /** Also what native controls would do. */
  moveTo(seconds: number) {
    this.pos = Math.min(seconds, SimAudio.durationSeconds);
    this.seeking = true;
    const target = this.pos;
    setTimeout(() => this.fire('seeking'), 0);
    if (SimAudio.faults.stuckAt?.(seconds)) return;
    setTimeout(() => {
      if (this.pos !== target) return;
      this.seeking = false;
      this.fire('seeked');
    }, SimAudio.latencyMs);
  }
  get audible() {
    return !this.paused && this.el.hasAttribute('src');
  }
  private stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
  private step() {
    if (this.paused || this.seeking || this.starved) return;
    this.pos = Math.min(SimAudio.durationSeconds, this.pos + (STEP_MS / 1000) * this.el.playbackRate);
    this.sinceUpdate += STEP_MS;
    if (this.sinceUpdate >= 250) {
      this.sinceUpdate = 0;
      this.fire('timeupdate');
    }
    if (this.pos >= SimAudio.durationSeconds) {
      this.paused = true;
      this.fire('pause');
      this.fire('ended');
    }
  }

  static install() {
    SimAudio.all = [];
    SimAudio.faults = {};
    SimAudio.latencyMs = 50;
    SimAudio.durationSeconds = 30;
    (window as any).Audio = function Audio() { return new SimAudio().el; };
  }
  static get now() {
    return SimAudio.all[SimAudio.all.length - 1];
  }
}
