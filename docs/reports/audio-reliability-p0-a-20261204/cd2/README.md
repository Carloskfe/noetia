# NEM-027 Mission C/D-2 — local qualification continuation

| | |
|---|---|
| **Authority** | PO "Option A" (2026-12-04); PA brief "Mission C/D-2: Local Qualification Continuation" |
| **PA-reviewed baseline** | `3b4d7b4` (C/D-1 STOP) |
| **Status** | **REVIEW. A1 browser path STOPPED** at a newly discovered mandatory failure (Q-10, Chromium, A1 Filipenses). Harness corrections PA-CD-07…10, corrected offline re-run, HTTP Range, the D work (gate, validator, v1/v2) and export-mechanism qualification are complete locally |
| **Production / external** | none. Production transfer 0 bytes; external audio 0 bytes; no ASR; no paid services |
| **History preserved** | C/D-1 protocol `6f1ece6`, `../cd1/README.md`, the original Q-1/Q-5 FAILs, manifests, outputs and resources are unchanged. C/D-2 code is in `../harness/cd2/`, evidence in `../evidence/cd2/` |

Labels as in `../b1/02` §0. Result states: PASS · FAIL · NOT RUN · NOT APPLICABLE · BLOCKED · UNVERIFIED.

## 1. Summary

1. **Harness corrections:**
   - PA-CD-07: bounded-memory parser. 636 MB parsed at 20.7 MiB RSS.
   - PA-CD-08: decoder failure prevents PASS. 10 failure-injection tests.
   - PA-CD-09: enforced resource supervisor. 8 enforcement self-tests.
   - PA-CD-10: strict metadata. 10 malformed fixtures rejected with specific codes.
   All four are implemented and pass.
2. **Corrected offline A1 qualification** (§3): corrected Q-1, Q-2, Q-3 (failure-aware), Q-6, Q-9, Q-14 and P-1 **PASS** on all 13 valid fixtures; 17 invalid or malformed inputs rejected before A1. Q-5 effects measured (`q1-q5-spec.md` §2) for the PA's disposition.
3. **Browser, Chromium** (§4):
   - Original concatenated objects seek to the wrong content (seconds off).
   - A1 candidates play continuously across boundaries with zero content shift.
   - **But A1 Filipenses seeks land up to 0.131 s from the reported position: Q-10 FAIL.** MPEG-1 A1 J passes.
   - **STOP of the A1 path** (Firefox, WebKit-GTK, L-4 A1 benchmark NOT RUN).
4. **HTTP Range** against a disposable MinIO: **PASS**, 13/13 checks on each of 3 files.
5. **D** (§5):
   - The three-state identity gate never verifies a wrong recording of the same text with equal segment durations (20 seeds).
   - The validator rejects every deliberately corrupted map.
   - v2 has **zero regressions** everywhere (v1: 4–36 synthetic, 7–272 real) and refuses ambiguous matches.
   - **v2 still fails the proposed 0.5 s semantic gate.** Cue-level VTT word timing alone carries p95 0.58 s error, so the threshold is below the input precision floor (PO decision).
6. **Export mechanism** (§6): qualified locally, 35/35 checks, leak scan PASS. A 636 MB export took 35 s at 95 MiB with SHA-256 verified. Production commands proposed, **not executed**.

## 2. PA-CD findings register (proposed dispositions; none self-accepted)

