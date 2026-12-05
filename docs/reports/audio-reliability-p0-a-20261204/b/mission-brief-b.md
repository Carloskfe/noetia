# Mission brief — NEM-027 Checkpoint B (archived verbatim)

Received from the Product Owner on 2026-12-04 as the whole of the session message. Archived without edits so the review can compare the deliverables with the request. Formatting is reproduced as received.

---

# ENGINEERING MISSION — NEM-027 CHECKPOINT B
## Audio Reliability — Corrective Architecture and Recovery Design

**Authorization:** Product Owner approved.

**Mission type:** Design, investigation and verification only.

**Repository:** `Carloskfe/noetia`

**Existing PR:** #98

**Last PA-reviewed diagnostic commit:** `06bc77946f5a3f60352023ce876f013e007ac41a`

**Production checkout verified:** `8f2f294378a8cdc7472f2849ce533981605fcb01`

---

## 1. Mission objective

Design a permanent, resource-efficient solution for Noetia's audio, text synchronization and hybrid reading functionality across web and mobile.

Do not approach this mission as a collection of isolated client-side playback bugs.

Correct the shared content-processing foundation, establish reliable playback contracts and prepare a controlled recovery strategy for the existing library.

The Product Owner's previously approved decisions D0–D9 remain binding.

## 2. Authorization boundaries

AUTHORIZED:

- Repository and source-code investigation.
- Consolidation of production diagnostic evidence.
- Architecture and implementation design.
- Local, non-production verification.
- Synthetic fixtures and diagnostic qualification.
- Documentation updates in draft PR #98.

NOT AUTHORIZED:

- Application implementation changes.
- Production database or storage writes.
- Production audio replacement.
- Bulk synchronization-map regeneration.
- Production service restarts.
- Infrastructure upgrades.
- Migration execution.
- Merging PRs or deploying changes.
- Automatically incorporating mobile PR #14 or its dependencies.

STOP at the completion of Checkpoint B for independent PA review and explicit PO authorization.

## 3. Production evidence to incorporate

The Product Owner and PA completed supervised production diagnostics with the following results.

### P-3 — Production baseline

- Production checkout SHA matched the reviewed baseline.
- All 12 production containers were running.
- Internal storage endpoint configuration was verified.
- API and web release markers were verified.
- Running image creation and startup timestamps were consistent with the expected release.
- Exact image-to-commit provenance remains unverified because Git SHA labels were unavailable.
- Existing production checkout modifications and untracked diagnostic files must remain untouched.

### P-4 — Audio storage contract

- Published books: 84.
- Books with populated internal `audioStreamKey` values: 81.
- Books with null `audioStreamKey`: 3.
- Books with direct HTTP audio stream URLs: 0.

Production data strongly supports finding F02 concerning the mobile client's use of internal object keys instead of playable authorized URLs.

This does not independently establish installed-device behavior.

### P-2 — Synchronization integrity

- Synchronization maps: 84.
- Phrase records: 248,602.
- Largest map: 11,772 phrase records.
- Total synchronization table storage: approximately 24 MB.
- Maps with timestamp regressions: 82.
- Missing indices: 0.
- Duplicate indices: 0.
- Position mismatches: 0.
- Missing or nonnumeric timestamps: 0.
- Negative or reversed intervals: 0.

These findings establish widespread chronological defects and apparent current positional-index consistency.

They do not establish semantic alignment accuracy or historical phrase-identity stability.

The production SQL was a simplified structural audit using PostgreSQL `numeric`, rather than the complete qualified 42-column diagnostic.

Do not represent it as execution of the full qualified SQL.

### P-1 — Audio packaging

The checksum-verified NEM-027-A.1 diagnostic was executed against all 81 eligible book records in sequential batches.

| Batch | Inspected | Suspected anomalies | Consistent |
|---|---:|---:|---:|
| 1 | 20 | 20 | 0 |
| 2 | 20 | 19 | 1 |
| 3 | 20 | 20 | 0 |
| 4 | 20 | 20 | 0 |
| 5 | 1 | 1 | 0 |
| Total | 81 | 80 | 1 |

No inspections failed, were skipped or returned indeterminate results.

The diagnostic retrieved approximately 5.09 MiB across the five batches, excluding the initial pilot.

Peak diagnostic RSS was 67 MiB.

