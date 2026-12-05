/**
 * Phrase navigation: pure, deterministic decisions for phrase selection and
 * the ±2-narrated-phrase controls (NEM-027 E-1A-N).
 *
 * MIRRORED FILE. The web and mobile apps share no module, so this file exists
 * byte-identically at:
 *   services/web/lib/phrase-navigation.ts
 *   services/mobile/src/lib/phrase-navigation.ts
 * Both unit suites fail if the two copies differ. Edit both, or neither.
 *
 * This module never touches media. It returns a target (array position,
 * canonical phrase index, the phrase's own startTime) or an explicit
 * non-movement outcome. Seeking, nudges and offsets (PHRASE_SYNC_OFFSET_SECONDS),
 * pending intents across mode changes (P-E), and time-skip intervals belong to
 * the callers and are unchanged by this module.
 *
 * Product rules (PO-approved; register in
 * docs/reports/nem027-e1a-n-20261205/requirements.md):
 *   D-1  unmatched selected -> nearest PRECEDING narrated phrase (across chapters)
 *   U-1  ...none precedes -> no seek
 *   U-4  heading/separator selected -> NEXT narrated phrase, if available
 *   D-2  controls move exactly two narrated phrases (across chapters)
 *   U-2  fewer than two remain -> the first/last narrated phrase
 *   U-3  from unmatched: resolve via D-1, then move two
 *   P-A  ...no preceding narrated phrase -> no movement, no seek
 *   P-B  already first/last in that direction -> no movement (direction disabled)
 *   P-C  from structural: resolve to the NEXT narrated phrase, then move two
 *   P-D  no narrated phrase at all -> phrase navigation unavailable; time skip kept
 *   UX-8 hybrid -> phrase steps; audio-only -> time-skip intent (no interval here)
 */

/** Minimal phrase shape. Extra fields are ignored; nothing is mutated. */
export interface NavigablePhrase {
  index?: unknown;
  type?: unknown;
  startTime?: unknown;
  endTime?: unknown;
  exception?: unknown;
}

export type PhraseKind = 'narrated' | 'unmatched' | 'structural';
export type NavigationMode = 'hybrid' | 'audio-only';
export type NavigationDirection = 1 | -1;

export interface NavigationTarget {
  /** Array position in the phrase list. */
  position: number;
  /** The phrase's own canonical `index` field, verbatim. */
  phraseIndex: unknown;
  /** The phrase's own startTime, verbatim (may legitimately be 0). */
  startTime: number;
}

export type SelectionRule = 'self' | 'D-1' | 'U-4';
export type StepRule = 'D-2' | 'D-2+U-2' | 'U-3' | 'U-3+U-2' | 'P-C' | 'P-C+U-2';

export type SelectionOutcome =
  | { kind: 'target'; rule: SelectionRule; target: NavigationTarget }
  | { kind: 'no-seek'; rule: 'U-1:no-seek' | 'U-4:none-available' }
  | { kind: 'unavailable'; rule: 'P-D:unavailable' }
  | { kind: 'invalid'; rule: 'invalid-position' };

export type StepOutcome =
  | { kind: 'target'; rule: StepRule; target: NavigationTarget }
  | { kind: 'no-movement'; rule: 'P-A:no-movement' | 'P-B:no-movement' | 'P-C:none-available' }
  | { kind: 'unavailable'; rule: 'P-D:unavailable' }
  | { kind: 'time-skip'; rule: 'UX-8:time-skip-mode'; direction: NavigationDirection }
  | { kind: 'invalid'; rule: 'invalid-position' | 'invalid-direction' | 'invalid-mode' };

export interface NavigationAvailability {
  /** 'phrase' = ±2 narrated controls; 'time' = existing time skip; 'none' = no controls. */
  controls: 'phrase' | 'time' | 'none';
  backward: boolean;
  forward: boolean;
  rule: 'phrase' | 'UX-8:time-skip-mode' | 'P-D:unavailable' | 'invalid-position' | 'invalid-mode';
}

export interface PhraseNavigator {
  readonly length: number;
  /** Array positions of narrated phrases, in canonical map order. */
  readonly narratedPositions: readonly number[];
  kindAt(position: number): PhraseKind | undefined;
  resolveSelection(position: unknown): SelectionOutcome;
  stepNarrated(position: unknown, direction: unknown, mode?: unknown): StepOutcome;
  availability(position: unknown, mode?: unknown): NavigationAvailability;
}

/** Number of narrated phrases one control press moves (D-2). */
export const NARRATED_STEP = 2;

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && isFinite(v);
}

export function classifyPhrase(p: unknown): PhraseKind {
  if (p === null || typeof p !== 'object') return 'structural';
  const ph = p as NavigablePhrase;
  if (ph.type !== undefined && ph.type !== 'text') return 'structural';
  const s = ph.startTime;
  const e = ph.endTime;
  const timed = isFiniteNumber(s) && isFiniteNumber(e) && s >= 0 && s < e;
  return timed && ph.exception !== true ? 'narrated' : 'unmatched';
}

function isMode(m: unknown): m is NavigationMode {
  return m === 'hybrid' || m === 'audio-only';
}

function isDirection(d: unknown): d is NavigationDirection {
  return d === 1 || d === -1;
}

/**
 * Build a navigator over a snapshot of `phrases`. Kinds, canonical indexes and
 * start times are copied at build time, so later mutation of the input cannot
 * change its answers. O(n) to build; each query is O(log n).
 */
