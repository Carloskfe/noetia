import {
  getUnsyncedFragments,
  markFragmentSynced,
  purgeFragment,
} from './fragment-storage';
import { getUnsyncedProgress, markProgressSynced, ReadingProgress } from './progress-storage';

export interface SyncClient {
  createFragment(payload: {
    bookId: string;
    text: string;
    chapterIndex: number;
    createdAt: number;
  }): Promise<{ id: string }>;
  deleteFragment(serverId: string): Promise<void>;
  /** Resolves only when the server has the position, or a newer one of the same account and book. */
  updateProgress(progress: ReadingProgress): Promise<void>;
}

export interface SyncResult {
  fragmentsSynced: number;
  progressSynced: number;
  errors: string[];
}

let running: Promise<SyncResult> | null = null;

/** Reconnecting again while a replay is under way joins it: nothing is sent twice. */
export function syncOfflineData(client: SyncClient): Promise<SyncResult> {
  running ??= replay(client).finally(() => { running = null; });
  return running;
}

async function replay(client: SyncClient): Promise<SyncResult> {
  const result: SyncResult = { fragmentsSynced: 0, progressSynced: 0, errors: [] };

  const fragments = await getUnsyncedFragments();
  for (const fragment of fragments) {
    try {
      if (fragment.deleted) {
        if (fragment.serverId) {
          await client.deleteFragment(fragment.serverId);
        }
        await purgeFragment(fragment.localId);
      } else {
        const { id } = await client.createFragment({
          bookId: fragment.bookId,
          text: fragment.text,
          chapterIndex: fragment.chapterIndex,
          createdAt: fragment.createdAt,
        });
        await markFragmentSynced(fragment.localId, id);
        result.fragmentsSynced++;
      }
    } catch (e) {
      result.errors.push(`fragment ${fragment.localId}: ${(e as Error).message}`);
    }
  }

  const progressItems = await getUnsyncedProgress();
  for (const progress of progressItems) {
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
