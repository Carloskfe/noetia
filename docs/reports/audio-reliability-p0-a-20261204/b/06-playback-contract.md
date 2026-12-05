# NEM-027 Checkpoint B — 6. API and client playback contract specification

> **Checkpoint B.1 notice (2026-12-04).** §2–§3 are superseded by [`../b1/05`](../b1/05-asset-map-activation-compatibility.md) (PA-B03); the §4 seek rule by [`../b1/06`](../b1/06-seek-confirmation-spec.md) (PA-B04); the §6 write envelope by [`../b1/04`](../b1/04-persistence-architecture.md) (PA-B02). The text below is kept unchanged as historical evidence.

**Status: PROPOSED.** Extends `a1/product-contract.md` (timeline model §2, resolver §3, D-3 §4, D-4 §5, D-6 §6). Approved PO rules are marked **[D-n]**; open items are **BP-n** proposals. Field names below are contract proposals for PA review, not approved schema. Any API change or migration needs separate authorization.

## 1. Responsibilities

| Concern | Backend (API) | Client (web and mobile) | Shared module `reading-sync` (vendored, identical) |
|---|---|---|---|
| Authorization | `JwtAuthGuard` + `SubscriptionGuard` on every endpoint below (as today, `books.controller.ts:97-99`) | send bearer token | — |
| Playable URL | issue presigned URL + `expiresAt`; renewal endpoint | use **only** `audio.url` (never `audioStreamKey`, fixes F02); renew before expiry | `shouldRenew(now, expiresAt)` |
| Duration | serve `audio.durationSeconds` from the asset manifest / P-B | show the decoder's own value `D_rep`; flag Σ1 when `T_max > D_rep + 2 s` | `playableHorizon(...)` |
| Readiness / capability | `capabilities` (§2) from B8 state | choose modes; text-only fallback | `availableModes(capabilities)` |
| Map availability, version, compatibility | `sync.mapVersion`, `sync.audioAssetSha256` vs `audio.sha256` → `sync.compatible` | refuse hybrid when incompatible (D-6 "invalid sync data") | — |
| time → phrase | — | call shared function | `resolveTime(index, t)` |
| phrase → time | — | call shared function, execute seek | `resolveSelection(N, p)` [D-1], `navigate(N, r, ±2)` [D-2], `seekTarget(phrase)` |
| Seek confirmation | — | measure landing; apply rule | `confirmSeek(phrase, target, landing)` (PA-A1-05 rule) |
| Position ordering | accept/reject writes per §6 | queue, flush, retry | `makeProgressWrite(...)` |
| Errors | stable machine codes (§7) | bounded recovery [D-6] | `recoveryPlan(errorCode, attempt)` |

## 2. Book playback descriptor

Returned by `GET /books/:id` as a new `playback` object (additive; existing fields kept for compatibility until clients migrate; `audioStreamKey` stops being needed by clients).

```jsonc
"playback": {
  "capabilities": { "text": "ready", "audio": "ready|unavailable|quarantined", "sync": "ready|unavailable|incompatible|quarantined" },
  "audio": {
    "url": "https://storage.noetia.app/…",       // presigned, never a raw key
    "expiresAt": "2026-12-05T06:00:00Z",
    "renewAfter": "2026-12-05T04:00:00Z",         // expiresAt − margin
    "sha256": "…",                                 // active asset identity
    "durationSeconds": 993.909,                    // decoded duration (manifest); null if unknown
    "mime": "audio/mpeg"
  },
  "sync": {
    "mapVersion": 7,
    "phraseSetHash": "…",                          // identity of the phrase list (B3)
    "audioAssetSha256": "…",                       // asset the map was timed against
    "compatible": true,                            // audioAssetSha256 == audio.sha256
    "maxTimedEndSeconds": 976.2                    // T_max (max end over timed phrases, not last element; F16)
  }
}
```