Representative findings:

| Book | Header-declared duration | Last sync timestamp | Declared payload coverage |
|---|---:|---:|---:|
| Crimen y Castigo | 1,453.4 s | 76,418.1 s | 1.9% |
| Filipenses | 280.1 s | 976.2 s | 28.2% |
| Marianela | 845.1 s | 21,678.4 s | 3.9% |
| Don Quijote — Vol. I | 420.3 s | 33,739.4 s | 0.6% |
| James | 980.9 s | 955.1 s | 100% |

These results strongly support a systemic packaging problem consistent with concatenated MP3 chapter files retaining incomplete duration and byte-count metadata.

Preserve the distinction between suspected packaging anomalies and independently confirmed runtime seekability defects.

Counts represent book records, not necessarily distinct physical audio objects.

### Production resource verification

| Service | Initial memory | Final memory | Limit |
|---|---:|---:|---:|
| API | 91.94 MiB | 93.12 MiB | 512 MiB |
| Storage | 162.10 MiB | 163.50 MiB | 256 MiB |
| Database | 45.43 MiB | 45.70 MiB | 512 MiB |

No sustained resource pressure was apparent in the operator measurements.

No production application or content modifications were performed.

### P-5 — Native-device verification

Not executed. Remains a separate verification gate.

## 4. Additional content-integrity findings

Investigate and assign formal finding identifiers to the following observations.

### Genesis / Génesis

Both editions returned:

- Storage key fingerprint: `648a6e3d6929`.
- Object size: 108,039,680 bytes.
- Header-declared duration: 1,721.5 seconds.

Different synchronization timelines were reported.

This strongly suggests a shared storage key across language editions.

Investigate source identity, actual narration language and book-to-audio association.

Do not assume which edition is incorrectly configured.

### Ephesians / Philippians

Different storage key fingerprints:

- Ephesians: `779557d21c56`.
- Philippians: `9c609e133067`.

Identical measured metadata:

- Object size: 40,571,876 bytes.
- Declared frames: 33,040.
- Declared bytes: 6,904,893.
- Declared duration: 863.1 seconds.
- Initial audio offset: 319 bytes.

Potential duplicate or incorrectly assigned audio content.

Identical measured metadata does not establish byte-for-byte content identity.

Design bounded content-identity verification before authorizing any repair.

### Acts

- Three synchronization phrase records.
- Two positive-duration timed phrases.
- Maximum synchronization timestamp: 751.64 seconds.
- Stored audio size: 80,518,656 bytes.
- Header-declared duration: 1,094.9 seconds.

Investigate incomplete ingestion, text availability and synchronization-map construction.

### The Call of the Wild

- 1,478 phrase records.
- Zero positive-duration timed phrases.
- Synchronization source: `auto`.
- Stored audio size: 98,058,752 bytes.
- Header-declared duration: 1,446.4 seconds.
- Declared payload coverage: 11.8%.

Requires separate alignment recovery treatment.

### James

Use as a comparison case:

- Consistent audio packaging metadata.
- Five timestamp regressions.
- Fifty-five overlapping intervals.

This is evidence that synchronization defects can exist independently of audio packaging anomalies.

## 5. Required corrective architecture

### Workstream B1 — Audio ingestion and packaging

Identify the actual source-code paths responsible for acquiring, assembling, encoding, concatenating and storing audiobooks.

Determine the root cause of incomplete MP3 metadata.

Design:

- Correct complete-audiobook duration metadata.
- Reliable random seeking across the full audiobook.
- Lossless repackaging wherever technically valid.
- Independent decoded-duration verification.
- Audio equivalence verification before and after repackaging.
- Chapter-boundary and encoder-delay assessment.
- HTTP Range compatibility.
- Failure handling and rejection criteria.

Compare viable alternatives and explain why the selected architecture is preferable.

Do not assume FFmpeg stream-copy operations automatically preserve the exact synchronization timeline.

### Workstream B2 — Audio identity and provenance

Design an explicit relationship between:

- Book identity.
- Edition identity.
- Language.
- Narration source.
- Audio asset.
- Audio content fingerprint.
- Transcription artifact.
- Synchronization-map version.

Identify how incorrect or shared audio assignments could enter the current pipeline.

Design validation to prevent cross-book and cross-language asset contamination.

