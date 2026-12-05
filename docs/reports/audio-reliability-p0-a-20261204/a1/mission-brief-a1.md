<!--
Verbatim archive of the Product Owner mission brief for NEM-027 Checkpoint A.1, as received
by the implementation agent on 2026-12-04. Not edited (markdown line breaks preserved).
-->

# NOETIA — NEM-027
## Audio Reliability P0 — Checkpoint A.1
### Diagnostic Qualification and Product Contract Consolidation

**Date:** December 4, 2026  
**Authority:** Explicit Product Owner approval  
**Classification:** Governance, diagnostic tooling and design only  
**Priority:** P0 — Core reader reliability  
**Repository:** Carloskfe/noetia  
**PA-reviewed main:** 8f2f294378a8cdc7472f2849ce533981605fcb01  
**PA-reviewed diagnostic HEAD:** 213e7fc6172a3f35556131ba0e51d1b92ac0b6ba  
**Existing Draft PR:** #98

## 1. Authorization

The Product Owner has approved:

- NEM-027 as the engineering mission identifier.
- Checkpoint A.1 execution.
- Consolidation of decisions D-1 through D-9.
- Correction and qualification of production diagnostic tools.
- Preparation of bounded, read-only production verification instructions.

Checkpoint A was independently reviewed by Product Architecture and received an APPROVE WITH FOLLOW-UP verdict.

This mission does not authorize application corrections, production access, data modifications, media replacement, merging or deployment.

## 2. Baseline and governance

Before beginning:

1. Refresh main, PR #98 and its base and head SHAs.
2. Reconfirm that NEM-027 is available and has no conflicting assignment.
3. Read the canonical engineering governance and PO decision records.
4. Record the newly approved decisions using the established governance structure.
5. Preserve the original Checkpoint A diagnostic report and evidence.
6. Identify any material baseline changes or conflicting work.

If the mission identifier is no longer available or the baseline has materially changed, STOP for PA review.

Continue on the existing diagnostic branch and Draft PR #98 where consistent with repository governance.

Do not retarget PR #98 to main. Preserve the existing precaution against CI-generated production traffic.

## 3. Authoritative Product Owner decisions

### D-0 — Mission identifier

**APPROVED:** NEM-027 — Audio Reliability P0.

### D-1 — Unmatched phrase selection

**APPROVED:** When the user selects an unmatched phrase in hybrid mode, resolve the selection to the preceding matched, narratable phrase in the book's canonical phrase order.

Both audio playback and highlighting must correspond to that resolved phrase.

Requirements:

- Never seek to zero merely because an unmatched phrase has zero timestamps.
- A legitimate narrated interval starting at zero remains valid.
- Search across chapter boundaries when necessary.
- Preserve normal text selection and navigation in text-only mode.
- Do not modify the original phrase identity or synchronization map to perform this resolution.

**Boundary case pending PO decision:** If no preceding matched phrase exists, PA recommends resolving to the first available narrated phrase. Record this as a proposal, not an approved decision.

If the book contains no valid narrated intervals, follow the recovery and fallback principles of D-6.

### D-2 — Two-phrase navigation

**APPROVED:** Backward and forward controls move by two narrated phrases.

- Count matched, narratable phrases only.
- Exclude headings, paragraph separators and unmatched phrases.
- Allow navigation across chapter boundaries.
- Navigate according to canonical book phrase order, not timestamp-sorted order.
- Do not implement fixed-duration navigation as a substitute.

Propose explicit behavior at the beginning and end of the book for subsequent PA review.

### D-3 — Reading versus listening position

**APPROVED:** Maintain one shared reading/listening position while the user is in hybrid mode.

When the user reads without audio, preserve the last registered audio position independently of subsequent text-reading progress.

Whenever the user returns from text-only reading to audio, offer:

1. Resume from the last registered audio position.
2. Select a phrase in the text from which to begin listening.

Once hybrid playback resumes, reading and listening positions must again advance together.

Conceptual model:

- Current reading position.
- Last confirmed audio position.

These are logical state concepts, not approved database field names or an approved schema.

Requirements:

- Text-only activity must not overwrite the last audio position.
- Failed or unconfirmed audio seeks must not corrupt the saved listening position.
- Opening the resume choice must not prematurely overwrite either position.
- Preserve compatibility with existing reading progress.
- Respect D-1 when the selected starting phrase is unmatched.
- Respect D-4 for cross-device recovery.

Identify the minimum backend, persistence and client changes necessary to support this behavior reliably.