Rules: `audio` is omitted when `capabilities.audio ≠ ready`; `sync.compatible=false` ⇒ clients offer text-only and audio-only, **not** hybrid. Until P-B exists, `sha256`/`durationSeconds`/`mapVersion` come from manifests (I2) or are `null`; `null` duration ⇒ clients rely on `D_rep` and Σ checks.

## 3. Endpoints

| Endpoint | Purpose | Notes |
|---|---|---|
| `GET /books/:id` | descriptor above | existing endpoint, additive |
| `GET /books/:id/audio-url` *(new)* | renewal: `{url, expiresAt, renewAfter, sha256}` | cheap presign; same guards; if `sha256` changed since the client loaded, client reloads map/descriptor (asset swapped at activation) |
| `GET /books/:id/sync-map` | phrases + `ETag: "<mapVersion>"`; `Cache-Control: private, no-cache` with ETag revalidation (replaces `max-age=3600, swr=86400`, F18) | mobile offline copy stores `mapVersion` and `phraseSetHash` |
| `GET /books/:id/progress` / `POST` | §6 | contract change → separate authorization |

## 4. Resolution and navigation (shared module)

Inputs: phrases array (canonical order), `δ` (one shared constant, **BP-8**).

- **Narratable set** `N` = positions with `type` text (or absent), not `exception`, numeric `0 ≤ start < end`. Headings, paragraph breaks, unmatched phrases are never in `N`.
- **time → phrase** (`resolveTime`): `t' = t − δ`; containing intervals → greatest start (tie: lowest position); none → hold the latest ended; before the first → none (−1). Implemented with a start-sorted index (O(log n)); **never** assumes array order equals time order (fixes F14). Same answer on both platforms (fixes F15).
- **phrase selection → time** (`resolveSelection`) **[D-1]**: `p ∈ N` → `p`; else nearest `q < p` in `N`, across chapters; else **BP-1** (proposal: `N[0]`); `N = ∅` → D-6. Never seeks to 0 because of a 0/0 marker; a real interval starting at 0 is valid. Highlight shows the resolved phrase.
- **±2** (`navigate`) **[D-2]**: rank arithmetic over `N` in canonical order, across chapters; boundaries **BP-2/BP-3**. A target that was mis-anchored in time may move audio backward; tolerated and logged, not reordered. After B4 correction this disappears by construction.
- **Seek target**: `start + min(nudge, dur/2)` where nudge follows **BP-8**.
- **Seek confirmation** (PA-A1-05): confirmed iff `s_p ≤ t_land − δ < e_p` and `|t_land − t*| ≤ min(0.25, (e_p − s_p)/2)`. Unconfirmed ⇒ no position write, restore previous confirmed position, D-6 "failed or clamped seek".
- **Playable horizon / duration display**: progress bar uses `audio.durationSeconds` when present and confirmed by `D_rep` within 2 s; otherwise `H` per `a1/product-contract.md` §2.1. `max(D_rep, T_max)` is never used (PA-A01).

## 5. Client behaviour (B6)

| Capability | Web (`reader/[id]/page.tsx`) | Mobile (`ReaderScreen.tsx`, `useAudioPlayer.ts`) | Fixes |
|---|---|---|---|
| Text-only reading | always available when `capabilities.text=ready` | same; offline from downloaded copy | — |
| Audio-only listening | `<audio src=playback.audio.url>`; listeners attached via element-keyed callback ref (not an effect that runs before mount) | `Sound` from `playback.audio.url`; cached/offline path loads URL when online, else text-only | F02, F03, F04, F05 |
| Hybrid | only when `sync.ready && compatible` | same | F33 runtime guard |
| Highlight | `resolveTime` on `timeupdate`; one δ | same on `onPlaybackStatusUpdate` | F14, F15 |
| Select phrase → seek | `resolveSelection` → seek with operation id; confirm on `seeked` | same on `setPositionAsync` resolution + status | F06, AR-12 |
| ±2 phrases | buttons replace ±10 s | buttons replace ±15 s (`AudioPlayerBar`) | F07 |
| Chapter boundaries | none special: canonical order + one asset timeline | same | — |
| Speeds 0.75/1/1.25/1.5/2 | use `reader-preferences` `SPEEDS`; apply on element mount and on change | already 5 speeds; apply after every load | F08, F04 |
| Full timeline | §4 duration rule | same; no "last element" duration | F16 |
| URL renewal | timer at `renewAfter` and on `error` (403): fetch `/audio-url`, swap `src`, seek to last **confirmed** position, restore play state and rate | same (new) | F21 |
| Recovery | D-6 bounded: renew URL ≤ 2 attempts, reload ≤ 1, then notice + text-only; saved audio position kept | same | D-6 |
| Background / interruptions | `pagehide`/`visibilitychange` flush | `AppState` flush; interruption mode set explicitly; device-verified at F | F09, F10, F22 |

