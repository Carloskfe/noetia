# NEM-027 Checkpoint B.1 — 5. Asset/map compatibility, activation and release sequencing (PA-B03)

**Status: PROPOSED. Not implemented, not authorized.** It **supersedes** `../b/08-content-validation-activation.md` §3 (activation as one DB transaction), `../b/06-playback-contract.md` §2–§3 (descriptor and endpoints), `../b/09-library-recovery-runbook.md` §1 (G6–G8) and §5, and the sequencing in `../b/12-implementation-checkpoints.md`. Capability states and validators of `../b/08` §1–§2 stay valid, as amended by `06`–`08` of B.1. Labels as in `02` §0.

## 1. Why one atomic DB update is not enough [SC]

| Client-held state | Where it lives today | Lifetime | Risk after an activation |
|---|---|---|---|
| Sync map | browser HTTP cache: `GET /books/:id/sync-map` sends `Cache-Control: private, max-age=3600, stale-while-revalidate=86400` (`books.controller.ts:221`) | up to **25 h** after the last fetch, even after the header changes | old timestamps used with the new audio |
| Presigned audio URL | in memory (web element `src`, mobile `Sound`) | **12 h** (`AUDIO_PRESIGN_TTL`, `books.controller.ts:46`) | keeps streaming the old object; or, if the old key is gone, 403 mid-playback |
| Book descriptor | in memory, `GET /books/:id` (`books.controller.ts:97-115`; `public` cache 60 s on the list endpoint `:66`) | page/screen lifetime | `audioStreamUrl` of one version, map of another |
| Offline copy (mobile) | `saveChapter({phrases})` with **no version** (`offline/book-download.ts:29-57`) | until re-download | stale timestamps forever; mobile has **no offline audio** (no file download in `mobile/src`), so an offline copy is text + old timestamps |
| Saved listening position | none today (F12); B.1 adds `audio.seconds` | persistent | seconds measured on another timeline |
| Installed app version | unknown: clients send no version header (`mobile/src/api/client.ts:11`) | indefinite | cannot target or measure |

An ETag on the map identifies one representation of one resource. It cannot tell a client that a map it already holds belongs to a different audio object than the URL it is about to receive. The binding must be **explicit in every request that crosses resources**.

## 2. The binding: playback bundle

A **playback bundle** is an immutable, versioned record per book:

| Field | Meaning |
|---|---|
| `bundleId` | `"<bookId>:<n>"`, monotonic `n` per book |
| `asset` | `{assetId = sha256 of the object, key (server-only), bytes, durationSeconds (decoded), mime}` |
| `map` | `{mapVersion, phraseSetHash (B3 identity), timedAgainstAssetId, metricsDigest}`, phrases stored immutably per version |
| `capabilities` | `{text, audio, sync}` as validated (`../b/08` §1) |
| `state` | `candidate → validated → active → superseded → retired` (or `revoked` if pulled) |

The book row holds one pointer: `activeBundleId`. **Activation = a compare-and-set of that pointer.** Nothing is overwritten: a new asset is a new key, a new map version is a new row. The asset/map pair is coherent by construction because a bundle names both.

**Positions and bundles.** `audio.seconds` is stored with `bundle` (`04` §4.2). When a client loads a different bundle, it takes `audio.phraseIndex` (identity is stable across bundles while `phraseSetHash` is equal, D-5) and computes seconds from the new map. Identity changes (different `phraseSetHash`, e.g. Acts) are outside this mechanism and need the separate reconciliation design (PO-B7).

## 3. API contract (additive)

| Endpoint | Returns | Caching |
|---|---|---|
| `GET /books/:id` (existing, adds `playback`) | `playback: {bundleId, capabilities, asset:{assetId, durationSeconds, mime}, map:{mapVersion, phraseSetHash}, audioUrl, audioUrlExpiresAt, renewAfter}`, all fields **from the same bundle row read**; legacy fields kept (`audioStreamUrl` = the legacy-compatible URL, §4.3) | `private, no-store` |
| `GET /books/:id/bundles/:bundleId/sync-map` *(new)* | the phrases of exactly that bundle's map version, `ETag "<bundleId>"` | `private, max-age=31536000, immutable`: a version never changes |
| `GET /books/:id/bundles/:bundleId/audio-url` *(new)* | renewal for **that bundle's asset**: `{audioUrl, expiresAt, renewAfter, bundleState}` while the asset is retained; `410 BUNDLE_RETIRED` after retirement; `bundleState=revoked` → client must switch | `private, no-store` |
| `GET /books/:id/sync-map` (existing, unversioned) | the **legacy-compatible** bundle's map (§4.3) with `ETag "<bundleId>"` | changed to `private, no-cache` (must revalidate) |