| ID | Original problem | Correction | Tests | Result | Evidence | Limitations | Proposed disposition |
|---|---|---|---|---|---|---|---|
| PA-CD-01 | samples per frame and duration semantics | version-derived spf; separate quantities | MPEG-1/2/2.5 fixtures | PASS (C/D-1 parser qualification); Q-1 corrected per §1 of `q1-q5-spec.md` | `../evidence/cd/c/parser-qualification.json`, `../evidence/cd2/a1-offline-v2.json` | VBRI not covered (no fixture) | resolved, pending PA |
| PA-CD-02 | per-entry TOC rule | removed; TOC bounds/monotone + functional seek mandatory | all candidates | TOC PASS; **functional seek FAIL** on A1 Filipenses (Chromium) | `../evidence/cd2/engines/chromium.report.json` | — | criterion resolved; finding open (Q-10) |
| PA-CD-03 | identity gate leniency | three-state gate; ordered, offset-locked content evidence; scope-tied tolerance | 7 gate tests incl. 20-seed wrong-recording property | PASS (wrong recording never VERIFIED; correct recordings never CONTRADICTED) | `../evidence/cd2/test-d.txt` | sparse listening verifies only 7/20 correct synthetic recordings (honest UNVERIFIED) | resolved, pending PA |
| PA-CD-04 | unconditional 98 % retranscription rule | region classification (`../d/README.md` §9) | missing-chapter fixtures classified `alignment_gap` / UNVERIFIED | spec + behaviour | `../evidence/cd2/d-synthetic.json` | real-book region classification not run (identity UNVERIFIED) | implemented (spec), pending PA |
| PA-CD-05 | validator independence / directionality | independent validator; hard gates; coverage never compensates | 11 validator tests, every corrupted map REJECTED | PASS | `../evidence/cd2/test-d.txt` | containment proxy (no ground truth) cannot see errors ≲ 0.5 s; threshold 0.8 calibrated on synthetic data only | resolved, pending PA |
| PA-CD-06 | shared lock | C/D-1 lock retained; superseded by PA-CD-09 | lock serialization test | PASS | `../evidence/cd2/supervisor-selftest.txt` | — | superseded by PA-CD-09 |
| **PA-CD-07** | parser and P-1 wrapper read whole files | streaming parser (1 MiB buffer, seek over tags, incremental hashes, bounded tables); P-1 reads ≤ 65,536 B; streaming determinism hashes | equivalence with the C/D-1 parser on 16 inputs; chunk sizes 1…1 MiB (boundary crossing); bounded buffer; P-1 bytes-read | PASS (7 tests); L-4 636 MB parsed at **20.7 MiB** RSS in 15.6 s | `test-mpeg-stream.txt`, `pa-cd-07-L4-parse-summary.json` | sampling misses sub-200 ms RSS spikes | resolved, pending PA |
| **PA-CD-08** | decoder failure could PASS | `pcm_compare.py`: rc, non-empty, alignment, params, diagnostics classified | 10 tests incl. identical partial outputs of two failing decoders → FAIL | PASS; historical Q-3 PASS claims re-checked: **unchanged** (all 13 PASS with complete, successful decodes) | `test-pcm-compare.txt`, `a1-offline-v2.json` | the permitted-diagnostic rule is specific to ffmpeg 8.0.1 | resolved, pending PA |
| **PA-CD-09** | resource limits not enforced | `supervise.py`: lock, host gate, timeout, per-process / aggregate-tree / container memory, peak work-dir, kill + child cleanup, explicit status | 8 self-tests (each violation, cleanup, lock, gate) | PASS | `supervisor-selftest.txt`, `resources.jsonl` | 0.2 s sampling; container CPU not measured (docker client only); disposable MinIO memory capped by Docker at 256 MiB, not sampled | resolved, pending PA |
| **PA-CD-10** | malformed metadata could pass | fatal error codes for ID3v2 (length, header, synchsafe, version, footer), ID3v1, Xing fields/TOC, side info, unsupported layer, truncation, junk | 10 adversarial fixtures + side-info unit test; rejected before A1 in the offline run | PASS | `test-mpeg-stream.txt`, `a1-offline-v2.json` | **CRC-protected frames: NOT RUN** (no local encoder option) | resolved except CRC |

**Governance:**
- PA-G0-01 incomplete mission · PA-G0-02 missing Genesis diagnostic evidence · PA-G0-03 storage budget assumptions · PA-G0-04 reading-progress reconciliation · PA-G0-05 existing architectural findings: **kept as the PA defined them**.
- **PA-B1-01, PA-B1-02, PA-B1-03 remain OPEN.**

