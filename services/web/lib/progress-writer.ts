/**
 * Puts the reading-position writes of ONE account and ONE book in order (NEM-027 E-1A-I1-R1, PA-I1-03).
 *
 * MIRRORED FILE, byte-identical at:
 *   services/web/lib/progress-writer.ts
 *   services/mobile/src/lib/progress-writer.ts
 *
 * The endpoint keeps whatever reaches it last. So only one request is under way at a time, and the
 * latest intent of the user is sent next. "Latest" means recorded last: moving backward is as
 * legitimate as moving forward, and neither the phrase index nor a clock is compared.
 *
 * This orders what one running app sends. It cannot order other devices, other tabs, or a request
 * that failed here but reaches the server later.
 */

export interface ProgressIntent {
  /** Names this intent, for exact acknowledgement in an offline store. Compared for equality only. */
  id: string;
  phraseIndex: number;
}

export interface ProgressWriterOptions {
  /** Must reject when the server has not confirmed. */
  send: (intent: ProgressIntent) => Promise<unknown>;
  /** A new latest intent, before it is sent. */
  onPending?: (intent: ProgressIntent) => void;
  /** The server confirmed exactly this intent, which may no longer be the latest. */
  onConfirmed?: (intent: ProgressIntent) => void;
}

/** A request that never answers must not hold back newer positions for ever. */
export const SEND_LIMIT_MS = 15000;

interface Entry extends ProgressIntent {
  order: number;
}

let created = 0;
const newId = () => `${Date.now().toString(36)}-${(created += 1).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export class ProgressWriter {
  private latest: Entry | null = null;
  private order = 0;
  /** The order of the newest confirmed intent. */
  private confirmed = 0;
  private underWay = new Set<Entry>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private waiting: Array<(sent: boolean) => void> = [];

  constructor(private readonly options: ProgressWriterOptions) {}

  /** The user is at this phrase now. Sent after `delayMs`, or with an earlier intent's timer. */
  record(phraseIndex: number, delayMs: number): void {
    this.latest = { id: newId(), phraseIndex, order: (this.order += 1) };
    this.options.onPending?.(this.latest);
    if (delayMs <= 0) void this.flush();
    else this.timer ??= setTimeout(() => void this.flush(), delayMs);
  }

  /** An intent stored by an earlier run. Anything recorded since the app started is newer. */
  resume(intent: ProgressIntent): Promise<boolean> {
    if (!this.latest) this.latest = { ...intent, order: (this.order += 1) };
    return this.flush();
  }

  /** Sends the latest intent as soon as its turn comes. Resolves to whether the server has confirmed it. */
  flush(): Promise<boolean> {
    this.stopTimer();
    return new Promise((resolve) => {
      this.waiting.push(resolve);
      this.next(true);
    });
  }

  /**
   * The page may stop running at once, so this cannot wait for its turn. An older request may still be
   * under way: if it is seen to finish after the newer one, the newer one is sent again.
   */
  flushBeforeExit(): void {
    this.stopTimer();
    if (this.unsent() && !this.underWay.has(this.latest as Entry)) this.start(this.latest as Entry);
  }

  /** Nothing left to send, nothing under way. */
  get idle(): boolean {
    return this.underWay.size === 0 && !this.unsent();
  }

  private unsent(): boolean {
    return this.latest !== null && this.latest.order > this.confirmed;
  }

  private next(mayRetry: boolean): void {
    if (this.underWay.size > 0) return;
    if (this.unsent() && mayRetry) this.start(this.latest as Entry);
    else this.waiting.splice(0).forEach((resolve) => resolve(!this.unsent()));
  }

  private start(entry: Entry): void {
    this.underWay.add(entry);
    const finish = (moveOn: boolean) => {
      if (!this.underWay.delete(entry)) return; // already given up on
      clearTimeout(limit);
      this.next(moveOn);
    };
    // Giving up says nothing about the server: it may still process the request.
    const limit = setTimeout(() => finish(this.latest !== entry), SEND_LIMIT_MS);
    this.options.send(entry).then(
      () => {
        this.onSent(entry);
        finish(true);
      },
      () => finish(this.latest !== entry), // a failed latest intent waits for the next occasion
    );
  }

  private onSent(entry: Entry): void {
    if (entry.order < this.confirmed) {
      // Finished after a newer one, which it may have overwritten. Say the newer one again.
      const latest = this.latest as Entry;
      this.confirmed = latest.order - 1;
      this.options.onPending?.(latest);
      if (!this.underWay.has(entry)) this.next(true); // it had been given up on, so nobody else will
      return;
    }
    this.confirmed = entry.order;
    this.options.onConfirmed?.(entry);
  }

  private stopTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64Url(text: string): string {
  let bits = 0;
  let held = 0;
  let out = '';
  for (const c of text.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '')) {
    const v = ALPHABET.indexOf(c);
    if (v < 0) throw new Error('not base64');
    held = ((held << 6) | v) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((held >> bits) & 0xff);
    }
  }
  return out;
}

/**
 * Whose token this is. It survives token renewal. Not an authorization check: the server does that.
 * A token that names nobody stands for itself, as a digest, so the token is never stored in a key.
 */
export function accountOf(token: string | null | undefined): string | null {
  if (!token) return null;
  try {
    const { sub } = JSON.parse(decodeBase64Url(token.split('.')[1]));
    if (typeof sub === 'string' && sub) return sub;
  } catch {
    // not a JWT
  }
  let digest = 5381;
  for (let i = 0; i < token.length; i += 1) digest = ((digest * 33) ^ token.charCodeAt(i)) >>> 0;
  return `token-${digest.toString(36)}`;
}
