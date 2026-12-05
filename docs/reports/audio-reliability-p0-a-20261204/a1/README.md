# NEM-027 Audio Reliability P0 — Checkpoint A.1 report
## Diagnostic qualification and product-contract consolidation

| | |
|---|---|
| **Mission** | **NEM-027** — Audio Reliability P0 ([mission record](../../../engineering-missions/IN-PROGRESS/NEM-027-Audio-Reliability-P0.md)) |
| **Checkpoint** | A.1 — brief archived verbatim: [`mission-brief-a1.md`](mission-brief-a1.md) |
| **Authority** | Product Owner, 2026-12-04 (decisions D-0…D-9: [PO approval record](../../../engineering-missions/IN-PROGRESS/PO-APPROVAL-NEM-027-2026-12-04.md)) |
| **Classification** | Governance, diagnostic tooling and design only |
| **Status** | **REVIEW** — STOP for independent Product Architecture review. PA acceptance is **not** declared |
| **Branch / PR** | `docs/audio-reliability-p0-a-20261204`, Draft PR #98 (base: content-free ref `docs/audio-reliability-p0-a-base-20261204` = `8f2f294`, deliberately **not** `main`) |
| **Baseline** | `main` = `8f2f294378a8cdc7472f2849ce533981605fcb01`; PR #98 head before A.1 = `213e7fc6172a3f35556131ba0e51d1b92ac0b6ba` (both re-verified 2026-12-04, unchanged) |
| **Report date** | 2026-12-04 |

Labels: **[APPROVED]** PO decision · **[PROPOSED]** design awaiting review · **[R]** executed and reproducible locally (evidence cited) · **[O]** observation of this run · **[FUTURE]** later, separately authorized work.

---

## 1. Summary

1. **Governance.**
   - NEM-027 re-verified as free: no other use on any remote branch, PR or issue.
   - Mission record created in `docs/engineering-missions/IN-PROGRESS/`.
   - D-0…D-9 recorded as an **unnumbered** PO approval record, following the NEM-025/026 precedent. No `PO-###` was self-assigned (PO-053 is the highest in use).
   - The Checkpoint A report and evidence are untouched.
   - The Checkpoint A tool versions are preserved byte-for-byte in `harness/checkpoint-a-original/`.
2. **Product contract revised** [PROPOSED] ([product-contract.md](product-contract.md)):
   - a five-quantity timeline model replacing `max(media, sync)` (PA-A01);
   - a resolution model separating structural validity, semantic accuracy, runtime resolution and canonical-order navigation, with deterministic overlap/gap/invalid rules (PA-A02);
   - D-3 state transitions, D-4 options, D-5 gate classes and D-6 recovery bounds;
   - 10 boundary proposals, **not** approved, listed for the PO.
3. **P-2 SQL corrected and qualified** [R].
   - 9 defects fixed. Two go beyond the PA's list: `index_equals_position` reported true despite missing indices, and a timeout at scale.
   - **15/15 maps PASS on 42 columns** (production schema + non-production variant, all 11 PA fixture classes).
   - Read-only proven. 1.4 M elements in 24 s.
   - The original's duplicate bug is visible in the Checkpoint A evidence itself (index-less map: `dup_index=15`).
4. **P-1 audio tool hardened and qualified** [R].
   - **25/25 fixtures PASS end-to-end** (all 11 PA classes plus extras) in a `node:20-alpine`, flat-`npm` api image against a fake S3 server and a disposable DB on an internal-only network.
   - Bounded: ≤ 131 KiB and ≤ 3 requests per object, 64–68 MiB RSS, default sample of 5.
   - Leak scan PASS. Production-shaped invocation verified on the local dev api container.
   - The original tool, on the same inputs: false positives (11b/11c), a crash (05c), a missed header (12), a full 40 MB download when Range was ignored (07), and a hang with no timeout (09).
5. **P-4 storage-key-shape SQL** (new, counts only) qualified [R] after fixing one regex defect found by its own fixture.
6. **Production runbook P-1…P-5** ([production-runbook.md](production-runbook.md)). Every command is single-line, with location, prerequisites, resources, expected output, bound, interpretation and STOP conditions. Scripts are supplied by `scp` plus sha256 check into `/root/nem027-a1`, never into the checkout. P-5 is classified **not read-only** (separate approval, test account).
7. **B-2 dry-run protocol** (E1–E9, sample rules, rollback) and **dependency map** delivered. Only #64 is a prerequisite, and only for PRs targeting `main`. The mobile chain is convenient, not required.
8. **Nothing executed on production. No application file changed.**

## 2. Deliverables (brief §7)

