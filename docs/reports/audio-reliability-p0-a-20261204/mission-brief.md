<!--
Verbatim archive of the Product Owner mission brief as received by the implementation agent on 2026-12-04.
Not edited. The NEM identifier is not assigned in the brief; see README.md §2 (identifier pending PO assignment).
-->

# NOETIA — ENGINEERING MISSION
## Audio Reliability P0 — Checkpoint A: Unified Root-Cause Diagnosis

**Date:** December 4, 2026  
**Authority:** Product Owner — Option A explicitly approved  
**Execution classification:** DIAGNOSTIC ONLY  
**Priority:** P0 — Core reader reliability  
**Repository:** Carloskfe/noetia  
**Last PA-verified main:** 8f2f294378a8cdc7472f2849ce533981605fcb01

## 1. Mission objective

Perform a comprehensive, evidence-based investigation of Noetia's audio synchronization, phrase navigation, media playback and reading-session recovery across both web and mobile applications.

The Product Owner has confirmed that audio-related failures occur on both platforms.

Determine whether the failures originate from shared foundations, independent client defects, or a combination of both.

Do not assume the synchronization architecture needs to be replaced. Establish the actual root causes before proposing implementation.

This mission does not authorize corrective implementation.

## 2. Governance and baseline

Before beginning:

1. Read the canonical engineering governance documentation, relevant Product Owner decisions, ADRs and existing reader-related engineering missions.
2. Refresh the repository baseline and record the exact main SHA.
3. Identify relevant existing branches, draft PRs, unresolved defects and approved work.
4. Examine PR #72 and its dependencies on PRs #69 and #70.
5. Identify any newer work that overlaps this investigation.
6. Establish whether the actual deployed production version is known. Do not assume main equals production.
7. Allocate the appropriate mission and decision references according to the existing governance framework. Do not invent or retroactively assign PO approvals.

If the baseline has changed materially or conflicts with the authorized scope, document the discrepancy and STOP for PA review.

## 3. Product Owner's functional description

Noetia's core synchronization experience is based on the following model:

- Book text is divided into sequential phrases.
- Each phrase has an identifiable position within the book.
- Audio transcription and alignment associate narrated phrases with audio timestamps.
- During playback, the corresponding phrase is highlighted.
- As narration progresses, highlighting advances automatically.
- Selecting a narrated phrase allows the user to continue listening from that position.
- The audio timeline represents the complete book.
- Playback speeds are 0.75×, 1×, 1.25×, 1.5× and 2×.
- Backward and forward controls navigate by two phrases rather than fixed time intervals.
- Reading and listening positions are recoverable when a user returns to a book.

Investigate how the actual implementation satisfies or violates this model.

Do not silently introduce new product behavior to resolve ambiguous cases.

## 4. Investigation A1 — Phrase identity and text ingestion

Trace the complete lifecycle of a phrase from book ingestion to presentation in each client.

Establish:

- Where phrase positions are generated and stored.
- Whether phrase indices are unique within a book or chapter.
- Whether indices are globally ordered across chapter boundaries.
- How headings, separators, paragraphs and unmatched text are represented.
- Whether text and synchronization maps reference the same phrase identity.
- Whether existing ingestion or reprocessing operations can change established phrase positions.
- How existing reading progress, highlights, bookmarks and shared quotes depend on phrase positions.
- Whether a versioning or identity problem exists.

Do not introduce database migrations, new identifiers or synchronization-map versioning during this checkpoint.

Report whether the existing model is sufficient and identify any demonstrated limitations.

## 5. Investigation A2 — Synchronization-map integrity

Inspect representative synchronization maps using authorized read-only access or existing local/staging fixtures.

Select a small, representative sample of books, preferably including:

- A short audiobook.
- A long multi-chapter audiobook.
- A book containing headings, unmatched phrases or other alignment exceptions.

Reuse representative books across investigations to minimize resource consumption.

Validate:

- Phrase ordering and uniqueness.
- Timestamp ordering and units.
- Positive-duration narrated intervals.
- Valid first phrases starting at zero.
- Untimed markers represented by zero-duration intervals.
- Unexpected gaps and overlaps.
- Chapter-boundary timestamp continuity.
- Missing, malformed or out-of-range timestamps.
- Correspondence between text and narrated content.

