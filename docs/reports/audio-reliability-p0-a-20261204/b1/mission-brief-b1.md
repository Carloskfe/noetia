# Mission brief — NEM-027 Checkpoint B.1 (archived verbatim)

Received from the Product Owner on 2026-12-04 as the whole of the session message. Archived without edits so the review can compare the deliverables with the request. Formatting is reproduced as received.

---

# ENGINEERING MISSION — NEM-027 CHECKPOINT B.1
## Corrective Architecture Refinement and PA Findings Resolution

**Authorization:** Product Owner approved Option A.

**Repository:** `Carloskfe/noetia`

**Pull request:** #98 — must remain draft.

**PA-reviewed head:** `d1978c4e9a9c0440836ac7906d7555d88f5541ac`

**Baseline:** `8f2f294378a8cdc7472f2849ce533981605fcb01`

**Checkpoint B verdict:** APPROVE WITH REQUIRED FOLLOW-UP.

**Mission type:** Design, documentation and local verification only.

---

## 1. Objective

Resolve PA-B01 through PA-B07, refine the proposed corrective architecture, reconcile production evidence, and prepare a qualified, narrowly scoped G0 production diagnostic runbook.

Preserve approved Product Owner decisions D-0 through D-9.

Do not expand the mission into application implementation or unrelated maintenance.

## 2. Authorization boundaries

AUTHORIZED:

- Repository investigation.
- Architecture and specification revisions.
- Local diagnostic development and qualification.
- Synthetic fixtures and bounded local verification.
- Documentation updates within draft PR #98.

NOT AUTHORIZED:

- Application implementation.
- Production access or execution.
- Production database or storage modifications.
- Audio replacement or bulk media processing.
- Whisper execution for production-library recovery.
- Synchronization-map replacement.
- Schema migrations.
- CI/CD or infrastructure modifications.
- Changes to other PRs.
- Merge, deployment or mobile OTA release.

STOP for independent PA review at completion.

## 3. PA-B01 — Correct resource and storage estimates

**Severity: High.**

The Checkpoint B resource assessment materially underestimates the production library size and largest individual audio object.

Replace the unsupported 4–6 GB estimate and 220 MB scratch-space estimate with the following PA-reported measurements derived from operator diagnostic outputs.

| Measurement | Value |
|---|---:|
| Audio-enabled book records | 81 |
| Distinct book IDs | 81 |
| Total referenced audio bytes | 13,122,583,099 |
| Total bytes after deduplicating observed key fingerprints | 13,014,543,419 |
| Largest observed object | Don Quijote — Vol. II |
| Largest object bytes | 636,932,545 |
| Crimen y Castigo object bytes | 612,097,686 |
| Marianela object bytes | 173,724,702 |

Evidence classification: PA-derived from operator-reported production results. The agent has not independently received or processed all raw production outputs.

The fingerprint-deduplicated total is not equivalent to a verified unique-content total.

Required corrections:

1. Recalculate estimated audio hours, processing time and network transfer.
2. Recalculate temporary storage requirements for the largest object.
3. Include original asset, candidate asset, manifests, working files and operational safety headroom.
4. Distinguish decimal GB from binary GiB.
5. Recalculate production coexistence and rollback storage requirements.
6. Design an explicit preflight disk-space gate for both production storage and the processing host.
7. Define safe recovery batch sizes based on available space rather than a fixed number of books.
8. Preserve original assets until the approved observation period and rollback conditions are satisfied.

The original plus candidate alone could require approximately 1.27 GB for the largest book, before additional working-space requirements.

Full-library download and upload could involve approximately 26 GB of transfer.

Do not recommend infrastructure upgrades without measured evidence of necessity.

## 4. PA-B02 — Redesign stale-write protection

**Severity: Blocking.**

The proposed corrected-event-time mechanism does not reliably enforce D-4.

Current proposal:

`skew = serverReceivedAt − clientSentAt`

`correctedTime = eventTime + skew`

This calculation incorporates network transmission delay into the estimated clock skew. An older action delayed in transit could be classified as newer and overwrite legitimate progress.

Required redesign:

