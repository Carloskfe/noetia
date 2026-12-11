# SEC-01-R1: one whole session after a restart

**Status: REVIEW. STOP for independent PA review.** PR #106, Draft. All evidence is simulated: a fake phone storage and a fake server. **No device.**

## 1. What was open

SEC-01 kept the session in three storage keys: access token, refresh token, kind of user. Changes took turns in memory, but storage could be left half
written: by a crash between two writes, or by one failed write. After a restart that half could be read. The in-memory generation does not survive a restart.

## 2. Correction

**The whole session is one record under one key, written by one call** (`noetia_session`: version, access token, refresh token, kind of user, account).
It is checked when read: version, types, and that the account written with it is the one its access token names. Anything else is no session. The damaged record
is removed: it holds credentials, and none of the person's work.

**Why one key is enough here, and what is not claimed.** In the installed `@react-native-async-storage/async-storage` 1.23.1:

| Platform | One `setItem` |
|---|---|
| Android | one SQLite transaction (`INSERT OR REPLACE`) |
| iOS | values up to 1024 characters live in one manifest file, written atomically; longer values get their own file, written atomically, before the manifest is updated |

So one key holds its old value or its new one, never a mix. **This is read in the library's code; its documentation does not promise it.** A session record is
about 500 characters. On iOS a failed manifest write can leave memory ahead of disk until the app restarts: the disk still has the whole old record.

**Sessions of earlier versions** (three keys) are carried over only if they are coherent: the refresh token belongs to the access token's account (the server
issues it as `<account>:<id>`; used only as a check). Otherwise there is no session, and the person signs in again. The old keys are then removed, and a record,
once it exists, always wins over them.

## 3. Results, brief §5

| # | Situation | After a restart |
|---|---|---|
| 1 | killed before anything was stored | the session before, whole, or none |
| 2, 12 | killed after 1, 2 or 3 storage steps of a replacement | one person, whole |
| 3 | killed after | the new person |
| 4 | killed while signing out | still signed in, whole. Nothing was claimed, and the server was not told |
| 5 | after a confirmed sign-out | nobody. The session is not brought back |
| 6, 11 | killed during a renewal, or before its answer was stored | the old session, whole. Its refresh token is already spent on the server, so the next renewal fails: **the person must sign in again.** Nobody else's session appears |
| 7, 8 | a write fails | nobody, also after a restart |
| 9 | the removal fails | the person is told (SEC-01); the session stays whole; a later try ends it |
| 10, 14 | an inconsistent or damaged record (9 kinds) | nobody; record removed |
| 13 | three keys of an earlier version (6 kinds, also killed half way through the carry-over) | carried over when coherent, otherwise nobody |
| 15 | the session record was damaged | A's fragments and positions are untouched, nothing of them appears for B, and A finds and sends them again |
| all | **400 random runs, killed at a random step, with storage failing at random** | one whole session or none, never one that had been signed out |

**User-facing limit (case 4, 9).** Signing out is durable only once the record is removed. If removal fails, the person is told and stays signed in; if the app
is killed before, the person is still signed in after the restart. Neither is shown as signed out.

## 4. Verification

| Check | Result |
|---|---|
| Mobile suite | 298/298 (SEC-01: 273). Four earlier tests that named the three old keys now cover the one record; two became one |
| Security tests | 108 (SEC-01: 80) |
| Random orderings | 400 (SEC-01) and 400 with kills and failures (new) |
| Mutation check | 66 cases: 64 noticed. **B04** (the generation check in renewal) and **B11** (removing the old keys after the record) are **equivalent**: the comparison with the stored record now refuses the same renewals, and a failed record removal leaves the person signed in either way |

## 5. H-1, approved

Fragments and positions without a verified owner stay **preserved, isolated, unavailable to every account, never synchronized, never assigned**. There is no
self-claim and no automatic deletion. This is what SEC-01 implemented; R1 changed nothing about it, and test (10) of `account-isolation.spec.ts` still checks it byte for byte.

## 6. Kept as separate records, not corrected

| ID | Finding |
|---|---|
| F-1 | the app saves fragments at an address the server does not have, so every mobile fragment waits on the phone (SEC-01 §1) |
| SEC-R2 | downloaded books are shared by everybody on the phone, also with people without a right to the book |
| S-5 | the server does not recognize a fragment it already has: a lost answer can create a second one |
| S-6 | nothing on the phone is encrypted, the session record included. Moving it to the platform's keychain or keystore would need a new dependency (`expo-secure-store`), which needs authorization |

## 7. Integration

The reader branch (PR #104) writes the three old keys. Combined with this branch, its tests must sign in with `startSession`. A phone updated from a reader build
carries its session over by §2. The rest of SEC-01 §6 stands: SEC-01 first, then the reader.
