import NetInfo from '@react-native-community/netinfo';
import { useEffect, useRef } from 'react';
import { apiClient } from '../api/client';
import { readSession } from '../auth/token-storage';
import { replayProgress } from '../offline/progress-sync';
import { syncOfflineData, SyncClient } from '../offline/sync';

function buildSyncClient(): SyncClient {
  return {
    createFragment: ({ account, bookId, text, chapterIndex, createdAt }) =>
      apiClient.post('/fragments', { bookId, text, chapterIndex, createdAt }, { account }),
    deleteFragment: (serverId, account) =>
      apiClient.delete(`/fragments/${serverId}`, { account }),
    // One writer per account and book (NEM-027): a stored position never overtakes a newer one of this run, and is
    // confirmed exactly. It sends with { account } itself.
    updateProgress: replayProgress,
  };
}

/** Replays what belongs to whoever is signed in. Without an established account there is nothing to replay. */
export async function syncSignedInAccount(): Promise<void> {
  const { account } = await readSession();
  if (account) await syncOfflineData(buildSyncClient(), account);
}

export function useNetworkSync() {
  const wasOffline = useRef<boolean | null>(null);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const isOnline = !!(state.isConnected && state.isInternetReachable);

      // Trigger sync only on offline → online transition
      if (wasOffline.current === true && isOnline) {
        syncSignedInAccount().catch(() => {});
      }

      wasOffline.current = !isOnline;
    });

    return unsubscribe;
  }, []);
}
