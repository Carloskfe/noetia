# NEM-027 E-1A-R2: PA-R1-01, whose progress it is

## 1. The existing contract

- The API issues access tokens as `{ sub: user.id, email }` (`auth.controller.ts`, `auth.service.ts`), and its guard finds the user by `sub`
  (`jwt.strategy.ts`). `users.id` is a generated UUID.
- Renewal issues a new token with the same `sub`. Web gets it through a cookie, mobile through a stored refresh token.
- The web OAuth return hands over a token and no user object, so the token is the only place where every sign-in path states the account.

Nothing was added to authentication: no service, no request, no protocol.

## 2. The rule

`accountOf(token)` returns `sub` **if it is a UUID, and otherwise null**. The token hash is gone, and nothing replaces it. Null never
equals another null: two unknown sessions are not the same person.

This only keeps local data apart. The signature is not checked on the device, so it proves nothing to anybody. The server goes on deciding
who may write what, on the very token that is sent.

## 3. What follows

| Situation | Web | Mobile |
|---|---|---|
| No account can be established | the position is not recorded; web stores nothing, as before | kept in `noetia_unresolved_progress`, one per reader, without an account. **Never read back, sent or assigned** |
| Same account, renewed token | goes on | goes on |
| Signed out, or another account | the open reader records nothing more | same, through a counter that changes with the account |
| A position recorded before that | stays in memory, only for its account | stays stored under its account, sent when that account is back |
| A confirmation that arrives afterwards | counts for its own writer | clears only the entry it names |
| Entries without an account from before R1 | – | untouched, never sent |
| Entries under `token-…`, from R1 test builds | – | never sent. R1 was never released |

**A late renewal could undo a change of account.** On `main` too: if a token was being renewed while the user signed out and somebody else
signed in, the late answer stored the first account's token over the second one. Both clients now discard such an answer, and also one that
names another account.

**Left open.** On mobile a sign-out between the last check and the write, a few milliseconds, could still be undone. Closing it needs a
lock around all session storage.

## 4. Required tests

A = `account.spec` (both), S = `progress-sync.spec` mobile, W = `progress-sync.spec` web, Q = `progress-storage.spec`,
C = mobile `client.spec`, F = web `api.spec`, T = `token-storage.spec`, B = real browsers.

| # | Case | Evidence | # | Case | Evidence |
|---|---|---|---|---|---|
| 1 | Missing token | A S W Q | 7 | Change during a write | S W B |
| 2 | Malformed token | A S W Q | 8 | Old entries without an account | Q |
| 3 | Missing or invalid id | A S W Q | 9 | Late acknowledgement | S |
| 4 | Account replacement | S W T B | 10 | Offline without an account | S Q |
| 5 | Renewal, same account | S W C F T B | 11 | Sign-out, then another account | S T |
| 6 | Replacement during renewal | C F | 12 | No reassignment | S Q |

Also tested: no part of a token reaches a storage key or an entry. Nothing in these files logs. Tokens in tests are made up.