Do not implement them during Checkpoint A.1.

Propose behavior for a book with no previous audio position, migration of existing progress, and cancellation of the audio-resume selection. These details require subsequent review.

### D-4 — Cross-device recovery

**APPROVED:** Recover the most recent legitimate user position, with stale-write protection.

Requirements:

- Delayed requests must not overwrite newer legitimate progress.
- Offline replay must not overwrite newer progress.
- Intentionally moving backward is a legitimate position change.
- Furthest-position-wins is not an acceptable substitute.
- Account and book boundaries must be preserved.
- Reading and listening positions must follow D-3.

Design must consider clock skew, concurrent devices, out-of-order requests, retries, idempotency and offline reconciliation.

No timestamp, sequence-number, revision or database schema mechanism is approved yet.

### D-5 — Synchronization-map changes

**APPROVED:** Prohibit identity-changing synchronization-map updates unless affected references are reconciled.

Protect:

- Reading progress.
- Last audio position.
- Highlights and fragments.
- Bookmarks.
- Reading club anchors.
- Shared content and other phrase-dependent references.

Distinguish timestamp-only corrections from phrase identity changes.

A timestamp correction must not require re-splitting or renumbering book text unless separately justified and authorized.

No destructive reset, re-ingestion, map regeneration or migration is authorized.

### D-6 — Unrecoverable audio errors

**APPROVED:** Attempt recovery before offering text-only reading with a user notice.

Recovery must preserve the last confirmed audio position where possible.

Design considerations:

- Expired audio URL.
- Temporary network failure.
- Media loading failure.
- Failed or clamped seek.
- Invalid synchronization data.
- Unavailable audio.

Recovery attempts must be bounded. Do not introduce infinite retries or silently restart playback at the beginning.

If recovery fails, notify the user and offer text-only reading.

Preserve the saved audio position for a future recovery attempt.

### D-7 — Media repackaging

**APPROVED DIRECTION:** Conduct a controlled media repackaging dry run at a later checkpoint.

This does not authorize execution during A.1.

Do not replace production audio objects, rerun Whisper, regenerate synchronization maps or re-encode the entire library.

### D-8 — Production diagnostics

**CONDITIONALLY APPROVED:** Proceed with read-only production diagnostics after diagnostic tools have been corrected and independently qualified.

Checkpoint A.1 authorizes preparation and local qualification only.

Production execution remains behind a PA review gate.

### D-9 — Existing PR #14

**APPROVED DIRECTION:** Conduct a separate dependency review before deciding the fate of PR #14.

No decision to merge, close, supersede, rebase or modify PR #14 is authorized.

## 4. Address independent PA findings

### PA-A01 — Actual duration versus expected duration

Revise the proposed synchronization contract to distinguish:

- Actual reported media duration.
- Actual seekable media ranges.
- Expected full-book duration.
- Maximum valid synchronization timestamp.
- Confirmed playback position.

Do not propose max(media duration, synchronization duration) as proof of playable duration.

The full-book timeline must ultimately represent media that can actually be played and navigated.

Document how duration discrepancies should be detected and handled without misleading the user or corrupting reading progress.

Design only.

### PA-A02 — Resolver robustness versus alignment accuracy

Revise the proposed phrase-resolution design.

A resolver capable of handling unsorted timestamps may improve robustness, but it cannot establish that an incorrectly aligned phrase matches the spoken words.

Distinguish:

- Structural timestamp validity.
- Semantic alignment accuracy.
- Runtime phrase resolution.
- Navigation by canonical phrase order.

Define proposed deterministic handling of overlapping intervals, gaps and invalid timestamps.

Ensure the design does not silently reorder the displayed book text or mutate phrase identities.

Do not claim that resolver improvements eliminate the need to correct proven alignment-data defects.

Design only.

### PA-A03 — Correct the production SQL diagnostic

Review and correct:

`docs/reports/audio-reliability-p0-a-20261204/harness/prod-readonly-syncmap-stats.sql`

The existing duplicate calculation:

`count(*) - count(DISTINCT p.idx)`

incorrectly includes missing indices in the duplicate count.

Use an appropriate calculation that distinguishes repeated non-null indices from absent indices, such as:

`count(p.idx) - count(DISTINCT p.idx)`

Additionally:

- Report missing indices separately.
- Distinguish duplicate occurrences from distinct duplicated index values.
- Make index-position validity explicit when indices are missing.
- Review numeric and boolean casts against malformed JSON values.
- Report missing, malformed or unsupported timestamp values without silently converting them into valid data.
- Handle empty arrays and malformed map structures.
- Identify any assumptions about the number of maps per book.
- Establish whether regression, overlap and gap metrics have the intended semantics.
- Do not return book text or private user data.

Use an explicitly read-only transaction with bounded execution, including appropriate statement and lock timeouts.

Validate against synthetic fixtures containing:

1. Correct consecutive indices.
2. Missing indices.
3. Repeated indices.
4. Out-of-order indices.
5. Invalid numeric values.
6. Zero-duration markers.
7. Valid narrated intervals beginning at zero.
8. Timestamp regressions.
9. Overlaps and gaps.
10. Empty or malformed map structures.
11. Multiple maps per book, if supported by the current schema.

Report exact expected versus actual results.

Do not execute this diagnostic against production.

### PA-A04 — Harden the audio-header diagnostic

Review and correct:

`docs/reports/audio-reliability-p0-a-20261204/harness/prod-readonly-audio-header-check.js`

The diagnostic must remain a bounded, read-only inspection tool.

Required corrections:

- Validate ID3 headers and offsets before reading them.
- Validate MPEG frame structure before extracting sampling rates.
- Validate the expected location and structure of Xing/Info headers instead of accepting arbitrary matching byte sequences.
- Check buffer boundaries before reading flags, frame counts and byte counts.
- Handle absent, truncated and malformed headers.
- Handle unsupported formats explicitly.
- Avoid declaring objects defective solely because a header is missing.
- Review classification logic when declared byte counts are unavailable.
- Validate HTTP Range responses before consuming response bodies.
- Prevent unbounded object downloads if a server ignores Range.
- Limit maximum bytes consumed per object.
- Apply connection, request and overall execution timeouts.
- Bound retry behavior and concurrency.
- Support a small initial sample and a configurable maximum object count.
- Report the exact number of inspected, skipped, failed, suspect and indeterminate objects.
- Close database and network resources reliably.
- Prevent credentials, signed URLs or sensitive configuration from appearing in output.

Verify environment-variable handling and runtime dependencies against the actual Noetia API container configuration without accessing production.

Qualify the diagnostic using synthetic and existing local media fixtures, including:

1. Valid single-file MP3.
2. Concatenated MP3 with stale first-chapter metadata.
3. Existing lossless remux control.
4. MP3 without Xing/Info metadata.
5. Truncated and malformed headers.
6. Incorrect or missing Content-Range.
7. Range request ignored by the server.
8. Missing object.
9. Network timeout.
10. Unsupported media format.
11. False-positive Xing/Info byte sequences.

The output must distinguish a suspected packaging anomaly from a confirmed runtime seekability defect.

Do not download or inspect production objects during A.1.

### PA-A05 — Media repackaging qualification design

Prepare a future B-2 dry-run acceptance protocol.

Require:

- Representative short and long audiobooks.
- Multi-chapter and differing supported encoding characteristics.
- Original versus repackaged decoded duration.
- Audio content equivalence.
- Chapter-boundary timing comparison.
- Beginning, middle and end seek verification.
- Synchronization timestamp preservation.
- Browser-engine comparisons.
- Real Safari and native-device verification where available.
- Temporary storage and rollback requirements.

Preserve original media objects until a separately authorized replacement has been verified.

A successful single-book remux is useful preliminary evidence, not sufficient qualification for the entire library.

Design only. Do not execute the future dry run.

### PA-A06 — Existing PR dependencies

Prepare a concise dependency map identifying overlap between NEM-027 and:

- PR #14.
- PR #69.
- PR #70.
- PR #72.
- PR #64.
- Relevant NEM-025 branches.
- Any newer overlapping work.

Distinguish prerequisites from merely convenient test infrastructure.

Do not assume that the mobile PR chain must be merged before NEM-027 implementation.

Identify whether future corrections could be developed independently, stacked safely or qualified using existing test infrastructure.

Do not perform the separately authorized PR #14 disposition review during this checkpoint unless separately requested by the PO.

No PR modifications or merges.

## 5. Prepare production verification instructions

Prepare a dedicated operator runbook for checks P-1 through P-5.

The instructions must be suitable for direct execution by the Product Owner and must account for the actual production Docker Compose configuration.

### P-1 — Audio packaging prevalence

Use the qualified, bounded audio-header diagnostic.

Begin with a small representative sample. Expand only after verifying that resource usage and diagnostic results are acceptable.

