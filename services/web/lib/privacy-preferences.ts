/**
 * The privacy preferences of one person, as far as the server has confirmed them (PRIV-01).
 *
 * The rule: "saved" is only said when the server has answered, for this person, that it now holds exactly the value
 * asked for. Whatever is less certain than that is called what it is. The last confirmed value is never replaced by a
 * wish. This module knows what is stored. What the server does with it is another matter.
 */
import { accountOf } from './account';
import { apiFetch } from './api';

export const PRIVACY_KEYS = ['shareReadingProgress', 'shareLibrary', 'shareProfile', 'shareFragments', 'allowInsights'] as const;
export type PrivacyKey = (typeof PRIVACY_KEYS)[number];

/**
 *  idle         nothing to say
 *  saving       asked for, not confirmed
 *  saved        the server holds it
 *  rejected     the server refused it: it holds what it held before
 *  unconfirmed  no usable answer: it may hold either
 */
export type PrivacyPhase = 'idle' | 'saving' | 'saved' | 'rejected' | 'unconfirmed';

export interface PrivacyEntry {
  /** The last value the server has confirmed. */
  confirmed: boolean;
  /** What the person asks for, while it is not settled. */
  wanted: boolean | null;
  phase: PrivacyPhase;
}

export interface PrivacyState {
  /** `ended`: the person who opened this is no longer signed in. Their values are no longer shown. */
  status: 'loading' | 'ready' | 'failed' | 'ended';
  entries: Readonly<Record<PrivacyKey, PrivacyEntry>> | null;
}

/** After this long without an answer, nobody knows any more. */
export const ANSWER_LIMIT_MS = 15_000;

type Outcome =
  | { kind: 'confirmed' | 'unconfirmed'; value?: boolean }
  | { kind: 'rejected' | 'ended' };

const signedIn = (): string | null =>
  accountOf(typeof window === 'undefined' ? null : localStorage.getItem('access_token'));

export class PrivacyPreferences {
  private state: PrivacyState = { status: 'loading', entries: null };
  private readonly account = signedIn();
  private readonly working = new Set<PrivacyKey>();

  constructor(private readonly changed: (state: PrivacyState) => void) {}

  get current(): PrivacyState {
    return this.state;
  }

  /** Still the same person? If not, nothing of theirs stays on the screen. */
  check(): boolean {
    if (this.account !== null && signedIn() === this.account) return true;
    this.set({ status: 'ended', entries: null });
    return false;
  }

  async load(): Promise<void> {
    if (!this.check()) return;
    this.set({ status: 'loading', entries: null });
    const values = await this.ask({ method: 'GET' }).catch((e: unknown) => (isUnauthorized(e) ? 'ended' : null));
    if (!this.check()) return;
    if (values === 'ended') return this.set({ status: 'ended', entries: null });
    // A value the server did not send is not a default: showing one would be an invention.
    if (!values || !PRIVACY_KEYS.every((k) => typeof values[k] === 'boolean')) return this.set({ status: 'failed', entries: null });
    this.set({
      status: 'ready',
      entries: Object.fromEntries(PRIVACY_KEYS.map((k) => [k, { confirmed: values[k], wanted: null, phase: 'idle' }])) as Record<PrivacyKey, PrivacyEntry>,
    });
  }

  /** Asks for a value. One request at a time for each preference: of several wishes only the newest is carried on. */
  async choose(key: PrivacyKey, value: boolean): Promise<void> {
    if (this.state.status !== 'ready' || !this.check()) return;
    this.update(key, { wanted: value, phase: 'saving' });
    if (this.working.has(key)) return;
    this.working.add(key);
    try {
      await this.settle(key);
    } finally {
      this.working.delete(key);
    }
  }

  private async settle(key: PrivacyKey): Promise<void> {
    for (;;) {
      const asked = this.entry(key).wanted as boolean;
      const outcome = await this.save(key, asked);
      if (outcome.kind === 'ended') return this.set({ status: 'ended', entries: null });
      if (!this.check()) return;
      if ('value' in outcome && outcome.value !== undefined) this.update(key, { confirmed: outcome.value });

      const { wanted, confirmed } = this.entry(key);
      if (wanted !== asked) {
        // Another wish came meanwhile, and only that one counts. If the server surely holds it already, it is done.
        if (outcome.kind === 'unconfirmed' || wanted !== confirmed) continue;
        return this.update(key, { wanted: null, phase: outcome.kind === 'confirmed' ? 'saved' : 'idle' });
      }
      return this.update(key, { wanted: null, phase: outcome.kind === 'confirmed' ? 'saved' : outcome.kind });
    }
  }

  private async save(key: PrivacyKey, value: boolean): Promise<Outcome> {
    let answered = true;
    try {
      const answer = await this.ask({ method: 'PATCH', body: JSON.stringify({ [key]: value }), keepalive: true });
      if (answer?.[key] === value) return { kind: 'confirmed', value };
    } catch (e) {
      const status = (e as { status?: unknown }).status;
      if (isUnauthorized(e) || signedIn() !== this.account) return { kind: 'ended' };
      if (typeof status === 'number' && status >= 400 && status < 500 && status !== 408) return { kind: 'rejected' };
      answered = false;
    }
    // The answer is missing, or does not say what was asked. Perhaps the change arrived: look.
    const now = await this.ask({ method: 'GET' }).catch(() => null);
    const held = now?.[key];
    if (typeof held !== 'boolean') return { kind: 'unconfirmed' };
    if (held === value) return { kind: 'confirmed', value };
    // It is not there. But a request without an answer may still be on its way.
    return answered ? { kind: 'rejected' } : { kind: 'unconfirmed', value: held };
  }

  /** The stored preferences of exactly this person, or an error. Anybody else's answer is no answer. */
  private async ask(init: RequestInit): Promise<Record<string, unknown> | null> {
    const account = this.account as string;
    const stop = new AbortController();
    const limit = setTimeout(() => stop.abort(), ANSWER_LIMIT_MS);
    try {
      const user = await apiFetch('/users/me', { ...init, signal: stop.signal }, { account, redirectOnAuthFailure: false });
      return user && user.id === account ? user : null;
    } finally {
      clearTimeout(limit);
    }
  }

  private entry(key: PrivacyKey): PrivacyEntry {
    return (this.state.entries as Record<PrivacyKey, PrivacyEntry>)[key];
  }

  private update(key: PrivacyKey, over: Partial<PrivacyEntry>): void {
    if (!this.state.entries) return; // ended meanwhile
    this.set({ status: 'ready', entries: { ...this.state.entries, [key]: { ...this.state.entries[key], ...over } } });
  }

  private set(state: PrivacyState): void {
    if (this.state.status === 'ended' && state.status === 'ended') return;
    this.state = state;
    this.changed(state);
  }
}

const isUnauthorized = (e: unknown): boolean => (e as { status?: unknown } | null)?.status === 401;
