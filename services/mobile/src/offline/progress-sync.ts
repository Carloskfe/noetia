/**
 * Where the mobile reader and the reconnection replay send reading positions (NEM-027 E-1A-I1-R1).
 * One writer per account and book for the whole app, so both follow one order. A position is stored
 * before it is sent, and leaves the store only when the server has confirmed exactly that one.
 */
import { apiClient } from '../api/client';
import { getToken } from '../auth/token-storage';
import { accountOf, ProgressWriter } from '../lib/progress-writer';
import { markProgressSynced, ReadingProgress, saveProgress } from './progress-storage';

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

/** For whoever is signed in now. A later change of account does not redirect this reader's positions. */
export function openProgress(bookId: string): ProgressSession {
  const writer = getToken().then((token) => {
    const account = accountOf(token);
    return account ? writerFor(account, bookId) : null;
  }).catch(() => null);
  let open = true;
  return {
    record: (phraseIndex, delayMs) => {
      if (open) void writer.then((w) => w?.record(phraseIndex, delayMs));
    },
    close: () => {
      open = false;
      void writer.then((w) => w?.flush());
    },
  };
}

/** Sends a stored position, unless this run of the app already knows a newer one. Rejects while it is unsent. */
export async function replayProgress({ account, bookId, phraseIndex, intentId }: ReadingProgress): Promise<void> {
  const sent = await writerFor(account, bookId).resume({ id: intentId, phraseIndex });
  if (!sent) throw new Error('not confirmed');
}
