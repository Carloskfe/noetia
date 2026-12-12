# SEC-01: mobile account isolation and authentication lifecycle

> **Continued by [SEC-01-R1](r1/README.md)** (2026-12-11): the session is now one checked record, and a restart finds one whole session or none. H-1 approved. This text is kept as it was.

**Status: REVIEW. STOP for independent PA review and a separate release authorization.** Draft PR, isolated base at `main` `8f2f294`. Nothing merged or deployed.
All evidence uses two made-up accounts, a fake phone and a fake server. No device, no production system and no real data were used.

**This repository is public.** This report names the faults and their conditions, as the mission asks. Whether further security work should be prepared elsewhere is for the PO.

## 1. Findings

**Confirmed on `main`**, each reproduced on the unchanged code ([`harness/baseline-reproduction.spec.ts`](harness/baseline-reproduction.spec.ts), 9 of 9):

| ID | Finding | Kind | Also on the reader branches (`d39a0de`) |
|---|---|---|---|
| **RD-1** | Fragments kept on the phone have no owner. The next person sees them in their list, and on reconnection they are sent to **their** account | local disclosure **and** wrong synchronization | **yes** |
| S-1 | Reading positions: the same | wrong synchronization | no, corrected there |
| **RD-5** | A renewal that answers after the sign-out signs the first person in again, or replaces the second | session | reduced to the moment of writing |
| S-2 | A request that has to be repeated after a renewal is repeated with **whoever is signed in by then**, and the stored session can become a mixture of two people | wrong synchronization, session | **yes** |
| S-3 | A sign-in without a refresh token leaves the previous person's in place, and the next renewal brings them back | session | the token stays, but its renewal is refused |
| S-4 | Two replays at once create a fragment twice; a deletion made during sending is lost; of two fragments saved at once one is lost | data loss | the last two |

Found by reading, and covered by the correction: a slow sign-in could replace a later one; signing out waited for the network first, and with an expired token it renewed the session
it was ending, leaving a valid renewal on the server; a live club session that was left early could still connect, with the next person's token.

**Not confirmed: that any of this has ever happened.** Production was not examined, and this report does not claim an incident.

**Conditions.** One phone used by two accounts in turn, and fragments not yet synchronized. The second is common:
**F-1** the app saves a fragment at `POST /books/:id/fragments`, an address the server does not have. So on `main` *every* mobile fragment waits on the phone until the next reconnection,
even with a connection. `GET /fragments` does not exist either, so the list shows only what is waiting. **Not corrected here** (functional), but it should be: it makes RD-1 ordinary instead of rare.

## 2. Correction

The rules are in [`contracts.md`](contracts.md). In short:

- fragments and positions live in the store of the account that made them, and every request for them says for whom. It is refused if that account is not signed in
- a screen works for the person it was opened for, however late an answer arrives
- one place changes the session. Changes take turns, and a session that is over has no effect from that instant, not from when the phone has finished forgetting it
- signing out works at once, without a connection. If the phone cannot forget the session, the user is told (new text, es/en)
- **entries from before are not touched**: not read, shown, sent, moved or deleted

No server change, new service, dependency or database migration.

## 3. Verification

| Check | Result |
|---|---|
| Mobile suite | 273/273 (`main`: 179). Types pass |
| Security tests | 80, with barriers in storage and network instead of delays |
| Any order at all | 400 random runs: always one whole session or none, the last change wins, nothing under another name |
| Mutation check | **54 of 54** safeguards noticed when removed. Three were not at first; tests were added |
| Coverage | session, client, stores and replay 95 to 100%. The whole app stays below the 80% gate, as on `main` |

| Brief, §6 | Where | Brief, §6 | Where |
|---|---|---|---|
| 1–5 A's fragment, B signs in | isolation, screens | 11 malformed or missing identity | isolation, screens |
| 6 A returns and synchronizes | isolation | 12–14 renewal during, before, after sign-out | lifecycle, at 5 points |
| 7 late confirmation | isolation, screens | 15 replacement during a renewal | lifecycle, at 4 points |
| 8 change while sending | isolation | 16 several renewals | lifecycle |
| 9 replays at once | isolation | 17 late callbacks | all three |
| 10 old entries | isolation, screens | 18 restart | isolation, lifecycle |

## 4. What an update would do to people, for the PO

**Old fragments without an owner disappear from the list**, also for somebody who never shared the phone. They are kept, but nobody can reach them. Because of F-1 this
may be every fragment saved since the last reconnection. Before a release the PO should choose:

| | Option | Consequence |
|---|---|---|
| H-1 | leave them (implemented) | safe. They stay invisible |
| H-2 | say once that old fragments exist, how many, **without showing any text**, and let the person say "they are mine" or "delete them" | gives most people theirs back. On a shared phone somebody could claim another's |
| H-3 | delete them after a time | nothing is left over, and nothing comes back |

I recommend H-2 if the app already has users on real phones, and H-1 if not. Assigning them silently is not an option.

## 5. Limits

- What is stored on the phone is not encrypted, as before, and tokens are in ordinary app storage. Somebody with control over the phone or its backups can read them.
- The server cannot recognize a fragment it already has. If its answer is lost, the next replay creates a second one.
- Replay still starts only on reconnection, so a fragment may wait after signing in.
- **Downloaded books are shared** by everybody on the phone, also with people who have no right to the book. No personal text, but worth a decision.
- Push tokens belong to SP-1, and the web app was not examined.
- iOS and Android were not run. The order of steps was tested, not the platforms' storage.

## 6. Integration with the reader branches

`src/lib/account.ts` and `src/offline/progress-storage.ts`, with their tests, are **byte-identical** to PR #104, on purpose. A trial merge with `d39a0de` conflicts in 8 files:

| File | Resolution |
|---|---|
| `auth/token-storage.ts`, `api/client.ts` and their tests | take this branch. It keeps `sessionGeneration`, `getToken` and the `account` option that the reader uses |
| `offline/sync.ts` and test | take this branch |
| `hooks/useNetworkSync.ts` | take this branch, with the reader's `replayProgress` for positions |
| `screens/reader/ReaderScreen.tsx` | keep the reader's progress code (`openProgress`); bring over `owner`, `keepFragment` and `createFragment` |

The reader's tests that write tokens directly need `startSession`. **Until then PR #104 still has RD-1 and S-2.** I recommend that SEC-01 goes first, and that the security tests then run on the combined code.

PRs #103, #104 and #105 were not changed. The brief names `789d103` and `90ba2b8`; their successors `ab3b056` and `d39a0de` were compared, because they are the current ones.
