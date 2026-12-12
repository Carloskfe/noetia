# SEC-01-I2: the integrated reader belongs to the session it was opened in

**Status: REVIEW. STOP for independent PA review. PR #108 stays draft.**
**Interim:** §7 of the brief (final integration) has **not** been done, because PA has not yet accepted SEC-01-R2. This correction is on the existing
provisional integration, whose security input is still PR #106 `f3a7aca`. This baseline is not designated accepted.

**Mobile only, and SIMULATED.** No device, no operating-system audio. Two made-up accounts. No production access, merge, deployment, migration, storage
modification or FA-2.

## 0. Identity and governance

| | |
|---|---|
| Starting point (verified live) | PR #108 `18fdc09216be20660ab5fc8f0ac9f1e602ffdc7e`, tree `9213485d3e83a427be91ac6b6cd78b3a52aa0c2e` |
| Reader reference (verified live) | PR #104 `d39a0de05450264b4bf0a1ad6b3ad40243adf6af` |
| Security input of this tree | PR #106 `f3a7aca2209972788d160fd22934753fa921115d` (SEC-01-R1), as in SEC-01-I1 |
| Live security head | PR #106 `03c3cb5e40d5c9cbbcc4af9dd533436722388422` (SEC-01-R2). **Not accepted by PA when this was written.** Not merged here |
| This correction | PR #108 head and tree: see the PR comment that reports it (a commit cannot name its own hash) |

**Recorded sequencing deviation.** SEC-01-I1 was put together provisionally, before PA had accepted SEC-01-R1. Its integration and evidence are kept unchanged
in `../`. This correction does not redo the integration work. It adds only the lifecycle of the reader.

## 1. Obsolete-reader lifecycle: specification

A reader belongs to the session that was current when it opened (`openOwner`, SEC-01). A session **ends** when its account signs out or is replaced, that is,
when the session generation moves. A renewed token is the same session.

| # | When the owning session ends, at that moment and not at the next render | Mechanism |
|---|---|---|
| R-1 | The player is destroyed and released through its own lifecycle (`SeekController.destroy`, then adapter release and `unloadAsync`) | `owner.onEnd` calls `playback.release()` synchronously |
| R-2 | Pending seek and recovery authority is void. A late engine callback, seek answer or new address finds the controller destroyed | the destroyed controller ignores late callbacks (epoch + `DESTROYED`); the recovery request refuses once the reader is closed |
| R-3 | No player can be created again: no mode change, start choice or late load gives the closed reader a source | the source is `null` once ended (`url: listening && !ended ? …`) |
| R-4 | No new interaction: the closed reader draws only "This book was closed" and Back; no list, player bar, mode tabs, sheet or header buttons | `if (ended) return …`, `headerRight: undefined` |
| R-5 | Nothing personal of the previous account stays on screen: text, place, fragment marks, selection, club comment | same as R-4 |
| R-6 | Handlers kept from the old screen do nothing for anybody: save fragment, save selection, club list, club post. One that started just before the end is not sent as anybody else | `alive()` guards; their requests, and the recovery request, carry `{ account }` of the owner, which the client checks on the token it sends |
| R-7 | What was asked for while the reader was open stays with its owner, never another account: a fragment being saved, a position written or still waiting | the existing SEC-01 bindings (fragment store per account, `{ account }` on requests, the progress writer per account) |
| R-8 | The next account inherits nothing: the old reader is closed for good, even if the same account signs in again. A reader opened later starts afresh, with no player and the server's place | a new reader is a new instance; `heard` lives only in the instance |
| R-9 | A renewed token for the same session does not touch the reader | renewal does not move the generation; `onEnd` is not called |
| R-10 | After a restart nothing plays by itself; the reader opens reading, at the server's place | no persistent playback state (unchanged) |

The session module tells, and only tells: `onEnd(listener)` is called once, when the generation moves away from the one the screen was opened in, or at
once if it already has. It carries no token, no account and no record. **No new authentication architecture:** the generation, the queue and the record are
those of SEC-01 and SEC-01-R1.

## 2. PA-SEC-I1-01: reproduction and resolution

`tests/unit/security/reader-lifecycle.spec.ts` was run unchanged against the source of `18fdc09`. Evidence: `evidence/reproduction-18fdc09.txt`.

**Result on `18fdc09`: 22 of 32 cases fail.** The 10 that pass: 1–3 and 14 (baselines), 11 and 11b (positions were already bound in SEC-01-I1), 13 (renewal), 10f (fragment creation was already account-bound), and the controls of 10g and 12b. First failing assertion of each failing case:

