# NEM-027 Checkpoint B — 5. Architecture alternatives and trade-off analysis

> **Checkpoint B.1 notice (2026-12-04).** §1 packaging verdicts are superseded by [`../b1/07`](../b1/07-media-packaging-qualification-protocol.md) (PA-B05); §4 ordering options by [`../b1/04`](../b1/04-persistence-architecture.md) (PA-B02). The text below is kept unchanged as historical evidence.

Scoring dimensions: **correctness** (does it remove the root cause), **timeline preservation** (existing transcripts/maps stay usable), **resource cost** (CPU, storage, transfer, money), **risk** (regression, irreversibility), **scope** (new infrastructure, schema, dependencies). Evidence labels as in `01`.

## 1. Audio packaging (B1)

| # | Alternative | Correctness | Timeline | Cost | Risk / scope | Verdict |
|---|---|---|---|---|---|---|
| A1 | `ffmpeg -c copy -map_metadata -1` remux of the stored object | Fixes the leading header: Firefox/WebKit-GTK durations and seeks correct (A §6.2 [R]); PCM identical under ffmpeg [R] | Preserved under ffmpeg; **inner Info frames and ID3 blocks remain** (4+4 in Filipenses [R]) → per-player behaviour at boundaries unproven | 0.10 s CPU per 994 s of audio, 57 MB RSS [R] | Depends on ffmpeg version behaviour; host binary, not an npm dependency | **Fallback** (already qualified on 3 engines) |
| **A2** | **Frame-accurate repackager** (walk frames, keep audio frames byte-identical, drop inner non-audio blocks, write one correct Xing/Info+LAME+TOC) | Removes root cause and inner ambiguity; deterministic | Preserved by construction (audio frames identical); boundary effect bounded to ≤ 1 frame per chapter and measured | Same order as A1 (I/O bound) [I]; measure in C | New tool code (pure Node, no dependency); must be qualified | **Selected** — also yields exact chapter boundaries for B4 |
| A3 | Re-encode to one MP3 (decode + encode) | Fixes header | **Changes samples**; encoder delay changes; all timestamps shift by encoder delay | ~50–100× decode CPU [I]; generational loss | Lossy; violates "lossless where valid" | Rejected |
| A4 | Transcode to AAC/M4B | Fixes header (moov) | Shifts timeline (priming samples) | High CPU; doubles storage during transition | Project moved **away** from M4B for progressive decode on expo-av (`migrate-audio-to-minio.ts` header comment) | Rejected |
| A5 | HLS (segmented) with playlist | Robust seeking on all engines | Preserved if segmented from PCM-identical frames | Segmentation cheap; **new delivery path** (playlist auth, many presigned segment URLs or a proxy) | New infrastructure and client players changes | Rejected for now; revisit only if A2 fails on Safari/native at F |
| A6 | Client-side workarounds (rely on Chromium detection; byte-offset seeking; map-based duration) | No (Firefox/WebKit/native still clamp) | — | Low | Hides the defect (F16 already does) | Rejected |
| A7 | Rebuild from archive.org chapter files (`ffmpeg -f concat -c copy`) | Same as A1/A2 | Same | **Network re-download of the whole library** (~5 GB est., `10` §2) | External dependency (archive.org 5xx history, `209f88b`) | Rejected as default; allowed per book when our object is corrupt |
| A8 | Separate objects per chapter + client playlist | Correct durations per file | Requires per-chapter maps or offsets; cross-file seeking logic in both clients | Low | Large client and contract change | Rejected |

**Why A2 over A1:** both are lossless for audio frames. A1 leaves inner chapter Info frames in the stream, and whether every engine skips them is unproven. A2 removes them deterministically and produces the chapter-boundary table that fixes F30 (merge offsets) without network access. A1 remains the qualified fallback.

## 2. Asset identity storage (B2)

