import type { NavigationTarget } from './phrase-navigation';
import type { ReadingMode } from './reader-navigation';
import { seekToPhrase, type Phrase } from './reader-utils';

/** The web reader's views. */
export type ReaderView = 'reading' | 'audio' | 'escucha-activa';

const READING_MODE: Record<ReaderView, ReadingMode> = {
  reading: 'text-only',
  'escucha-activa': 'hybrid',
  audio: 'audio-only',
};

export function readingModeFor(view: ReaderView): ReadingMode {
  return READING_MODE[view];
}

/** Web time-skip interval. Mobile uses 15 s; the two are deliberately not unified. */
export const TIME_SKIP_SECONDS = 10;

/**
 * Media time for a resolved target. Takes a NavigationTarget rather than an index
 * because seekToPhrase returns 0 for a bad index, which must never become a seek.
 */
export function seekTimeFor(phrases: Phrase[], target: NavigationTarget): number {
  return seekToPhrase(phrases, target.position);
}
