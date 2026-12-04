/**
 * ARP0-A (Audio Reliability P0 — Checkpoint A) DIAGNOSTIC HARNESS — not a product test.
 * Exercises the REAL mobile modules at main 8f2f294. Each test asserts the OBSERVED
 * behaviour; a pass means the observation reproduced. No native player is involved.
 */
import { findActivePhraseIndex, effectiveDuration, type SyncPhrase } from '../../../src/hooks/useAudioPlayer';
import { saveProgress } from '../../../src/offline/progress-storage';
import { syncOfflineData, type SyncClient } from '../../../src/offline/sync';

const MAP: SyncPhrase[] = [
  { index: 0, startTime: 0, endTime: 0, type: 'heading' },
  { index: 1, startTime: 24.0, endTime: 30, type: 'text' },   // first narrated phrase after credits
  { index: 2, startTime: 30, endTime: 36, type: 'text' },
  { index: 3, startTime: 0, endTime: 0, type: 'paragraph-break' },
  { index: 4, startTime: 0, endTime: 0, type: 'text' },        // alignment exception
  { index: 5, startTime: 600, endTime: 606, type: 'text' },
];

describe('ARP0-A mobile observations (main 8f2f294)', () => {
  it('OBS-M1: before the first timed phrase the active index is 0 (a heading), web returns -1', () => {
    expect(findActivePhraseIndex(MAP, 5)).toBe(0);
    expect(MAP[0].type).toBe('heading');
  });

  it('OBS-M2: no highlight offset — at 23.9 s (just before onset) still 0; at 24.0 s flips to 1', () => {
    expect(findActivePhraseIndex(MAP, 23.9)).toBe(0);
    expect(findActivePhraseIndex(MAP, 24.0)).toBe(1);
  });

  it('OBS-M3: a start-time regression hides later phrases from the forward scan', () => {
    const regressed: SyncPhrase[] = [
      { index: 0, startTime: 100, endTime: 104 },
      { index: 1, startTime: 104, endTime: 110 },
      { index: 2, startTime: 60, endTime: 61 },    // 1-word phrase anchored ~45 s early
      { index: 3, startTime: 110, endTime: 116 },
    ];
    // At 105 s the scan breaks at idx 2? No — idx 2 starts earlier, so the scan continues; at 70 s
    // the scan breaks at idx 0 (100 > 70) and never reaches idx 2 (60 <= 70): returns 0 fallback.
    expect(findActivePhraseIndex(regressed, 70)).toBe(0);
    expect(findActivePhraseIndex(regressed, 112)).toBe(3);
  });

  it('OBS-M4: effective duration hides a short raw media duration (280 s header vs 606 s map)', () => {
    // effectiveDuration reads the LAST ARRAY ELEMENT's endTime (useAudioPlayer.ts:53-56; web reader-utils.ts:180-183).
    expect(effectiveDuration(280.03, [...MAP, { index: 6, startTime: 990, endTime: 993.9 }])).toBe(993.9);
    // If the final element is an untimed marker/exception, the concealment silently falls back to the bad header value.
    expect(effectiveDuration(280.03, [...MAP, { index: 6, startTime: 990, endTime: 993.9 }, { index: 7, startTime: 0, endTime: 0, type: 'text' }])).toBe(280.03);
  });

  it('OBS-M5: progress saved the way ReaderScreen.trackProgress saves it is always queued as unsynced, and replays', async () => {
    // ReaderScreen.tsx:169-175 writes local progress with synced:false AND posts online; nothing marks it synced on success.
    await saveProgress({ bookId: 'b1', chapterIndex: 0, phraseIndex: 42, updatedAt: 1000, synced: false });
    const calls: any[] = [];
    const client: SyncClient = {
      createFragment: async () => ({ id: 'x' }),
      deleteFragment: async () => {},
      updateProgress: async (p) => { calls.push(p); },
    };
    const r = await syncOfflineData(client);   // runs on every offline→online transition (useNetworkSync)
    expect(r.progressSynced).toBe(1);
    expect(calls).toEqual([{ bookId: 'b1', chapterIndex: 0, phraseIndex: 42, updatedAt: 1000 }]);
    // The API ignores updatedAt (books.controller.ts saveProgress takes only phraseIndex): last write wins.
  });
});
