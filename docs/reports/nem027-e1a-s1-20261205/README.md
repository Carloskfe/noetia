# NEM-027 E-1A-S1: Client-Side Seek Controller — completion report

**Status: REVIEW (STOP).** Bounded implementation and local qualification are complete. **No reader uses the controller.**
No merge, deployment, production or staging access, database change, compensation, protocol 2, new dependency or
infrastructure change. Independent PA review is required.

## 1. Baseline

| Item | Value |
|---|---|
| Reference main | `8f2f294378a8cdc7472f2849ce533981605fcb01` (live 2026-12-09) |
| Architecture | PR #99 at `38191ec6511ecc9e7fbb959b7b8bce4ccb0b89df` (live; read, not merged) |
| Branch / base | `nem027/e1a-seek-controller` / `nem027/e1a-seek-controller-base` at `8f2f294`. CI runs only for PRs into `main`, so none runs here |
| Overlap with PR #101 | no file in common |

Decisions: [`decisions.md`](decisions.md). States, ownership, eligibility and the E-1A-NI integration contract:
[`contracts.md`](contracts.md). Offset evidence: [`offset-250ms.md`](offset-250ms.md). Notice: [`notice.md`](notice.md).

## 2. Results, by kind of evidence

**A. Real browser engines** (shipped source, transpiled only; real `<audio>`, synthetic audio, local server with faults)

| Engine | Scenarios | Checks |
|---|---|---|
| Chromium 147.0.7727.15 | **23/23** | 101/101 |
| Firefox 148.0.2 | **23/23** | 101/101 |
| WebKit 26.4 (Playwright Linux build) | **23/23** | 101/101 |

They cover all 18 scenarios of the brief, plus the offset comparison. `evidence/qualified-sources.sha256` identifies the
exact sources.

**B. Mobile adapter:** 30 tests run the **installed** `expo-av` 14.0.7 `Sound` class over a fake native module written
from the package's own Android and iOS sources. **This is not device evidence.**

**C. Fake-engine logic:** 83 controller tests on each platform, including 100 random sequences.

**D. Reference models, re-run unchanged:** R2 83/83, R1 54/54, E-1A 53/53.

| Other checks | Result |
|---|---|
| Web full suite | 528/528 (411 before) |
| Mobile full suite | 318/318 (179 before) |
| Mutation check | 47/47 killed |
| New code coverage, lines | 98.9–100% |
| `tsc` (app and tests), lint, `next build` | pass |
| 80% global coverage gate | still red on both platforms, as on `main`; figures rose |

The mutation check ran before one output-only field (`pendingPhrase`) was added. Everything else in this section ran on the
committed code.

## 3. Not qualified

| Item | Status |
|---|---|
| iOS and Android devices | **NOT RUN.** No device or emulator is available, and EAS is out of scope |
| Safari | **NOT RUN.** Playwright's WebKit is not Safari |
| Where decoded audio really lands | **NOT MEASURED.** A confirmed seek is logically complete, not proven accurate |
| Media keys and lock screen | handlers were accepted by all three browsers and then called by the test; no physical key or OS surface was used |
| Autoplay policy | browsers were launched with autoplay allowed. A refused play is covered by fake-engine tests only |
| Memory and decoder release | source reset and connection closure were verified; memory was not measured |

## 4. Defects found by real engines, and fixed

Both were in this controller. Neither appeared with the fake engine, which had been written from the HTML specification.

1. **Chromium:** after a paused seek to the exact end, play produced 0.1 s of sound and stopped.
2. **Firefox:** playback can run out of data with no `waiting`, no `timeupdate`, and a `readyState` that still says 4. The
   controller reported "playing" throughout. It now also watches whether the position moves.

The first runs are kept: `chromium-first-run.json` (20/23: one defect and two harness errors), `firefox-first-run.json`
(22/23) and `firefox-no-audio-output.json`.

**Firefox environment.** Without an audio output Firefox fails every element, including a bare one
(`OnMediaSinkAudioError`). The earlier workaround installed packages under its own exception. This harness instead starts a
private null output from the PipeWire already on the machine, so nothing was downloaded.

**WebKit.** Earlier missions stopped WebKit as a *timing* reference, and the PO discontinued that work. It ran here because
this brief lists it, for logical behaviour only. No timing claim is made from it.

## 5. What the installed expo-av does (14.0.7, from its sources)

| Fact | Consequence |
|---|---|
| Android accepts a seek at once and already reports the target while buffering | acceptance is never treated as landing |
| iOS seeks with unlimited tolerance by default; today's app uses that default | the adapter asks for zero tolerance. This is a request for precision, not a correction |
| A fatal Android error after loading removes the player and JavaScript is not told | a 2 s probe while playing detects it |
| A status identical to one sent under 100 ms earlier is dropped | the seek's own returned status is used |
| `unloadAsync()` does nothing during loading | the adapter unloads when loading finishes. **Today's `useAudioPlayer` leaks that player** |

**Remaining mobile limitation:** Android reports `isBuffering` whenever it is loading ahead. A paused seek on a slow network
can therefore take until loading pauses, and may end as `unconfirmed`. That fails safe, but needs a device to judge.

## 6. Findings about the R2 model

Recorded for PA; `contracts.md` section 7 has all twelve differences.
- R2's recovery bound can be defeated: a restore that lands and then fails resets the count each time.
- R2 loses a saved position if the source fails before the restore runs, and starts at 0.

## 7. For PA/PO

Q-S1-1 to Q-S1-4 in `decisions.md` section 3. The main one is **Q-S1-1**: after a mode change cancels a seek, the reader
returns to the last legitimate position.

## 8. Dependencies and blockers

- **Combined integration with E-1A-NI** needs its own authorization (`contracts.md` section 6). It must choose how
  text-only reading maps to a controller mode.
- **Restoring saved positions** needs bundle descriptors, which the production API does not supply.
- **Audio-only positions** cannot be stored by the current endpoint (E-1B).
- **Removing the 250 ms offset** needs FA-1 and Q-10E evidence and a PA/PO decision.
- **Device qualification** of the mobile adapter before activation.

## 9. Commits

| SHA | Content |
|---|---|
| `47a5e1c` | controller, adapters and tests |
| the commit adding this file | report, contracts, harness and evidence |

Resources: [`evidence/resources.txt`](evidence/resources.txt). To repeat a run: `harness/run-engine.sh <engine> <out dir>`.

## 10. Changed files (all new)

```
services/mobile/src/lib/playback/compatibility.ts
services/mobile/src/lib/playback/contracts.ts
services/mobile/src/lib/playback/expo-av-adapter.ts
services/mobile/src/lib/playback/seek-controller.ts
services/mobile/tests/unit/lib/playback/compatibility.spec.ts
services/mobile/tests/unit/lib/playback/expo-av-adapter.spec.ts
services/mobile/tests/unit/lib/playback/expo-sound.ts
services/mobile/tests/unit/lib/playback/fake-engine.ts
services/mobile/tests/unit/lib/playback/seek-controller.spec.ts
services/web/lib/playback/compatibility.ts
services/web/lib/playback/contracts.ts
services/web/lib/playback/seek-controller.ts
services/web/lib/playback/web-media-adapter.ts
services/web/tests/unit/lib/playback/compatibility.spec.ts
services/web/tests/unit/lib/playback/fake-engine.ts
services/web/tests/unit/lib/playback/seek-controller.spec.ts
services/web/tests/unit/lib/playback/web-media-adapter.spec.ts
docs/reports/nem027-e1a-s1-20261205/ (README, decisions, contracts, offset-250ms, notice, harness/, evidence/)
```
