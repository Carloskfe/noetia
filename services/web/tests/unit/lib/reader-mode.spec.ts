import { readingModeFor, seekTimeFor, TIME_SKIP_SECONDS } from '../../../lib/reader-mode';

describe('web reader modes', () => {
  it('maps every view explicitly', () => {
    expect(readingModeFor('reading')).toBe('text-only');
    expect(readingModeFor('escucha-activa')).toBe('hybrid');
    expect(readingModeFor('audio')).toBe('audio-only');
  });
  it('keeps the 10 s web interval', () => expect(TIME_SKIP_SECONDS).toBe(10));
  it('applies the existing 250 ms offset to a target, including one at 0 s', () => {
    const phrases = [
      { index: 0, text: 'a', startTime: 0, endTime: 4 },
      { index: 1, text: 'b', startTime: 4, endTime: 8 },
    ];
    expect(seekTimeFor(phrases, { position: 0, phraseIndex: 0, startTime: 0 })).toBe(0.25);
    expect(seekTimeFor(phrases, { position: 1, phraseIndex: 1, startTime: 4 })).toBe(4.25);
  });
});