## 3. Corrected offline qualification (§6.1)

| Criterion | Valid fixtures (13 of 30 inputs) | Notes |
|---|---|---|
| Q-1 corrected | **PASS** 13/13 | C/D-1 original Q-1: FAIL 6/13 (history) |
| Q-2 payload | PASS 13/13 | — |
| Q-3 complete PCM (PA-CD-08) | PASS 13/13 | both decodes successful and complete; permitted diagnostics explained by retained inner tags |
| Q-5 | MEASURED | `q1-q5-spec.md` §2; disposition by PA |
| Q-6 reservoir | PASS 13/13 | segment starts only. **Does not prove arbitrary invisible splices safe** (fixture P); book isolation still needs known segmentation and provenance |
| Q-7 parameters | PASS (E, O rejected) | — |
| Q-8 retained metadata | INFO | Filipenses A1: 3 inner Info frames, inner ID3v2/ID3v1 kept |
| Q-9 boundaries | PASS 13/13 | — |
| Q-14 determinism / failure handling | PASS 13/13; 17 invalid or malformed inputs rejected; inputs unchanged | malformed: m01–m10, F, H, P2, Q, R |
| Q-4 per engine | ffmpeg PASS; **Chromium:** zero content shift across boundaries on all A1 candidates; Firefox/WebKit NOT RUN | — |
| Q-10 seek | **Chromium: FAIL (A1 Filipenses, 5/8 seeks 0.052–0.131 s)**; PASS (A1 J, controls I/K); UNVERIFIED (N 24 kHz, L 8 kHz: no same-rate control); Firefox/WebKit NOT RUN | `engines/chromium.report.json` |
| Q-11 continuous | Chromium PASS on all A1 candidates (1×; 2× timing, content UNVERIFIED) | — |
| Q-12 Range | **PASS** (3 files × 13 checks, disposable MinIO) | `engines/range.json` |
| Q-13 L-4 A1 benchmark | **NOT RUN** (A1 path stopped). Parser-only L-4: 20.7 MiB, 15.6 s (PA-CD-07) | synthetic scale only |
| CRC | **NOT RUN** | no local encoder option |

## 4. Browser qualification, Chromium 147.0.7727.15 (§6.2)

Delivery: a disposable MinIO (256 MiB limit) on an internal Docker network serves the page, the media and an **independent continuous ffmpeg reference decode** (so broken original seeking is never ground truth). The engine's real audio output is captured (MediaElementSource → ScriptProcessor, 512-sample blocks) and cross-correlated with the reference. `currentTime` alone is never accepted.

Instrumentation history, kept as evidence (`engines/chromium.instrumentation-v1…v3*.json`):
- v1: block-level jitter.
- v2: stale pre-seek audio.
- v3: capture too short.

The final v4 method: content located 0.3 s into the audible output, a continuity check (+0.6 s), and per-engine latency calibrated on same-rate single-file controls (stable to ~1 ms).

| File | Duration (reported − ref) | Seeks PASS | Max content error | Boundary shift | End |
|---|---|---|---|---|---|
| Filipenses original | +0.446 s | 0/8 (content not near target) | — | −0.39 / +7.58 / −1.45 s | FAIL (no `ended`) |
| **Filipenses A1** | +0.102 s | **3/8 → FAIL** | **0.131 s** | 0.000 / 0.006 / 0.000 s | PASS |
| J original (MPEG-1) | +0.085 s | 0/7 | 3.28 s | 0 / −3.68 s | FAIL |
| J A1 (MPEG-1) | +0.064 s | 7/7 | 0.032 s | 0 / 0 | PASS |
| N original / A1 (24 kHz) | +0.078 / +0.046 s | UNVERIFIED (no 24 kHz control); originals drift −0.54…−2.71 s, A1 constant | — | 0 / 0 | PASS |
| L original / A1 (MPEG-2.5 8 kHz) | +0.278 / +0.138 s | UNVERIFIED (no 8 kHz control) | — | 0 / 0 | PASS |
| I, K single-file controls | 0.000 | 3/5, 4/5 (others NOT APPLICABLE: < 1.6 s to end) | ≤ 0.028 s | — | PASS |

