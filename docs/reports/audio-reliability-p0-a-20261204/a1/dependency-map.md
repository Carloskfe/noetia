# NEM-027 — Dependency map against existing PRs (PA-A06)

**As of:** 2026-12-04. Open PR list and per-PR changed files were read with `gh pr list` / `gh pr diff --name-only`.
**Read only:** no PR was modified, rebased, retargeted, merged or closed. **PR #14's disposition is not reviewed here** (D-9: separate review).

## 1. Future NEM-027 change surface (from Checkpoint A §11, §13)

| Area | Files (at `8f2f294`) | Checkpoint |
|---|---|---|
| Web reader | `services/web/app/(reader)/reader/[id]/page.tsx`, `lib/reader-utils.ts`, `lib/reader-preferences.ts`, `components/PagedReader.tsx`, `components/PhraseRenderer.tsx` | B-1 |
| Mobile reader | `services/mobile/src/screens/reader/ReaderScreen.tsx`, `screens/clubs/LiveSessionScreen.tsx`, `hooks/useAudioPlayer.ts`, `components/AudioPlayerBar.tsx`, `offline/sync.ts`, `offline/book-download.ts`, `hooks/useNetworkSync.ts` | B-1 |
| API progress | `services/api/src/books/books.controller.ts` (progress routes), `reading-progress.service.ts`, progress entity + additive migration | B-3 (needs separate authorization) |
| Sync data tooling | `phrase-aligner.ts`, `whisper-sync.service.ts`, `sync-map.service.ts`, ingestion scripts | B-4 (separate) |
| Media tooling | `migrate-audio-to-minio.ts`, `fix-*-audio.ts`, new repackaging tool | B-2 (separate) |

## 2. Overlap and classification

| PR | State (head) | Files it shares with NEM-027 | Nature of overlap | Classification |
|---|---|---|---|---|
| **#14** Release A | Draft, `ef51acc`; branched from `a96c853` (Oct 29); GitHub reports **CONFLICTING** with `main` | `ReaderScreen.tsx` (~70 changed lines: entitlement re-check, offline-copy handling), web reader `page.tsx` (~32), `ReaderTopBar.tsx`, `books.controller.ts` (new `GET :id/summary`), `ci.yml` (~35), api `package.json` | The **same mobile load path** as F02/F03 (online load, cached/offline branch) and the same web data-fetch region as F04/F05. Business content (acquisition/entitlement) is unrelated to audio | **Conflict risk, not a prerequisite.** Whichever lands second must be reconciled by hand. Its fate is decided by the D-9 review, which should happen **before** B-1 touches `ReaderScreen.tsx`. NEM-027 does **not** need #14's code |
| **#72** PR-A (M-D3 + M-D6) | Draft, `395e6e9`, stacked #69 → #70 → #72, awaiting PA | `useAudioPlayer.ts` (13 changed lines: Sound created after unmount, F23); tests for `useAudioPlayer` / `useNetworkSync` / `book-download` | Same hook B-1 changes (offset, resolver, seek protocol, `durationMillis` handling) | **Conflict risk + independent fix.** Not a prerequisite. F23 is a separate defect (leak); B-1 can be built on `main` and rebased, or stacked on #72 if #72 is accepted first. Small textual overlap (13 lines) |
| **#70** CI-4.1 | Draft, `9f4a192`, PA-accepted, stays Draft | Tests only: `tests/unit/hooks/useAudioPlayer.spec.ts`, `useNetworkSync.spec.ts`, `offline/book-download.spec.ts`; `tests/__mocks__/react-native.ts`; `package.json` | Adds hook-level tests that B-1 would extend | **Convenient test infrastructure, not a prerequisite.** B-1 can add its own hook tests on `main` (the expo-av mock exists on `main`) |
| **#69** CI-4.0 | Draft, `3bc8712` | `services/mobile/package.json` (adds `react-test-renderer` dev dependency), `tests/__mocks__/react-native.ts` | Enables **screen-level** tests (`ReaderScreen`) that `main` cannot render today | **Convenient test infrastructure.** Without it, B-1 mobile screen changes are qualified by hook/pure-function tests plus the P-5 device procedure. With it, F02/F03/F10 get screen-level regression tests. Not required to *develop* B-1 |
| **#64** CI-1 | Draft, `723d8a1`, PA re-review pending | `.github/workflows/ci.yml`, `services/web/playwright.config.ts` (+ spec) | Makes CI E2E run against the locally built app instead of defaulting to production | **Prerequisite for any NEM-027 PR that targets `main`** (or for using CI E2E as evidence). Until then NEM-027 PRs keep a non-`main` base, as #98 does. Not a code dependency |
| **#81 / #88** NEM-025 mobile | Draft, stacked on #78 | `AudioPlayerBar.tsx` (i18n of load error / loading text), `LiveSessionScreen.tsx` (i18n of status and subtitle strings) | String-only edits in files B-1 touches (F02 at `LiveSessionScreen.tsx:41`; skip-button labels if ±2 phrases changes the bar) | **Textual conflict only.** Independent. Resolve at rebase; new user-facing strings must follow the NEM-025 i18n structure if it lands first |
| **#80 / #87** NEM-025 web | Draft, stacked on #78 | `EscuchaJuntosRoom.tsx` (i18n) | Not in the reader page; Escucha Juntos shares listener patterns | **Low.** Independent |
| **#90** IR-2H | Draft, integration branch (DO NOT MERGE) | Union of the above (`ci.yml`, `AudioPlayerBar`, `LiveSessionScreen`, `EscuchaJuntosRoom`, Playwright config) | Validation branch, not a delivery path | **None for NEM-027** beyond what its constituent PRs imply |
| **#78, #83, #86** NEM-025 foundation / email | Draft | No shared files | — | None |
| **#25 … #33** NEM-016 | Draft chains | `storage.service.ts` (+ spec) | Only relevant if NEM-027 changed presign TTL or storage access; the A.1 design does not | **None currently.** Re-check if D-6 work touches presigning |
| **#60, #62, #85** | Draft | No shared files | — | None |
| Newer work | — | No open PR newer than #98 (2026-12-04) | — | — |

