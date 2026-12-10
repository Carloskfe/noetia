import { readingModeFor, TIME_SKIP_SECONDS } from '../../../lib/reader-mode';

describe('web reader modes', () => {
  it('maps every view explicitly', () => {
    expect(readingModeFor('reading')).toBe('text-only');
    expect(readingModeFor('escucha-activa')).toBe('hybrid');
    expect(readingModeFor('audio')).toBe('audio-only');
  });
  it('keeps the 10 s web interval', () => expect(TIME_SKIP_SECONDS).toBe(10));
});
