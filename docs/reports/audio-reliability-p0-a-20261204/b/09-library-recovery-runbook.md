# NEM-027 Checkpoint B — 9. Controlled library recovery and rollback runbook

> **Checkpoint B.1 notice (2026-12-04).** §1 G6–G8 and the temporary-storage sentence, §2 (G0 list, P-6, P-7) and §5 are superseded by [`../b1/05`](../b1/05-asset-map-activation-compatibility.md), [`../b1/09`](../b1/09-g0-runbook.md) and [`../b1/03`](../b1/03-resource-cost-assessment.md) (PA-B01, PA-B03, brief §10). The text below is kept unchanged as historical evidence.

**DESIGN ONLY — NOTHING HERE IS AUTHORIZED.** Every stage needs explicit PO authorization naming it; production read-only checks (G0) follow the D-8 pattern (PA-qualified tools, PO/PA operator, no agent production access). Bulk recovery is not authorized by Checkpoint B. Command conventions for any production session: `diagnostic-followups.md` §3 (pipefail, printed `PIPESTATUS`, single-line commands).

## 1. Stage overview (per book, sequential)

| Stage | Brief §6 step | Action | Writes | Restart / idempotency |
|---|---|---|---|---|
| G0 | 1 | Read-only identity and inventory checks (§2) | none | repeatable |
| G1 | 2 | Copy original object to the processing host; frame walk; decoded duration; manifest | temp only | keyed by source sha256; re-run overwrites temp |
| G2 | 3 | Repackage (A2, fallback A1); equivalence checks (`04` §2.4) | temp only | deterministic output; same input ⇒ same sha |
| G3 | 4 | Locate transcript artifacts; verify they belong to this asset (duration, language, anchors); re-merge with asset chapter boundaries | repo-local temp | deterministic |
| G4 | 5 | Aligner v2 against the **frozen** active phrase list; timestamps only | temp map candidate | deterministic |
| G5 | 6 | Validators A-*, M-*, C-1 together (`08` §2); S7 human check | report only | repeatable |
| G6 | 7 | Upload candidate asset to a new key (no overwrite) | storage: new object | key = content hash ⇒ re-upload is a no-op |
| G7 | 7 | Activation transaction (`08` §3) after PO go per book (or per approved batch) | DB: 1 book row + 1 map row | guarded by expected old key/`mapVersion` (compare-and-set) |
| G8 | 8 | Observation window; then retire the original object | storage delete only after window | — |

Originals are never modified. Temporary storage holds at most one book's original + candidate (≤ ~220 MB for the largest measured object, `10` §2) and is deleted after G6 or on rejection.

## 2. G0 — read-only identity and inventory checks

| ID | Check | Method (read-only) | Decides |
|---|---|---|---|
| G0-1 | Asset inventory | `SELECT id, title, language, "audioStreamKey" IS NULL, "uploadedById" IS NOT NULL` for published books + key fingerprint (sha256 prefix, as P-1) — titles are not secret | duplicates, null keys |
| **P-6** | The 3 null-key books | same query filtered `"audioStreamKey" IS NULL`, plus `"audioFileKey"` shape and catalogue match | intentionally text-only (author upload without audio) vs **missing audio** (failed migration) |
| G0-2 | Content identity of Ephesians/Philippians (and Exodus vs Genesis-en) | bounded: (a) object size + ETag; (b) sha256 of the first and last 1 MiB via two Range GETs each (≤ 4 MiB transfer per pair); (c) only if (a)+(b) equal, full streaming sha256 off-peak | byte identity (brief: identical metadata ≠ identical content) |
| G0-3 | Genesis / Génesis narration language | decode a 30 s sample at 10 %, 50 %, 90 % of the shared object (Range GETs, ~240 KB each at 64 kb/s) on a **non-production host**; compare against both committed transcripts at the same offsets (word containment) | which edition's record is wrong |
| G0-4 | Full qualified sync SQL (corrected) | `prod-readonly-syncmap-stats.sql` (sha `f0779542…`), ≈ 5–6 s | overlaps/gaps/unmatched baselines; which 2 maps lack regressions |
| **P-7** | Dependants per book | counts only: `reading_progress`, `fragments` with indices, `club_discussions`, `club_sessions` grouped by book | blast radius for identity-changing repairs (Acts) |
| G0-5 | Storage headroom | `df -h` of the MinIO volume, `du` of the `audio` bucket path | whether versions can coexist (`10` §2) |

