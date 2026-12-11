import {
  getUnsyncedFragments,
  markFragmentSynced,
  purgeFragment,
  StoredFragment,
} from './fragment-storage';
import { getUnsyncedProgress, markProgressSynced, ReadingProgress } from './progress-storage';

/** Every call says whose item it is. The client must refuse to send it with anybody else's session. */
export interface SyncClient {
  createFragment(fragment: StoredFragment): Promise<{ id: string }>;
  deleteFragment(serverId: string, account: string): Promise<void>;
  updateProgress(progress: ReadingProgress): Promise<void>;
}

export interface SyncResult {
  fragmentsSynced: number;
  progressSynced: number;
  errors: string[];
}

const running = new Map<string, Promise<SyncResult>>();

/**
 * Sends what this account has pending. Reconnecting again while its replay is under way joins it: nothing is sent
 * twice. Another account never joins it.
 */
export function syncOfflineData(client: SyncClient, account: string): Promise<SyncResult> {
  let replay = running.get(account);
  if (!replay) {
    replay = run(client, account).finally(() => { running.delete(account); });
    running.set(account, replay);
  }
  return replay;
}

async function run(client: SyncClient, account: string): Promise<SyncResult> {
  const result: SyncResult = { fragmentsSynced: 0, progressSynced: 0, errors: [] };

  for (const fragment of await getUnsyncedFragments(account)) {
    try {
      if (fragment.deleted) {
        if (fragment.serverId) await client.deleteFragment(fragment.serverId, account);
        await purgeFragment(fragment);
      } else {
        const { id } = await client.createFragment(fragment);
        await markFragmentSynced(fragment, id);
        // Changed after an earlier version had been sent: this one takes its place.
        if (fragment.serverId) await client.deleteFragment(fragment.serverId, account);
        result.fragmentsSynced++;
      }
    } catch (e) {
      result.errors.push(`fragment ${fragment.localId}: ${(e as Error).message}`);
    }
  }

  // Only of the account that is signed in now, which may be another one by this time.
  for (const progress of (await getUnsyncedProgress()).filter((p) => p.account === account)) {
    try {
      await client.updateProgress(progress);
      await markProgressSynced(progress);
      result.progressSynced++;
    } catch (e) {
      result.errors.push(`progress ${progress.bookId}: ${(e as Error).message}`);
    }
  }

  return result;
}