A client never combines "latest" from two requests: it reads `bundleId` once, then fetches the map and the audio URL **by that id**. In-flight requests during an activation therefore stay coherent. A descriptor read just before the pointer flip returns bundle *n*; the follow-up map and URL requests name *n* and get *n*, because *n* is retained.

## 4. Lifecycle: preparation, validation, activation, retirement

### 4.1 Candidate preparation (may start before the compatibility release; never visible to clients)

G1 copy original → G2 repackage (A1/A2 per `07`) → G3 transcript verification (`08`) → G4 align frozen phrases. Output: candidate asset file, candidate map, manifests. Uploading a candidate object under its new content-addressed key (G6a) is a **production storage write** that serves nothing (no pointer references it). It needs per-wave authorization and passes the storage gate (`03` §6).

### 4.2 Validation

Validators of `../b/08` §2 as amended (seek reachability `06` §5, identity `08`, packaging `07`), run against the **uploaded** candidate (Range probes against the real key). Result: bundle `validated`.

### 4.3 Activation and legacy serving

**Activation (per book, CAS):** `UPDATE books SET activeBundleId = :new WHERE id = :book AND activeBundleId = :expected` (pre-write `SELECT` count = 1; one row).

**Legacy serving rule.** Clients that do not send `X-Client-Protocol: 2` (installed old mobile builds; web tabs opened before the release) keep receiving the **legacy-compatible bundle**: the newest bundle whose timeline is compatible with what an old client may still hold. Compatibility classes:

| Class | What changed vs the previous bundle | Old map + new audio | Legacy rule |
|---|---|---|---|
| **K0 timeline-preserving asset repair** | Packaging only (A1/A2), proven by `07` Q-3/Q-4 to keep every audio frame at the same decoded sample position (within the measured per-boundary tolerance) | coherent within tolerance | legacy clients **may** get the new bundle |
| **K1 map re-timing, same asset** | timestamps only (`phraseSetHash` equal) | — (same audio) | legacy clients may get it. Their cached map is merely older, which is no worse than today. Unversioned map cache drains within 25 h |
| **K2 asset with a different timeline** | different recording (Genesis-en), split object (Eph/Phil), re-sourced chapters, or a packaging repair that failed Q-4 | **incoherent** | legacy clients stay on the previous bundle until the PO ends the legacy window (PO-B1-04) |
| **K3 identity change** | `phraseSetHash` differs | incoherent and positions shift | outside this design (PO-B7) |

The legacy rule keeps K2 originals retained longer. This is the storage cost in `03` §5. It is bounded by the PO's legacy window.

### 4.4 Retirement (per original asset)

An original object may be deleted only when **all** hold:

1. no bundle in `active` or legacy-compatible use references it;
2. ≥ 12 h + 1 h margin since it stopped being served (presigned URL TTL);
3. ≥ 25 h + 1 h since the unversioned map endpoint stopped serving a map timed against it (cache drain);
4. the PO observation window has passed with no revert for that book (PO-B10, proposal 14 days);
5. no open rollback trigger (`§5`);
6. the storage write is authorized and logged (pre-delete `SELECT`/stat; never a bulk delete).

## 5. Rollback

| Situation | Action | Client effect |
|---|---|---|
| Defect found in an active bundle (book-level) | CAS the pointer back to the previous bundle; mark the defective bundle `revoked` | Protocol-2 clients learn it at the next renewal or descriptor read (`bundleState=revoked`). They stop, switch to the active bundle, map `audio.phraseIndex` → new seconds (identity unchanged) and resume at the **confirmed** phrase. Legacy clients follow the legacy rule |
| Client mid-playback on the newer bundle when rollback happens | Newer asset is **retained** (not deleted on revoke) until retirement conditions hold | No 403 mid-stream. The switch happens at the revoke signal, not by failure |
| Batch rollback | Revert each book's pointer; stop the wave | as above |
| Rollback of the API release itself | Old API ignores bundles; it serves `books.audioStreamKey`/`sync_maps`, which the activation keeps pointing at the **legacy-compatible** bundle (dual-write until E is stable) | Old clients unaffected; new clients see no `playback` field and fall back (§6 row N4) |

## 6. Compatibility matrix

Versions: **API-old** = `8f2f294` behaviour; **API-new** = E release (bundles + legacy rule). **Web-old** = a tab opened before the E release; **Web-new** after. **Mobile-old** = any installed build without protocol 2 (OTA level unknown); **Mobile-new** = protocol 2. **Audio/map**: *orig* = current pair; *K0/K1/K2* as in §4.3.