Quantify discovered anomalies rather than relying exclusively on isolated examples.

Distinguish structural map validity from actual alignment accuracy.

For selected phrases near the beginning, middle, chapter transitions and end of each book, compare the expected text against the actual audio when suitable existing media is available.

Do not rerun Whisper or regenerate synchronization maps.

## 6. Investigation A3 — Audio packaging and media delivery

Determine how existing audiobooks are assembled, stored and delivered.

Specifically investigate the reported possibility of byte-concatenated chapter MP3 files retaining incorrect VBR/Xing duration headers.

Establish:

- Which ingestion paths create concatenated audio.
- Whether representative existing audio objects actually use that format.
- Container and codec characteristics.
- Declared media duration.
- Independently measured or decoded duration where feasible.
- Final synchronization-map timestamp.
- Actual seekability near the beginning, middle, chapter boundaries and end.
- HTTP Range request behavior.
- Content-Length and Content-Range correctness.
- Behavior when an audio access URL expires or is refreshed.
- Whether duration and seekability differ between the browser and native mobile player.

Use bounded media sampling and existing diagnostic tools where possible. Avoid downloading the entire audiobook library or creating permanent duplicate storage.

A displayed duration derived from the synchronization map is not proof that the underlying media can seek to that duration.

Distinguish media packaging defects from storage, proxy, network and client-decoder defects.

If production media access is necessary but not already authorized and safely available, report the limitation and request separate approval.

## 7. Investigation A4 — Backend and reading progress

Trace the actual API contracts and database persistence behavior.

Inspect:

- Book and chapter retrieval.
- Synchronization-map delivery.
- Audio URL generation and refresh.
- Authorization and book-access checks.
- Reading-progress retrieval and persistence.
- User/book/phrase identity relationships.
- Whether reading position and listening position share the same stored state.
- Concurrent or out-of-order progress updates.
- Potential stale-write behavior across tabs, devices or sessions.
- Failure handling when persistence requests are unsuccessful.

Identify whether progress is lost before reaching the backend, rejected by the backend, overwritten by later requests or incorrectly restored by a client.

Cross-device behavior may be investigated as a diagnostic concern. Cross-device synchronization semantics are not newly approved product policy.

Do not modify API contracts or database records.

## 8. Investigation A5 — Web reader

Locate and inspect the actual web reader implementation, associated hooks, components and tests.

Independently verify the previously reported findings:

1. Backward and forward controls use fixed ten-second intervals.
2. The speed selector does not provide 2× playback.
3. Untimed phrase selection may cause a seek to zero.
4. The duration calculation may conceal incorrect media metadata.
5. Debounced progress persistence may lose the most recent position.
6. Audio URL refresh and asynchronous seeking may create synchronization races.

Do not treat these historical findings as automatically confirmed against a changed baseline.

Trace the complete sequence:

User interaction → target phrase → timestamp resolution → media seek → seek completion → active phrase → highlighting → persistence.

Investigate:

- Playback while following the text.
- Paused and playing phrase selection.
- Rapid consecutive seeks.
- Seeking before metadata becomes available.
- Chapter transitions.
- Automatic scrolling.
- Manual scrolling.
- Switching between text-only and hybrid reading.
- Pause, navigation away, reload and reopening.
- Audio loading failures and URL refresh.
- Playback-rate changes.

Identify conflicting state updates, missing event handling, stale closures, incorrect dependencies and inconsistent phrase-resolution logic.

## 9. Investigation A6 — Mobile reader

Inspect the actual mobile reader screen, audio hooks, offline/cache behavior, persistence paths and associated tests.

Independently verify:

1. Backward and forward controls use fifteen-second intervals.
2. Untimed phrase selection can seek to zero.
3. Effective duration is calculated from media duration and synchronization timestamps.
4. Automatic highlighting excludes zero-duration markers, while manual phrase selection may not.
5. Automatic playback progression may not persist reading progress.
6. Cached chapter retrieval may bypass audio URL initialization.

Examine the interaction with PR #72, including the M-D3 audio lifecycle correction.

Distinguish defects on main from proposed fixes in unmerged branches.

Investigate:

