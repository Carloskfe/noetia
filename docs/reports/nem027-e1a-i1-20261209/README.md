# NEM-027 E-1A-I1: Combined Reader Integration — completion report

**Status: REVIEW (STOP).** Both readers now have one player, one navigation mechanism, one highlight and one place that
decides what may be saved. Local qualification is complete. Nothing was merged to `main` or staging, deployed or
activated; no production or staging access, migration, storage change, compensation or new dependency.

## 1. Baseline and integrated tree

| Item | Value |
|---|---|
| Main, and the isolated base `nem027/e1a-reader-integration-base` | `8f2f294378a8cdc7472f2849ce533981605fcb01` |
| PR #101 tree, merged at `976cde5` | `8aea8aa5ef7e07fcb084c6e61c64b16b0a330b9e` |
| PR #102 tree, merged at `526f9db` | `15221043e3dd857e8a2d2aef641bbd79ca32715b` |
| Tree right after both merges | `65372f53e0bfd3b6956233f02b086cb2653e4355` |
| **Conflicts** | **none**: the two PRs share no file |
| Contracts read, not merged | PR #99 `03916a6`, PR #100 `4e0efd0` |
| CI | workflows run only for PRs into, or pushes to, `main`. None ran |

All heads were verified live before work. The source branches and their PRs were not changed.

| Document | Content |
|---|---|
| [`decisions.md`](decisions.md) | approved decisions, saved places, open questions |
| [`authority-and-writes.md`](authority-and-writes.md) | removed playback authority; audit of every progress write |
| [`m1-contract.md`](m1-contract.md) | interface contract for E-1A-M1 |

## 2. Results

**A. The real reader in real browsers.** The unmodified production build of the web app, offline, with a local test API, real
mouse clicks and each browser's **default autoplay rules**.

| Engine | Scenarios | Checks |
|---|---|---|
| Chromium 147 | **23/23** | 76/76 |
| Firefox 148 | **23/23** | 76/76 |
| WebKit 26.4 (Playwright Linux build) | **23/23** | 76/76 |

**B. The controller alone**, with E-1A-S1's harness adapted to the new decisions: 23/23 on each engine.

**C. Simulated mobile** (not device evidence): the real screen, hook, controller, adapter and player bar over the installed
`expo-av` class and a fake native module: 34 reader tests, plus the hook and adapter suites.

