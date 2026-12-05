# NEM-027 Checkpoint B.1 — 3. Corrected resource and cost assessment (PA-B01)

> **G0 notice (2026-12-04).** Measured G0-4 values supersede the backup-count and filesystem assumptions here: retention is age-based (6 archives exist), MinIO and backups share the root filesystem, and the per-wave bound is recalculated in [`../g0/README.md`](../g0/README.md) §2. The text below is kept unchanged.

**Supersedes** [`../b/10-resource-cost-assessment.md`](../b/10-resource-cost-assessment.md) §2 (the unsupported 4–6 GB library estimate, 140–210 h, ≤ 220 MB scratch space, 8–12 GB transfer). B §1 local measurements and §3–§4 stay valid. Labels as in [`02`](02-production-evidence-corrected.md) §0. Units: **GB = 10⁹ bytes, GiB = 2³⁰ bytes, MB = 10⁶, MiB = 2²⁰**.

**No infrastructure upgrade is recommended.** Nothing measured so far shows a need. The figures below define gates that use measured free space (G0-4) to decide batch sizes.

## 1. Inputs

| Input | Value | Label |
|---|---:|---|
| Total referenced audio bytes (81 records) | 13,122,583,099 B = 13.12 GB = 12.22 GiB | [PD] |
| After key-fingerprint deduplication | 13,014,543,419 B = 13.01 GB = 12.12 GiB | [PD] — **not** a verified unique-content total |
| Largest object (Don Quijote — Vol. II) | 636,932,545 B = 636.9 MB = 607.4 MiB | [PD] |
| Crimen y Castigo / Marianela | 612,097,686 B / 173,724,702 B | [PD] |
| Bitrate of the first frame, all records | 64 kb/s, MPEG-2 Layer III, 22.05 or 24 kHz | [PD]; sample rate from frame size [AR] |
| Decode CPU per audio second (Filipenses, dev VM, ffmpeg 8.0.1) | 0.67 ms user CPU; remux 0.10 ms; RSS 57–58 MB | [AR] `../b/10` §1 |
| Identity walk (B.1 tool) | 0.73 s user CPU and 77 MiB RSS for 8.2 MB of objects | [AR] `../evidence/b1/identity-e2e/` |
| Processing host free disk (dev VM, `/home`) | 36,005,392,384 B = 36.0 GB = 33.5 GiB of 144.2 GB | [AR] `df -B1`, 2026-12-04 |
| Production disk | 400 GB SSD (spec); **free space and MinIO volume usage unknown** | spec in CLAUDE.md; free [UV] → G0-4 |
| MinIO backup | weekly `tar czf` of the whole `noetia_minio_data` volume; retention `find -mtime +28` (up to 5 archives on disk); archive ≈ 12.8 GB on 2026-10-28; offsite copies never pruned | [SC] `infra/server/backup-minio.sh:2-32`; size from `docs/operations/offsite-backups.md:101,378` |

## 2. Audio hours and processing time

`seconds ≈ bytes / 8,000` at 64 kb/s. The estimator agrees with map and transcript ends within 0.14 % for Crimen y Castigo and Marianela ([`02`](02-production-evidence-corrected.md) §5).

| Quantity | Value | Basis |
|---|---:|---|
| Audio, referenced | ≈ 1,640,323 s ≈ **455.6 h** | [AR] |
| Audio, after key dedup | ≈ 1,626,818 s ≈ **451.9 h** | [AR] |
| Largest object | ≈ 79,617 s ≈ **22.1 h** | [AR] |
| One full decode of the library | ≈ 1,090 s CPU ≈ 18 min | 0.67 ms/s × 1,626,818 s [AR]; linear extrapolation from a 994 s object [H] |
| Stream-copy remux of the library (A1) | ≈ 163 s CPU | 0.10 ms/s [AR, H] |
| Per-book G verification (3 decodes + 1 repackage), whole library | ≈ 3,433 s CPU ≈ 57 min | [AR, H] |
| Same, largest book | ≈ 168 s CPU ≈ 2.8 min | [AR, H] |
| Checkpoint C comparative run on the largest book (A1 + A2 + ≥ 3 decodes, plus browser probes) | ≈ 5 min CPU + probe time | [H]; measured in C |
| Identity walk (G0-2) on Ephesians + Philippians (2 × 40.6 MB) | ≈ 7 s CPU, ≈ 77 MiB RSS | scaled from 0.73 s / 8.2 MB [AR, H] |
| Aligner v2 CPU | [UV] | Benchmark in Checkpoint D (unchanged from B) |

Wall time is dominated by transfer (§4), not CPU. All CPU figures are dev-VM extrapolations and must be re-measured on the largest object in Checkpoint C (`07` §6, criterion Q-13).

