# Product Owner approval record — NEM-027 Audio Reliability P0 (decisions D-0 … D-9)

**Approval date:** 2026-12-04
**Source:** Product Owner brief "NEM-027 — Audio Reliability P0 — Checkpoint A.1", archived verbatim at [`docs/reports/audio-reliability-p0-a-20261204/a1/mission-brief-a1.md`](../../reports/audio-reliability-p0-a-20261204/a1/mission-brief-a1.md) (§3 holds the authoritative wording; this record restates it and does not replace it)
**Record identifier:** Unnumbered, following the NEM-025/026 precedent (`PO-APPROVAL-NEM-025-026-2026-11-22.md`). No `PO-###` identifier is assigned without separate authorization. The highest `PO-###` found on any remote branch on 2026-12-04 is PO-053
**Status of Checkpoint A:** independently reviewed by Product Architecture — **APPROVE WITH FOLLOW-UP**

Labels: **APPROVED** = binding product requirement · **APPROVED DIRECTION** = approved intent, execution not authorized · **CONDITIONALLY APPROVED** = approved subject to the stated gate · **PROPOSAL** = not decided; needs a PO decision.

---

## D-0 — Mission identifier — APPROVED

NEM-027 — Audio Reliability P0. Verified unused on every remote branch, PR and issue on 2026-12-04, apart from PR #98's own report, where it was named as a candidate.

## D-1 — Unmatched phrase selection — APPROVED

When the user selects an unmatched phrase in hybrid mode, the selection resolves to the **preceding matched, narratable phrase in canonical phrase order**. Audio and highlight both follow the resolved phrase.

- Never seek to 0 merely because an unmatched phrase has zero timestamps.
- A legitimate narrated interval that starts at 0 stays valid.
- Search across chapter boundaries when necessary.
- Text-only mode keeps normal text selection and navigation.
- Phrase identity and the sync map are not modified to perform the resolution.
- A book with **no** valid narrated interval follows D-6.

**PROPOSAL (not approved):** if no preceding matched phrase exists, resolve to the first available narrated phrase (PA recommendation). Pending PO decision.

## D-2 — Two-phrase navigation — APPROVED

Back/forward controls move by **two narrated phrases**.

- Count matched, narratable phrases only.
- Exclude headings, paragraph separators and unmatched phrases.
- Allowed across chapter boundaries.
- Canonical phrase order, not timestamp order.
- No fixed-duration substitute.

Beginning/end-of-book behaviour: **PROPOSAL** in the product contract, for PA review.

## D-3 — Reading versus listening position — APPROVED

- One shared reading/listening position while in hybrid mode.
- Text-only reading preserves the last registered audio position independently.
- Returning from text-only to audio offers: (1) resume from the last registered audio position, or (2) select a phrase to start listening from.
- After hybrid playback resumes, both positions advance together again.
- Conceptual model: *current reading position* and *last confirmed audio position*. These are logical concepts, **not** approved field names or schema.
- Text-only activity must not overwrite the last audio position. Failed or unconfirmed seeks must not corrupt it. Opening the resume choice must not overwrite either position.
- Existing reading progress stays compatible. D-1 applies to an unmatched starting phrase. D-4 applies across devices.

No-previous-audio-position behaviour, migration of existing progress, and cancelling the resume choice: **PROPOSALS**, for review. Implementation is not authorized in A.1.

## D-4 — Cross-device recovery — APPROVED

Recover the most recent **legitimate** position, with stale-write protection.

- Delayed requests and offline replay must not overwrite newer progress.
- Intentionally moving backward is legitimate.
- Furthest-position-wins is **not** acceptable.
- Account and book boundaries are preserved.
- Positions follow D-3.
- The design must address clock skew, concurrent devices, out-of-order requests, retries, idempotency and offline reconciliation.

**No** timestamp, sequence, revision or schema mechanism is approved.

## D-5 — Synchronization-map changes — APPROVED

Identity-changing sync-map updates are **prohibited** unless the affected references are reconciled.

- Protected references: reading progress, last audio position, highlights/fragments, bookmarks, club anchors, shared content and other phrase-dependent references.
- Timestamp-only corrections are distinct from identity changes. A timestamp correction must not require re-splitting or renumbering unless separately justified and authorized.
- No destructive reset, re-ingestion, map regeneration or migration is authorized.

## D-6 — Unrecoverable audio errors — APPROVED

Attempt **bounded** recovery before offering text-only reading with a user notice.

- Preserve the last confirmed audio position where possible.
- Considerations: expired URL, temporary network failure, media load failure, failed or clamped seek, invalid sync data, unavailable audio.
- No infinite retries and no silent restart at 0.
- On failure: notify, offer text-only, keep the saved audio position for a later attempt.

## D-7 — Media repackaging — APPROVED DIRECTION

A controlled repackaging **dry run at a later checkpoint**. Not authorized in A.1.

No replacement of production audio objects, no Whisper rerun, no sync-map regeneration, no library-wide re-encode.

## D-8 — Production diagnostics — CONDITIONALLY APPROVED

Read-only production diagnostics may proceed **after** the diagnostic tools are corrected **and independently qualified**. A.1 covers preparation and local qualification only. Production execution stays behind a PA review gate.

## D-9 — Existing PR #14 — APPROVED DIRECTION

A **separate** dependency review comes before any decision on PR #14. No merge, close, supersede, rebase or modification of #14 is authorized.

---

## Not authorized by this record

Application changes, migrations, API-contract changes, production access or execution, media replacement, Whisper, re-ingestion, map regeneration, CI/CD changes, merges, deployment, EAS/OTA, payment activation.

**Mandatory STOP:** submit for independent Product Architecture review. Do not merge.