| Other checks | Result |
|---|---|
| Web full suite | 938/938 (891 on the merged tree) |
| Mobile full suite | 679/679 (675 on the merged tree, after removing the old hook's tests) |
| Mutation check | 73/73 killed: 46 earlier defects and 27 new ones |
| `tsc` (app and tests), lint, production build | pass |
| 80% global coverage gate | still red on both platforms, as on `main`. Every figure rose |

## 3. The required scenarios

R = real browsers (A). J = mounted web page in jsdom. M = simulated mobile.

| # | Scenario | Evidence | # | Scenario | Evidence |
|---|---|---|---|---|---|
| 1 | Text-only without audio | R J M | 15 | Buffering and recovery | R J M |
| 2 | Hybrid from the beginning | R J M | 16 | Source replaced while pending | R |
| 3 | Audio-only | R J; mobile has no such view yet | 17 | Disposal | R J M |
| 4 | Valid and unmatched selection | R J M | 18 | End and restart | R J |
| 5 | Heading selection | R J M | 19 | Invalid identities | R J M |
| 6 | Two-phrase steps across chapters | R J M | 20 | External seek | R J |
| 7 | Rapid steps (SC-2) | R J M | 21 | No fabricated zero | R J M |
| 8 | Superseded seeks | R J | 22 | No early highlight | R J M |
| 9 | Near-identical seeks | R | 23 | No unconfirmed write | R J M |
| 10 | Mode change while pending | R J | 24 | Audio-only keeps the reading place | R J |
| 11 | Backward | R J M | 25 | Degraded after exhaustion | R J M |
| 12 | First and last phrase | R J M | 26 | Missing or incompatible places | R J M |
| 13 | Five rates | R J M | 27 | English and Spanish | R J M |
| 14 | Pause and resume | R J | | Closing the page | R J |

A mode change that **cancels** a seek (P-E) cannot be triggered from today's interface, because every target comes from the
loaded map. It is covered at controller level (B).

## 4. Found by running the real reader, and fixed

1. **WebKit plays normally while reporting that it has no data** (`readyState` 2). The controller believed it, so the
   highlight froze and **nothing was ever saved** for the whole book. E-1A-S1's runs did not show it. Safari may do the
   same. Now only movement decides; the engine's claim merely shortens the wait.
2. **A failed seek on a freshly opened book could save the start of the book over the reader's real place.** Returning
   somewhere no longer grants more trust than that place had earned.

## 5. Existing defects found

| Defect on `main` | State |
|---|---|
| Mobile plays `audioStreamKey`, the storage key, instead of `audioStreamUrl`, the signed address. Audio stored in MinIO cannot load | fixed in the reader. **`LiveSessionScreen` (clubs) has the same line and was not touched**: outside this mission |
| Mobile keeps every place in the offline queue even after the server accepted it; reconnecting can overwrite newer progress from another device | fixed |
| Opening a book on web saved a place without the reader doing anything | fixed |
| Mobile never saved progress while listening | fixed, with confirmed places only |

## 6. Not qualified

| Item | State |
|---|---|
| iOS and Android devices | **NOT RUN** |
| Safari | **NOT RUN**. Playwright's WebKit is not Safari, and §4.1 makes a real Safari check more important |
| Where decoded audio lands | **NOT MEASURED**. A confirmed seek is logically complete, not proven accurate |
| The 250 ms offset | not used by the reader any more on this branch. **Removing it is not production-qualified** (UX-4) |
| Lock screen and media keys | handlers are connected on web; no physical key was pressed |

**Needed on devices before activation:** open, play, seek and close on iOS and Android; interruption by a call; a network
drop and return; background and lock screen; quick phrase steps; a book longer than one hour; a paused seek on a slow
network (Android reports "buffering" while loading ahead).

## 7. Remaining dependencies

- **Activation of this branch:** PA review, device and Safari checks, and the offset decision (FA-1, Q-10E).
- **Protocol 2 (E-1B):** saving audio-only progress, phrase-set identity for saved places, the client queue rules CQ-1…CQ-8.
  None is implemented here.
- **Bundle descriptors:** the API supplies none, so production playback is explicitly unqualified. The qualified path is
  exercised only by fixtures. K2 and K3 stay blocked.
- **E-1A-M1:** its brief was not received.

## 8. Commits

| SHA | Content |
|---|---|
| `976cde5`, `526f9db` | the two reviewed trees |
| `b924c45` | integration |
| `7367243` | WebKit fix, saving on close, browser harness |
| `516a23f` | fixture path and wrong-length tests |
| the commit adding this file | report and evidence |

Repeat a run: build as described in `harness/run-reader.sh`, then `harness/run-reader.sh <engine> <out dir>`.

## 9. Changed application files (after the merges)

```
M	services/mobile/src/components/AudioPlayerBar.tsx
D	services/mobile/src/hooks/useAudioPlayer.ts
M	services/mobile/src/i18n/en.ts
M	services/mobile/src/i18n/es.ts
M	services/mobile/src/lib/playback/compatibility.ts
M	services/mobile/src/lib/playback/contracts.ts
A	services/mobile/src/lib/playback/reader-playback.ts
M	services/mobile/src/lib/playback/seek-controller.ts
A	services/mobile/src/lib/playback/use-reader-playback.ts
M	services/mobile/src/screens/reader/ReaderScreen.tsx
D	services/mobile/tests/unit/hooks/useAudioPlayer.spec.ts
M	services/mobile/tests/unit/lib/playback/expo-av-adapter.spec.ts
M	services/mobile/tests/unit/lib/playback/seek-controller.spec.ts
A	services/mobile/tests/unit/lib/playback/use-reader-playback.spec.ts
M	services/mobile/tests/unit/screens/ReaderScreen.navigation.spec.ts
M	services/web/app/(reader)/reader/[id]/page.tsx
M	services/web/lib/i18n/en.ts
M	services/web/lib/i18n/es.ts
M	services/web/lib/playback/compatibility.ts
M	services/web/lib/playback/contracts.ts
A	services/web/lib/playback/reader-playback.ts
M	services/web/lib/playback/seek-controller.ts
A	services/web/lib/playback/use-reader-playback.ts
M	services/web/lib/reader-mode.ts
M	services/web/tests/unit/app/reader/reader-navigation.spec.tsx
A	services/web/tests/unit/app/reader/sim-audio.ts
M	services/web/tests/unit/lib/playback/seek-controller.spec.ts
A	services/web/tests/unit/lib/playback/use-reader-playback.spec.tsx
M	services/web/tests/unit/lib/reader-mode.spec.ts
```