## 3. Temporary storage on the processing host

### 3.1 Per-book working set, largest object

| Component | Checkpoint G (one candidate) | Checkpoint C comparison (A1 and A2) | Note |
|---|---:|---:|---|
| Original asset | 636.9 MB | 636.9 MB | kept until the run ends |
| Candidate asset(s) | 636.9 MB | 1,273.9 MB | repackaging removes only tags and Info frames (~0.01 %, `../b/10` §1 [AR]), so candidate ≈ original |
| Decoded PCM | **0** (streamed into hashes) | 0 | If ever materialised: 22.05 kHz mono s16 = 44,100 B/s → ≈ 3.51 GB for the largest book [AR]. The protocol forbids storing it; segmented digests (below) replace it |
| Segmented PCM digests (one SHA-256 per second, per decoder) | ≈ 2.5 MB | ≈ 10 MB | 79,617 × 32 B per stream [AR] |
| Manifests, chapter tables, journal, probe logs | < 10 MB | < 20 MB | — |
| **Working set W** | **≈ 1.29 GB (1.20 GiB)** | **≈ 1.94 GB (1.81 GiB)** | — |

The brief's "≈ 1.27 GB for original + candidate" is reproduced: 2 × 636.9 MB = 1.274 GB [AR].

### 3.2 Processing-host preflight gate (per book, before download)

```
required_free_host = 2 × W + R_host        with R_host = 2 GiB (OS, logs, tools)
```

| Run | W | Required free | Dev VM free [AR] | Margin |
|---|---:|---:|---:|---:|
| G, largest book | 1.29 GB | 4.73 GB (4.40 GiB) | 36.0 GB | ≈ 7.6× |
| C comparison, largest book | 1.94 GB | 6.03 GB (5.62 GiB) | 36.0 GB | ≈ 6.0× |

The factor 2 covers a crashed run leaving its files plus the retry. The gate is checked by the tool (`df -B1` on the scratch path) before each book, and **STOP** if it fails. Processing is sequential, one book at a time. A run deletes its candidate only after upload verification (G6) or rejection, and the original after the run.

## 4. Network transfer

| Scenario | Bytes | 50 Mbit/s | 100 Mbit/s | 300 Mbit/s |
|---|---:|---:|---:|---:|
| Full library download + upload (key-dedup) | 26.03 GB (24.24 GiB) | ≈ 69 min | ≈ 35 min | ≈ 12 min |
| Largest book down + up | 1.27 GB | ≈ 3.4 min | ≈ 1.7 min | ≈ 34 s |
| Checkpoint C: largest + 4 representative objects (down only) | ≈ 1.5 GB | ≈ 4 min | ≈ 2 min | ≈ 40 s |
| G0-2 identity walk (Eph + Phil, inside the server) | ≈ 81 MB internal, 0 external | — | — | — |
| G0-3 listening samples (≤ 12 × 240 KB to the operator host) | ≤ 2.9 MB | — | — | — |

[AR] arithmetic; the server link is 600 Mbit/s (spec); **the processing host's bandwidth and any ISP data cap are [UV]**. The agent has no production access, so any transfer to the dev VM is operator-driven (e.g. one object at a time). The transfer mechanism and the processing location are decided at the G authorization (`10` §1 G-prep, PO-B1-11). Options: (T1) operator transfers each object to the processing host; (T2) a transient container on the server, outside the API container, with ~0 external transfer but production CPU and disk use (an operational change that needs its own authorization); (T3) the operator's own machine. **The production API container is excluded for any repackaging, decoding or full-library work** (PA-B01 / brief §10).

## 5. Production storage: coexistence, rollback and backups

### 5.1 Coexistence peak

Candidates are uploaded under new content-addressed keys, and originals are never overwritten (`05`). If every candidate coexisted with every original:

| Component | Bytes |
|---|---:|
| Originals (key-dedup) | 13.01 GB |
| Repackaged candidates (≈ same size) | ≈ 13.01 GB |
| Re-sourced replacements, e.g. a correct English Genesis (≈ 14,481.6 s → ≈ 115.9 MB [AR]) | ≈ 0.1–0.5 GB [H] |
| Split candidates for Ephesians / Philippians (≈ 11.7 / 8.7 MB vs 40.6 MB originals [AR]) | negligible |
| **Peak audio footprint** | **≈ 26.2–26.5 GB (≈ 24.4–24.7 GiB)** |

### 5.2 Backup amplification (not considered in Checkpoint B)