- Application backgrounding and foregrounding.
- Reader unmounting and remounting.
- Cached and uncached chapters.
- Native media loading and seeking.
- Audio interruptions.
- Rapid navigation and URL changes.
- Progress persistence while audio is playing.
- Reopening a previously accessed book.
- Differences between mocked native behavior and real-device behavior.

Do not publish mobile builds, trigger EAS builds, issue OTA updates or merge existing mobile PRs.

Where real-device evidence is unavailable, explicitly mark native behavior as unverified.

## 10. Investigation A7 — Cross-platform comparison

Produce a side-by-side analysis of the web and mobile synchronization implementations.

Identify:

- Shared data and backend dependencies.
- Duplicated synchronization algorithms.
- Inconsistent interpretations of the same synchronization map.
- Differences in navigation behavior.
- Differences in progress persistence.
- Differences in handling untimed phrases.
- Differences in media duration and seekability.
- Existing shared utilities that could be reused.

Determine whether a common logical synchronization contract can resolve inconsistencies without introducing additional infrastructure or unnecessary dependencies.

Do not implement a shared library or new abstraction during this checkpoint.

## 11. Required diagnostic test matrix

For each applicable platform, exercise the following scenarios using existing authorized environments and test fixtures:

| ID | Scenario |
|---|---|
| AR-01 | Initial playback from the first narrated phrase |
| AR-02 | Continuous playback and phrase highlighting |
| AR-03 | Select a valid phrase while paused |
| AR-04 | Select a valid phrase while playing |
| AR-05 | Select an untimed heading or separator |
| AR-06 | Select a valid first phrase starting at zero |
| AR-07 | Navigate backward and forward |
| AR-08 | Navigate across chapter boundaries |
| AR-09 | Seek near the middle of the book |
| AR-10 | Seek near the end of the book |
| AR-11 | Change among supported playback speeds |
| AR-12 | Execute rapid consecutive phrase selections |
| AR-13 | Pause and resume |
| AR-14 | Close and reopen the reader |
| AR-15 | Reload or restart the application |
| AR-16 | Switch between text-only and hybrid modes |
| AR-17 | Recover from expired audio access |
| AR-18 | Load cached versus uncached content |
| AR-19 | Handle failed or delayed progress persistence |
| AR-20 | Inspect position consistency across devices |

For each scenario, report:

- Platform and environment.
- Book or fixture identifier.
- Exact source SHA.
- Preconditions.
- Expected behavior.
- Observed behavior.
- Reproduction steps.
- Relevant diagnostic evidence.
- PASS, FAIL, BLOCKED, NOT APPLICABLE or NOT TESTED.
- Suspected or confirmed responsible component.

Do not mark a test PASS merely because an existing automated suite is green.

Do not execute production writes to obtain test evidence.

## 12. Required diagnostic instrumentation

Where feasible, capture the following sequence using existing debugging facilities or temporary, non-production diagnostic harnesses:

- Requested phrase index.
- Resolved start and end timestamps.
- Current chapter.
- Requested media position.
- Actual media position after seeking.
- Raw media duration.
- Synchronization-derived duration.
- Active highlighted phrase index.
- Playback state and speed.
- Relevant loading and seeking events.
- Progress-persistence request and result.
- Restored phrase index after reopening.

Correlate events using timestamps and operation identifiers where practical.

Never expose access tokens, signed audio URLs, private user information or protected book content in committed reports or logs.

Temporary diagnostic artifacts must not alter application behavior or become production source changes.

## 13. Root-cause classification

Classify each finding as one of:

- CONFIRMED CODE DEFECT.
- CONFIRMED RUNTIME DEFECT.
- CONFIRMED DATA DEFECT.
- CONFIRMED PRODUCT CONTRACT MISMATCH.
- SUSPECTED DEFECT — EVIDENCE INCOMPLETE.
- EXISTING LIMITATION.
- NOT REPRODUCED.
- BLOCKED — ACCESS OR ENVIRONMENT REQUIRED.

For each finding provide:

- Unique finding identifier.
- Severity and user impact.
- Affected platforms.
- Exact source files and line references.
- Relevant commit SHA.
- Reproduction evidence.
- Root cause or current hypothesis.
- Proposed correction.
- Expected implementation scope.
- Dependencies and regression risks.
- Estimated relative effort and resource impact.