export function createPhraseNavigator(phrases: readonly unknown[]): PhraseNavigator {
  const list: readonly unknown[] = Array.isArray(phrases) ? phrases : [];
  const n = list.length;
  const kinds: PhraseKind[] = new Array(n);
  const ids: unknown[] = new Array(n);
  const starts: number[] = new Array(n);
  const order: number[] = [];
  for (let i = 0; i < n; i++) {
    const p = list[i];
    const k = classifyPhrase(p);
    kinds[i] = k;
    ids[i] = p !== null && typeof p === 'object' ? (p as NavigablePhrase).index : undefined;
    if (k === 'narrated') {
      starts[i] = (p as NavigablePhrase).startTime as number;
      order.push(i);
    }
  }
  Object.freeze(order);

  const isPosition = (pos: unknown): pos is number =>
    typeof pos === 'number' && Number.isInteger(pos) && pos >= 0 && pos < n;

  const target = (position: number): NavigationTarget => ({
    position,
    phraseIndex: ids[position],
    startTime: starts[position],
  });

  /** Ordinal (index into `order`) of the last narrated position < pos, or -1. */
  const precedingOrdinal = (pos: number): number => {
    let lo = 0;
    let hi = order.length - 1;
    let found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (order[mid] < pos) {
        found = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return found;
  };

  /** Ordinal of the first narrated position > pos, or -1. */
  const followingOrdinal = (pos: number): number => {
    const o = precedingOrdinal(pos + 1); // last narrated <= pos
    const next = o + 1;
    return next < order.length ? next : -1;
  };

  /** Ordinal of a narrated position (binary search; caller guarantees narrated). */
  const ordinalOf = (pos: number): number => precedingOrdinal(pos + 1);

  const resolveSelection = (position: unknown): SelectionOutcome => {
    if (order.length === 0) return { kind: 'unavailable', rule: 'P-D:unavailable' };
    if (!isPosition(position)) return { kind: 'invalid', rule: 'invalid-position' };
    const k = kinds[position];
    if (k === 'narrated') return { kind: 'target', rule: 'self', target: target(position) };
    if (k === 'unmatched') {
      const o = precedingOrdinal(position);
      return o < 0
        ? { kind: 'no-seek', rule: 'U-1:no-seek' }
        : { kind: 'target', rule: 'D-1', target: target(order[o]) };
    }
    const o = followingOrdinal(position);
    return o < 0
      ? { kind: 'no-seek', rule: 'U-4:none-available' }
      : { kind: 'target', rule: 'U-4', target: target(order[o]) };
  };

  const stepNarrated = (position: unknown, direction: unknown, mode: unknown = 'hybrid'): StepOutcome => {
    if (!isMode(mode)) return { kind: 'invalid', rule: 'invalid-mode' };
    if (!isDirection(direction)) return { kind: 'invalid', rule: 'invalid-direction' };
    if (mode === 'audio-only') return { kind: 'time-skip', rule: 'UX-8:time-skip-mode', direction };
    if (order.length === 0) return { kind: 'unavailable', rule: 'P-D:unavailable' };
    if (!isPosition(position)) return { kind: 'invalid', rule: 'invalid-position' };

    let base: number;
    let rule: 'D-2' | 'U-3' | 'P-C';
    const k = kinds[position];
    if (k === 'narrated') {
      base = ordinalOf(position);
      rule = 'D-2';
    } else if (k === 'unmatched') {
      base = precedingOrdinal(position);
      if (base < 0) return { kind: 'no-movement', rule: 'P-A:no-movement' };
      rule = 'U-3';
    } else {
      base = followingOrdinal(position);
      if (base < 0) return { kind: 'no-movement', rule: 'P-C:none-available' };
      rule = 'P-C';
    }

    const wanted = base + direction * NARRATED_STEP;
    if (wanted >= 0 && wanted < order.length) {
      return { kind: 'target', rule, target: target(order[wanted]) };
    }
    const edge = direction < 0 ? 0 : order.length - 1;
    if (edge === base) return { kind: 'no-movement', rule: 'P-B:no-movement' };
    return { kind: 'target', rule: `${rule}+U-2` as StepRule, target: target(order[edge]) };
  };

  const availability = (position: unknown, mode: unknown = 'hybrid'): NavigationAvailability => {
    if (!isMode(mode)) return { controls: 'none', backward: false, forward: false, rule: 'invalid-mode' };
    if (mode === 'audio-only') {
      return { controls: 'time', backward: true, forward: true, rule: 'UX-8:time-skip-mode' };
    }
    if (order.length === 0) return { controls: 'time', backward: true, forward: true, rule: 'P-D:unavailable' };
    if (!isPosition(position)) {
      return { controls: 'none', backward: false, forward: false, rule: 'invalid-position' };
    }
    return {
      controls: 'phrase',
      backward: stepNarrated(position, -1, mode).kind === 'target',
      forward: stepNarrated(position, 1, mode).kind === 'target',
      rule: 'phrase',
    };
  };

  return Object.freeze({
    length: n,
    narratedPositions: order,
    kindAt: (position: number): PhraseKind | undefined => (isPosition(position) ? kinds[position] : undefined),
    resolveSelection,
    stepNarrated,
    availability,
  });
}

/** One-shot convenience wrappers (build a navigator per call). */
export function resolveSelection(phrases: readonly unknown[], position: unknown): SelectionOutcome {
  return createPhraseNavigator(phrases).resolveSelection(position);
}

export function stepNarrated(
  phrases: readonly unknown[],
  position: unknown,
  direction: unknown,
  mode: unknown = 'hybrid',
): StepOutcome {
  return createPhraseNavigator(phrases).stepNarrated(position, direction, mode);
}

export function navigationAvailability(
  phrases: readonly unknown[],
  position: unknown,
  mode: unknown = 'hybrid',
): NavigationAvailability {
  return createPhraseNavigator(phrases).availability(position, mode);
}
