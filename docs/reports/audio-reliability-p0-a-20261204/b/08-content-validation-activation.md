# NEM-027 Checkpoint B — 8. Content validation and activation design

> **Checkpoint B.1 notice (2026-12-04).** §2 A-1/A-2 are superseded by [`../b1/08`](../b1/08-audio-identity-verification.md) §7 (PA-B06); §3 activation by [`../b1/05`](../b1/05-asset-map-activation-compatibility.md) (PA-B03). The text below is kept unchanged as historical evidence.

**Status: PROPOSED.** Engineering gates only. Which capabilities a book may expose to users when partially valid is **product policy → PO** (§4).

## 1. Capability states (per book)

| Capability | States | Meaning |
|---|---|---|
| text | `ready` · `quarantined` | canonical text present and passes T-checks |
| audio | `ready` · `unavailable` · `quarantined` | an active asset that passed A-checks |
| sync | `ready` · `unavailable` · `incompatible` · `quarantined` | an active map version bound to the active asset that passed M-checks |

Derived modes: text-only (text ready) · audio-only (audio ready) · hybrid (all three ready, map compatible). Lifecycle per candidate asset or map version: `candidate → validating → accepted → active → retired` (rejected candidates are kept for diagnosis, never activated). Stored as manifests (I2) in Checkpoints C/D/G; as columns only with P-B (E).

## 2. Independent validators

| ID | Validates | Check | Blocking threshold (proposal) | Tool |
|---|---|---|---|---|
| T-1 | Text completeness | narratable tokens vs expected: ≥ 50 % of the transcript word count of the book's own audio, and no redirect/stub signature | blocking (catches F26) | new |
| A-1 | Audio identity | asset payload sha unique across books unless declared shared (§4 policy) | blocking (F24, F25) | B2 §3.3 |
| A-2 | Audio language | text↔transcript containment in 10/50/90 % windows ≥ 0.5 | blocking (F24) | B2 §3.3 |
| A-3 | Packaging | qualified P-1 parser: `consistent`, share 0.95–1.02 | blocking (F01) | `prod-readonly-audio-header-check.js` |
| A-4 | Complete duration | decoded duration = header duration ± 1 frame; ≥ 98 % of the book's transcript end | blocking | B1 §2.4 |
| A-5 | Seekability | browser probes (Chromium, Firefox, WebKit-GTK); Safari + native at F | blocking for `audio=ready` | A harness |
| A-6 | Range | 206 / Content-Range / 416 against the new key | blocking | A probe |
| M-1 | Phrase identity | I-1…I-6 vs active map (`07` §3) | blocking | B3 |
| M-2 | Structure | corrected qualified SQL columns: no malformed/missing/duplicate | blocking | `prod-readonly-syncmap-stats.sql` |
| M-3 | Chronology | S4 = 0 regressions among timed phrases | blocking | B4 |
| M-4 | Semantic alignment | S1, S2, S3, S5, S6 thresholds | blocking (S2 catches Acts/wrong asset) | B4 §4.3 |
| M-5 | Human spot check | S7 ≥ 19/20 | blocking for the first books of each class; sampled later (PO choice) | manual |
| M-6 | Binding | map `audioAssetSha256` = candidate/active asset sha | blocking | B2 |
| C-1 | Client compatibility | shared-module golden vectors on the map (resolver total, `N` non-empty, ±2 at boundaries); offline copy schema accepted by the installed mobile version | blocking for `sync=ready` | `reading-sync` |

Validators are independent: an asset can be accepted while its map is rejected (→ audio-only possible, policy permitting).

## 3. Activation

1. Upload candidate asset under a **new** content-addressed key (never overwrite).
2. Validate A-1…A-6 → asset `accepted`.
3. Build map candidate against that asset; validate M-1…M-6, C-1 → map `accepted`.
4. **Activate together** in one database transaction: `books.audioStreamKey := newKey` and map phrases := new timestamps (identity unchanged) + new `mapVersion` (manifest / P-B). Pre-write `SELECT` count = 1 row each (CLAUDE.md production rule).
5. Smoke: GET descriptor, presign, Range on the new key, browser probe on one seek.
6. Rollback = the same transaction with the previous key and the previous timestamps (kept in the map manifest); old object retained until retirement after the acceptance window (`09` §5).

Clients see the change through `sha256` / `mapVersion` (renewal endpoint, ETag), so cached maps are not served against the new asset (F18).

## 4. Product policy questions (submitted to the PO, not decided)

| # | Question | Engineering options |
|---|---|---|
| PP-1 | Book with audio ready but sync not ready: show audio-only? | (a) audio-only + text-only, (b) text-only only, (c) hide |
| PP-2 | Book with text ready, audio unavailable/quarantined | (a) text-only with notice, (b) hide until fixed |
| PP-3 | Quarantine of currently active, suspected-wrong assets (Genesis en, Ephesians, Philippians, Exodus) before repair | (a) keep serving, (b) mark audio unavailable now (needs a production write → separate authorization) |
| PP-4 | Genuinely shared recordings across books (if any) | allow with explicit declaration, or forbid |
| PP-5 | Human spot-check (S7) frequency after the first books | every book / per class sample |
| PP-6 | Visibility of the ≥ 90 % discovery gate vs direct links (F29: published but hidden) | gate also on `findOne`, or keep link access |
