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
 * Every target has a validated canonical identity (PA-NI-01; rules in
 * docs/reports/nem027-e1a-ni-20261205/identity-spec.md). A landing phrase whose
 * identity is unsafe yields 'invalid-identity': it is neither skipped nor repaired.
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
  /** The phrase's own canonical `index` field: validated, and not the array position. */
  phraseIndex: number;
  /** The phrase's own startTime, verbatim (may legitimately be 0). */
  startTime: number;
}

/** Why a phrase's canonical `index` cannot be trusted (PA-NI-01). */
export type IdentityFault = 'missing' | 'malformed' | 'out-of-range' | 'duplicate' | 'out-of-order';

/** The landing phrase exists but has no safe identity. `position` is diagnostic, never a seek target. */
export interface InvalidIdentity {
  kind: 'invalid';
  rule: 'invalid-identity';
  fault: IdentityFault;
  position: number;
}

/** Largest canonical index the backend can store (PostgreSQL int). */
export const MAX_PHRASE_INDEX = 2147483647;

export type SelectionRule = 'self' | 'D-1' | 'U-4';
export type StepRule = 'D-2' | 'D-2+U-2' | 'U-3' | 'U-3+U-2' | 'P-C' | 'P-C+U-2';

export type SelectionOutcome =
  | { kind: 'target'; rule: SelectionRule; target: NavigationTarget }
  | { kind: 'no-seek'; rule: 'U-1:no-seek' | 'U-4:none-available' }
  | { kind: 'unavailable'; rule: 'P-D:unavailable' }
  | { kind: 'invalid'; rule: 'invalid-position' }
  | InvalidIdentity;

export type SavedIndexOutcome = SelectionOutcome | { kind: 'invalid'; rule: 'unresolved-saved-index' };

export type StepOutcome =
  | { kind: 'target'; rule: StepRule; target: NavigationTarget }
  | { kind: 'no-movement'; rule: 'P-A:no-movement' | 'P-B:no-movement' | 'P-C:none-available' }
  | { kind: 'unavailable'; rule: 'P-D:unavailable' }
  | { kind: 'time-skip'; rule: 'UX-8:time-skip-mode'; direction: NavigationDirection }
  | { kind: 'invalid'; rule: 'invalid-position' | 'invalid-direction' | 'invalid-mode' }
  | InvalidIdentity;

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
  /** Resolve a persisted `phraseIndex`, only when position and canonical index agree on it. */
  resolveSavedIndex(saved: unknown): SavedIndexOutcome;
  /**
   * The canonical index to save when the user is READING at this position, or null. Reading needs a text and a safe
   * identity; it never needs a time (K-1). A heading or break stands for the text that follows it.
   */
  readingIndexAt(position: unknown): number | null;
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

/** Text a person can read, narrated or not. Its times say nothing about that: a book without audio has none. */
export function isReadable(p: unknown): boolean {
  return classifyPhrase(p) !== 'structural';
}

function isMode(m: unknown): m is NavigationMode {
  return m === 'hybrid' || m === 'audio-only';
}

function isDirection(d: unknown): d is NavigationDirection {
  return d === 1 || d === -1;
}

/**
 * The identity fault of every entry (undefined = safe), in one O(n) pass each way.
 * Nothing is coerced or renumbered.
 */
function identityFaults(ids: readonly unknown[]): Array<IdentityFault | undefined> {
  const faults: Array<IdentityFault | undefined> = new Array(ids.length);
  const counts = new Map<number, number>();
  ids.forEach((id, i) => {
    if (id === undefined) faults[i] = 'missing';
    else if (typeof id !== 'number' || !Number.isInteger(id)) faults[i] = 'malformed';
    else if (id < 0 || id > MAX_PHRASE_INDEX) faults[i] = 'out-of-range';
    else counts.set(id, (counts.get(id) ?? 0) + 1);
  });
  const unique: number[] = []; // positions still fault-free
  ids.forEach((id, i) => {
    if (faults[i]) return;
    if (counts.get(id as number) !== 1) faults[i] = 'duplicate';
    else unique.push(i);
  });
  // Both sides of an inversion are unsafe: nothing says which one is right.
  let highest = -1;
  for (const i of unique) {
    const id = ids[i] as number;
    if (id < highest) faults[i] = 'out-of-order';
    else highest = id;
  }
  let lowest = Infinity;
  for (let k = unique.length - 1; k >= 0; k--) {
    const id = ids[unique[k]] as number;
    if (id > lowest) faults[unique[k]] = 'out-of-order';
    else lowest = id;
  }
  return faults;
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
  const faults = identityFaults(ids);

  const isPosition = (pos: unknown): pos is number =>
    typeof pos === 'number' && Number.isInteger(pos) && pos >= 0 && pos < n;

  /** Land on a narrated position, or refuse when its canonical identity is unsafe. */
  const land = <R extends SelectionRule | StepRule>(
    rule: R,
    position: number,
  ): { kind: 'target'; rule: R; target: NavigationTarget } | InvalidIdentity => {
    const fault = faults[position];
    if (fault) return { kind: 'invalid', rule: 'invalid-identity', fault, position };
    return {
      kind: 'target',
      rule,
      target: { position, phraseIndex: ids[position] as number, startTime: starts[position] },
    };
  };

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
    if (k === 'narrated') return land('self', position);
    if (k === 'unmatched') {
      const o = precedingOrdinal(position);
      return o < 0
        ? { kind: 'no-seek', rule: 'U-1:no-seek' }
        : land('D-1', order[o]);
    }
    const o = followingOrdinal(position);
    return o < 0
      ? { kind: 'no-seek', rule: 'U-4:none-available' }
      : land('U-4', order[o]);
  };

  const resolveSavedIndex = (saved: unknown): SavedIndexOutcome => {
    if (order.length === 0) return { kind: 'unavailable', rule: 'P-D:unavailable' };
    // Writers disagree (web stores the position, mobile the canonical index), so a
    // saved value is trusted only where both readings name the same phrase.
    if (!isPosition(saved) || faults[saved] || ids[saved] !== saved) {
      return { kind: 'invalid', rule: 'unresolved-saved-index' };
    }
    return resolveSelection(saved);
  };

  const readingIndexAt = (position: unknown): number | null => {
    if (!isPosition(position)) return null;
    let at = position;
    while (at < n && kinds[at] === 'structural') at += 1;
    return at < n && !faults[at] ? (ids[at] as number) : null; // never the position, nor another phrase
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
    if (wanted >= 0 && wanted < order.length) return land(rule, order[wanted]);
    const edge = direction < 0 ? 0 : order.length - 1;
    if (edge === base) return { kind: 'no-movement', rule: 'P-B:no-movement' };
    return land(`${rule}+U-2` as StepRule, order[edge]);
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
    resolveSavedIndex,
    readingIndexAt,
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