Each weekly MinIO archive tars the whole volume [SC]. During coexistence, each archive grows from ≈ 12.8 GB to ≈ 26 GB [AR]. Up to 5 archives can be on disk at once (`-mtime +28` runs after the new archive is written) [SC], plus the archive being written:

| State | Server `/opt/backups/minio` | Offsite host (per new archive, never pruned) |
|---|---:|---:|
| Today | ≤ 5 × 12.8 ≈ 64 GB [AR] | +12.8 GB per copy |
| Full coexistence, steady state | ≤ 5 × 26 ≈ 130 GB [AR] | +26 GB per copy |

This is the largest storage effect of recovery. It must be in the gate, and it argues for **waves** that retire originals as soon as their conditions are met (§6). Whether `/opt/backups` and the MinIO volume share a filesystem is [UV] → G0-4.

### 5.3 Rollback storage

Rollback is a pointer revert to the original key (`05` §5). It needs the original object **in MinIO**: backups are not a rollback path (weekly, whole-volume, no tested isolated restore per `offsite-backups.md:20,380`). Originals stay until **all** retirement conditions of `05` §6 hold, including the PO observation window (PO-B10), the legacy-client compatibility window and presigned-URL expiry. Rollback storage therefore equals the bytes of every activated-but-unretired original.

## 6. Production preflight gate and wave sizing

Measured by G0-4 before the first wave, and re-measured (same read-only commands) before every wave:

| Symbol | Meaning |
|---|---|
| `F_vol` | free bytes on the filesystem holding the MinIO volume |
| `F_bak` | free bytes on the filesystem holding `/opt/backups` (same as `F_vol` if shared) |
| `S_vol` | size of that filesystem |
| `A_w` | Σ candidate bytes uploaded in wave *w* |
| `U` | Σ originals activated in earlier waves but not yet retired (already on disk; no new bytes) |
| `Arch` | current MinIO archive size (latest archive) |

**Gate (per wave, all must hold):**

1. `F_vol − A_w ≥ R_vol`, with `R_vol = max(10 % × S_vol, 20 GiB)` (proposal; PO-B1-10).
2. **Backup growth:** `F_bak − (A_w + backup_growth_w) ≥ R_vol` (counted once if shared), where `backup_growth_w = 6 × A_w` covers up to 5 retained archives plus the one being written, each larger by `A_w`.
3. **Processing host:** §3.2 for the largest book of the wave.

**Wave size:** take the remaining books in the planned order (`10` §4) while gate 1–3 hold. **There is no fixed book count.** A space-bounded wave can also be capped by the PO's review capacity (books whose activation the PO can supervise in one window; PO-B1-10). Example [H, pending G0-4]: if `S_vol` = 400 GB with 250 GB free and a shared backup filesystem, gate 2 limits a wave to `A_w ≤ (250 GB − 40 GB) / 7 ≈ 30 GB`, so the whole library (13 GB) fits in one wave by space. Review capacity, not space, would then size the waves. With 60 GB free, waves are limited to ≈ 2.9 GB (≈ 4–30 books depending on size).

**Retirement before the next wave** reduces `U`, and from the next archive on, the archive size. That is why the dependency matrix (`10`) interleaves retirement with later waves instead of retiring everything at the end.

## 7. Memory and CPU on production (diagnostics only)

| Diagnostic (G0) | Where | Peak memory | CPU | Bound |
|---|---|---|---|---|
| G0-1, G0-2 step 1, G0-5 SQL | db container | negligible (local 0.14–0.37 s wall [AR]) | < 1 s | statement_timeout 15–30 s |
| G0-2 step 2 identity walk | api container, streaming | tool RSS ≤ ~80 MiB [AR 77 MiB]; in-run sampler STOP at 380 MiB container | ≈ 7 s for 81 MB [AR, H] | `--max-bytes-total` 134,217,728 |
| G0-3 sample emit | api container | as above | negligible | ≤ 524,288 B per call |
| G0-6 corrected sync SQL (conditional) | db container | ≤ 160 MiB local scale test [AR] | ≈ 5–6 s [AR, H] | 60 s |

## 8. Money

No new services, licences, dependencies or infrastructure. Costs are operator time (G0 ≈ 1 supervised session; per-wave activation supervision; S7 listening checks) and, only if the PO approves sampled ASR (`08` §5), CPU minutes on a non-production host with an already-installed free model.

## 9. Separate maintenance items (outside NEM-027, unchanged)

- **M-1** Node 20 → 22 for the AWS SDK v3 support window (production API image `node:20-alpine`). The SDK warning appears in every local tool run (`../evidence/b1/identity-e2e/*.stderr`).
- **X-B1** Persona computation queries snake_case columns that do not exist (`persona-computer.service.ts:242-249`).
