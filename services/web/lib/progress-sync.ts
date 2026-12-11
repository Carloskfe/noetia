/**
 * Where the web reader sends its reading position (NEM-027 E-1A-I1-R1). One writer per account and
 * book for the whole page, so a reader that was just left and the one opened after it share one order.
 */
import { apiFetch } from './api';
import { accountOf } from './account';
import { ProgressWriter } from './progress-writer';

const writers = new Map<string, ProgressWriter>();

const currentAccount = () => accountOf(localStorage.getItem('access_token'));

function writerFor(account: string, bookId: string): ProgressWriter {
  const key = `${account}\n${bookId}`;
  let writer = writers.get(key);
  if (!writer) {
    writer = new ProgressWriter({
      send: async ({ phraseIndex }) => {
        // Someone else signed in: their progress must not receive this place.
        if (currentAccount() !== account) throw new Error('account changed');
        return apiFetch(`/books/${bookId}/progress`, {
          method: 'POST',
          body: JSON.stringify({ phraseIndex }),
          keepalive: true, // may be the last thing this page does
        }, { account });
      },
    });
    writers.set(key, writer);
  }
  return writer;
}

export interface ProgressSession {
  /** False: the account cannot be established, is no longer the one that opened this reader, or the reader is closed. */
  record: (phraseIndex: number, delayMs: number) => boolean;
  flush: () => void;
  flushBeforeExit: () => void;
  /** Sends what is left. Afterwards this reader can record nothing. */
  close: () => void;
}

/** For the account signed in now. Another account gets nothing from this reader, and this reader nothing from it. */
export function openProgress(bookId: string): ProgressSession {
  const account = currentAccount();
  const writer = account ? writerFor(account, bookId) : null;
  let open = writer !== null;
  const retry = () => void writer?.flush();
  if (open) window.addEventListener('online', retry);
  return {
    record: (phraseIndex, delayMs) => {
      if (!open || currentAccount() !== account) return false;
      writer?.record(phraseIndex, delayMs);
      return true;
    },
    flush: retry,
    flushBeforeExit: () => writer?.flushBeforeExit(),
    close: () => {
      if (!open) return;
      open = false;
      window.removeEventListener('online', retry);
      void writer?.flush();
    },
  };
}