Do not introduce unnecessary schema changes without justification and PA review.

### Workstream B3 — Canonical phrase identity

Preserve existing canonical book text and phrase identities.

Identify all dependent features, including:

- Highlights.
- Notes.
- Reading progress.
- Reading clubs.
- Shared passages.
- Research references.
- Other phrase-index-based relationships.

Define invariants and regression tests proving that synchronization corrections do not modify established phrase identities.

Any necessary identity-changing operation requires a separate reconciliation design and explicit PO approval.

### Workstream B4 — Synchronization algorithm

Investigate the current phrase-matching implementation and identify the causes of:

- Timestamp regressions.
- Incorrect short-phrase matches.
- Overlapping intervals.
- Unmatched phrases.
- Incorrect chapter-boundary alignment.
- Timed phrases that are never highlighted during playback.

Design chronological and contextual alignment rather than independent phrase matching across the complete transcription.

Evaluate reuse of existing Whisper transcriptions before considering regeneration.

Define semantic alignment acceptance criteria, not merely structural monotonicity.

Do not propose blindly sorting timestamps, clamping regressions or forcing artificial timestamps as a substitute for correct alignment.

Implement the approved Product Owner behavior for unmatched phrases and narrated-phrase navigation in the design.

### Workstream B5 — Shared playback contract

Design a consistent API contract for web and mobile that covers:

- Authorized playable audio URLs.
- URL expiration and renewal.
- Actual complete audio duration.
- Media readiness.
- Synchronization-map availability.
- Asset and map compatibility.
- Audio position to phrase resolution.
- Phrase selection to audio position resolution.
- Recovery and text-only fallback.
- Error reporting.

Specify which responsibilities belong to the backend and which belong to each client.

Avoid duplicating incompatible playback-resolution logic.

### Workstream B6 — Web and mobile behavior

Design corrections for the previously identified client defects.

Required capabilities:

- Text-only reading.
- Audio-only listening.
- Hybrid synchronized reading.
- Phrase highlighting during playback.
- Selecting a phrase and seeking to its corresponding audio position.
- Navigation backward and forward by two narrated phrases.
- Navigation across chapter boundaries.
- Playback speeds: 0.75x, 1x, 1.25x, 1.5x and 2x.
- Complete audiobook progress timeline.
- Position preservation during URL renewal.
- Explicit recovery when synchronization or audio is unavailable.

All behavior must conform to approved PO decisions D0–D9.

### Workstream B7 — Position persistence

Design reading and listening persistence that supports:

- Shared position during hybrid playback.
- Independent preservation of the last listening position when using text-only mode.
- Resume-audio choice when returning from text-only reading.
- Intentional backward navigation.
- Protection against stale writes.
- Offline mobile behavior.
- Cross-device continuity.
- Session termination and navigation-away persistence.

Do not implement a simplistic highest-position-wins rule. Intentional backward movement must remain valid.

### Workstream B8 — Content activation and validation

Design a validation gate that prevents new defective assets from being activated.

Validate independently:

- Audio identity and language.
- Audio packaging.
- Complete duration.
- Seekability.
- Canonical phrase identity.
- Map structure.
- Chronological integrity.
- Semantic alignment.
- Client compatibility.

Propose explicit content states and safe fallback behavior when only some capabilities are available.

Any new product policy concerning publication or feature availability must be submitted to the PO rather than decided by engineering.

## 6. Controlled recovery strategy

Design a staged recovery of the existing library.

The proposed order is:

1. Verify book and audio identity.
2. Establish actual audio duration and packaging condition.
3. Qualify lossless repackaging.
4. Locate and validate existing transcription artifacts.
5. Regenerate or repair synchronization timestamps against preserved canonical phrases.
6. Validate corrected assets and maps together.
7. Activate only after acceptance criteria pass.
8. Preserve rollback capability.

Include special recovery paths for Acts, The Call of the Wild and the suspected audio-assignment anomalies.

Assess whether each of the three null-stream-key books is intentionally text-only or has missing audio.

Do not assume all books require Whisper regeneration.

Do not authorize bulk recovery during this checkpoint.

## 7. Resource and operational constraints

Noetia has limited computing, storage and financial resources.

The design must prioritize:

