import { readingModeFor, TIME_SKIP_SECONDS } from '../../../src/lib/reader-mode';

describe('mobile reader modes', () => {
  it('maps both states explicitly', () => {
    expect(readingModeFor(false)).toBe('text-only');
    expect(readingModeFor(true)).toBe('hybrid');
  });
  it('keeps the 15 s mobile interval', () => expect(TIME_SKIP_SECONDS).toBe(15));
});
