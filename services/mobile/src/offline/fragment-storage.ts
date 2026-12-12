/**
 * Fragments kept on this phone, each in the store of the account that made it (SEC-01).
 *
 * The account is always said by the caller, who knows for whom the work began. Nothing here asks who is signed in now.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface OfflineFragment {
  localId: string;
  serverId?: string;
  bookId: string;
  text: string;
  chapterIndex: number;
  createdAt: number;
  synced: boolean;
  deleted?: boolean;
}

/** As stored. `account` repeats the store's own, and `revision` names this exact state of the fragment. */
export interface StoredFragment extends OfflineFragment {
  account: string;
  revision: string;
}

// Fragments from before accounts were recorded are under `noetia_offline_fragments`. They do not say whose they are, so
// they are kept exactly as they are: not read, shown, sent, moved or deleted. What becomes of them is a product decision.
const storeKey = (account: string) => `noetia_fragments_${account}`;

/** Made while it could not be established for whom. Kept in the same way: nothing reads them back. */
const UNOWNED_KEY = 'noetia_unowned_fragments';

/** Every change reads, then writes. They take turns, or one would undo the other. */
let turn: Promise<unknown> = Promise.resolve();
function inTurn<T>(run: () => Promise<T>): Promise<T> {
  const result = turn.then(run);
  turn = result.catch(() => {});
  return result;
}

let made = 0;
const unique = () => `${Date.now().toString(36)}-${(made += 1).toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export const newLocalId = () => `local_${unique()}`;

async function readList<T>(key: string): Promise<T[]> {
  try {
    const list: unknown = JSON.parse((await AsyncStorage.getItem(key)) ?? '[]');
    return Array.isArray(list) ? (list as T[]) : [];
  } catch {
    return [];
  }
}

const readStore = async (account: string) =>
  (await readList<StoredFragment>(storeKey(account))).filter((f) => f.account === account);

function change(account: string, next: (all: StoredFragment[]) => StoredFragment[]): Promise<void> {
  return inTurn(async () => {
    await AsyncStorage.setItem(storeKey(account), JSON.stringify(next(await readStore(account))));
  });
}

/** Replaces the fragment with this name, if there is one. */
function changeOne(account: string, localId: string, next: (f: StoredFragment) => StoredFragment): Promise<void> {
  return inTurn(async () => {
    const all = await readStore(account);
    if (!all.some((f) => f.localId === localId)) return;
    await AsyncStorage.setItem(storeKey(account), JSON.stringify(all.map((f) => (f.localId === localId ? next(f) : f))));
  });
}

export function saveFragment(account: string, fragment: OfflineFragment): Promise<void> {
  const entry: StoredFragment = { ...fragment, account, revision: unique() };
  return change(account, (all) => (all.some((f) => f.localId === entry.localId)
    ? all.map((f) => (f.localId === entry.localId ? entry : f))
    : [...all, entry]));
}

export function keepUnownedFragment(fragment: OfflineFragment): Promise<void> {
  return inTurn(async () => {
    await AsyncStorage.setItem(UNOWNED_KEY, JSON.stringify([...(await readList<OfflineFragment>(UNOWNED_KEY)), fragment]));
  });
}

export function loadFragments(account: string, bookId?: string): Promise<StoredFragment[]> {
  return inTurn(async () => (await readStore(account)).filter((f) => !f.deleted && (!bookId || f.bookId === bookId)));
}

/**
 * The server has created this fragment. It counts as synchronized only if it is still exactly the one that was sent.
 * If it was changed or deleted meanwhile, it stays pending, now with its server id, so that the change can follow.
 */
export function markFragmentSynced({ account, localId, revision }: StoredFragment, serverId: string): Promise<void> {
  return changeOne(account, localId, (f) => ({ ...f, serverId, synced: f.revision === revision }));
}

export function deleteFragment(account: string, localId: string): Promise<void> {
  return changeOne(account, localId, (f) => ({ ...f, deleted: true, synced: false, revision: unique() }));
}

/** Forgets a deleted fragment, if nothing happened to it since. */
export function purgeFragment({ account, localId, revision }: StoredFragment): Promise<void> {
  return change(account, (all) => all.filter((f) => f.localId !== localId || f.revision !== revision));
}

export function getUnsyncedFragments(account: string): Promise<StoredFragment[]> {
  return inTurn(async () => (await readStore(account)).filter((f) => !f.synced));
}