| # | API | Client | Bundle state for that book | Behaviour | Supported? |
|---|---|---|---|---|---|
| N1 | new | Web-new / Mobile-new | any active bundle | Versioned map + URL by `bundleId`; renewal by bundle; positions with bundle | ✓ |
| N2 | new | Web-new / Mobile-new | bundle revoked mid-session | Switch at the signal; resume at confirmed phrase | ✓ |
| N3 | new | Web-new / Mobile-new | asset retired while a tab sleeps > 13 h | Renewal `410` → reload descriptor → resume by phrase | ✓ |
| N4 | **old** (API rolled back) | Web-new / Mobile-new | — | No `playback` field → client uses legacy fields (`audioStreamUrl`, unversioned map), keeps the D-6 Σ1/Σ3 runtime checks, disables position protocol 2 (falls back to `POST /progress` reading-only) | ✓ degraded |
| L1 | new | Web-old / Mobile-old | orig, K0 or K1 | Legacy-compatible bundle = newest K0/K1 → coherent within tolerance | ✓ |
| L2 | new | Web-old / Mobile-old | K2 active for new clients | Legacy rule serves the previous bundle (original asset + its map) | ✓ until the legacy window ends |
| L3 | new | Mobile-old | after the legacy window ends (PO-B1-04) | Old client gets the new audio with an old cached/offline map → **incoherent** | ✗ **Unsupported.** Mitigation: the API marks K2 books `sync: unavailable` for clients without protocol 2 after the window, so old clients play audio-only (no hybrid) or text (PP-1 policy) instead of a wrong highlight |
| L4 | new | Mobile-old with an offline copy | any | Offline text works. Hybrid needs the online URL. Under L1/L2 the URL is legacy-compatible; under L3 see L3 | as L1–L3 |
| L5 | old | Web-old / Mobile-old | **K2 activated without the E release** | Incoherent pair, no detection | ✗ **Prohibited by sequencing** (§7): no K2 activation before the E release and the cache drain |
| L6 | old | any | K0 / K1 activated before E | Header-fixed audio with old/new map; legacy unversioned cache up to 25 h | ✓ only for K0/K1, only after the header change (§7 step R1) and its 26 h drain |
| L7 | any | any | candidate / validated, never activated | invisible to clients | ✓ |

Unsupported combinations are excluded by the sequencing below (L5), degraded deliberately (L3), or both.

## 7. Release dependency diagram

```
 C (packaging qualification, local) ─┐                      D (aligner v2 + validators, local) ─┐
                                     │                                                          │
 E-1 (client defect fixes, no contract change) ─────────────────────────────────────────────────┤
                                     ▼                                                          ▼
 R1  E-compat release (API-new + Web-new + Mobile-new via OTA):
       • unversioned sync-map → `no-cache` + ETag            • bundle model + versioned endpoints
       • legacy rule (protocol header)                        • position protocol 2 (04)
       • D-6 runtime checks, seek confirmation (06)           • app/protocol version header (M-4)
                                     │
                                     ▼
 R2  Drain + verify: ≥ 26 h after R1 (map cache) · smoke on staging/prod read-only · version-header
     telemetry shows the installed base (PO decides the legacy window, PO-B1-04)
                                     │
   (candidate preparation G1–G5 may run any time after C/D, on non-production hosts; G6a upload
    of candidates needs wave authorization + storage gate, and serves nothing)
                                     ▼
 G-pilot  K0/K1 activations: Filipenses → James → Marianela (CAS pointer; observe)
                                     ▼
 G-waves  K0/K1 waves sized by the storage gate (03 §6); retire originals as conditions hold
                                     ▼
 G-K2     K2 activations (Genesis pair, Eph/Phil, Exodus…) for protocol-2 clients; legacy rule on
                                     ▼
 R3  Legacy window ends (PO) → L3 mitigation active → retire K2 originals
```

**Ordering rules (binding for G):** (1) no activation of any kind before R1 is deployed **and** verified, and the 26 h drain has passed; (2) no K2 activation unless the legacy rule is active and verified; (3) retirement only per §4.4; (4) candidate preparation and validation never depend on R1.

## 8. Saved positions during recovery

| Case | Handling |
|---|---|
| Saved `audio` refers to bundle *n*; client loads bundle *n+1* (same `phraseSetHash`) | seconds := start of `audio.phraseIndex`'s effective interval in *n+1* (`06` §3); the D-3 resume prompt shows the phrase, not seconds |
| Saved `audio` refers to a revoked bundle | same as above, using the active bundle |
| Saved position from a legacy client (reading only) | unchanged (`04` §6) |
| Phrase becomes unmatched in the new map | D-1: preceding narratable phrase |