## 3. Per-book recovery classes

| Class | Books (from evidence) | Path |
|---|---|---|
| R-A Packaging only, transcript reusable | Most of the 80 suspect records whose transcript matches the asset (e.g. Filipenses, Marianela, Crimen y Castigo, Don Quijote I) | G1→G7. Timeline unchanged in principle; G3/G4 re-time to remove F30/F31 at the same time (one activation) |
| R-B Sync only | James (packaging consistent; 5 regressions, 55 overlaps [OP]) | G3→G5, G7 map-only (asset unchanged) |
| R-C Wrong/shared asset (F24) | Genesis (en) / Génesis (es) | G0-3 decides. Correct edition keeps the object (repackaged as R-A). Wrong edition: per-book chapter files from its own LibriVox item — **network download** (exception to "reuse") — then R-A; its existing English transcript (`genesis-kjv.merged.vtt`, per-chapter files) is reused if G3 confirms it matches the downloaded recording |
| R-D Multi-book asset (F25) | Ephesians, Philippians; Exodus and Genesis-en if confirmed | Preferred: **split the existing object** at the chapter boundaries found by the frame walk, keeping only the book's chapter files (identified by transcript anchors) — no network. Fallback: per-book download. Then R-A. Existing per-book transcripts (`Ephesians/`, `Philippians/`, `Exodus/`) are then on the matching timeline |
| R-E Text stub + partial transcript (F26, F27) | Acts | Two separately authorized steps: (1) **identity change**: ingest the correct page (`Bible (King James)/Acts of the Apostles`, verify not a redirect) → new phrase list → reconciliation of the few dependants (P-7) under a PO-approved design (`07` §6); (2) transcribe chapter files 4…n (Colab, existing notebook), merge with asset boundaries, align, validate. Until then: PP-2 policy |
| R-F No transcript (F29) | The Call of the Wild | Whisper (Colab T4, existing `scripts/whisper-colab.ipynb`) on its chapter files — the **only** first-time transcription in scope; then R-A. Phrase list exists (1,478) and is preserved |
| R-G No audio (F34) | 3 null-key books | P-6 decides: intentionally text-only → no action; missing audio → R-A from source (migration retry) |

**Not all books need Whisper.** Whisper is required only for R-F and the missing part of R-E (and conditionally for R-C/R-D if G3 rejects the reuse).

## 4. Order and batching (proposed)

1. G0 (all books, read-only, one session).
2. Pilot: **Filipenses** (R-A, short, reproduced in A) → **James** (R-B) → **Marianela** (R-A, long, current pipeline).
3. Content-identity repairs: Ephesians/Philippians (R-D), Genesis pair (R-C) — highest user-visible severity (wrong audio).
4. Remaining R-A books in batches of ≤ 5 per activation window, shortest first.
5. Acts (R-E) and Call of the Wild (R-F) after their separate authorizations.

## 5. Rollback

| Level | Trigger | Action | Time |
|---|---|---|---|
| Book | any post-activation smoke failure, user report, Σ1/Σ3 spike | revert transaction (previous key + previous timestamps from the map manifest) | minutes; no data loss (identity unchanged, positions are indices) |
| Batch | > 1 book reverted in a batch | stop the batch; revert all books of the batch | minutes |
| Program | systematic failure (e.g. Safari regression found at F) | stop G; keep originals; root-cause review | — |

Originals are retired only after an observation window (proposal: 14 days, PO choice) with zero reverts. Cached client maps are invalidated by `mapVersion`/ETag (`06` §3).

## 6. Cleanup and safety

- Temp directory per book under the processing host's scratch path; deleted on success or rejection; the run journal (JSON lines: book, stage, input/output sha, result) is kept.
- No pasted multi-line commands on the server (CLAUDE.md); tools are copied by `scp` with sha256 verification (A.1 runbook §1 pattern).
- Production writes only in G6/G7, each with a pre-write `SELECT` count and a compare-and-set guard.
