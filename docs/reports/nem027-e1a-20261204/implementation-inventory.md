# E-1A: bounded implementation inventory (CONDITIONAL on the architecture-gate release; nothing implemented)

## 1. Allowed scope after release (§7 of the brief), mapped to files on `main` @ `8f2f294`

| Work item | Files to change | Tests (mirrored `tests/unit/`) | Needs schema? |
|---|---|---|---|
| Shared phrase navigation, D-1 / D-2 (U-1…U-4 handled as decided) | **new** `services/web/lib/phrase-navigation.ts`; mobile copy `services/mobile/src/lib/phrase-navigation.ts` (no new package: the two apps share no module today) | `web/tests/unit/lib/phrase-navigation.spec.ts`, `mobile/tests/unit/lib/phrase-navigation.spec.ts`, both fed from `navigation_vectors.json` (copied as fixtures) | no |
| Use D-1 for unmatched selection; D-2 ± 2 narrated controls (replacing ±10 s web / ±15 s mobile only if the PO confirms D-2 replaces the skip buttons rather than adding to them: **decision UX-8, see §4**) | `web/app/(reader)/reader/[id]/page.tsx` (`seekToIndex`, `handlePhraseClick`, `handleConfirmJump`, `handleTapToSync`, the resume path, skip buttons `:729/:736/:982/:1001`); `web/lib/reader-utils.ts` (`seekToPhrase`); `mobile/src/hooks/useAudioPlayer.ts` (`seekToPhrase`, `skipBack`/`skipForward`); `mobile/src/screens/reader/ReaderScreen.tsx` (`handlePhrasePress`, seek-on-load) | existing `reader-utils.spec.ts`, `useAudioPlayer.spec.ts` updated; page-level tests where they exist | no |
| Seek controller (supersession, correlation, bounded confirmation, source generation, safe recovery, requested/observed/confirmed separation; identity mappings only) | **new** `services/web/lib/seek-controller.ts` (HTMLMediaElement adapter); **new** `services/mobile/src/lib/seek-controller.ts` (expo-av adapter: status updates instead of `seeking`/`seeked`, so its own correlation table is needed); the page and hook integrate it | fake-engine unit tests mirroring `test_e1a.py` (rapid seeks, stale/duplicate events, source replacement, stall, recovery states, rates, EOF) | no |
| Persist only confirmed positions (client side) | `page.tsx` progress effect (`:283-298`): write from confirmed state only; mobile `trackProgress` | unit tests | no (legacy endpoint unchanged) |
| Persistence v2 server (PA-B1-01) | `api/src/books/reading-progress.*`, `books.controller.ts` | API unit + DB concurrency | **YES → STOPPED** (`migration-proposal.md` M-1…M-3) |
| Compatibility contract: no-schema subset (computed asset version, map version, phrase-set id, bundle id; `GET /books/:id/bundle` descriptor; legacy endpoints unchanged) | `api/src/books/sync-map.service.ts`, `books.controller.ts`, `storage.service.ts` (HEAD for the ETag) | API unit tests | no |
| Compatibility contract: history, legacy-serving phases, retirement, rollback (PA-B1-02 full) | — | — | **YES → STOPPED** (M-4, M-5) |
| PA-CD-31 resume with phrase-set identity | clients compute the phrase-set digest of the loaded map; saved references stay index-only until M-1; UX-3 (b) uses existing `updatedAt` fields | unit tests | no for detection; yes for storing the bound identity |

**Not in scope:**
- engine compensation models;
- A2;
- sync-map replacement;
- forced alignment;
- new runtime dependencies (none needed: the plain TypeScript modules use existing tooling);
- migrations;
- activation.

## 2. Resource and dependency assessment

| Item | Assessment |
|---|---|
| New runtime dependencies | **none** (reference models: Python standard library; application work: plain TypeScript in existing packages) |
| New dev dependencies | none needed: the existing jest setups in web/mobile run the new unit tests |
| Build / CI | the E-1A branch currently changes only `docs/`; CI coverage gates on `main` are red for pre-existing reasons (memory: CI coverage baseline) and must be considered at implementation |
| Local resources used in this phase | reference tests 0.13 s, peak RSS < 25 MiB (`evidence/resources.jsonl`); E1A-0 reproduction transpiles two modules in memory |
| Shared heavy-work lock | the test run used the C/D supervisor (same lock file); no heavy work in this phase |
| Production / staging | none |

## 3. Universal 0.25 s offset: comparative evidence and proposed transition (UX-4)

**What it does today.** The highlight is resolved at `t − 0.25 s`, and seeks land at start + min(0.25, d/2) (`reader-utils.ts:85-102`). Tests encode the round-trip "seek resolves back to the same phrase" (`reader-utils.spec.ts:144-200`).

**Comparative evidence available** (diagnostic PR #98, C/D-4/C/D-5; read, not merged):
- Engine landing offsets are engine-, rate- and position-dependent:
  - Chromium: −1,105 or −529 samples, i.e. −50 / −24 ms at 22.05 kHz;
  - Firefox: about +25 ms.
  - A single 250 ms constant is therefore an order of magnitude larger than the engine offsets.
- The comment in the code attributes the offset to early Whisper marking. That cause is **not measured**. The FA-0 sample and the pending FA-1 human reference could quantify it per method.
- The round-trip property (seek → same phrase) depends on the nudge. Removing the offset without a replacement could flash the previous phrase on frame-snapped seeks.

**Proposed transition** (decision UX-4; nothing changed now):
1. **T-1 (no behaviour change).** Represent 0.25 s explicitly as the `post-seek` observation-context parameter and the command nudge of the web adapter, labelled `unqualified-legacy`.
2. **T-2 (measurement).** Quantify marking bias (FA-1) and engine offsets (Q-10E) per engine and rate; propose values with uncertainty.
3. **T-3 (PA/PO decision).** Replace it per qualified model, or keep it; mobile parity is decided at the same time.

## 4. Decision found while scoping

- **UX-8.** Does D-2 (± 2 narrated phrases) **replace** the ±10 s (web) / ±15 s (mobile) skip buttons, or add separate controls? The brief says "backward and forward controls move exactly two narrated phrases". Removing time-based skipping in audio-only use, where there is no synchronization, needs confirmation.