Do not equate a plausible code defect with a proven explanation of every production symptom.

## 14. Architecture correction proposal — design only

Based on evidence, propose the smallest safe correction sequence.

Consider, without implementing:

- Consistent phrase-to-time resolution.
- Explicit differentiation of valid zero-start intervals and untimed markers.
- Phrase-based navigation across chapters.
- Coordinated seeking and protection against stale seek completion.
- Confirmed playback-position tracking.
- Reliable progress persistence and recovery.
- Correct full-book media duration and seekability.
- Media repackaging only if supported by evidence.
- Reuse of existing text and transcription data.
- Protection of existing highlights, bookmarks and shared quotes.

Identify product decisions required for:

- Selecting an unmatched phrase.
- Counting narratable versus all textual phrases during navigation.
- Preserving separate reading and listening positions.
- Cross-device recovery.
- Behavior when the synchronization map changes.
- Handling unrecoverable media or synchronization errors.

Present options and trade-offs. Do not decide unresolved product policy on behalf of the PO.

## 15. Protected behavior and resource constraints

Preserve all existing accepted protections, including:

- Book ownership and authorization.
- Copyright and rights enforcement.
- User privacy.
- Reader responsiveness.
- Text-only reading.
- Highlights, bookmarks and sharing.
- Reading clubs and session behavior.
- Existing payment-activation safeguards.
- Production/staging isolation.
- Existing protected performance gates, including Q-11 where relevant.

Prioritize reuse of existing infrastructure, test fixtures, media objects and tooling.

No infrastructure expansion or paid processing is authorized.

## 16. Explicitly prohibited actions

This mission does NOT authorize:

- Corrective application source-code changes.
- Changes to production configuration.
- Database migrations.
- Production database writes.
- Book re-ingestion.
- Whisper or transcription reprocessing.
- Synchronization-map regeneration.
- Audio-object replacement.
- New dependencies or services.
- Infrastructure changes.
- Recurring expenditure.
- CI threshold modifications.
- Removal of failing tests or protected acceptance gates.
- Merging or approving existing PRs.
- Pushing to main.
- Deployment, EAS builds or OTA publication.
- Payment activation.

Existing tests may be executed in suitable authorized environments.

Documentation and isolated diagnostic artifacts may be committed only to a dedicated diagnostic branch and Draft PR, consistent with repository governance.

If a prohibited action appears necessary, STOP and request authorization.

## 17. Required deliverables

Publish a dedicated diagnostic report in the appropriate canonical repository location.

The report must contain:

1. Executive summary.
2. Exact repository and environment baseline.
3. Actual end-to-end architecture.
4. Shared versus platform-specific findings.
5. Phrase identity and synchronization-map analysis.
6. Media packaging and seekability evidence.
7. Backend and persistence analysis.
8. Web implementation findings.
9. Mobile implementation findings.
10. Completed diagnostic test matrix.
11. Root-cause register.
12. Existing PR overlap and dependency analysis.
13. Proposed correction sequence.
14. Product decisions required.
15. Unverified assumptions and blockers.
16. Resource and regression risks.
17. Explicit confirmation of scope compliance.

Include reproducible evidence, relevant file references, commit SHAs and sanitized diagnostic outputs.

Prepare a dedicated Draft PR containing the diagnostic report and any authorized supporting diagnostic artifacts.

The PR title must clearly indicate:

**DO NOT MERGE — Audio Reliability P0 — Checkpoint A Diagnostic Report**

Update the mission status according to the repository's established governance framework.

## 18. Mandatory STOP gate

Upon completing the investigation:

- Record the exact final branch and commit SHA.
- Provide the Draft PR URL.
- List all changed files.
- Summarize confirmed findings and outstanding uncertainties.
- Report tests executed and tests not executed.
- Confirm that no corrective implementation, production modifications, merge or deployment occurred.
- Present the recommended next bounded mission.
- Identify the precise decisions required from the Product Owner.

STOP.

Await independent Product Architecture review and explicit Product Owner authorization before proceeding to Checkpoint B or any corrective implementation.

**END OF AUTHORIZED MISSION.**
