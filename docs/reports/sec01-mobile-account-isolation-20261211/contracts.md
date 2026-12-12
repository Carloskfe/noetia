# SEC-01: contracts

## 1. Whose data it is

| # | Rule |
|---|---|
| I-1 | The owner is the account id the server puts in the token (`sub`), and only if it is a UUID. Nothing is derived in its place |
| I-2 | Each account has its own store: `noetia_fragments_<account>`, `noetia_progress_<account>_<book>`. Each entry also repeats its owner, and one in the wrong store is ignored |
| I-3 | The owner is fixed when the work begins (`openOwner`). Nothing asks again later who is signed in |
| I-4 | Every request for an owned item names its account. The check is made on the very token that is sent, also after a renewal |
| I-5 | A confirmation counts for the exact state that was sent (`revision`, `intentId`), in its owner's store, whoever is signed in. If the item changed meanwhile, it stays pending |
| I-6 | One replay per account. People never share one |
| I-7 | Without an established owner an item is kept apart (`noetia_unowned_fragments`, `noetia_unresolved_progress`) and never read back |
| I-8 | The phone only sorts. Who may do what is decided by the server |

## 2. Who is signed in

`auth/token-storage.ts` is the only place that changes it.

| # | Rule |
|---|---|
| L-1 | **Generation:** a number in memory. It changes when a session begins or ends, and not when its token is renewed. Work from another generation changes nothing |
| L-2 | **Turns:** every change and every read waits for the one before. Nobody sees half a session |
| L-3 | Signing out changes the generation **at once**; the storage is emptied in its turn. A renewal being written at that moment is emptied too |
| L-4 | Signing in first removes everything of the person before. If it fails half way, nobody is signed in |
| L-5 | A sign-in counts only if nothing changed since the credentials were sent |
| L-6 | A renewal is stored only for its own generation and account. Otherwise it is discarded, and the server is asked to cancel it |
| L-7 | One renewal at a time within a session. Another session neither waits for it nor receives it |
| L-8 | A request belongs to the session it was made in, from the first attempt to the last |
| L-9 | If the phone cannot forget a session, `logout` fails visibly, and can be repeated |

| L-10 | **One record, one key, one write** (SEC-01-R1). Read only if whole and consistent. The three keys of earlier versions are carried over only when coherent |

After a restart there is no unfinished work, and what is stored is one person's session or none: one record, whole, or nothing.

## 3. Old data

| Entry | Treatment |
|---|---|
| `noetia_offline_fragments` | kept byte for byte. No code reads, writes or deletes it |
| `noetia_unsynced_progress`, `noetia_progress_<book>` | the same |

They do not say whose they are, and being signed in now proves nothing about the past. What becomes of them is a product decision ([report](README.md) §4).