- Evaluate server-controlled revisions and compare-and-set operations.
- Evaluate server-issued session generations or equivalent causal-ordering mechanisms.
- Define per-device operation ordering and idempotency.
- Address concurrent sessions.
- Address delayed online requests.
- Address stale offline replay.
- Define explicit conflict reconciliation when the chronological order of offline actions cannot be established reliably.
- Ensure that intentional backward movement remains valid.
- Ensure hybrid reading and listening updates are atomic.
- Ensure text-only updates never overwrite the independently preserved listening position.
- Ensure old clients cannot silently bypass the new ordering guarantees.

Do not assume that timestamps alone can determine the true order of independent offline actions.

When ordering cannot be established safely, preserve the conflicting position for reconciliation rather than silently overwriting authoritative progress.

Provide:

1. Alternatives and tradeoffs.
2. Recommended mechanism.
3. State-transition specification.
4. Proposed API contract.
5. Migration and backward-compatibility strategy.
6. Deterministic concurrency tests.

Include adversarial tests for variable network delay, clock skew, clock changes, duplicate requests, session replacement, concurrent devices and intentional backward seeks.

Any unresolved user-facing conflict policy must be submitted to the PO.

## 5. PA-B03 — Correct activation and release sequencing

**Severity: Blocking.**

Atomic database updates alone do not guarantee that clients consume compatible audio and synchronization maps.

Existing clients may retain:

- Old synchronization maps.
- Existing presigned URLs.
- Offline book copies.
- Stale playback descriptors.
- Listening positions associated with previous asset versions.

Required architecture:

Separate candidate preparation, candidate validation, production activation and original-asset retirement.

Define a binding that enables the client to consume a coherent version of:

- Audio asset.
- Synchronization map.
- Canonical phrase set.
- Duration metadata.
- Playback capability state.
- Saved listening position.

Specify how the API returns a consistent asset/map pair across separate requests.

Address:

- Versioned map retrieval.
- Cache invalidation.
- Presigned URL renewal.
- In-flight requests during activation.
- Older installed mobile clients.
- Offline copies.
- Active playback sessions.
- Asset-version changes during recovery.
- Rollback while a client is using the newer asset.

Do not assume that an ETag alone prevents a previously cached map from being used with a different audio asset.

Revise the implementation sequence so that the necessary compatibility safeguards are deployed and verified before activating repaired production asset/map pairs.

Candidate preparation may occur earlier, without activating production assets.

Provide a release dependency diagram and a compatibility matrix covering old and new API, web, mobile, audio and map versions.

Define behavior for all unsupported combinations.

## 6. PA-B04 — Correct seek confirmation and overlapping intervals

**Severity: High.**

The revised seek confirmation rule checks whether the landing falls within the intended phrase interval.

However, overlapping intervals can cause the shared resolver to highlight another phrase even when the landing is inside the requested interval.

Required correction:

A confirmed phrase seek must satisfy all applicable conditions:

1. Media seek operation completed.
2. Landing is within the qualified temporal tolerance.
3. Landing belongs to the intended phrase's valid interval.
4. The shared resolver returns the intended phrase.
5. The result belongs to the current seek operation and asset/map version.

Define deterministic overlap handling.

If no seek target can resolve to an intended phrase because another interval obscures it, classify the phrase/map condition appropriately and apply bounded recovery rather than falsely confirming success.

Add tests for:

- Partially overlapping intervals.
- Fully contained intervals.
- Identical start timestamps.
- Very short phrases.
- Shared offsets.
- Exact interval boundaries.
- Rapid consecutive seeks.
- Out-of-order seek completion.
- Chapter transitions.
- Asset changes during a seek.

Reconcile the acceptance criteria with the requirement that all eligible narrated phrases must be reachable and highlightable.

Do not conceal invalid alignment through arbitrary timestamp manipulation.

## 7. PA-B05 — Reevaluate the MP3 repackaging approach

**Severity: High.**

Checkpoint B prematurely selects a custom MP3 frame-level repackager as the permanent solution.

The existing evidence establishes that FFmpeg stream-copy remuxing corrected the leading header for Filipenses while preserving decoded PCM under the tested decoder.

Reclassify the alternatives:

- A1: FFmpeg lossless stream copy — preferred initial control and candidate.
- A2: Custom frame-level repackaging — experimental candidate.
- A3: Full re-encoding — exceptional fallback, requiring separate justification.
- HLS or new delivery infrastructure — not justified by current evidence.

Do not select the permanent implementation until comparative qualification in Checkpoint C.

Define the comparative test protocol, covering:

- Correct full-audiobook duration.
- Audio-frame equivalence.
- Decoded PCM equivalence.
- Encoder delay and padding.
- MP3 bit-reservoir dependencies.
- Mixed MPEG parameters.
- Inner metadata frames and tags.
- Chapter-boundary identification.
- Seek accuracy.
- Continuous playback.
- Browser and native decoder behavior.
- HTTP Range compatibility.
- Memory, CPU and temporary disk requirements.

Distinguish lossless audio-frame preservation from guaranteed timeline preservation.

Do not assert that removing inner metadata frames necessarily preserves all decoder timelines.

Prefer the simplest maintainable approach that passes every mandatory acceptance criterion.

Checkpoint B.1 authorizes the comparative design, not implementation of the production repackager.

## 8. PA-B06 — Strengthen audio identity verification

**Severity: High.**

Comparing canonical text against an existing transcript and comparing transcript duration against audio duration cannot independently prove that the transcript belongs to the actual recording.

Design a stronger provenance and validation model.

Required relationships:

Book edition → narration source → selected source files → audio asset → transcription artifact → synchronization-map version.

Use content hashes and source provenance wherever available.

For historical assets without reliable provenance, design independent verification using bounded samples of the actual narration.

The verification must establish:

- Narration language.
- Correct literary work and edition.
- Correct chapter selection.
- Correct chapter ordering.
- Correspondence between actual audio and existing transcript.
- Detection of missing or additional content.

Duration similarity is supporting evidence, not sufficient identity proof.

Explicitly cover:

- Genesis / Génesis.
- Ephesians / Philippians.
- Exodus and other bundled-source items.
- Distinct storage keys with potentially identical content.
- Shared storage keys.
- Different recordings of the same text with similar durations.

Different full-object hashes do not necessarily imply different underlying narration because metadata can differ.

Likewise, matching partial samples do not prove complete byte identity.

Define an evidence hierarchy and escalation conditions.

Do not require full-library retranscription. Reuse existing verified transcriptions whenever possible.

Any sampled ASR or human listening procedure must be separately identified in the G0 proposal, with its resource limits and approval requirements.

## 9. PA-B07 — Reconcile production diagnostic evidence

**Severity: Medium.**

Correct the production diagnostic report.

### P-4

The production operator executed a simplified read-only SQL query that classified published books by `audioStreamKey` shape.

The full qualified storage-key diagnostic was not executed.

Record the actual procedure rather than marking tool identity unknown.

### P-2

The simplified production audit did measure:

- Positive-duration timed phrases.
- Timestamp regressions.
- Adjacent timed-interval overlaps.
- Maximum timed end per map.
- Missing indices.
- Duplicate indices.
- Position mismatches.
- Missing or nonnumeric timestamps.
- Negative or reversed intervals.

The two maps without timestamp regressions were:

- Acts: three phrase records, two timed phrases, zero regressions and zero adjacent overlaps.
- The Call of the Wild: 1,478 phrase records, zero timed phrases, zero regressions and zero adjacent overlaps.

Neither should be classified as a healthy synchronized audiobook.

The existing simplified overlap count must not be confused with the full qualified overlap and gap metrics.

Record the distinction between available and unavailable measurements.

### P-1

The PA reviewed the reported first-frame characteristics across the production audit:

- Initial bitrate: 64 kbps.
- MPEG Layer III.
- Successor frame confirmed.
- Info metadata headers.
- Initial frame sizes approximately 192–209 bytes.

The reported frame characteristics support the analytical conclusion that the short-frame boundary defect in the A.1 parser is unlikely to invalidate the reported production byte-count anomalies.

This is not equivalent to an independent raw-byte inspection or execution of the corrected parser.

Do not repeat all 81 production audio-header inspections merely to reproduce the same information.