- Existing infrastructure.
- Reuse of existing recordings.
- Reuse of valid transcriptions.
- Sequential processing of large media objects.
- Bounded temporary storage.
- Bounded memory and CPU consumption.
- Minimal network transfer.
- Restartable and idempotent recovery operations.
- Per-book rollback.
- Safe cleanup of temporary artifacts.
- Preservation of originals until corrected assets are verified.

Provide estimated resource consumption based on measured or documented evidence.

If an estimate cannot be supported, mark it unverified and define the measurement needed.

Do not recommend infrastructure upgrades without demonstrating necessity.

Record the Node.js 20/AWS SDK compatibility warning as a separate maintenance item outside this mission.

## 8. Diagnostic qualification follow-ups

Resolve or explicitly gate the outstanding PA findings:

- PA-A1-01: numeric conversion safety in the full synchronization diagnostic.
- PA-A1-02: MP3 metadata parsing must remain within actual first-frame boundaries.
- PA-A1-03: command pipelines must propagate upstream failures.
- PA-A1-04: production API diagnostic memory headroom.
- PA-A1-05: seek verification tolerance must not accept an incorrect neighboring phrase.

Reconcile the simplified production SQL and extended production audio inspection with the qualified diagnostic specifications.

Provide evidence for all claims.

Operator-reported production results must be distinguished from independently reproduced agent results.

Do not fabricate raw production logs or claim direct production access.

## 9. Required acceptance-test matrix

Prepare a proposed test matrix covering:

- Short, medium and long audiobooks.
- English and Spanish editions.
- Single-chapter and multi-chapter media.
- Correct and defective MP3 metadata.
- Shared keys and incorrectly assigned audio.
- Correct and defective synchronization maps.
- Unmatched and non-narrated phrases.
- Beginning and end-of-book boundaries.
- Chapter transitions.
- All approved playback speeds.
- Expired audio URLs.
- Network interruptions.
- Offline mobile playback.
- Intentional backward navigation.
- Cross-device progress synchronization.
- Preservation of existing phrase references.
- Chrome/Chromium, Firefox and Safari/WebKit.
- Native Android and iOS playback.

Use Filipenses, Marianela, Crimen y Castigo, James, Acts and The Call of the Wild as proposed representative cases, subject to asset availability.

Define measurable acceptance criteria and explicit failure conditions.

Native-device verification remains pending.

## 10. Proposed implementation checkpoints

Evaluate and refine the following sequence:

- Checkpoint C: Audio packaging pipeline correction and lossless repackaging qualification.
- Checkpoint D: Synchronization algorithm correction and phrase-identity preservation.
- Checkpoint E: API, web and mobile playback contract correction.
- Checkpoint F: Integrated regression and native-device qualification.
- Checkpoint G: Controlled existing-library recovery.
- Checkpoint H: Supervised production release and verification.

Identify dependencies and opportunities for safe parallel engineering work.

These are proposed checkpoints, not implementation authorizations.

## 11. Required deliverables

Update draft PR #98 with:

1. Consolidated production diagnostic report.
2. Updated defect register and severity assessment.
3. Root-cause-to-source-code traceability matrix.
4. Corrective architecture specification.
5. Architecture alternatives and tradeoff analysis.
6. API and client playback contract specification.
7. Canonical phrase-identity preservation strategy.
8. Content validation and activation design.
9. Controlled library recovery and rollback runbook.
10. Resource and cost assessment.
11. Acceptance-test matrix.
12. Proposed implementation checkpoint specifications.
13. Outstanding risks, blockers and required PO decisions.

Use a dedicated Checkpoint B directory within the existing NEM-027 report structure.

Update the mission status and PR description.

For every architectural claim, provide source paths, relevant symbols, commit references and supporting evidence.

## 12. Mandatory STOP gate

At completion, report:

- PR number and URL.
- Base and head commit SHAs.
- Complete changed-file inventory.
- Production findings incorporated.
- Source-code findings verified.
- Architecture decisions proposed.
- Alternatives rejected and reasons.
- Remaining uncertainties.
- Required PO decisions.
- Recommended implementation sequence.
- Explicit confirmation that no application implementation, production writes, merges or deployments occurred.

Keep PR #98 as a draft.

STOP FOR INDEPENDENT PA REVIEW.

Do not begin Checkpoint C without explicit authorization.
