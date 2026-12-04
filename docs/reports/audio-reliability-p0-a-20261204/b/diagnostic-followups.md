# NEM-027 Checkpoint B — Diagnostic qualification follow-ups (PA-A1-01 … PA-A1-05)

> **Checkpoint B.1 notice (2026-12-04).** the §4 "worst observed" wording and the §5 seek rule are superseded by [`../b1/02`](../b1/02-production-evidence-corrected.md) §6 and [`../b1/06`](../b1/06-seek-confirmation-spec.md) (PA-B07, PA-B04). The text below is kept unchanged as historical evidence.

All work below is **local and non-production**. Corrected tools replace the A.1 versions in place; the A.1-qualified versions are kept byte-identical in `../harness/checkpoint-a1-qualified/` (sha256 `620b58d9…5e5e` SQL, `56328eab…f660` JS — the JS hash is the one executed in production P-1 [OP]). Checkpoint A originals stay in `../harness/checkpoint-a-original/`.

| ID | Finding | Disposition | Evidence |
|---|---|---|---|
| PA-A1-01 | Numeric conversion safety in the full sync diagnostic | **RESOLVED (tool + qualified)** | §1 |
| PA-A1-02 | MP3 metadata parsing must stay inside the first frame | **RESOLVED (tool + qualified)** | §2 |
| PA-A1-03 | Command pipelines must propagate upstream failures | **RESOLVED (procedure + demonstrated)** for future runs; A.1 runbook rows marked superseded | §3 |
| PA-A1-04 | Production API diagnostic memory headroom | **RESOLVED BY [OP] EVIDENCE for the executed runs; GATED for future runs** (in-run sampling added) | §4 |
| PA-A1-05 | Seek verification tolerance must not accept a neighbouring phrase | **RESOLVED (design + measured)**: time-only tolerance replaced by a phrase-interval rule | §5 |

## 1. PA-A1-01 — numeric conversion safety

**Defect reproduced [R].** jsonb accepts JSON numbers that PostgreSQL `float8` rejects. The A.1 SQL converted every JSON-number timestamp with `((p->'startTime')::numeric)::float8`, so one value such as `1e400` (overflow) or `1e-400` (underflow) aborts the whole diagnostic:

```
ERROR: "1000…000" is out of range for type double precision   (1e400)
ERROR: "0.000…001" is out of range for type double precision  (1e-400)
```
(local `postgres:16`, `evidence/b/sql-qualification/run-console.txt` §2a.)

