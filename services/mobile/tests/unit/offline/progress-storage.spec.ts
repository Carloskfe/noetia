jest.mock('@react-native-async-storage/async-storage');

import AsyncStorage from '@react-native-async-storage/async-storage';
import { accountOf } from '../../../src/lib/account';
import {
  getUnsyncedProgress, keepUnresolvedProgress, loadProgress, markProgressSynced, ReadingProgress, saveProgress,
} from '../../../src/offline/progress-storage';

const ANA = 'a0000000-0000-4000-8000-00000000000a';
const BEN = 'b0000000-0000-4000-8000-00000000000b';
let store: Record<string, string>;
const jwt = (sub: string) => `h.${Buffer.from(JSON.stringify({ sub })).toString('base64url')}.s`;
// The session as SEC-01-R1 stores it: one record.
const session = (token: string | null) => { if (token === null) delete store.noetia_session; else store.noetia_session = JSON.stringify({ v: 1, accessToken: token, refreshToken: null, userType: null, account: accountOf(token) }); };
const signIn = (account: string) => session(jwt(account));
const entry = (over: Partial<ReadingProgress> = {}): ReadingProgress => ({
  account: ANA, bookId: 'book-1', chapterIndex: 0, phraseIndex: 12, updatedAt: 1714000000000, synced: false, intentId: 'i1', ...over,
});

beforeEach(() => {
  store = {};
  // Slow storage: changes that do not take turns undo each other.
  const later = <T>(run: () => T) => new Promise<T>((r) => { setTimeout(() => r(run()), 1); });
  (AsyncStorage.getItem as jest.Mock).mockImplementation((k: string) => later(() => store[k] ?? null));
  (AsyncStorage.setItem as jest.Mock).mockImplementation((k: string, v: string) => later(() => { store[k] = v; }));
  signIn(ANA);
});

it('stores and lists an unsent position', async () => {
  await saveProgress(entry());
  expect(await loadProgress(ANA, 'book-1')).toEqual(entry());
  expect(await getUnsyncedProgress()).toEqual([entry()]);
});

it('keeps only the latest per book', async () => {
  await saveProgress(entry());
  await saveProgress(entry({ phraseIndex: 3, intentId: 'i2' }));
  expect((await getUnsyncedProgress()).map((p) => p.phraseIndex)).toEqual([3]);
});

it('does not list a position stored as sent', async () => {
  await saveProgress(entry({ synced: true }));
  expect(await getUnsyncedProgress()).toEqual([]);
});

it('changes made at the same time do not lose each other', async () => {
  await Promise.all([saveProgress(entry()), saveProgress(entry({ bookId: 'book-2' })), saveProgress(entry({ bookId: 'book-3' }))]);
  expect((await getUnsyncedProgress()).map((p) => p.bookId)).toEqual(['book-1', 'book-2', 'book-3']);
});

it('a confirmed position is not listed again, and the others stay', async () => {
  await saveProgress(entry());
  await saveProgress(entry({ bookId: 'book-2' }));
  await markProgressSynced(entry());
  expect((await loadProgress(ANA, 'book-1'))?.synced).toBe(true);
  expect((await getUnsyncedProgress()).map((p) => p.bookId)).toEqual(['book-2']);
});

it('the confirmation of an older position does not touch a newer one', async () => {
  await saveProgress(entry());
  await saveProgress(entry({ phraseIndex: 3, intentId: 'i2' }));
  await markProgressSynced(entry());
  expect(await getUnsyncedProgress()).toEqual([entry({ phraseIndex: 3, intentId: 'i2' })]);
});

it('a confirmation without a stored position only cleans the list', async () => {
  store[`noetia_unsynced_progress_${ANA}`] = JSON.stringify(['book-1', 'ghost']);
  await markProgressSynced(entry());
  expect(JSON.parse(store[`noetia_unsynced_progress_${ANA}`])).toEqual(['ghost']);
  expect(await getUnsyncedProgress()).toEqual([]); // a listed book without a position is skipped
});

it('a position listed but already sent is not sent again', async () => {
  await saveProgress(entry({ synced: true }));
  store[`noetia_unsynced_progress_${ANA}`] = JSON.stringify(['book-1']);
  expect(await getUnsyncedProgress()).toEqual([]);
});

it('belongs to one account only', async () => {
  await saveProgress(entry());
  signIn(BEN);
  expect(await getUnsyncedProgress()).toEqual([]);
  expect(await loadProgress(BEN, 'book-1')).toBeNull();
  session(null);
  expect(await getUnsyncedProgress()).toEqual([]);
  signIn(ANA);
  expect(await getUnsyncedProgress()).toHaveLength(1);
});

it('entries from before accounts were recorded are kept, untouched and unsent', async () => {
  store.noetia_unsynced_progress = JSON.stringify(['book-1']);
  store['noetia_progress_book-1'] = JSON.stringify({ bookId: 'book-1', phraseIndex: 7, synced: false });
  const before = { ...store };
  expect(await getUnsyncedProgress()).toEqual([]);
  expect(store).toEqual(before);
});

it('damaged data counts as nothing, and a failed write does not stop later ones', async () => {
  store[`noetia_unsynced_progress_${ANA}`] = '{broken';
  expect(await getUnsyncedProgress()).toEqual([]);
  (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('full'));
  await expect(saveProgress(entry())).rejects.toThrow('full');
  await saveProgress(entry());
  expect(await getUnsyncedProgress()).toHaveLength(1);
});

it.each([['malformed', 'opaque'], ['without a valid account id', jwt('ana')]])('a token %s lists nothing, also not what was stored for a hash of it', async (_n, token) => {
  session(token);
  store['noetia_unsynced_progress_token-1x2y3z'] = JSON.stringify(['book-1']);
  expect(await getUnsyncedProgress()).toEqual([]);
});

it('an entry that names another account than its place in the store is not listed', async () => {
  await saveProgress(entry());
  store[`noetia_progress_${ANA}_book-1`] = JSON.stringify(entry({ account: BEN }));
  expect(await getUnsyncedProgress()).toEqual([]);
});

it('a position nobody owns is kept, one per reader, and belongs to no one who signs in', async () => {
  const kept = (over: object) => ({ readerId: 'r1', bookId: 'book-1', phraseIndex: 4, updatedAt: 1, ...over });
  await keepUnresolvedProgress(kept({}));
  await keepUnresolvedProgress(kept({ phraseIndex: 5 }));
  await keepUnresolvedProgress(kept({ readerId: 'r2', phraseIndex: 9 }));
  for (const account of [ANA, BEN]) {
    signIn(account);
    expect(await getUnsyncedProgress()).toEqual([]);
    expect(await loadProgress(account, 'book-1')).toBeNull();
  }
  expect(JSON.parse(store.noetia_unresolved_progress)).toEqual([kept({ phraseIndex: 5 }), kept({ readerId: 'r2', phraseIndex: 9 })]);
});