| Case | First failing assertion on `18fdc09` | Meaning |
|---|---|---|
| 4 sign-out while playing | no `unload` when the session ends | plays on while the storage is emptied |
| 4b sign-out, storage fails | a player still exists | **plays on indefinitely** after a failed sign-out |
| 5 replacement while playing | a player still exists | A's audio plays on under B |
| 6 replacement while paused | a player still exists | the old controls could start it again |
| 7 during a seek | a player still exists | the seek lands and A's audio can go on |
| 8 during recovery | a second `load` | **a new player is opened** for the old reader |
| 8b recovery after the end | the address is asked for | A's reader asks for a new address after the end |
| 8c recovery racing the replacement | not refused | the request is not bound to A |
| 9 late engine callback | a further play command | the old controller is still alive and acting on its engine |
| 10 fragment answered late | A's text still on screen | previous-account information visible |
| 10b, 10c stale save buttons | a fragment is kept for A | new interaction with the obsolete reader |
| 10d stale club comment | **posted to a club as B** | A's chosen passage and text sent under B's account |
| 10e stale club list | requested as B | B's clubs listed inside A's reader |
| 10g club comment racing the replacement | posted as B | the club request was not bound to A |
| 10h club list racing the replacement | requested as B | same |
| 10i stale club buttons of an ownerless reader (H-1) | sent as B | same, with no account to bind to |
| 12 mode change | not closed | the obsolete reader still offers modes |
| 12b late start choice | a `load` | a player is created for the obsolete reader |
| 15 return of A | the old reader is not closed | — |
| 16 no restoration | `load`/play after the end | playback is restored by old controls |
| 17 no exposure | A's text on screen after B signed in | previous-account information visible |

What the reproduction shows, in the app's own flows:

- **Sign-out while playing.** The app ends the session (`endSession`), then waits for the storage, then leaves the signed-in screens. During that wait the
  reader kept playing. If the phone could not forget the session (`endSession` rejects, and the user stays where they were), the reader **kept playing
  indefinitely**, although its session was over (case 4b).
- **Replacement while the reader is open.** In today's app the sign-in screens are reached only after a sign-out, which leaves the signed-in screens. So
  this arises when a session begins through the session module while a reader is still mounted. The reproduction drives exactly that, as PA's finding
  describes. The player kept playing and recovering, and old controls kept working. A's text and fragment marks stayed on screen. A fragment could still be
  saved from the old sheet, kept for A. Club actions from the old sheet went out **as B**, because club requests were not bound to an account (10d, 10e,
  10g–10i).

**A race the fix itself first had** (found by case 8, fixed before publication): closing the reader by re-rendering it without a source was too late. A
recovery answer that arrived between the end of the session and that render fell back to the previous address and opened a new player for A, which was
only released afterwards. Hence `release()` destroys the controller synchronously, inside `onEnd`.

## 3. Changes

| File | Change |
|---|---|
| `services/mobile/src/auth/token-storage.ts` | `onEnd` on `Owner`; one private notification when the generation moves (sign-in, sign-out). Additive; nothing else changes |
| `services/mobile/src/screens/reader/ReaderScreen.tsx` | `ended` state from `owner.onEnd`; synchronous `release()`; no source once ended; closed view; owner-bound recovery request and club requests; guards on fragment and club handlers |
| `services/{mobile/src,web}/lib/playback/use-reader-playback.ts` (MIRRORED, byte-identical below the header) | `release()`: destroys the controller now, forgets the waiting request, idles the snapshot. Not used by the web page yet |
| `services/mobile/src/api/clubs.ts` | `getMyClubs` and `postDiscussion` accept the client's existing `RequestOptions` (`{ account }`). Other callers unchanged |
| `services/mobile/src/i18n/{en,es}.ts` | `reader.sessionEnded` (mobile reader only; the web reader has its own strings) |
| tests | `security/reader-lifecycle.spec.ts` (new, 32); `clubs/clubs-api.spec.ts` (+4, one expectation now names the absent options); `security/account-isolation.spec.ts` (+4, `onEnd`); `lib/playback/use-reader-playback.spec.ts(x)` (+1 mobile, +1 web, `release`); `security/reader-integration.spec.ts` (2 cases now state the new contract, see below); `screens/ReaderScreen.navigation.spec.ts` (stub gains `onEnd`) |

Two SEC-01-I1 cases described the behaviour PA rejected and now state the contract:

| SEC-01-I1 case | Before | Now |
|---|---|---|
| a reader of A still open after B signed in | "may still play, but writes nothing" | closed: player released, nothing plays, no list, writes nothing |
| a fragment saved from A's reader after B signed in | saved for A | the old save button saves nothing for anybody (a fragment *already being saved* stays A's: lifecycle case 10) |

## 4. Qualification (brief §6)

All on the real reader screen, playback hook, seek controller, expo-av adapter over the simulated native module, progress writer, SEC-01 session, client and
fragment stores. Fakes: storage, server, native audio.

| §6 | Case(s) in `reader-lifecycle.spec.ts` | Shown |
|---|---|---|
| 1 A reads | 1 | her text, place written for her |
| 2 hybrid | 2 | one player, positions for her |
| 3 audio-only | 3 | one player |
| 4 sign-out while playing | 4, 4b | `unload` issued in the same call, before the storage is emptied; also when the phone cannot forget the session |
| 5 replacement while playing | 5 | player released at once; nothing as B; B has no place |
| 6 replacement while paused | 6 | released; old play/skip/seek do nothing |
| 7 during a pending seek | 7 | seek void, nothing plays, no position |
| 8 during recovery | 8, 8b, 8c | no new player; no address asked as B; a request racing the replacement is refused by its account binding |
| 9 delayed engine callback | 9 | "playing at 9 s" and a late error after release change nothing |
| 10 delayed fragment operation | 10, 10b–10i | one already being saved stays A's (kept on the phone for her), nothing as B; stale save/selection/club buttons do nothing; a save, a club comment or a club list racing the replacement is refused by its account binding (10f–10h, each with the race set up so that B's session is read by A's request) |
| 11 delayed progress acknowledgement | 11, 11b | confirmed for A only; a position still waiting is kept for A and sent on her return, never as B |
| 12 mode transition from an obsolete reader | 12, 12b (+ control) | no player, also through an open start sheet answered late |
| 13 same-account renewal | 13 | one refresh; the reader stays open and playing; the same player |
| 14 restart | 14 | nothing plays; reader opens reading |
| 15 return to the original account | 15 | old reader stays closed; new one has no player, her server place, her old heard position not offered |
| 16 no playback restoration | 16 | no `load` and no play command after the end: not by time, late answers or old controls |
| 17 no exposure of previous-account information | 17, and `showsNothingPersonal` in 4, 10, 10e | nothing of A in the closed reader; B's reader asks fragments as B and marks none of A's |

**Player disposal through the simulated native adapter** is asserted on the fake native module itself: `unloadForSound` is called and `players` is empty
(cases 4–9, 16).

## 5. Results on this tree

Evidence: `evidence/full-suite.txt`.

| Check | Result |
|---|---|
| Mobile suite | **1154/1154**, 44 suites; types pass. 1113 of SEC-01-I1 + 32 lifecycle + 4 `onEnd` + 1 `release` + 4 club API; 2 SEC-01-I1 cases rewritten (§3) |
| Mobile coverage | statements 78.46%, branches 75.78%, functions 68.04%, lines 79.04% (SEC-01-I1: 77.06 / 73.78 / 66.03 / 77.82). Still below the 80% gate, as on `main` |
| Security suites | 148/148 (`tests/unit/security`) |
| Web suite | **1138/1138**, 42 suites; types pass (1137 at `18fdc09` + 1 `release`) |
| API | byte-identical to `18fdc09`; not run |
| Mirror | `use-reader-playback.ts` byte-identical on mobile and web below the header |

## 6. Mutation

### Lifecycle set (new, `harness/lifecycle_mutations.py`)

Each case removes one part of the account-invalidation protection. Evidence: `evidence/mutation-lifecycle.txt`.

**25 mutants: 23 noticed. 2 equivalent:**

| Mutant | Why equivalent |
|---|---|
| L21 `release` keeps the controller reference | the controller is destroyed; every command on it is refused (`destroyed`) |
| L23 `release` keeps the waiting request | it is carried out only from the controller's `onChange`, which a destroyed controller no longer sends |

Both lines stay as hygiene in the shared hook. **L18 and L19** (the `alive()` guards of the club buttons) are noticed only through case 10i, a session
that names no account (H-1). Elsewhere the club requests' account binding already refuses them. SEC-01-R2 refuses such sessions, so after the final
integration these two are expected to become equivalent. **Guards removed during this work, because mutation showed them redundant:** on mode change, play, step,
listen, begin, phrase press, progress tracking, stop listening, late content loads, fragment marks, second checks after the recovery and club-list answers, early progress
close, a separate `closed` flag and clearing state behind the closed view. Each was covered by a stronger mechanism (R-1, R-3, R-4, or the progress writer's
own session binding), so a mutant of each could not be noticed. They were removed rather than kept as untestable code.