**Correction** (`harness/prod-readonly-syncmap-stats.sql`, CTEs `el` / `ph`):
- each timestamp is converted to `numeric` **once**, only when `jsonb_typeof = 'number'` (`st_n`, `et_n`);
- `abs > 1e9 s` → classified `malformed` (counted in `st_malformed` / `et_malformed`), value NULL;
- `abs < 1e-300` → `0`;
- every other value converts exactly as in A.1 (no rounding; F09's 1e-7 s tolerance boundaries are unchanged).

**Qualification [R]** (`harness/qualification/syncmap/run.sh`, output `evidence/b/sql-qualification/`):

| Check | Result |
|---|---|
| New fixture **F12** (`fixture-b-f12-numeric-range.sql`: `1e400`, `1e-400`, `-1e12`), expected values written before running (`expected.json`, `_written`) | **PASS**, 42 columns |
| F01–F11 regression, production schema and variant schema (16 maps each) | **ALL PASS** |
| A.1-qualified SQL on F12 alone | **Aborts** (confirms the defect) |
| Read-only proof (table md5 unchanged; write in READ ONLY transaction rejected) | PASS |
| Scale: 1.4 M synthetic elements | 30.6 s (A.1: 24.1 s on the same VM), 160 MiB of 512 MiB. Production size 248,602 elements [OP] → ≈ 5–6 s [D] |

**Reconciliation with the production P-2 audit.** The production audit used `numeric` throughout [OP]; it could not hit this overflow, but it computed only a subset of the qualified columns (see `01-production-diagnostic-report.md` §3). The corrected qualified SQL is the instrument proposed for G0 (read-only, PO-run) to obtain overlaps, gaps and unmatched counts.

## 2. PA-A1-02 — MP3 metadata parsing must stay inside the first frame

**Defect reproduced [R].** `readVbrHeader` bounded reads only by the buffer. With a short first frame, it read the **next** frame's header bytes as Xing/Info counts, or found a `VBRI` tag inside the next frame's payload.

**Correction** (`harness/prod-readonly-audio-header-check.js`, `readVbrHeader`): every read is bounded by `frameEnd = f.p + f.len`. A tag position outside the frame is not a tag. Fields crossing `frameEnd` → `malformed` (`vbr_fields_exceed_frame`). Buffer shortfall inside the frame → `truncated` (unchanged meaning).

**Qualification [R]** (`harness/qualification/audio/pa-a1-02-frame-bounds.js`, output `evidence/b/pa-a1-02-frame-bounds.txt`):

| Case | A.1 tool | Corrected tool |
|---|---|---|
| A — Info fields cross a 24-byte MPEG-2 8 kb/s frame | `present`, frames 4,351, bytes 4,078,223,360 (garbage from the next header) | `malformed: vbr_fields_exceed_frame` |
| B — `VBRI` bytes inside frame 2's payload | `present`, frames 348,127,232 | `absent` |
| C — control, Info inside a 417-byte frame | present 1,000 / 417,000 | present 1,000 / 417,000 |
| D — buffer ends inside frame 1 | truncated | truncated |

Full end-to-end regression (25 fixtures through the fake S3 + disposable DB + local `noetia-api:latest` image, operational runs R1–R7): **ALL PASS; leak scan PASS; max RSS 67 MiB** (`evidence/b/audio-e2e/`).

**Effect on the production P-1 results.** Only frames shorter than ~29–54 bytes (≤ 8 kb/s) can be affected. See `01-production-diagnostic-report.md` §1 for the confirmation the operator can make from the `frame.kbps` field already present in their output files.

## 3. PA-A1-03 — pipelines must propagate upstream failures

**Defect demonstrated [R]** (`harness/qualification/pipelines/pa-a1-03-pipefail-demo.sh`, output `evidence/b/pa-a1-03-pipefail-demo.txt`):

| A.1 runbook row | Failure injected locally | A.1 form output | Corrected form output |
|---|---|---|---|
| 3.3 `git … status \| tee \| wc -l` | git on a missing directory | `0`, exit 0 — reads as "clean checkout" | `rc=128 0 0` |
| 3.6 `docker inspect … \| grep -c …` | nonexistent container | `0` — reads as "marker absent" | `rc=1 1` |
| 3.7 `grep -c … \|\| true` | missing file | empty output, exit 0 | `MARKER_FILE_MISSING rc=2` |

**Corrected procedure for every future production session** (single-line commands, per the server-terminal rule):
1. First command of the session: `set -o pipefail`.
2. Every pipeline ends with `; echo "rc=${PIPESTATUS[*]}"`. **STOP rule:** any non-zero element → the row's output is invalid; report, do not interpret.
3. Marker greps check the file first: `f=<path>; if test -f "$f"; then grep -c '<marker>' "$f"; echo rc=$?; else echo MARKER_FILE_MISSING; fi` (no `|| true`).
4. `psql … < file | tee out.csv` → `psql -v ON_ERROR_STOP=1 … < file > out.csv; echo rc=$?` (no pipe needed).

Affected A.1 rows: 2.1, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 4.1, 7.1. The A.1 runbook carries a banner pointing here. The executed P-3/P-4 results are not invalidated by this finding (their reported values match success), but they are **[OP]**, not re-verifiable by the agent.

## 4. PA-A1-04 — API memory headroom during diagnostics

| Quantity | Value | Source |
|---|---|---|
| API container before / after all P-1 batches | 91.94 / 93.12 MiB of 512 MiB | [OP] |
| P-1 process peak RSS | 67 MiB | [OP]; local E2E 64–68 MiB [R] |
| Heap cap used | `--max-old-space-size=96` | runbook 5.1 |
| Worst-case sum, observed | ≈ 160 MiB = 31 % of the limit | [D] |

**Disposition.** For the runs that happened, headroom was ≥ 350 MiB [D]. What was **not** measured is the container's memory **during** a batch: docker samples before and after cannot see a transient peak. **Gate for any future in-container diagnostic:** run a bounded sampler in a second terminal, e.g. `for i in $(seq 1 120); do docker stats --no-stream --format '{{.MemUsage}}' <api-container>; sleep 1; done > /root/nem027-b/out/api-mem.txt`. STOP if any sample exceeds 380 MiB (the A.1 pre-check threshold). No infrastructure change is needed.

## 5. PA-A1-05 — seek verification must not accept a neighbouring phrase

**Problem.** A.1 proposed time-only tolerances: Σ3 accepts a landing within **±0.75 s** of the target (`a1/product-contract.md` §2.2), and B-2 criterion E5 accepts **±0.25 s**. A landing inside the tolerance can still be inside a **different** phrase.

**Measurement [R]** on the local dev Marianela map (current pipeline, aligned 2026-07-31; 2,208 narratable timed phrases; `harness/qualification/seek-tolerance/neighbour-risk.py`, output `evidence/b/pa-a1-05-seek-tolerance-marianela-localdev.txt`). For every third phrase, the target is start + min(0.25, dur/2), the web nudge:

| Time-only tolerance | Edge landings resolving to a **different** phrase (early side / late side, of 736) |
|---|---|
| ±0.75 s | **736 / 20** |
| ±0.50 s | **736 / 18** |
| ±0.25 s | 9 / 12 |
| ±0.10 s | 7 / 9 |

±0.75 s accepts the previous phrase on **every** early landing. Even ±0.10 s is not safe for 0.2–0.5 s phrases (17 phrases are < 0.5 s).

**Replacement rule (proposed for the playback contract and for B-2 / Checkpoint C criterion E5):** a seek to phrase *p* (interval `[s_p, e_p)`, target `t*`) is **confirmed** iff
1. the landing time `t_land` satisfies `s_p ≤ t_land − δ < e_p` (inside the target phrase's own interval, after the shared offset δ), **and**
2. `|t_land − t*| ≤ τ_p`, with `τ_p = min(0.25 s, (e_p − s_p)/2)`.

Otherwise Σ3 fires (failed or clamped seek → D-6 path; no position written). On the same data, this rule accepted 2,203 of 3,680 landings, **0** outside the target interval, and **0** of the ±0.75 s landings. For **media-level** seek checks without a phrase (Checkpoint C E5 on arbitrary times), the tolerance is one MP3 frame (26.1 ms at 22.05 kHz MPEG-2; 26.1 ms at 44.1 kHz MPEG-1) plus decoder reporting granularity, **≤ 0.05 s**, measured per engine.

## 6. Corrected tool hashes (for any future PO-run session; supersede `a1/production-runbook.md` §1.6)

| File | sha256 |
|---|---|
| `harness/prod-readonly-syncmap-stats.sql` | `f0779542bcecda09762a7ff524f4beec0aa00f146348006e582929c3eb5546ff` |
| `harness/prod-readonly-audio-header-check.js` | `151384a0ab66e40094cf576982088f8bb2101b25aa21db3491613fd9b0f27e59` |
| `harness/prod-readonly-syncmap-presize.sql` | `ef71ef5119cc1f7adddf069b2cdce1caeb117e1c2a148615b0ae2a8b2c15c270` (unchanged) |
| `harness/prod-readonly-storage-key-shape.sql` | `1176b3268d87259ee9666aa4e9f37e336a0b5e9f9520c4f6a228a4a34ce2d5a6` (unchanged) |

No production execution of the corrected tools is authorized by this checkpoint.