**WebKit-GTK is not Safari. Firefox and WebKit-GTK were not run** because the A1 path stopped.

## 5. Checkpoint D (§7)

**Frozen identities:** local phrase lists exported read-only (text not committed) and hashed: Filipenses 223, Santiago 236, Marianela 3,473, Salmos 5,769, Crimen y Castigo 7,834. Hashes are identical before and after every v1/v2 run (`d-local.json` manifest). Synthetic fixtures are hashed per run.

**Identity gate:** see PA-CD-03 above. Real local assets: **UNVERIFIED** (no provenance with hashes, no offset-locked listening), so **no semantic qualification** of any real book.

**Synthetic v1 vs v2** (`d-synthetic.json`; 7 fixture types × 3 seeds; ground truth independent):

| Fixture | Gate | v1 regressions / p95 start error | v2 regressions / p95 / text coverage | v2 verdict |
|---|---|---|---|---|
| normal | VERIFIED | 4–7 / 4.4–4.8 s | **0** / 0.68–0.72 s / 0.99–1.0 | REJECT (semantic) |
| refrain (Psalm-136 pattern) | VERIFIED | 35–36 / 137–244 s | **0** / 0.69–0.79 s / 1.0 | REJECT (semantic) |
| short phrases | VERIFIED | 21–26 / 82–90 s | **0** / 0.59–0.89 s / 0.98–0.99 | REJECT (semantic) |
| editorial text | VERIFIED | 4–7 / 4.4–4.8 s | **0** / 0.68–0.72 s / 0.98 (editorial phrase unmatched) | REJECT (semantic) |
| missing chapter | UNVERIFIED | 14–16 / 127–155 s | **0** / 0.61–0.64 s / 0.64–0.68 (24–25 `alignment_gap`: **refused, not guessed**) | REJECT (semantic) |
| swapped files | CONTRADICTED | 14–16 / 100–132 s | 0 / 98–104 s (aligner cannot see misplacement; the **gate** excludes it) | REJECT |
| wrong recording | CONTRADICTED/UNVERIFIED | 4–7 / 4.0–4.8 s | 0 / 1.19–1.76 s | REJECT |

**Precision floor:**
- v1's own VTT parser spreads each cue evenly over its words. Against the generator's true word times, that interpolation alone has **p95 0.58 s, max 0.97 s** [AR].
- The proposed semantic gate (p95 ≤ 0.5 s) is therefore **not achievable from cue-level transcripts** by any aligner. The repository transcripts are cue-level.
- Options are PO decisions: a different threshold, word-level timestamps (retranscription, separate authorization), or acoustic alignment.
- No validator acceptance was wrong. Nothing was manipulated to pass.

**Local structural, real books** (`d-local.json`; identity UNVERIFIED → structural only):

| Book | v1 regressions / obscured | v2 regressions / obscured | text coverage v1 → v2 | containment S3 v1 / v2 |
|---|---|---|---|---|
| Filipenses | 10 / 3 | **0 / 0** | 0.90 → 0.78 | 0.93 / 0.94 |
| Santiago (es) | 7 / 0 | **0 / 0** | 0.98 → 0.97 | 0.93 / 0.94 |
| Marianela | 73 / 7 | **0 / 0** | 1.00 → 0.99 | 1.00 / 1.00 |
| Salmos | 194 / 69 | **0 / 0** | 1.00 → **0.60** (refrains refused) | 0.92 / 0.92 |
| Crimen y Castigo | 272 / 18 | **0 / 0** | 1.00 → 0.99 | 1.00 / 1.00 |