## 6. Position persistence (B7) [D-3, D-4; mechanism BP-9]

**Logical state per (user, book)** [D-3]: `reading` = `{phraseIndex}` and `audio` = `{phraseIndex, seconds, assetSha256}` (last **confirmed** audio position).

| Event | reading | audio |
|---|---|---|
| Hybrid playback, confirmed position changes | = audio phrase | updated (throttled ≤ 1 write / 10 s while playing, plus on pause) |
| Text-only scroll/page | updated (debounced 1.5 s) | **unchanged** [D-3] |
| Returning to audio from text-only | — | prompt: resume `audio` or choose phrase [D-3]; BP-4/6/7 for no position / cancel / equal |
| Failed/unconfirmed seek | unchanged | unchanged [D-3] |
| Asset changed (`assetSha256` differs) | unchanged | `seconds` re-derived from `phraseIndex` via the new map (identity is stable, time is not) |

**Write envelope** (proposed for O-2): `{opId: uuid, deviceId, kind: "reading"|"audio", position…, eventTime (client clock), clientSentAt}`. Server computes `skew = serverReceivedAt − clientSentAt` per request and orders by `eventTime + skew` (bounded); a write older than the stored one for the same `kind` is acknowledged but not applied; repeated `opId` is idempotent. Backward movement is valid because order is **time of intent**, not position (D-4 forbids furthest-wins). Account/book boundaries enforced by guards and path.

**Offline mobile:** queue of envelopes (not a single "synced:false" copy, fixes F11), each marked done on 2xx; replay in order on reconnect; stale ones are discarded by the server rule.

**Flush:** web flushes on unmount, `pagehide`, `visibilitychange=hidden` (`fetch keepalive`); mobile on blur, background, unmount (fixes F09/F10).

**Storage:** requires an additive migration (two position columns or a small table plus `lastEventTime` per kind) and DTO validation of `phraseIndex` range — **separate authorization; protected reader data.** Existing `phraseIndex` becomes `reading` (BP-5).

## 7. Error contract

| Code | Meaning | Client action |
|---|---|---|
| `AUDIO_URL_EXPIRED` (storage 403) | presign expired | renew via `/audio-url`, resume at confirmed position |
| `AUDIO_UNAVAILABLE` | `capabilities.audio ≠ ready` | text-only notice [D-6] |
| `SYNC_INCOMPATIBLE` | map timed against another asset | audio-only + text-only; no hybrid |
| `SYNC_UNAVAILABLE` / `SYNC_INVALID` (`N = ∅`) | no usable map | text-only + audio-only |
| `SEEK_UNCONFIRMED` (client-side Σ3) | clamped/failed seek | restore, D-6 path, no write |
| `PROGRESS_STALE` (2xx with `applied:false`) | write older than stored | drop from queue |
| `NETWORK` | transient | bounded retry with backoff (≤ 3) |

Diagnostics (Σ1/Σ3/incompatibility) logged without user content; telemetry design is outside this checkpoint.
