# NEM-027 E-1A-UAT: local reader demonstration, readiness report

> **Superseded by [E-1A-UAT-R2](r2/README.md)** (2026-12-11): the demonstration now shows the corrected reader. K-1 and K-2 below are corrected on PRs #103 and #104
> ([report](r1/README.md)). This text is kept as it was written.

**Status: REVIEW. STOP.** The demonstration works. **It is not ready for acceptance testing yet:** PA has not reviewed the version it shows,
and the smoke test found two reader defects that will make tests fail (§3). Nobody has accepted anything.

Runbook: [`runbook.md`](runbook.md) · Tests: [`uat-checklist.md`](uat-checklist.md) · Devices: [`device-plan.md`](device-plan.md)

## 1. Demonstrated baseline

| | |
|---|---|
| Source | `f58a307ae13bc92170a9d16039d107960b340a98`: PR #104, containing PR #103 at `6cc649a8b1fbd89e536655cb0a37008a391b4a8f` (E-1A-R2) |
| Web source tree | `f18cb28e9f61b057459e659e81ba1cc70a60ded0` |
| Build | `49POgg0ezDuGHz6kuR2d0`, 2026-12-11, files digest `dbcbba4ee7d7daf9655dfce455bef5cbdbd647d3f834f7df1b124653d2910c71` |
| State | `preview`. The page, the record and `./uat check` all say so |

The brief names `f27bab7` and `0e073e1`; these are their corrected successors. E-1A-R2 itself awaits PA, with an incomplete mutation check.

**Why a new build.** The earlier one is fixed to port 3000, which the development containers use. This build has the same source and different
addresses. Once PA accepts a commit, the agent prepares it with `./uat build <worktree> <commit> reviewed` (one minute). Nobody edits a file.

## 2. What runs

Two small programs on this computer: the **real Noetia web app**, as built for production, and a test server in front of it. The test server has
its own small interface in memory, two made-up people, the test books, and a page with the books, the saved positions and the form.

**Isolation, each point tested:**

| Layer | Evidence |
|---|---|
| Listens on `127.0.0.1` only, ports 3900 and 3901 | refused on all eight other addresses of this computer |
| Neither program can connect outwards | a guard refuses and records it. Provoked on purpose: the app's image route tried `storage.noetia.app` and was refused |
| The browser may only load from the demonstration | content security policy. Three engines: **0** requests elsewhere |
| No keys | both programs start with an empty environment; checked while running |
| No production, staging or development interface in the app's browser code | searched in the build |
| Other sites open in the browser cannot use it | a foreign host name gets 421, a foreign origin 403 |

There is no sign-in provider, payment service, database or storage. Clubs, sharing and payments are not part of it.
A link typed or clicked to another site is not blocked: that is ordinary browsing.

## 3. Defects found in the reader

Neither was changed here. Both need a bounded correction, and I recommend it **before** the acceptance session.

| ID | Defect | Evidence |
|---|---|---|
| **K-1**, important | **A book without audio does not remember the reading place on web.** Turning pages or scrolling saves nothing; only clicking a phrase does. The reader skips every phrase without a time, and a text-only book has none. Books given as a plain text file save nothing either (read in the code) | three engines: page 5, 0 saves. `PagedReader.tsx` `firstPhraseOnPage`, `reader-utils.ts` `resumePhraseIndex`. Also on `main`. The API's phrase splitter produces such phrases. Production data was not looked at. Mobile does not skip them |
| **K-2**, important | **A slow connection can replace the reader's place with the beginning.** Saved at phrase 20, "Empezar en la frase 20": if the audio does not arrive within about 6 seconds, the reader gives up and returns to "where it was", which is second 0. In Chromium it then plays from the beginning and **saves 2, 3, 4… over 20** | Chromium, measured. Firefox shows the notice and saves nothing; WebKit waits. `seek-controller.ts`: the untouched start counts as a legitimate place. **New in PR #103**: `main` has no such time limit. Mobile uses the same file; not tried there |

For K-2, PA may prefer: where the user has not listened yet there is nowhere to return to, so the place counts as lost and the notice appears.

## 4. Test books

All text is original and the voice is the speech program already on this computer. **These are artificial timing fixtures. They say nothing
about the synchronization of real audiobooks.** Nothing comes from the catalogue, production or FA-1.

| Book | Content | For |
|---|---|---|
| A | 4 parts, 180 phrases, no audio | reading |
| B | 3 chapters, 30 narrated phrases, 1:58 | Active Listening, modes |
| C | audio only, 30 numbered parts, 2:25 | audio only |
| D | spoken introduction without text; four phrases without audio; one impossible time; one wrong identity | imperfect synchronization |
| E | text and audio, every time wrong | synchronization unavailable for good |
| R1, R2, R3 | connection breaks once at 15 s; breaks for good at 15 s; jumps beyond 40 s arrive 25 s late | recovery |

The voice says each phrase's number, so anybody can hear whether the highlight is right.

## 5. Technical smoke test

The steps of the form, done with real clicks on the running demonstration. **This is not acceptance**, and it does not judge what is heard.

| Browser | Result |
|---|---|
| Chromium 147.0.7727.15, Firefox 148.0.2, WebKit 26.4 | 16/16 groups each, no page errors. K-1 and K-2 are checked as *present* |
| Firefox 162.0, the one installed here | opens, plays after a click, highlight follows, two-phrase step works |

H-9, M-5 and U-1 to U-4 also need a person. Earlier failures during preparation were in the test or in book R3, and were corrected there.

## 6. Limits

- The control page marks the two introductions of the app as already seen. They are not part of the tests.
- A real connection cannot always bring up "El audio perdió su lugar…". It appears in Firefox in test F-3. Elsewhere only automated tests cover it.
- "We can't confirm that this is exactly where you left off" appears after every reopening. This is the approved caution until protocol 2.
- Positions are kept in memory: stopping the demonstration forgets them. The test record is kept on disk.
- Two tabs with the same book are two players. "Only one voice" means one tab.
- Sound was not judged. The removed 250 ms offset and where decoded audio lands stay open for production qualification.
- `uat open` was not tried, because it opens a window on the screen in use. The runbook gives the address to type instead.
- **Mobile:** nothing here is the mobile app. The pictures in `nem027-e1a-m1-20261209/r1/evidence/screens` are its screens drawn in Chromium with a simulated
  player. They predate E-1A-R2, so the new note is missing. They are a preview only.

## 7. Resources

| | Estimated | Observed |
|---|---|---|
| Memory, demonstration running | 150–200 MB | 127 MB at the start, 152 MB after the smoke runs. Firefox itself comes on top |
| Disk | 100 MB | 69 MB in `~/noetia-uat` |
| Build | 1–2 GB, 2 min | 750 MB in the largest process, 61 s |
| Downloads | none | none. During the build `npx` asked the npm registry for its own updates; it now is not used |

No image, browser, dependency or audio was installed. The smoke test used the browser image already here.

## 8. Scope

Local preparation only. No reader source was changed. Nothing was merged, deployed, migrated or activated, and neither production nor staging was contacted.
PRs #103 and #104 are unchanged. The running development containers were left alone.

**Asked of PA:** review the [runbook](runbook.md); decide on K-1 and K-2; review E-1A-R2; then name the commit to prepare as `reviewed`.