| # | Alternative | Pros | Cons | Verdict |
|---|---|---|---|---|
| I1 | Keep title-derived keys, add a collision check | Minimal | Still name-based; overwrites old object (no rollback) | Rejected |
| **I2** | **Content-addressed, book-scoped keys + manifests in storage** | No schema; immutable versions → rollback = pointer revert | API must read a manifest to serve duration | **Selected for C/D/G** |
| I3 | Additive `audio_assets` table + `sync_maps` binding columns | Queryable; API serves duration/compatibility directly; enables F18 versioning | Migration (protected data context) | **Proposed for E**, PA review + PO authorization |
| I4 | Full content-management service | — | New infrastructure; unjustified at ~84 books | Rejected |

## 3. Synchronization algorithm (B4)

| # | Alternative | Fixes regressions? | Fixes short-phrase mis-anchors? | Cost | Verdict |
|---|---|---|---|---|---|
| S1 | Post-process: sort phrases by time / clamp regressions / interpolate | Hides them | No — the time is still wrong | Low | **Rejected (prohibited by brief §B4)** |
| S2 | Tune current aligner (smaller `MAX_DRIFT`, prefer later windows) | Partly | Partly | Low | Rejected — keeps independent matching |
| S3 | Current aligner + "search only after previous match end" | Yes (monotone) | Partly — a short phrase still takes its earliest occurrence **after** the cursor; one wrong anchor drags later phrases | Low | Rejected as final; acceptable as a **diagnostic baseline** |
| **S4** | **Anchored LIS + banded DP (global, monotone, contextual)** | Yes, by construction | Yes — short phrases are placed by the path between neighbours | O(n·band) per segment, bounded memory | **Selected** |
| S5 | Forced alignment on audio (phoneme models, e.g. aeneas / MFA) | Yes | Yes, with exact word boundaries | New heavy dependencies, CPU-heavy per hour of audio, language models | Rejected now (resources, dependencies); possible later for author uploads |
| S6 | Re-run Whisper for every book | — | — | Colab GPU hours ×84; re-validates nothing by itself | Rejected — transcripts are reusable (`04` §4.2) |

## 4. Position ordering (B7, D-4)

Carried from A.1 (`a1/product-contract.md` §5) — **mechanism not approved (BP-9)**:

| # | Option | Summary | Note |
|---|---|---|---|
| O-1 | Server revision (compare-and-set) | Client sends the revision it last saw; stale writes rejected | Offline replays always conflict; needs a merge prompt |
| **O-2** | **Corrected event time + idempotency key** | Each write carries `opId`, device id, client event time corrected by measured skew; server keeps the latest intent | Recommended in A.1; handles offline replay and backward moves |
| O-3 | O-1 + user prompt on conflict | Most explicit | UX cost |
| ✗ | Furthest position wins | — | **Prohibited by D-4** |

## 5. Shared resolution logic (B5)

| # | Option | Pros | Cons | Verdict |
|---|---|---|---|---|
| R1 | Two independent implementations (status quo) | — | Divergence (F14, F15, F16 are all divergence or duplication) | Rejected |
| R2 | Workspace package `packages/reading-sync` | Single source | Production images build from `./services/<svc>` contexts (`docker-compose.server.yml:40,:107`); Docker build and CI changes = infra/CI mission | Deferred |
| **R3** | **Vendored byte-identical module + shared golden vectors + hash test in both services** | Single specification; no build/infra change | Two copies must be updated together (enforced by test) | **Selected** |
| R4 | Server-side resolution (API returns phrase for time) | One implementation | Network round-trip per `timeupdate`; offline mobile impossible | Rejected |

## 6. URL renewal (B5)

| # | Option | Verdict |
|---|---|---|
| U1 | Longer TTL only (e.g. 7 days) | Rejected — longer exposure of a bearer URL; still expires |
| **U2** | **Dedicated renewal endpoint + proactive refresh before `expiresAt` + resume at last confirmed position** | **Selected** |
| U3 | Stream through the API (proxy) | Rejected — API container is 512 MiB / 1 CPU; storage is 64 % of its memory limit at rest [OP] |
