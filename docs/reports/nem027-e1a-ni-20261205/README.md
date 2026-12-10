# NEM-027 E-1A-NI: Web and Mobile Navigation Integration — completion report

**Status: REVIEW (STOP).** Local qualification is complete. PR #101 stays open and Draft. Nothing was merged, deployed or
activated; no production or staging access, database change or new dependency. Independent PA review is required.

## 1. Result

Both readers now take every phrase selection, transport press and saved-position resume from the PA-reviewed navigation
component. Only an outcome of kind `target` can reach a phrase seek.

**Defects found in the pre-mission readers and corrected** (reproduced in `evidence/defect-demonstration-*.txt`):

| Before | Now |
|---|---|
| Selecting an unmatched phrase restarted the book at 0:00 (web, mobile) | D-1 / U-1 |
| Selecting a heading restarted the book (mobile) or did nothing (web) | U-4 / Q-N1 |
| Web: resuming a saved unmatched or heading position restarted the book | D-1 / U-4; resume is not offered when nothing resolves |
| Web: a saved position past the end of the map sought to 0. Mobile: it was clamped to the last phrase | no seek |
| Mobile highlighted the first entry before narration began | nothing is highlighted (UX-7) |
| Mobile compared the active array position with the canonical index | positions compared with positions |
| Mobile: forward skip with an unknown duration sought to 0 | lands 15 s ahead |
| Hybrid controls skipped by time | ±2 narrated phrases, disabled at the ends |

## 2. Baseline and isolation

`main` `8f2f294`, PR head `a891a61` and base `nem027/e1a-navigation-base` (`8f2f294`) were verified live before work and
before the push. No divergence. CI runs only for PRs into `main`, so this PR triggers no workflow. PRs #98, #99 and #100
were not touched, and nothing from E-1A-S1 is included.

## 3. Reader mode mapping

| Platform | View | Reading mode | Controls |
|---|---|---|---|
| Web | `reading` | text-only | none |
| Web | `escucha-activa` | hybrid | ±2 narrated phrases |
| Web | `audio` | audio-only | ±10 s |
| Mobile | `audioMode` false | text-only | none |
| Mobile | `audioMode` true | hybrid | ±2 narrated phrases |
| Both | hybrid, no narrated phrase (P-D) | hybrid | ±10 s web / ±15 s mobile |

Both intervals were verified in the code and are unchanged. **Mobile has no audio-only view** (Q-NI-2): for synced books
its 15 s buttons become phrase buttons, as UX-8 requires for hybrid.

## 4. Implementation

- `phrase-navigation.ts` (mirrored): identity validation and `resolveSavedIndex`. See [`identity-spec.md`](identity-spec.md).
- `reader-navigation.ts` (mirrored, new): decides what a transport press does, which controls are enabled, and where a time skip lands.
- `reader-mode.ts` (one per platform, new): mode mapping and interval.
- Web `page.tsx`, `PhraseRenderer.tsx` (headings are now selectable); mobile `ReaderScreen.tsx`, `useAudioPlayer.ts`, `AudioPlayerBar.tsx`.
- Labels for the phrase controls in `en` and `es`, web and mobile.

**Choices to review**
- Web asks for confirmation before moving playing audio. It now names the phrase the audio will really go to, and does not ask when there is no target.
- Tap-to-sync stays active when the tapped phrase has no target.
- Web chapter selection finds the heading by canonical index instead of using that index as an array position.
- Mobile scrolls once to follow a phrase step made while paused.
- Separators have no selectable surface on either platform; the rule is covered at the component level only.

## 5. Progress and seek safety

- **No new progress writes.** Web still saves only the phrase observed from the audio clock. A mobile phrase step saves nothing.
- Unchanged: a mobile tap saves the tapped phrase as before. In hybrid mode that is the **text** position, even when D-1 sends the audio elsewhere.
- Web heading taps now move the audio, so the phrase reached is then saved through the existing observed path, as for phrase taps.
- The 250 ms web offset is unchanged and applies only to resolved targets. No offset was added on mobile.

## 6. Qualification

| Check | Result |
|---|---|
| Historical spec, **unmodified**, new module | 208/209 on each platform |
| Historical spec, one fixture updated | 209/209 on each platform |
| Web full suite | 774/774 (baseline 620/620) |
| Mobile full suite | 536/536 (baseline 388/388) |
| Navigation modules and mode maps | 100% statements, branches, functions and lines, both platforms |
| Mutation check | 25/25 killed: the 7 historical mutants and 18 new |
| Pre-mission readers under the new specs | 13 web and 12 mobile checks fail, as expected |
| `tsc` (app and test configs), both platforms | pass |
| `next lint` | exit 0; no findings in the changed files |
| `next build` | pass |

- **The one historical failure** expected the string identity `'a'` to be returned. PA-NI-01 requires rejecting it, so that fixture now uses numeric ids.
- **Vectors** were committed (`07e0678`) before the implementation (`e06f107`); none was changed afterwards.
- **Tests replaced** in `useAudioPlayer.spec.ts`: the "0 for empty phrases" expectation is now -1 (UX-7). Six seek-on-load tests were removed because they exercised a function defined inside the test file; the real screen is now tested instead.
- **Mutation run** was made at `e06f107`. The later commit `d30a9a8` changes three lines of `ReaderScreen.tsx` (a flag reset) with its own test, and the mobile suite was re-run after it.

