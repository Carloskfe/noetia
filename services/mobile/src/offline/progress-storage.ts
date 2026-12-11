import AsyncStorage from '@react-native-async-storage/async-storage';
import { getToken } from '../auth/token-storage';
import { accountOf } from '../lib/account';

/** The latest reading position the user reached on this device, per account and book. */
export interface ReadingProgress {
  /** Whose position it is. It is only ever sent for this account. */
  account: string;
  bookId: string;
  chapterIndex: number;
  phraseIndex: number;
  updatedAt: number;
  synced: boolean;
  /** Names this exact position, so that a late confirmation of an older one is not taken for it. */
  intentId: string;
}

// Entries written before accounts were recorded (`noetia_progress_<book>`, `noetia_unsynced_progress`)
// do not say whose they are, and the old reader left them marked unsent even when the server had them.
// They are kept as they are and never sent (Q-R1-3).
const progressKey = (account: string, bookId: string) => `noetia_progress_${account}_${bookId}`;
const unsyncedKey = (account: string) => `noetia_unsynced_progress_${account}`;

const UNRESOLVED_KEY = 'noetia_unresolved_progress';

/** Every change reads, then writes. They take turns, or one would undo the other. */
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const result = turn.then(run);
  turn = result.catch(() => {});
  return result;
}

async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

const unsyncedIds = async (account: string) => (await readJson<string[]>(unsyncedKey(account))) ?? [];

export function saveProgress(progress: ReadingProgress): Promise<void> {
  return inTurn(async () => {
    const { account, bookId } = progress;
    await AsyncStorage.setItem(progressKey(account, bookId), JSON.stringify(progress));
    if (progress.synced) return;
    const ids = await unsyncedIds(account);
    if (!ids.includes(bookId)) await AsyncStorage.setItem(unsyncedKey(account), JSON.stringify([...ids, bookId]));
  });
}

/**
 * A position whose account could not be established. It is kept for what it is: nothing reads it back,
 * and signing in does not make it anybody's. One per reader, the latest.
 */
export function keepUnresolvedProgress(entry: { readerId: string; bookId: string; phraseIndex: number; updatedAt: number }): Promise<void> {
  return inTurn(async () => {
    const kept = (await readJson<Array<{ readerId: string }>>(UNRESOLVED_KEY)) ?? [];
    await AsyncStorage.setItem(UNRESOLVED_KEY, JSON.stringify([...kept.filter((e) => e.readerId !== entry.readerId), entry]));
  });
}

export function loadProgress(account: string, bookId: string): Promise<ReadingProgress | null> {
  return readJson<ReadingProgress>(progressKey(account, bookId));
}

/** Only if this exact position is still the stored one. */
export function markProgressSynced({ account, bookId, intentId }: Pick<ReadingProgress, 'account' | 'bookId' | 'intentId'>): Promise<void> {
  return inTurn(async () => {
    const stored = await loadProgress(account, bookId);
    if (stored && stored.intentId !== intentId) return;
    if (stored) await AsyncStorage.setItem(progressKey(account, bookId), JSON.stringify({ ...stored, synced: true }));
    const ids = await unsyncedIds(account);
    await AsyncStorage.setItem(unsyncedKey(account), JSON.stringify(ids.filter((id) => id !== bookId)));
  });
}

/** Unsent positions of the account that is signed in now. */
export async function getUnsyncedProgress(): Promise<ReadingProgress[]> {
  const account = accountOf(await getToken());
  if (!account) return [];
  return inTurn(async () => {
    const results: ReadingProgress[] = [];
    for (const id of await unsyncedIds(account)) {
      const p = await loadProgress(account, id);
      if (p && !p.synced && p.account === account) results.push(p);
    }
    return results;
  });
}
