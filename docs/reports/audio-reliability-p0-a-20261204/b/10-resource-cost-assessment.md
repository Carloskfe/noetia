# NEM-027 Checkpoint B — 10. Resource and cost assessment

> **Checkpoint B.1 notice (2026-12-04).** §2 (4–6 GB, 140–210 h, ≤ 220 MB scratch, 8–12 GB transfer) is superseded by [`../b1/03`](../b1/03-resource-cost-assessment.md) (PA-B01). The text below is kept unchanged as historical evidence.

Labels: **[R]** measured locally by the agent; **[OP]** operator-reported; **[D]** derived; **UNVERIFIED** with the measurement needed. No infrastructure upgrade is recommended: nothing below shows a need.

## 1. Local measurements [R]

Host: dev VM, 6 vCPU, ffmpeg 8.0.1. Input: the local dev Filipenses object (7,955,456 B, 994 s, 4 concatenated chapters, sha `c0ddf028…`, the same object as Checkpoint A).

| Operation | Wall | CPU (user) | Peak RSS | Result |
|---|---|---|---|---|
| Stream-copy remux (`-c copy -map_metadata -1`) | 0.80 s | 0.10 s | 57 MB | leading Info now 38,050 frames / 7,954,295 B (correct); **4 inner ID3v2 + 4 Info blocks remain** |
| Full decode to null | 1.29 s | 0.67 s | 58 MB | — |
| Decode to PCM + sha256 (both files) | 1.36 s | 0.57 s | 58 MB | PCM sha `77ddac4bbf6eddeb…` identical for source and remux (43,827,934 bytes each) |
| Corrected sync SQL, 1.4 M elements (synthetic) | 30.6 s | 1 CPU | 160 MiB of 512 | `evidence/b/sql-qualification/` |
| P-1 tool, 25-fixture E2E | 2.5 s | 0.4 s | 67 MiB | `evidence/b/audio-e2e/` |

Per audio-second (Filipenses, 64 kb/s): decode ≈ **0.7 ms CPU/s**, remux ≈ **0.1 ms CPU/s** [D]. The frame-level repackager (A2) is I/O-bound like the remux [I] — measure in Checkpoint C.

## 2. Library-level estimates

| Quantity | Estimate | Basis | Status |
|---|---|---|---|
| Total audio bytes (81 records, ≤ 81 distinct objects) | **UNVERIFIED**; plausible range 4–6 GB | four known objects 40–108 MB [OP] | Measure: sum of `objectBytes` in the operator's P-1 JSON files (already held by the operator) or G0-5 `du` |
| Total audio hours | bytes / 8,000 s at 64 kb/s ⇒ ~140–210 h for 4–6 GB | [D] | depends on the line above |
| Full-decode CPU, whole library, one pass | ~350–530 s CPU on the dev VM | 0.7 ms/s × hours [D] | UNVERIFIED on the production CPU; per book ≤ 10 s (largest known 13,505 s × 0.7 ms) |
| Verification passes per book | 3 decodes (source PCM, candidate PCM, duration) + 1 repackage | `04` §2.4 | ⇒ ~4× the line above, still minutes for the library |
| Temporary disk per book | ≤ 2 × object (original + candidate); PCM hashed in a stream, not stored | largest known 108 MB ⇒ ≤ ~220 MB | bounded |
| Memory per book | ffmpeg ~60 MB; frame walker streaming (target ≤ 64 MiB) | [R] ffmpeg; walker [I] | measure in C |
| Storage during coexistence | + (sum of repackaged objects) until originals retire; repackaged ≈ source − inner tags (~0.01 %) | [R] remux size 7,954,339 vs 7,955,456 | needs G0-5 free space; retire in waves if tight |
| Network (processing on the dev VM) | download + upload ≈ 2 × library ≈ 8–12 GB over the server's 600 Mbit/s link | CLAUDE.md server specs | Alternative: process inside the server's docker network ⇒ ~0 external transfer, but uses production CPU (api limit 1 CPU; storage container at 64 % of its 256 MiB limit at rest [OP]) — recommend the dev VM, one book at a time |
| Aligner v2 CPU | banded DP O(n·band); Marianela ≈ 60 k tokens | — | **UNVERIFIED** — benchmark in Checkpoint D on local Marianela/Crimen y Castigo transcripts (largest: Crimen 15,582 cues) |
| Whisper | only R-F (Call of the Wild, ≈ 3.4 h at 64 kb/s [D]) and Acts chapters 4…n (≈ 2 h [D]) | existing free Colab T4 workflow (`scripts/whisper-colab.ipynb`) | GPU time UNVERIFIED; **no paid service** proposed |
| Production DB cost of activation | 2 row updates per book | — | negligible |

## 3. Money

No new services, licences or infrastructure. Costs are operator time (G0 session, per-book approvals, S7 spot checks ≈ 10 min per pilot book) and Colab free tier.

## 4. Separate maintenance item (outside NEM-027)

**M-1 (= A.1 X-5 / R-13):** AWS SDK v3 prints `NodeVersionSupportWarning`; SDK releases from January 2027 require Node ≥ 22, while the production API image is Node 20 (`services/api/Dockerfile` `node:20-alpine`). Recorded for the PO as a separate maintenance mission; not addressed here.