**Pre-existing failure, not introduced here:** the 80% global coverage gate is still red on both platforms (figures: statements / branches / functions / lines).

| | `a891a61` (predecessor report) | Now |
|---|---|---|
| Web | 78.82 / 78.59 / 57.36 / 77.63 | 81.17 / 81.33 / 59.29 / 79.96 |
| Mobile | 34.51 / 22.45 / 23.96 / 35.89 | 47.95 / 39.34 / 33.25 / 49.63 |

**Not covered**
- No real browser audio engine or device was used. Web runs in jsdom with a simulated media clock; mobile runs the real screen, hook and player bar in a small test-only hook host, with `expo-av` mocked.
- No E2E was run, and there was no visual check of the new buttons.

**Mission test list (§9):** 1–7, 9–11 and 13–15 are covered by `reader-navigation.spec.tsx` (web) and
`ReaderScreen.navigation.spec.ts` (mobile); 7, 8 and 12 also by the shared vectors, which both platforms run. Web and
mobile use the same 13-entry book and reach the same phrases.

## 7. Remaining seek-controller dependencies (E-1A-S1)

| ID | Dependency |
|---|---|
| SC-1 | P-E: pending intents across mode changes. The web deferred seek (before metadata) has no cancellation. |
| SC-2 | Mobile rapid presses: two presses inside one status update compute the same target, so the second adds nothing. It never overshoots. Web reads the element clock and is not affected. |
| SC-3 | Web, phrases shorter than 0.5 s: the seek lands at mid-phrase but the highlight subtracts 250 ms, so the previous phrase is reported. A following step then counts from that phrase. Pre-existing. |
| SC-4 | Mobile seeks to the exact phrase start. Engine rounding can report the previous phrase. Pre-existing; no offset was invented. |
| SC-5 | Seek confirmation: neither platform confirms that a seek landed. Media events fired while a seek is in flight may save the requested position. Pre-existing on web. |

**Persistence dependency (E-1B):** web saves array positions and mobile saves canonical indexes under the same field.
They are equal for every map today's producers generate. Where they differ, resume is refused rather than guessed.

## 8. Open questions

Q-NI-1, Q-NI-2 and Q-NI-3 in [`decisions.md`](decisions.md) §6. Q-NI-2 (mobile has no audio-only view) is the one users would notice.

## 9. Commits

| SHA | Content |
|---|---|
| `07e0678` | decisions, identity specification, independent vectors |
| `e06f107` | implementation and tests |
| `d30a9a8` | flag reset and its test; evidence |
| the commit adding this file | this report |

Resource use: [`evidence/resources.txt`](evidence/resources.txt).

## 10. Changed files (`a891a61..d30a9a8`)

```
A	docs/reports/nem027-e1a-ni-20261205/decisions.md
A	docs/reports/nem027-e1a-ni-20261205/evidence/defect-demonstration-mobile.txt
A	docs/reports/nem027-e1a-ni-20261205/evidence/defect-demonstration-web.txt
A	docs/reports/nem027-e1a-ni-20261205/evidence/full-suite-mobile.txt
A	docs/reports/nem027-e1a-ni-20261205/evidence/full-suite-web.txt
A	docs/reports/nem027-e1a-ni-20261205/evidence/historical-spec-unmodified-mobile.txt
A	docs/reports/nem027-e1a-ni-20261205/evidence/historical-spec-unmodified-web.txt
A	docs/reports/nem027-e1a-ni-20261205/evidence/mutation-check.txt
A	docs/reports/nem027-e1a-ni-20261205/evidence/mutation_check.py
A	docs/reports/nem027-e1a-ni-20261205/evidence/resources.txt
A	docs/reports/nem027-e1a-ni-20261205/identity-spec.md
A	docs/reports/nem027-e1a-ni-20261205/vectors/integration_vectors.json
M	services/mobile/src/components/AudioPlayerBar.tsx
M	services/mobile/src/hooks/useAudioPlayer.ts
M	services/mobile/src/i18n/en.ts
M	services/mobile/src/i18n/es.ts
M	services/mobile/src/lib/phrase-navigation.ts
A	services/mobile/src/lib/reader-mode.ts
A	services/mobile/src/lib/reader-navigation.ts
M	services/mobile/src/screens/reader/ReaderScreen.tsx
A	services/mobile/tests/helpers/hook-host.ts
M	services/mobile/tests/unit/hooks/useAudioPlayer.spec.ts
M	services/mobile/tests/unit/lib/phrase-navigation.spec.ts
A	services/mobile/tests/unit/lib/reader-mode.spec.ts
A	services/mobile/tests/unit/lib/reader-navigation.spec.ts
A	services/mobile/tests/unit/screens/ReaderScreen.navigation.spec.ts
M	services/web/app/(reader)/reader/[id]/page.tsx
M	services/web/components/PhraseRenderer.tsx
M	services/web/lib/i18n/en.ts
M	services/web/lib/i18n/es.ts
M	services/web/lib/phrase-navigation.ts
A	services/web/lib/reader-mode.ts
A	services/web/lib/reader-navigation.ts
A	services/web/tests/unit/app/reader/reader-navigation.spec.tsx
M	services/web/tests/unit/lib/phrase-navigation.spec.ts
A	services/web/tests/unit/lib/reader-mode.spec.ts
A	services/web/tests/unit/lib/reader-navigation.spec.ts
```
