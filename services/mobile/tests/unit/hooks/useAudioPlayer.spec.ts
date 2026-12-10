// Tests for pure logic extracted from the hook — no expo-av dependency.
// Import the REAL findActivePhraseIndex (previously reimplemented here, which
// hid the interleaved zero-duration marker bug from the test suite).
import { findActivePhraseIndex, effectiveDuration, type SyncPhrase } from '../../../src/hooks/useAudioPlayer';

const PHRASES: SyncPhrase[] = [
  { index: 0, startTime: 0,  endTime: 5  },
  { index: 1, startTime: 5,  endTime: 12 },
  { index: 2, startTime: 12, endTime: 20 },
  { index: 3, startTime: 20, endTime: 30 },
];

describe('findActivePhraseIndex', () => {
  it('returns 0 at position 0', () => {
    expect(findActivePhraseIndex(PHRASES, 0)).toBe(0);
  });

  it('returns 1 at exact startTime of second phrase', () => {
    expect(findActivePhraseIndex(PHRASES, 5)).toBe(1);
  });

  it('returns 1 in the middle of second phrase', () => {
    expect(findActivePhraseIndex(PHRASES, 8)).toBe(1);
  });

  it('returns 2 at startTime 12', () => {
    expect(findActivePhraseIndex(PHRASES, 12)).toBe(2);
  });

  it('returns last phrase for position past all phrases', () => {
    expect(findActivePhraseIndex(PHRASES, 999)).toBe(3);
  });

  it('returns -1 for empty phrases', () => {
    expect(findActivePhraseIndex([], 5)).toBe(-1);
  });

  // UX-7: this used to return 0, highlighting the first entry before it was narrated.
  it('returns -1 before the first narrated phrase begins', () => {
    const late: SyncPhrase[] = [
      { index: 0, startTime: 0, endTime: 0, type: 'heading' },
      { index: 1, startTime: 12, endTime: 15, type: 'text' },
    ];
    expect(findActivePhraseIndex(late, 0)).toBe(-1);
    expect(findActivePhraseIndex(late, 11.99)).toBe(-1);
    expect(findActivePhraseIndex(late, 12)).toBe(1);
  });

  it('returns 0 for single phrase', () => {
    const single = [{ index: 0, startTime: 0, endTime: 100 }];
    expect(findActivePhraseIndex(single, 50)).toBe(0);
  });

  // Regression: heading / paragraph-break markers carry startTime===endTime===0
  // and are interleaved with timed phrases. Their startTime (0) always satisfies
  // "startTime <= position", so the old logic drifted the active index onto the
  // marker after the real phrase — highlighting the wrong/empty phrase.
  it('ignores interleaved zero-duration markers (heading / paragraph-break)', () => {
    const mixed: SyncPhrase[] = [
      { index: 0, startTime: 0,  endTime: 5,  type: 'text' },
      { index: 1, startTime: 0,  endTime: 0,  type: 'heading' },
      { index: 2, startTime: 5,  endTime: 12, type: 'text' },
      { index: 3, startTime: 0,  endTime: 0,  type: 'paragraph-break' },
      { index: 4, startTime: 12, endTime: 20, type: 'text' },
    ];
    expect(findActivePhraseIndex(mixed, 2)).toBe(0);  // inside first text phrase
    expect(findActivePhraseIndex(mixed, 8)).toBe(2);  // inside second — NOT the break at idx 3
    expect(findActivePhraseIndex(mixed, 15)).toBe(4);
  });

  it('keeps the current phrase highlighted through an inter-phrase gap', () => {
    const gapped: SyncPhrase[] = [
      { index: 0, startTime: 0, endTime: 2, type: 'text' },
      { index: 1, startTime: 5, endTime: 7, type: 'text' }, // 3s gap after phrase 0
    ];
    expect(findActivePhraseIndex(gapped, 3.5)).toBe(0); // in the gap → stay on 0
    expect(findActivePhraseIndex(gapped, 5)).toBe(1);
  });
});

describe('useAudioPlayer exports', () => {
  it('exports useAudioPlayer as a function', () => {
    // Dynamically import to avoid expo-av loading in test environment
    const mod = require('../../../src/hooks/useAudioPlayer');
    expect(typeof mod.useAudioPlayer).toBe('function');
  });
});

// Seek-on-load is covered against the real screen in screens/ReaderScreen.navigation.spec.ts.

describe('effectiveDuration', () => {
  it('uses the last phrase end when durationMillis under-reports (concatenated MP3)', () => {
    // Header reports ~one chapter (10s) but the book runs to 30s (PHRASES end).
    expect(effectiveDuration(10, PHRASES)).toBe(30);
  });

  it('uses the raw duration when it already exceeds the sync map (single-file book)', () => {
    expect(effectiveDuration(3600, PHRASES)).toBe(3600);
  });

  it('falls back to the raw duration when there are no phrases', () => {
    expect(effectiveDuration(500, [])).toBe(500);
  });

  it('handles NaN/0 raw duration via the sync map', () => {
    expect(effectiveDuration(NaN, PHRASES)).toBe(30);
    expect(effectiveDuration(0, PHRASES)).toBe(30);
  });

  it('returns 0 with neither a duration nor phrases', () => {
    expect(effectiveDuration(0, [])).toBe(0);
  });
});
