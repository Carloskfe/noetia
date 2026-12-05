# NEM-027 A.1 — Remaining product decisions and unresolved risks

## 1. Product decisions still needed (none is assumed here)

| ID | Decision | Proposal (not approved) | Needed before |
|---|---|---|---|
| BP-1 | D-1: no preceding narratable phrase | Resolve to the first narrated phrase (PA recommendation) | B-1 |
| BP-2 | D-2 at the beginning of the book | Clamp to the first narratable phrase; at it, restart the phrase | B-1 |
| BP-3 | D-2 at the end of the book | Clamp to the last narratable phrase; then no-op with the control disabled | B-1 |
| BP-4 | D-3: no previous audio position | Prompt "Start from where you're reading" / "Choose phrase" | B-1 (web prompt) / B-3 |
| BP-5 | D-3: migration of existing progress | Existing `phraseIndex` = reading position; audio position starts absent | B-3 |
| BP-6 | D-3: cancelling the resume choice | Stay in text-only; nothing written | B-1 |
| BP-7 | D-3: reading = audio position on return | Resume without a prompt | B-1 |
| BP-8 | Shared highlight/seek offset δ | One value on both platforms (web 0.25 s today, mobile 0) | B-1 |
| BP-9 | D-4 ordering mechanism | O-2 corrected event time + idempotency key (vs O-1 revision, O-3 with prompt) | B-3 |
| BP-10 | D-6 with invalid sync data | Text-only only, or also allow unsynchronized playback | B-1 |
| G-1 | Authorize B-0 (PO executes P-1…P-4 per the runbook) | After PA qualifies the A.1 tools (D-8) | B-0 |
| G-2 | Authorize P-5 device tests | Dedicated test account, free books, installed app only | B-0 |
| G-3 | D-9 PR #14 dependency review | Before B-1 touches `ReaderScreen.tsx` | B-1 mobile |
| G-4 | Ordering of #72 vs B-1 mobile | (a) stack on #72 or (b) develop on `main` | B-1 mobile |
| G-5 | PO-### numbering of the NEM-027 decision record | Kept unnumbered per the NEM-025/026 precedent | Any time |

## 2. Unresolved risks

| ID | Risk | Severity | Mitigation / status |
|---|---|---|---|
| R-1 | Production audio packaging prevalence unknown (F01 extent) | High | P-1 after PA qualification |
| R-2 | Production map defects unknown (current maps after the 07-31 re-seed) | High | P-2 |
| R-3 | Mobile F02 device behaviour unconfirmed; installed app versions unknown | Critical if confirmed | P-4 (data shape) + P-5 (device) |
| R-4 | Production running version is evidence-only (no image labels) | Medium | P-3 markers; provenance labels as future CI/CD work |
| R-5 | The P-2 SQL uses one DB CPU for seconds to tens of seconds | Low–Medium | Presize, `map_limit` sample, off-peak, 60 s statement timeout |
| R-6 | P-1 runs inside the api container (shared 512 MiB) | Low | Pre-check < 380 MiB, heap cap 96 MiB, concurrency 1, sample first |
| R-7 | Alignment mis-anchors remain even with a correct resolver | High (UX) | B-4 aligner fix + timestamp-only re-alignment under D-5 (separate authorization) |
| R-8 | Phrase identity drift on any re-split (Salmos, Filipenses) | High (latent) | D-5 prohibition; identity-diff gate design (B-4) |
| R-9 | D-3/D-4 need an additive migration and an API contract change | Medium | Separate authorization (protected: reading progress) |
| R-10 | Safari/iOS/Android behaviour unverified (WebKit-GTK ≠ Safari) | High | B-2 E7, P-5 |
| R-11 | Concatenated objects without a leading Info header are not detectable by P-1 | Low | Reported as `indeterminate`; duration signal when a map exists |
| R-12 | PRs targeting `main` would send CI E2E traffic to production until #64 lands | Medium | Keep non-`main` bases (as #98) |
| R-13 | SDK node-version support ends January 2027 for node 20 | Low (outside NEM-027) | Recorded for the PO |
| R-14 | Coverage gates on web/mobile are red on `main` (pre-existing) | Low | Not changed; B-1 adds tests |