Report suspected, unsupported and indeterminate objects separately.

### P-2 — Synchronization-map integrity

Use the corrected SQL diagnostic in a read-only transaction.

Produce structural statistics without exposing protected text or user information.

### P-3 — Production version verification

Verify:

- Server checkout HEAD.
- Working-tree status.
- Actual running application version or image provenance where available.

Do not treat server checkout HEAD alone as proof that running containers use that commit.

### P-4 — Audio storage-key contract

Quantify storage keys versus actual URLs without exposing their contents.

Verify whether the production data shape is consistent with the identified mobile audio URL defect.

### P-5 — Native-device observations

Prepare a manual smoke-test procedure for an already installed mobile application.

Include:

- Installed application version, if available.
- Initial audio loading.
- Phrase selection.
- Seeking beyond the first chapter.
- Playback speed.
- Pause and resume.
- Closing and reopening the reader.
- Cached and uncached chapters.
- Backgrounding and foregrounding.

Distinguish device observations that may generate normal production user-progress writes from strictly read-only server diagnostics.

Do not execute production-connected device tests under the read-only authorization. Identify any separate approval or test-account requirements.

No EAS builds or OTA publication.

## 6. Production runbook safeguards

For every proposed operator command, provide:

- Exact execution location.
- Prerequisites.
- Expected resource consumption.
- Expected output.
- Timeout or execution bound.
- Interpretation of results.
- Failure conditions.
- Explicit STOP conditions.
- Confirmation of whether the command is read-only.

Verify command compatibility against repository configuration and equivalent local environments.

Do not include commands that expose secrets, print environment files, modify database records or alter application state.

Avoid broad production scans without an initial bounded sample.

Include a safe procedure for supplying sanitized diagnostic scripts to the production host without modifying its Git checkout.

No production execution during Checkpoint A.1.

## 7. Required deliverables

Update PR #98 with:

1. Canonical NEM-027 mission record.
2. Canonical PO decision records for D-0 through D-9.
3. Revised product contract.
4. PA finding resolution register for PA-A01 through PA-A06.
5. Corrected SQL diagnostic.
6. Hardened audio-header diagnostic.
7. Synthetic/local fixtures and diagnostic qualification evidence.
8. Production operator runbook for P-1 through P-5.
9. Future media dry-run qualification protocol.
10. Updated dependency map.
11. Remaining product decisions and unresolved risks.
12. Exact final commit SHA and changed-file list.

Preserve original Checkpoint A evidence.

Clearly distinguish approved requirements, proposed design, executed diagnostics and future work.

Keep PR #98 in Draft status.

## 8. Explicit exclusions

Do not:

- Correct application source code.
- Modify web, mobile or backend application behavior.
- Implement D-1 through D-6 in application code.
- Introduce database migrations.
- Modify API contracts.
- Access production.
- Execute production diagnostic scripts.
- Replace audio objects.
- Rerun Whisper.
- Re-ingest books.
- Regenerate synchronization maps.
- Add runtime dependencies.
- Introduce infrastructure or paid services.
- Modify CI/CD behavior or thresholds.
- Merge, close, rebase or retarget unrelated PRs.
- Push to main.
- Deploy.
- Trigger EAS builds or OTA publication.
- Activate payments.

Authorized writes are restricted to governance records, documentation and diagnostic tooling within the existing dedicated diagnostic branch.

## 9. Acceptance gate

Checkpoint A.1 is ready for independent PA review only when:

- NEM-027 and all approved decisions are correctly recorded.
- No unapproved product decisions are represented as approved.
- PA-A01 through PA-A06 have documented dispositions.
- Diagnostic tools have been corrected and locally qualified.
- Synthetic test cases have explicit expected and actual results.
- The production runbook is bounded, reproducible and appropriately classified.
- No application source or production state has changed.
- PR #98 remains a Draft PR.

Do not declare independent PA acceptance.

## 10. Mandatory STOP

At completion, report:

- Final branch and exact HEAD SHA.
- Draft PR URL.
- Changed files.
- Recorded PO decisions.
- PA findings addressed.
- Diagnostic qualification results.
- Remaining limitations.
- Proposed production verification sequence.
- Required PO decisions.
- Confirmation of scope compliance.

STOP for independent Product Architecture review.

Do not proceed to production verification, Checkpoint B, application implementation, merge or deployment without the applicable review and explicit authorization.

**END OF AUTHORIZED MISSION — NEM-027 CHECKPOINT A.1.**
