import type { PlaceStanding } from './playback/reader-playback';
import type { ReadingMode } from './reader-navigation';

/** Mobile time-skip interval. Web uses 10 s; the two are deliberately not unified. */
export const TIME_SKIP_SECONDS = 15;

export const READING_MODES: readonly ReadingMode[] = ['text-only', 'hybrid', 'audio-only'];

export interface BookCapabilities {
  hasText: boolean;
  hasAudio: boolean;
  /** At least one phrase has usable times. */
  hasSync: boolean;
}

export function isModeAvailable(mode: ReadingMode, book: BookCapabilities): boolean {
  if (mode === 'text-only') return book.hasText;
  if (mode === 'audio-only') return book.hasAudio;
  return book.hasText && book.hasAudio && book.hasSync;
}

/**
 * Where listening may begin after reading without audio (D-3):
 *  heard      the last confirmed audio position of this visit
 *  reading    the phrase where the user is reading
 *  pick       a phrase the user selects in the text
 *  beginning  the start of the book
 */
export type StartChoice = 'heard' | 'reading' | 'pick' | 'beginning';

export function startChoices(
  heard: number | null,
  /** 'none' and 'invalid' also cover a place from which nothing narrated can be reached. */
  reading: PlaceStanding,
  book: BookCapabilities,
): StartChoice[] {
  const choices: StartChoice[] = [];
  if (heard !== null) choices.push('heard');
  if (book.hasSync && reading !== 'none' && reading !== 'invalid') choices.push('reading');
  if (book.hasSync && book.hasText) choices.push('pick');
  choices.push('beginning');
  return choices;
}

interface IdentifiedPhrase {
  index: number;
  text: string;
  type?: string;
}

/** A downloaded copy may use the current times only if it is the same text, phrase by phrase. */
export function isSameText(copy: readonly IdentifiedPhrase[], current: readonly IdentifiedPhrase[]): boolean {
  return copy.length === current.length && copy.every((p, i) => {
    const c = current[i];
    return p.index === c.index && p.text === c.text && (p.type ?? 'text') === (c.type ?? 'text');
  });
}
