# SEC-01-I1: the mobile account isolation and the three-mode reader, together

**Status: REVIEW. STOP for independent PA review. PROVISIONAL:** the brief asks for the SEC-01-R1 commit *accepted by PA*. No such acceptance is recorded yet,
so this integrates `f3a7aca`, the current head of PR #106. If PA accepts `f3a7aca` unchanged, this branch needs nothing more. If PA asks for changes, they are merged here again.

**Mobile only, and SIMULATED.** No device. The web and the API are byte-identical to PR #104.

## 1. Identity

| | |
|---|---|
| Reader | PR #104 `d39a0de05450264b4bf0a1ad6b3ad40243adf6af` (contains PR #103 `ab3b056`) |
| Security | PR #106 `f3a7aca2209972788d160fd22934753fa921115d` (SEC-01 and SEC-01-R1) |
| Merge | `d3197f4`, then three commits of tests |
| Integrated head | see the PR; tree recorded in its description |

## 2. Conflict register

Recomputed against these heads: **9 files** (SEC-01 counted 8; SEC-01-R1 added a test). Six more files changed on both sides and merged by themselves: four
are byte-identical on both sides (`lib/account.ts`, `offline/progress-storage.ts`, `hooks/hook-host.ts` of the tests, `account.spec.ts`), and the two message
files only gained both sides' new texts.

| File | Resolution | Why it keeps both sets of guarantees |
|---|---|---|
| `src/auth/token-storage.ts` | security | one checked session record (R1), generation, turns. It still offers the reader's `sessionGeneration`, `getToken` and `readSession` |
| `src/api/client.ts` | security | session-bound requests and renewal; the `account` option the reader's writer uses has the same meaning and error (`account changed`) |
| `src/offline/sync.ts` | security | one replay per account; the reader's `updateProgress(progress)` and `markProgressSynced(progress)` have the same form |
| `src/hooks/useNetworkSync.ts` | **both** | security's client for fragments (`{ account }`, replay of whoever is signed in); **the reader's `replayProgress` for positions**, so one writer per account and book keeps the order and the exact acknowledgement |
| `src/screens/reader/ReaderScreen.tsx` | **both** | the reader's three modes, single player, progress (`openProgress`, account-bound), K-1, K-2, I-4; **security's fragment ownership** (`owner`, `keepFragment`, `createFragment`, ownerless fragments). Security's own position timer for the old screen was not taken: the reader's path replaces it |
| `tests/unit/api/client.spec.ts`, `auth/token-storage.spec.ts`, `offline/sync.spec.ts` | security | they test the code taken |
| `tests/unit/offline/progress-storage.spec.ts` | security | the reader's test, with the session record of R1 |

**Also changed, without a conflict:**

| File | Change |
|---|---|
| `tests/unit/offline/progress-sync.spec.ts` (reader) | signs in through the session of SEC-01. **One expectation changed:** a position recorded while A was signed in, before B's sign-in took its turn, is now A's and waits for her; before, it became ownerless. Either way it is never sent as B. Reason: the session now reads in order |
| `tests/unit/screens/ReaderScreen.navigation.spec.ts` | its stand-in session also offers `openOwner` |
| `tests/unit/security/screens.spec.ts` | its tests of `main`'s one-mode reader replaced by `reader-integration.spec.ts` |

## 3. Combined qualification

`tests/unit/security/reader-integration.spec.ts`, 11 cases on the real three-mode screen with the real session, client, stores, writer, replay, controller and
expo-av adapter; only storage, server and native audio are fakes.

| Brief §5 | Result |
|---|---|
| A reads and saves her place | saved, as A |
| A keeps a fragment on the phone (F-1 makes every one local) | only A sees and sends it, after her return |
| sign-out while A listens | the player is released, nothing plays, no later position of A is sent |
| a reader of A still open after B signed in, also changing modes | may play on until it is left; writes nothing, and nothing as B |
| a fragment saved from that reader | A's, kept for A, not sent |
| A's position on its way while the session changes | confirmed for A; B's own place stays B's |
| failed request, then B's and A's replays | nothing for B; A's sent for her |
| token renewal while reading | renewed for A |
| killed while B signs in after A | nobody after the restart; A's fragment and place intact |
| audio failing while A listens, then a sign-out | recovery stops with her session |
| ownerless session (H-1) | its fragment is kept apart, for nobody |

| Check | Result |
|---|---|
| Mobile suite | 1113/1113 on simulated iOS and Android; types pass. Coverage below the 80% gate, as everywhere |
| Mutation, security set | 63 applicable: 61 noticed, B04 and B11 equivalent (as on PR #106). A12, A16, A23 test the old screen's own position timer, replaced by the reader |
| Mutation, mobile reader set (PR #104) | 62/62 |
| Mutation, reader corrections, mobile side (UAT-R1) | 78/78. **I14 was not noticed on unchanged PR #104 either:** a shared-hook test was added here |
| Mutation, integration only | 5: 4 noticed. X04 (the reader asking twice whose a position is) is equivalent: the session now answers in order and says "nobody" for an ended session |

The separate counts of PR #104 and PR #106 were not used as evidence for this tree.

## 4. Remaining dependencies

| | |
|---|---|
| PA | accept `f3a7aca`, or say what changes; then this branch takes the accepted commit |
| Functional | F-1 (fragment addresses), SEC-R2 (downloaded books), server idempotency, storage encryption: unchanged |
| Web | not part of this: the web reader has neither offline fragments nor this session |

## 5. Before a release: real phones

Both systems, one older Android:

1. sign in, read, sign out, sign in as another person: no fragment, place or sound of the first; the first finds hers again;
2. sign out **while** playing, on the lock screen and with headphones: the sound stops;
3. kill the app during sign-in, sign-out and renewal: one whole session or none afterwards;
4. a session stored by the reader build before this one is carried over (SEC-01-R1 §2);
5. no connection, then reconnecting after a change of account;
6. storage full or failing on the device.
