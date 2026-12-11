/**
 * Where the mobile reader and the reconnection replay send reading positions (NEM-027 E-1A-I1-R1).
 * One writer per account and book for the whole app, so both go through one queue. A position is stored
 * before it is sent, and leaves the store only when the server has confirmed exactly that one. What the
 * server keeps in the end is not guaranteed: see ProgressWriter.
 */
import { apiClient } from '../api/client';
import { getToken, sessionGeneration } from '../auth/token-storage';
import { accountOf } from '../lib/account';
import { ProgressWriter } from '../lib/progress-writer';
import { keepUnresolvedProgress, markProgressSynced, ReadingProgress, saveProgress } from './progress-storage';

const writers = new Map<string, ProgressWriter>();

function writerFor(account: string, bookId: string): ProgressWriter {
  const key = `${account}\n${bookId}`;
  let writer = writers.get(key);
  if (!writer) {
    let stored: Promise<unknown> = Promise.resolve();
    writer = new ProgressWriter({
      onPending: ({ id, phraseIndex }) => {
        stored = saveProgress({
          account, bookId, chapterIndex: 0, phraseIndex, updatedAt: Date.now(), synced: false, intentId: id,
        }).catch(() => {});
      },
      send: async ({ phraseIndex }) => {
        await stored;
        return apiClient.post(`/books/${bookId}/progress`, { phraseIndex }, { account });
      },
      onConfirmed: ({ id }) => {
        markProgressSynced({ account, bookId, intentId: id }).catch(() => {});
      },
    });
    writers.set(key, writer);
  }
  return writer;
}

export interface ProgressSession {
  record: (phraseIndex: number, delayMs: number) => void;
  /** Sends what is left. Afterwards this reader can record nothing. */
  close: () => void;
}

let readers = 0;

/**
 * For the account signed in now. Once it signs out or is replaced, this reader records nothing more; what
 * it had recorded stays with its account. Without an established account nothing is sent, and the latest
 * position is kept apart.
 */
export function openProgress(bookId: string): ProgressSession {
  const generation = sessionGeneration();
  const readerId = `${Date.now().toString(36)}-${(readers += 1)}`;
  const mine = () => generation === sessionGeneration();
  const account = getToken().then((token) => (mine() ? accountOf(token) : null)).catch(() => null);
  let open = true;
  return {
    record: (phraseIndex, delayMs) => {
      if (!open || !mine()) return;
      void account.then((id) => {
        if (id) writerFor(id, bookId).record(phraseIndex, delayMs);
        else keepUnresolvedProgress({ readerId, bookId, phraseIndex, updatedAt: Date.now() }).catch(() => {});
      });
    },
    close: () => {
      open = false;
      void account.then((id) => (id ? writerFor(id, bookId).flush() : undefined));
    },
  };
}

/** Sends a stored position, unless this run of the app already knows a newer one. Rejects while it is unsent. */
export async function replayProgress({ account, bookId, phraseIndex, intentId }: ReadingProgress): Promise<void> {
  const sent = await writerFor(account, bookId).resume({ id: intentId, phraseIndex });
  if (!sent) throw new Error('not confirmed');
}