| # | Deliverable | Location |
|---|---|---|
| 1 | Canonical NEM-027 mission record | [`docs/engineering-missions/IN-PROGRESS/NEM-027-Audio-Reliability-P0.md`](../../../engineering-missions/IN-PROGRESS/NEM-027-Audio-Reliability-P0.md) |
| 2 | PO decision records D-0…D-9 | [`docs/engineering-missions/IN-PROGRESS/PO-APPROVAL-NEM-027-2026-12-04.md`](../../../engineering-missions/IN-PROGRESS/PO-APPROVAL-NEM-027-2026-12-04.md) |
| 3 | Revised product contract | [`product-contract.md`](product-contract.md) |
| 4 | PA finding register PA-A01…A06 | [`pa-findings-register.md`](pa-findings-register.md) |
| 5 | Corrected SQL diagnostic | [`../harness/prod-readonly-syncmap-stats.sql`](../harness/prod-readonly-syncmap-stats.sql) (+ new [`prod-readonly-syncmap-presize.sql`](../harness/prod-readonly-syncmap-presize.sql)) |
| 6 | Hardened audio-header diagnostic | [`../harness/prod-readonly-audio-header-check.js`](../harness/prod-readonly-audio-header-check.js) |
| 7 | Fixtures + qualification evidence | [`diagnostic-qualification.md`](diagnostic-qualification.md); [`../harness/qualification/`](../harness/qualification/); [`../evidence/a1/`](../evidence/a1/) |
| 8 | Production runbook P-1…P-5 | [`production-runbook.md`](production-runbook.md) (+ new [`prod-readonly-storage-key-shape.sql`](../harness/prod-readonly-storage-key-shape.sql) for P-4) |
| 9 | Future media dry-run protocol | [`b2-media-dry-run-protocol.md`](b2-media-dry-run-protocol.md) |
| 10 | Dependency map | [`dependency-map.md`](dependency-map.md) |
| 11 | Remaining decisions and risks | [`open-decisions-and-risks.md`](open-decisions-and-risks.md) |
| 12 | Final commit SHA + changed files | §11 below (file list). The SHA is in the PR #98 completion comment, because a commit cannot contain its own SHA |

## 3. Baseline and governance checks (brief §2)

| Check | Result |
|---|---|
| `main` | `8f2f294` — unchanged since the PA-reviewed baseline |
| PR #98 | Open, **Draft**; head `213e7fc`; base `docs/audio-reliability-p0-a-base-20261204` = `8f2f294` |
| NEM-027 availability | Only occurrence on any remote branch: PR #98's own README (as a candidate). No PR or issue uses it. **Available** |
| Conflicting work | No open PR newer than #98. Overlaps are listed in the dependency map |
| Governance read | `docs/engineering-missions/README.md`, `MISSION-TEMPLATE.md`, `CLAUDE.md`; PO record conventions (`PO-APPROVAL-NEM-025-026-2026-11-22.md` "unnumbered" rule; `PO-053` highest number) |
| Precaution kept | PR #98 is not retargeted to `main` (CI E2E defaults to production until #64) |

No material baseline change → no STOP required.

## 4. Approved requirements vs proposed design vs executed diagnostics vs future work

| Category | Content |
|---|---|
| **Approved** (PO) | D-0…D-9 exactly as recorded in the PO approval record |
| **Proposed** (needs PA, some PO) | Product contract §2–§7; boundary proposals BP-1…BP-10; D-4 recommendation O-2; runbook procedures |
| **Executed in A.1 (local only)** | SQL fixture qualification; scale probe; audio E2E qualification R1–R7; original-tool comparison; P-4 SQL qualification; read-only compatibility runs on the local dev DB and api container |
| **Future** (separately authorized) | B-0 (P-1…P-5 on production), B-1…B-4, the B-2 dry run, any media replacement, migrations, API changes |

## 5. Qualification results (detail: [diagnostic-qualification.md](diagnostic-qualification.md))

| Tool | Cases | Result | Notable |
|---|---|---|---|
| P-2 SQL | 15 maps × 42 columns, 2 schemas; read-only; bounded sample; scale | **All PASS** [R] | Original aborts on malformed values; F02 `dup_index=2`, `index_equals_position=t` (both wrong) |
| P-1 audio | 25 fixtures; 10 operational runs | **All PASS** [R]; leak scan PASS | Tool reads 0 bytes when Range is ignored (original: 40,481,114); timeout bounded (original hangs) |
| P-4 SQL | 10 synthetic books → 14 category rows | **PASS** on the 2nd run [R] | 1st run found an `s3://` regex defect (fixed) and one expected-file miscount (corrected, recorded) |

## 6. Remaining limitations

