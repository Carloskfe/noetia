import type { ReadingMode } from './reader-navigation';

/**
 * The mobile reader has two states: text alone, or text with the player bar.
 * It has no view that hides the text, so 'audio-only' never occurs here.
 */
export function readingModeFor(audioMode: boolean): ReadingMode {
  return audioMode ? 'hybrid' : 'text-only';
}

/** Mobile time-skip interval. Web uses 10 s; the two are deliberately not unified. */
export const TIME_SKIP_SECONDS = 15;
