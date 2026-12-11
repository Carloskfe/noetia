# NEM-027 E-1A-I1-R1: Targeted Integrated Reader Corrections — completion report

**Status: REVIEW (STOP).** The three PA findings are corrected on PR #103 and qualified locally. Nothing was merged, deployed or
activated. No API, database, storage, workflow or dependency change. This is **not** production qualification.

| Item | Value |
|---|---|
| Reviewed head this continues | `cea0917ee48521be7ee35121a6e79a1dd3bbe67f` |
| Base, unchanged | `nem027/e1a-reader-integration-base` at `8f2f294378a8cdc7472f2849ce533981605fcb01` |
| PRs #98 to #102 | heads verified live, equal to the mission's, not touched |
| Last commit with application code | `1b3c237801d67af43b24449b255cb86bc419b683` |
| Tree after the last test commit | `3f2dbb5470d1f9bd792f3218be8888d81b1acea6` |
| CI | none ran |

The exact head of PR #103 is in the PR comment, because this file is part of it.

| Document | Content |
|---|---|
| [`register.md`](register.md) | acceptance, findings, other defects, questions |
| [`saved-position.md`](saved-position.md) | PA-I1-01 specification |
| [`progress-writes.md`](progress-writes.md) | PA-I1-03 specification, the 17 tests, **what stays unsolved** |
| [`m1-contract.md`](m1-contract.md) | updated contract for E-1A-M1 |

The original E-1A-I1 report and its evidence are unchanged.

## 1. Results on the final source

| Check | Result |
|---|---|
| Production reader, real clicks, default autoplay: Chromium 147, Firefox 148, WebKit 26.4 | **31/31** each, 104 checks (23 before) |
| Controller alone, same engines | 23/23 each |
| Web suite | **1010/1010** (938 before) |
| Mobile suite, **simulated** | **745/745** (679 before) |
| Mutation check | **111/111** noticed (73 before) |
| `tsc`, lint, production build | pass |
| 80% global coverage gate | still red, as on `main`. Web functions 78.1%, mobile 66% of statements. Both rose |

## 2. Predecessor tests that changed

No scenario was dropped. These asserted what PA rejected, or the old storage format:

| Where | Change |
|---|---|
| Web reader, saved places: 3 "resumes" cases | the user now confirms first. Same seeks expected |
| Web reader: 3 "asks to check" cases | became 6, for every combination of dates |
| Web hook: "assesses saved places" | replaced by the identity suite |
| Mobile reader: 6 "saved position" cases and "does not guess when the map changed" | same as web |
| Mobile queue storage | rewritten for accounts and exact acknowledgement. One old test expected an **already sent** entry to be listed again |
| Mobile replay: two expectations | name the position instead of the book |
| Browser scenario 13 | 2× is now **pressed**. Before, it was injected as a preference |
| Mutation cases I12, I17 to I21, I23 to I26 | same defects, new code; marked (R1) |

## 3. Required tests of PA-I1-01 and PA-I1-02

| Case | Evidence | Case | Evidence |
|---|---|---|---|
| Place newer than the map | web, mobile, browsers | Phrase 0 | web, mobile |
| Delayed write after a map change | same case: it arrives with a newer date | Missing progress | web, mobile |
| Equal dates | web, mobile | Invalid index | web, mobile |
| Missing or invalid dates | web, mobile | User confirms | web, mobile, browsers |
| Map unchanged in this visit | web, mobile | User declines | web, mobile, browsers |
| Map replaced after a place of this visit | rule level, both platforms. No reader replaces a map while open | Book changes during the question | web. On mobile the reader is remounted by its key |
| No automatic seek, no write on opening | web, mobile, browsers | Five speeds by button, in both views and languages | web, browsers |

## 4. Remaining risks

1. **The endpoint still keeps whatever arrives last.** Two devices, two tabs, or a phone back from days offline can replace newer
   reading. A test shows it. Only protocol 2 (E-1B) can solve it.
2. No earlier place can be verified, so every returning listener is asked (Q-R1-2).
3. iOS, Android and Safari: **NOT RUN**. Where decoded audio lands: **NOT MEASURED**. The 250 ms offset stays unqualified for
   production.

## 5. Commits

| SHA | Content |
|---|---|
| `d18daea` | fix: NEM-027 E-1A-I1-R1 saved-place identity, five web speeds, ordered progress writes |
| `1b3c237` | fix: NEM-027 E-1A-I1-R1 the page turned to is the page saved |
| `0692a0a` | test: NEM-027 E-1A-I1-R1 store before sending, closed sessions stay closed |
| the commit adding this file | report and evidence |

## 6. E-1A-M1 (PR #104)

It was completed on `cea0917` before this correction, and was not touched. It must take in this baseline. A trial merge,
not kept, conflicts in `ReaderScreen.tsx` and its test. Beyond the conflicts, M1 has to replace its use of dates and of the old
progress calls ([`m1-contract.md`](m1-contract.md)).

## 7. Changed files

```
M	services/mobile/src/api/client.ts
M	services/mobile/src/components/AudioPlayerBar.tsx
M	services/mobile/src/hooks/useNetworkSync.ts
M	services/mobile/src/i18n/en.ts
M	services/mobile/src/i18n/es.ts
M	services/mobile/src/lib/playback/reader-playback.ts
A	services/mobile/src/lib/progress-writer.ts
M	services/mobile/src/offline/progress-storage.ts
A	services/mobile/src/offline/progress-sync.ts
M	services/mobile/src/offline/sync.ts
M	services/mobile/src/screens/reader/ReaderScreen.tsx
A	services/mobile/tests/unit/lib/progress-writer.spec.ts
M	services/mobile/tests/unit/offline/progress-storage.spec.ts
A	services/mobile/tests/unit/offline/progress-sync.spec.ts
M	services/mobile/tests/unit/offline/sync.spec.ts
M	services/mobile/tests/unit/screens/ReaderScreen.navigation.spec.ts
M	services/web/app/(reader)/reader/[id]/page.tsx
M	services/web/components/PagedReader.tsx
A	services/web/components/SpeedSelector.tsx
M	services/web/lib/api.ts
M	services/web/lib/i18n/en.ts
M	services/web/lib/i18n/es.ts
M	services/web/lib/playback/reader-playback.ts
A	services/web/lib/progress-sync.ts
A	services/web/lib/progress-writer.ts
M	services/web/tests/unit/app/reader/reader-navigation.spec.tsx
A	services/web/tests/unit/components/PagedReader.spec.tsx
M	services/web/tests/unit/lib/api.spec.ts
M	services/web/tests/unit/lib/playback/use-reader-playback.spec.tsx
A	services/web/tests/unit/lib/progress-sync.spec.ts
A	services/web/tests/unit/lib/progress-writer.spec.ts
```
