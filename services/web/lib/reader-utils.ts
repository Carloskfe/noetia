import { isReadable } from './phrase-navigation';

export interface Phrase {
  index: number;
  text: string;
  startTime: number;
  endTime: number;
  type?: 'text' | 'heading' | 'paragraph-break';
}

export interface Fragment {
  id: string;
  bookId: string;
  userId: string;
  text: string;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Chapter {
  index: number;
  title: string;
}

export function extractChapters(phrases: Phrase[]): Chapter[] {
  return phrases
    .filter((p) => p.type === 'heading' && p.text.trim())
    .map((p) => ({ index: p.index, title: p.text }));
}

/**
 * Returns the ARRAY index of the phrase being narrated at `currentTime`, or -1
 * before the first timed phrase begins.
 *
 * The phrases array interleaves timed 'text' phrases with zero-duration
 * structural markers ('heading' / 'paragraph-break', which carry
 * startTime === endTime === 0 — see phrase-splitter.service.ts). Those markers
 * make the array's startTimes NON-monotonic, so a plain binary search misfires:
 * a marker landing on the search midpoint sends it the wrong way and it returns
 * a neighbouring phrase or -1 (the root cause of the highlight jumping to the
 * wrong phrase, dropping out, and the auto-scroll — gated on index >= 0 — not
 * advancing in Escucha Activa / hybrid mode).
 *
 * We instead scan the timed phrases in order and return the last one that has
 * started (startTime <= currentTime). Skipping the zero-duration markers keeps
 * the sequence monotonic, and "last started" keeps a phrase highlighted through
 * the small gaps Whisper leaves between phrases (and after the final phrase),
 * rather than blinking to nothing.
 */
export function phraseAt(phrases: Phrase[], currentTime: number): number {
  let active = -1;

  for (let i = 0; i < phrases.length; i++) {
    const p = phrases[i];
    if (p.endTime <= p.startTime) continue; // skip zero-duration structural markers
    if (currentTime < p.startTime) break;   // timed phrases are sorted — we're past it
    active = i;                              // last timed phrase that has started
    if (currentTime < p.endTime) return i;  // exact interval hit
  }

  return active;
}

/**
 * The gap (seconds) between a phrase's marked `startTime` and its audible onset.
 *
 * Whisper marks `startTime` at the earliest onset of the phrase's first word,
 * which lands a fraction of a second BEFORE the narrator is audibly into the
 * phrase. Two symptoms fall out of that early marking, and both are the SAME
 * quantity, so we model it with one offset and apply it consistently:
 *
 *  1. Highlight leads the audio — resolving the active phrase at exactly
 *     `currentTime` flips the highlight to the next phrase before you hear it,
 *     so text and audio drift a beat apart. Fix: resolve the highlight at
 *     `currentTime - offset` so the current phrase stays lit until the next one
 *     is actually being spoken (see activePhraseForPlayback).
 *  2. Seek lands one phrase early — MP3 seek snaps to the nearest frame, often a
 *     hair before `startTime`, so a raw seek resolves to the PREVIOUS phrase.
 *     Fix: land the seek at `startTime + offset`, on the audible onset.
 *
 * Because highlighting subtracts the offset and seeking adds it, a seek to
 * phrase i (playing OR paused) resolves straight back to i — no flash to the
 * neighbour. ~250ms firmly corrects the lead while staying below the threshold
 * where a highlight lag becomes noticeable in the other direction.
 */
export const PHRASE_SYNC_OFFSET_SECONDS = 0.25;

/**
 * The phrase to highlight for a live playback position. Applies
 * PHRASE_SYNC_OFFSET_SECONDS so the highlight tracks the phrase being *heard*,
 * not the one just entered. Highlighting only — the scrubber and timecode keep
 * the true `currentTime`.
 */
export function activePhraseForPlayback(phrases: Phrase[], currentTime: number): number {
  return phraseAt(phrases, currentTime - PHRASE_SYNC_OFFSET_SECONDS);
}

export function seekToPhrase(phrases: Phrase[], index: number): number {
  if (index < 0 || index >= phrases.length) return 0;
  const p = phrases[index];
  const nudge = Math.min(PHRASE_SYNC_OFFSET_SECONDS, Math.max(0, (p.endTime - p.startTime) / 2));
  return p.startTime + nudge;
}

/**
 * The phrase index to persist as the reading position while scrolling.
 *
 * `bottomOf(i)` returns phrase i's viewport-relative bottom edge in px (from
 * getBoundingClientRect), or null when the phrase has no element (paragraph
 * breaks aren't rendered). Returns the topmost readable phrase whose bottom is
 * still below `topOffset` (just under the fixed header) — the natural resume
 * point you're reading toward — or the last one once you've scrolled past
 * everything. Headings and breaks are skipped because of their type. Times play
 * no part: a book without audio has none, and is read all the same (K-1).
 * Returns the array position, or -1 when there is nothing to read on screen.
 */
export function resumePhraseIndex(
  phrases: Phrase[],
  bottomOf: (index: number) => number | null,
  topOffset = 64,
  eligible: (index: number) => boolean = (i) => isReadable(phrases[i]),
): number {
  let idx = -1;
  for (let i = 0; i < phrases.length; i++) {
    if (!eligible(i)) continue;
    const bottom = bottomOf(i);
    if (bottom == null) continue;           // not rendered
    idx = i;
    if (bottom > topOffset) break;          // topmost one still in view
  }
  return idx;
}

// ── Paged (column) reader geometry ────────────────────────────────────────────
//
// Paged mode lays the text out in CSS multi-columns, each column the width of one
// "page", and translates the content horizontally to reveal one page at a time.
// These pure helpers do the page arithmetic; the DOM measuring lives in the
// PagedReader component. `pitch` is always pageWidth + gap (a page plus the gutter
// to the next one).

/** Number of pages, from the content's total laid-out width (scrollWidth). */
export function pageCount(scrollWidth: number, pageWidth: number, gap: number): number {
  const pitch = pageWidth + gap;
  if (pitch <= 0 || scrollWidth <= 0) return 1;
  // scrollWidth = n*pageWidth + (n-1)*gap  ⇒  n = (scrollWidth + gap) / pitch
  return Math.max(1, Math.round((scrollWidth + gap) / pitch));
}

/** Clamp a (possibly fractional) page into [0, total-1]. */
export function clampPage(page: number, total: number): number {
  if (!Number.isFinite(page)) return 0;
  return Math.min(Math.max(0, Math.round(page)), Math.max(0, total - 1));
}

/**
 * The 0-based page an element sits on, from its absolute horizontal offset
 * within the multi-column content (px from the content's left edge).
 *
 * Uses FLOOR, not round: phrases are inline spans that can start mid-line, so an
 * element's offset carries an intra-column part on top of the column position.
 * Flooring keeps it on the column it actually starts in; rounding would spill a
 * phrase that starts in the right half of a page onto the next page.
 */
export function pageForOffset(absoluteLeft: number, pageWidth: number, gap: number): number {
  const pitch = pageWidth + gap;
  if (pitch <= 0) return 0;
  return Math.max(0, Math.floor(absoluteLeft / pitch));
}

/**
 * The true full-book audio length to drive the progress bar.
 *
 * Multi-chapter audio is byte-concatenated from per-chapter MP3s, so the merged
 * file keeps the FIRST chapter's VBR/Xing duration header — browsers then report
 * `audio.duration` as roughly one chapter, making the scrubber fill up within
 * the first chapter instead of tracking the whole book. The sync map's last
 * phrase end time is the real full-book length, so use whichever is larger
 * (falls back cleanly to audio.duration for single-file / un-synced books).
 */
export function effectiveDuration(audioDuration: number, phrases: Phrase[]): number {
  const lastEnd = phrases.length ? phrases[phrases.length - 1].endTime : 0;
  return Math.max(audioDuration || 0, lastEnd);
}

/**
 * Format an audio position/length for the player timeline.
 *
 * Audiobooks run for hours, so when the reference length has an hours component
 * we show HH:MM:SS; shorter content stays M:SS. Pass the SAME `withHours` for
 * the current position and the total so the two labels stay aligned. Guards
 * against NaN / negative / Infinity (metadata not loaded yet) by clamping to 0.
 */
export function formatTimecode(seconds: number, withHours: boolean): string {
  const total = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  return withHours ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