## 3. How future corrections can be developed

| Checkpoint | Independent of other PRs? | Safest base | Test qualification available today |
|---|---|---|---|
| B-1 web (F04, F05, F08, F09, F14–F16, D-1/D-2 on web) | **Yes** (no open PR touches these web files) | `main`, with PR base kept non-`main` until #64 | Existing web jest + jsdom; the A `web-reader-page.arp0.diag.tsx` harness as a starting point; golden vectors |
| B-1 mobile (F02, F03, F10, F11-client, F14–F16, D-1/D-2 on mobile) | **Yes**, with known textual conflicts against #72 (`useAudioPlayer.ts`), #81/#88 (strings) and #14 (`ReaderScreen.tsx`) | `main`; rebase onto #72 if it lands first | Hook/pure tests on `main` (expo-av mock); screen-level tests only with #69; device behaviour via P-5 |
| B-2 media dry run | Yes (tooling + temporary storage only) | Separate branch | Qualified P-1 tool, A browser probes |
| B-3 persistence (D-3/D-4) | Yes in files; needs an **additive migration + API contract change** → separate authorization; protected data | `main` | api jest (mocked repositories); integration harness to be designed |
| B-4 data identity/alignment | Yes in files; data writes need separate authorization | `main` | A split-stability harness; P-2 SQL |

**Not assumed:** the mobile chain #69 → #70 → #72 does **not** need to merge before NEM-027. It brings a lifecycle fix (F23) and better test infrastructure. The recommended ordering is a PA/PO choice:
- **(a)** accept #72 first and stack B-1 mobile on it, which avoids a rebase of `useAudioPlayer.ts`; or
- **(b)** develop B-1 on `main` and rebase whichever lands second.

Both are safe because the overlap is small and mechanical.