### Resource evidence

Use the actual operator before/after measurements.

Do not characterize the sum of process RSS and baseline container memory as a directly observed peak.

Transient in-container resource utilization was not measured during the production batches.

### Evidence integrity

Label each result as:

- Operator-reported.
- PA-derived.
- Agent-reproduced.
- Source-code verified.
- Hypothesis.
- Unverified.

Do not fabricate missing logs, test results, measurements or production access.

## 10. Prepare a narrowly scoped G0 runbook

G0 remains unauthorized for execution.

Prioritize only investigations that could materially change the recovery architecture or implementation decisions.

Proposed scope:

| Check | Purpose |
|---|---|
| G0-1 | Classify three null-audio-key books |
| G0-2 | Verify duplicate and incorrect audio assignments |
| G0-3 | Establish actual narration language and content identity |
| G0-4 | Measure production storage headroom |
| G0-5 | Identify affected phrase-dependent records, especially Acts |
| G0-6 | Obtain additional synchronization metrics only where needed for design or acceptance |

Reconcile these proposed identifiers with the existing G0/P-6/P-7 naming to avoid ambiguity.

For every proposed diagnostic provide:

- Exact question answered.
- Why existing evidence is insufficient.
- Exact command or qualified diagnostic.
- Expected output.
- Resource estimate.
- Maximum bytes transferred.
- Timeout.
- Read-only guarantees.
- Output sanitization.
- STOP conditions.
- Decision enabled by the result.

Use aggregate counts wherever sufficient.

Do not dump private user data, credentials, raw storage keys or signed URLs.

Avoid full-object reads until bounded comparisons establish that they are necessary.

Large audio processing must not run in the production API container.

Preserve the one-command-at-a-time supervised operator workflow.

Use exact commit references, verified checksums and reliable exit-code propagation.

## 11. Scope discipline

Do not expand this checkpoint into unrelated work.

Keep the Node.js upgrade and persona computation defect recorded as separate maintenance issues.

Do not initiate PR #14 dependency integration.

Do not modify CI/CD, deployment configuration or infrastructure.

Do not add new services or paid dependencies.

Do not decide unresolved product policies on behalf of the PO.

## 12. Required deliverables

Create a dedicated Checkpoint B.1 report directory within the existing NEM-027 report structure.

Provide:

1. PA-B01–PA-B07 resolution register.
2. Corrected production evidence report.
3. Corrected resource and cost assessment.
4. Revised persistence architecture.
5. Revised asset/map compatibility and activation architecture.
6. Revised seek confirmation specification.
7. Comparative media-packaging qualification protocol.
8. Independent audio identity verification specification.
9. Qualified G0 diagnostic runbook.
10. Revised implementation checkpoint dependency matrix.
11. Updated acceptance-test matrix.
12. Remaining risks, blockers and required PO decisions.

Preserve Checkpoint B as historical evidence. Clearly identify superseded specifications.

Update the mission status and PR description.

## 13. Acceptance criteria

Checkpoint B.1 is eligible for PA acceptance only when:

- Resource estimates reflect the measured production inventory.
- Stale-write protection has a defensible causal-ordering mechanism.
- Offline conflict ambiguity is handled explicitly.
- Hybrid updates preserve atomicity.
- Asset/map activation and rollback account for old clients and cached versions.
- Seek confirmation verifies the intended resolved phrase.
- The permanent repackaging approach remains conditional on comparative qualification.
- Audio identity validation is independent of duration similarity.
- Production diagnostic evidence is accurately reconciled.
- G0 is narrowly scoped, qualified and operationally safe.
- No unauthorized application, production, infrastructure or deployment changes occur.

## 14. Mandatory STOP

Report:

- PR URL.
- Base SHA.
- Final head SHA.
- Changed-file inventory.
- Resolution of each PA finding.
- Evidence supporting each resolution.
- Outstanding technical limitations.
- Required PO decisions.
- Recommended next authorization.

PR #98 must remain draft.

STOP FOR INDEPENDENT PRODUCT ARCHITECTURE REVIEW.

Do not execute G0, Checkpoint C, Checkpoint D or any corrective implementation without explicit authorization.