v2's lower coverage on Salmos and Filipenses is the reported trade-off of refusing ambiguous matches, **not** classified as a regression. Phrase identity was preserved in every run. The whole local run took 302 s; peak aligner RSS was 214 MiB (limit 2 GiB).

**Approved rules:** the validator checks D-1 (preceding-phrase resolution) and D-2 (±2 narrated phrases) on every map. BP-1/2/3 remain proposals.

**Human listening request (for PA/PO execution, bounded):** to move the local Filipenses recording from UNVERIFIED towards VERIFIED, listen to 12 excerpts of 4 s each (3 per walker segment, at about 25/50/75 % of each segment) from the local dev object (sha `c0ddf028…`). For each, record: the excerpt start time, the time the first word begins (to ~0.2 s), and the first ~8 words heard. The agent prepares the excerpts and the transcript sheet on request; the audio is not committed. Expected effort: about 10 minutes. No ASR.

## 6. Export mechanism (§8) — qualified locally, NOT executed

Tool: `../harness/cd2/export/prod-readonly-object-export.js`.
- **Allowlist:** a built-in title/language list (Ephesians-en, Marianela-es, James-en), plus explicit `--allow <id>:<bytes>` entries and a digest `--allowlist-sha256`.
- **Modes:** `--plan` (HEAD only), then `--export` (requires the exact expected bytes).
- **Transfer:** ranged GETs of 8 MiB with exact Content-Range/total/length and an unchanged ETag; backpressure to stdout; incremental SHA-256; final HEAD; fail-closed exit 3.

Local qualification (fake S3 + disposable PostgreSQL, `../evidence/cd2/export/`): **35/35 PASS**, leak scan PASS, no output files left after named cleanup. Covered:
- plan, then a small and a 636 MB export (tool sha = host sha = source sha; mode 600; RSS 76/95 MiB);
- refusals: not allowlisted, digest mismatch, expected-bytes mismatch, max-requests too low;
- fail-closed cases: title not allowlisted, ETag change, size change, short read, hang/timeout, Range ignored, URL key, missing object, DB and storage unreachable.

Production values:

| Book | Book id | Bytes | Status |
|---|---|---|---|
| Ephesians | `8c26de15-8ffd-49fe-90c6-2c2713d5e478` [OR] | 40,571,876 [OR] | ready for an allowlist |
| Marianela | pending (held in the operator's G0-2 inventory) | 173,724,702 [PD] | id pending |
| James | pending | **pending production preflight** (no existing evidence held by the agent) | plan step first |

**Proposed operator commands (for PA review; NOT executed; the production gate stays closed):**

1. `set -o pipefail; umask 077; mkdir -p /root/nem027-export/out && chmod 700 /root/nem027-export /root/nem027-export/out; echo rc=$?`
2. Copy the tool by `scp` from the PA-reviewed commit and compare `sha256sum` with the hash the PA publishes.
3. Plan, per book: `DC exec -T api node --max-old-space-size=96 - --plan --allow <EPH>:40571876 --allow <MAR>:173724702 --allow <JAM>:<BYTES> --allowlist-sha256 <DIGEST> --book-id <ID> < /root/nem027-export/prod-readonly-object-export.js 2> /root/nem027-export/out/<name>.plan.json; echo rc=$?`
4. The PA publishes the final allowlist and digest, with James' bytes from his plan step.
5. Export, with the api memory sampler of `../b1/09` §3.3 in a second terminal: `DC exec -T api node --max-old-space-size=96 - --export <allow args> --book-id <ID> --expect-bytes <BYTES> < /root/nem027-export/prod-readonly-object-export.js > /root/nem027-export/out/<name>.mp3.part 2> /root/nem027-export/out/<name>.export.json; echo rc=$?`
6. Verify: `test "$(stat -c %s /root/nem027-export/out/<name>.mp3.part)" = "<BYTES>" && sha256sum /root/nem027-export/out/<name>.mp3.part; echo "rc=$?"`. The SHA-256 must equal `sha256` in the JSON; then `mv` to `<name>.mp3`.
7. On any non-zero rc: `rm -f -- /root/nem027-export/out/<name>.mp3.part; echo rc=$?`
8. Transfer to the processing host by `scp`; re-verify the SHA-256 there.
9. Cleanup by exact names: `rm -f -- /root/nem027-export/out/<name>.mp3 /root/nem027-export/out/<name>.mp3.part; echo rc=$?`

Bounds:
- Ephesians: 6 ranged GETs + 2 HEADs.
- Marianela: 21 + 2.
- James: pending.
- Tier 1 total ≈ 222 MB, internal network only.
- Tool RSS ≤ ~100 MiB (local: 95 MiB on 636 MB).
- No decoding or processing in production.

## 7. Resources (supervised; `../evidence/cd2/resources-summary.txt`)

| Workload | Elapsed | Peak single-process RSS | Peak aggregate tree RSS | Container peak | Peak work-dir growth |
|---|---:|---:|---:|---:|---:|
| Offline A1 re-run (30 inputs) | 29.5 s | 53.6 MiB | 73.3 MiB | — | 11.6 MB |
| Chromium engine run (final v4) | 369 s | (docker client) | — | 407 MiB (first run 611) | 0 |
| D local structural (5 books, v1 + v2) | 302 s | 214 MiB | 223 MiB | — | 25.7 MB |
| Export qualification (incl. 636 MB) | 76.6 s | 33 MiB | 37 MiB | 102 MiB | 47.7 MB* |
| Parser on L-4 | 15.6 s | 20.7 MiB | 22.7 MiB | — | 0 |

\* The export test output directory was the evidence tree, outside the supervised work directory. The 636 MB test output was written there transiently and deleted by name. Its growth was not captured by the supervisor (disclosed).

Container CPU is not measured. No limit was exceeded and the host gate never blocked. Working storage now ≈ 0.85 GB of the 8 GB cap.

## 8. Remaining uncertainties, blocked tests, required decisions

**Blocked / NOT RUN:**
- Firefox, WebKit-GTK; the L-4 A1 benchmark (A1 path stopped);
- CRC fixtures;
- D-6/D-7 (production-derived assets);
- semantic qualification of any real book (identity UNVERIFIED);
- Safari and native players (F).

**Uncertainties:**
- The cause of the Chromium seek offsets (hypothesis: retained inner metadata).
- 24 kHz and 8 kHz landing accuracy (no same-rate controls).
- The containment proxy cannot see errors under ~0.5 s.
- The S3 threshold is calibrated on synthetic data only.

**PA/PO decisions requested:**
1. **Q-10 FAIL on A1** (Chromium, Filipenses). Options:
   - (a) authorize the A2 local comparison: inner-metadata removal, a direct test of the hypothesis;
   - (b) authorize Firefox/WebKit evidence runs on A1 first;
   - (c) reconsider the seek tolerance (PO; not recommended without engine data).
2. Final Q-5 disposition (`q1-q5-spec.md` §2).
3. **Semantic precision vs cue-level transcripts:** the threshold, or word-level timing (retranscription needs separate authorization).
4. Optional bounded human listening for Filipenses (§5).
5. Production export: publish the allowlist/digest after the Marianela/James id and size preflight. **The production gate stays closed.**

**Dependency matrix update (`../b1/10`):**
- C remains blocked at Q-10 pending decision 1.
- D-0…D-5 are done locally. D-6/D-7 stay blocked, on C candidates and production exports.
- The export mechanism is ready for PA review.
- Nothing downstream (E-compat, F, R1, G) is unblocked.

**STOP.** PR #98 stays Draft. No A2, A3, production access, application implementation, merge or deployment.
