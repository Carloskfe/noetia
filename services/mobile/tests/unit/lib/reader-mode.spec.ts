import { isModeAvailable, isSameText, READING_MODES, startChoices, TIME_SKIP_SECONDS } from '../../../src/lib/reader-mode';

const book = (hasText: boolean, hasAudio: boolean, hasSync: boolean) => ({ hasText, hasAudio, hasSync });

describe('mobile reading modes', () => {
  it('are exactly three', () => expect(READING_MODES).toEqual(['text-only', 'hybrid', 'audio-only']));
  it('keeps the 15 s mobile interval', () => expect(TIME_SKIP_SECONDS).toBe(15));

  it.each([
    ['text only', book(true, false, false), [true, false, false]],
    ['a map but no audio', book(true, false, true), [true, false, false]],
    ['audio without a map', book(true, true, false), [true, false, true]],
    ['audio without text', book(false, true, false), [false, false, true]],
    ['synchronized', book(true, true, true), [true, true, true]],
  ])('availability: %s', (_n, b, want) => expect(READING_MODES.map((m) => isModeAvailable(m, b))).toEqual(want));
});

describe('startChoices', () => {
  const sync = book(true, true, true);
  it('always allows the beginning', () => expect(startChoices(null, 'none', book(true, true, false))).toEqual(['beginning']));
  it('puts the last heard position first, also at 0', () => expect(startChoices(0, 'ready', sync)).toEqual(['heard', 'reading', 'pick', 'beginning']));
  it('a place to review is offered, a lost one is not', () => {
    expect(startChoices(null, 'review', sync)).toContain('reading');
    expect(startChoices(null, 'lost', sync)).not.toContain('reading');
  });
  it('phrases cannot be a start without synchronization', () => expect(startChoices(5, 'ready', book(true, true, false))).toEqual(['heard', 'beginning']));
});

describe('isSameText', () => {
  const p = (index: number, text: string, type?: string) => ({ index, text, type });
  it('ignores times and a missing type', () => expect(isSameText([p(0, 'a')], [p(0, 'a', 'text')])).toBe(true));
  it.each([
    ['length', [p(0, 'a')]], ['text', [p(0, 'a'), p(1, 'x')]], ['index', [p(0, 'a'), p(2, 'b')]], ['type', [p(0, 'a'), p(1, 'b', 'heading')]],
  ])('notices a different %s', (_n, other) => expect(isSameText([p(0, 'a'), p(1, 'b')], other)).toBe(false));
});
