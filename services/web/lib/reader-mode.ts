import type { ReadingMode } from './reader-navigation';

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