### Regression sets on this tree

Evidence: `evidence/mutation-regression.txt`. Run sequentially on this tree.

| Set | Result |
|---|---|
| Security (PR #106 harness) | 63 applicable: 61 noticed; B04 and B11 equivalent, as on PR #106 and in SEC-01-I1. A15 (fragment creation without its account binding) is noticed by lifecycle case 10f; the SEC-01-I1 case that used to notice it now states the new contract |
| Mobile reader (PR #104 harness) | 62/62 |
| Reader corrections, mobile side (UAT-R1 harness) | 78/78 |
| Integration (SEC-01-I1 harness) | 5: 4 noticed; X04 equivalent, as in SEC-01-I1 |
| Lifecycle (new) | 25: 23 noticed; L21, L23 equivalent (above) |

All sets ran on the final source. Case 10i was added afterwards (tests only); the lifecycle set, the reproduction and the mobile suite were then run again.

The anchors of B01 and B02 (security) and M01 (reader) were moved to the lines this correction changed; the copies used are in `harness/` and differ from
the originals only there. Earlier counts were not reused as evidence for this tree.

## 7. Web (brief §5)

Inspected: `app/(reader)/reader/[id]/page.tsx`, `lib/api.ts`, `lib/progress-sync.ts`.

**W-1 (confirmed by reading the code, not by an executed test): the web reader is not bound to its session either.** The web session lives in browser
storage shared by the tabs of one profile, and the reader does not observe its end or replacement: it keeps its player and what it shows, and several of its
requests are not bound to the account that opened it (reading progress is, since E-1A). In a single tab, sign-out leaves the reader, so the exposure needs
more than one tab of the same browser profile. The detailed analysis is kept outside the public repository.

The same invariant needs a separate web correction. It is not made here, as the brief asks. A correction could use the hook's new `release()` (already
mirrored to web, unused), a notification of the stored session changing, and account binding on the reader's requests. Severity, and whether shared browser
profiles are in scope, are for PA.

**Related mobile observation O-1 (not changed):** `FragmentsScreen` also holds an `openOwner` and does not close when its session ends. Its own writes are
already owner-bound (SEC-01). It is outside this reader mission. It could use `onEnd` the same way.

## 8. Conflict register for the final integration (§7, after PA accepts SEC-01-R2)

Expected when `03c3cb5` (or PA's accepted successor) is merged here:

| File | Expected | Resolution to carry |
|---|---|---|
| `src/auth/token-storage.ts` | conflict: R2 rewrote the module (ownership rule, signed-out marker, `InconsistentSessionError`) | R2's version, plus this correction's additive part: the watcher set, `generationChanged()` after each `generation += 1` in `startSession` and `endSession`, and `Owner.onEnd` |
| `src/api/client.ts`, `phone.ts` and the R2 tests | R2 only | R2's |
| `tests/unit/security/reader-integration.spec.ts` | H-1 starts a session with the token `'opaque'`, which R2 refuses | as R2's `account-isolation` (11): sign-in refused, nothing kept |
| `tests/unit/offline/progress-sync.spec.ts` | malformed-token cases (`signInAs`) | R2's server-shaped tokens |
| `reader-lifecycle.spec.ts` | uses `phone.issue()` tokens (`sub` = account, refresh `<account>:rN`), which satisfy R2's ownership rule | none expected; to be confirmed by running it |

All suites and all five mutation sets (security incl. R2's, reader, UAT-R1, integration, lifecycle) are to be run again on that final tree, and reported
with its own counts.

## 9. Physical-device qualification requirements

Simulated evidence does not cover these. Both systems, one older Android, with lock-screen controls and headphones:

1. sign out while playing in hybrid and in audio-only, in the foreground, from the lock screen and with headphones: the sound stops at once, the lock-screen
   control disappears, and nothing resumes;
2. the same while a seek is landing, while buffering, and while the audio address is being renewed (airplane mode, then back);
3. sign-out where the storage fails (storage full): the reader is closed although the session could not be forgotten;
4. after sign-out and sign-in as another person: no sound, text, place or fragment mark of the first; the old screen, if reachable through back navigation,
   shows only "This book was closed";
5. a token expiring during long listening (15 min access token): nothing interrupts;
6. kill the app while playing: nothing plays on the next start, and the lock-screen control is gone;
7. audio focus: another app's audio after the closing is not interrupted or resumed by Noetia.