1. Production data, media and versions are not observed; that is B-0.
2. Production api package versions float (no lockfile in the production image stage). Qualified on client-s3 3.1090.0 / pg 8.22.0.
3. P-1 cannot detect a concatenation whose first chapter lacks an Info header (`indeterminate`).
4. P-3 provenance is evidence-based (build times + code markers); no image label exists.
5. Safari, iOS and Android remain unverified (WebKit-GTK ≠ Safari).
6. The P-2 cost on production hardware is extrapolated (presize + sample steps bound it).

## 7. Proposed production verification sequence (after PA review and PO instruction)

1. **P-3** version evidence (seconds; read-only).
2. **P-4** storage-key shape (< 1 s; read-only).
3. **P-2** presize → `map_limit=5` sample → full (bounded 60 s; read-only).
4. **P-1** api memory pre-check → 3-book representative sample (ids taken from P-2) → batches of 25 (read-only; ≤ 131 KiB per object).
5. **P-5** device observations, only with separate approval and a dedicated test account (writes test-account progress).
6. Results returned to PA via a PR #98 comment, then the Checkpoint B scope decision.

## 8. Security, privacy and sanitization

- No tool prints keys, URLs, credentials or environment values. Storage keys appear only as 12-hex sha256 fingerprints. Errors are reduced to fixed codes.
- SQL outputs contain titles, ids and counts; never phrase text or user data.
- Fixture media (generated tones + a public-domain LibriVox local copy) is **not committed**; only its sha256 manifest is.
- Credentials used in qualification are fake sentinels, and the leak scan checks for them.

## 9. Resources used by A.1 (local VM)

One container at a time:
- postgres 512 MiB cap;
- api image 256 MiB cap;
- tool RSS ≤ 68 MiB.

Peak host use stayed within the VM limits. No paid services, no new dependencies, no infrastructure.

## 10. Acceptance-gate self-check (brief §9). Not a PA verdict

| Gate item | Status |
|---|---|
| NEM-027 and all decisions recorded | Done (mission record + PO approval record) |
| No unapproved decision shown as approved | Done: boundary items are labelled PROPOSAL / PROPOSED throughout |
| PA-A01…A06 dispositions | Done ([register](pa-findings-register.md)) |
| Tools corrected and locally qualified | Done (§5) |
| Synthetic cases with explicit expected and actual | Done (expectation files written before runs; tables in the qualification doc) |
| Runbook bounded, reproducible, classified | Done (P-5 marked not read-only) |
| No application source / production state changed | Done: `git diff 8f2f294 -- services infra .github docker-compose*.yml nginx` is empty; no production access |
| PR #98 still Draft | Done |

## 11. Changed files (A.1 commit vs `213e7fc`)

```
A  docs/engineering-missions/IN-PROGRESS/NEM-027-Audio-Reliability-P0.md
A  docs/engineering-missions/IN-PROGRESS/PO-APPROVAL-NEM-027-2026-12-04.md
A  docs/reports/audio-reliability-p0-a-20261204/a1/*                    (README, mission brief, contract, register, qualification, runbook, B-2 protocol, dependency map, decisions/risks)
M  docs/reports/audio-reliability-p0-a-20261204/harness/prod-readonly-syncmap-stats.sql       (corrected)
M  docs/reports/audio-reliability-p0-a-20261204/harness/prod-readonly-audio-header-check.js   (hardened)
M  docs/reports/audio-reliability-p0-a-20261204/harness/README.md                             (A.1 addendum appended; Checkpoint A rows unchanged)
A  docs/reports/audio-reliability-p0-a-20261204/harness/prod-readonly-syncmap-presize.sql
A  docs/reports/audio-reliability-p0-a-20261204/harness/prod-readonly-storage-key-shape.sql
A  docs/reports/audio-reliability-p0-a-20261204/harness/checkpoint-a-original/*             (byte-identical copies of the 213e7fc tools)
A  docs/reports/audio-reliability-p0-a-20261204/harness/qualification/{syncmap,audio,storage-key}/*
A  docs/reports/audio-reliability-p0-a-20261204/evidence/a1/*
```

The exact list is in the PR completion comment (`git diff --name-status 213e7fc..HEAD`).

## 12. Scope compliance

- **No** application source, migration, API contract, CI/CD, infrastructure, compose or dependency change.
- **No** production access or execution, media replacement, Whisper, re-ingestion or map regeneration.
- **No** EAS/OTA or payments.
- **No** other PR touched.
- **No** push to `main`, merge or deploy.
- Local-only actions:
  - read-only SELECTs on the local dev DB;
  - one read-only GET of the local dev Filipenses object (same object as Checkpoint A);
  - disposable containers and networks, all removed.
- PR #98 remains **Draft**, base unchanged.

**STOP — awaiting independent Product Architecture review.** No production verification, Checkpoint B, implementation, merge or deployment without the applicable review and an explicit PO instruction.
