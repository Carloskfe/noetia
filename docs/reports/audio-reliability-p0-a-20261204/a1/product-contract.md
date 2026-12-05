# NEM-027 — Revised synchronized-reading product contract (Checkpoint A.1)

**Status:** design for PA review. Nothing here is implemented.
**Supersedes:** the "Common contract" paragraph of the Checkpoint A report §13, which proposed `effectiveDuration = max(media, max timed end)` and an "unsorted-robust resolver". PA-A01 and PA-A02 rejected both framings; this document replaces them. The Checkpoint A report itself is preserved unchanged.

Every statement carries one label:

| Label | Meaning |
|---|---|
| **[APPROVED D-n]** | Binding PO requirement ([PO approval record](../../../engineering-missions/IN-PROGRESS/PO-APPROVAL-NEM-027-2026-12-04.md)) |
| **[PROPOSED]** | Engineering design proposal; needs PA review, and a PO decision where marked **PO** |
| **[EVIDENCE]** | Observed in Checkpoint A or A.1 (source cited) |
| **[FUTURE]** | Needs a later, separately authorized checkpoint |

---

## 1. Vocabulary

| Term | Definition |
|---|---|
| **Phrase** | One element of `sync_maps.phrases`. Its identity today is its **canonical position** (array position), which equals `index` in every examined indexed map [EVIDENCE: A §5.1; A.1 local-dev run] |
| **Canonical order** | Array order of the phrase list, i.e. the displayed reading order. Never re-sorted by time |
| **Structurally timed** | `startTime` and `endTime` are JSON numbers, `startTime ≥ 0` and `endTime > startTime`. A phrase timed from exactly 0 **is** timed [APPROVED D-1] |
| **Narratable phrase** (= "matched, narratable") | `type` is `text` (or absent), `exception` is not `true`, and it is structurally timed [APPROVED D-1/D-2 for the concept; the exact predicate is PROPOSED] |
| **Unmatched phrase** | A `text` phrase that is not narratable: an alignment exception, zero duration, or invalid numbers. Headings and paragraph breaks are **markers**, neither narratable nor unmatched |
| **Structural validity** | Whether timestamps are well-formed and ordered. Measured by the P-2 SQL |
| **Semantic alignment accuracy** | Whether the words spoken at a phrase's timestamps are that phrase's words. **Not measurable from the map alone**; needs transcript or audio comparison [EVIDENCE: A §5.3] |
| **Runtime resolution** | Mapping a playback time to the phrase to highlight (§3.2) |
| **Navigation** | Moving between phrases by user command (tap, ±2), defined over canonical order (§3.3) |

---

## 2. Timeline model (PA-A01)

### 2.1 Five quantities, never conflated [PROPOSED]

| Symbol | Quantity | Source (web / native) | Trust |
|---|---|---|---|
| `D_rep` | **Actual reported media duration** | `audio.duration`, updated on `durationchange` / expo-av `durationMillis` | Reported by the decoder; **wrong for concatenated MP3s** on header-trusting engines (Firefox, WebKit report 280 s for a 994 s file) [EVIDENCE: A §6.2]. It may **grow** during playback (Firefox) |
| `S` | **Actual seekable ranges** | `audio.seekable` (TimeRanges) / no native equivalent: **unknown** on native | What the engine says it can seek to now |
| `D_exp` | **Expected full-book duration** | Not available today. FUTURE: the decoded duration measured at packaging time (B-2 protocol) and served as book metadata | An expectation, not proof of playability |
| `T_max` | **Maximum valid synchronization timestamp** | max `endTime` over structurally timed phrases (P-2 `max_timed_end_s`) | Describes the map, not the media. Today's clients use the **last array element** instead (F16), which fails when the map ends with a marker [EVIDENCE: A §5.2, local maps] |
| `P_conf` | **Confirmed playback position** | `currentTime` after a seek **completes and verifies** (§2.3), or during uninterrupted playback | The only time ever persisted as an audio position (§4) |

**Rule [PROPOSED]:** `max(D_rep, T_max)` is **never** used as the playable duration, and no UI may present a time as playable on that basis. The **playable horizon** `H` is:
- web: the end of the seekable range that contains, or is closest to, the target;
- native: `D_rep` until a confirmed seek proves more.

`H` is re-evaluated on every `durationchange` and `progress` event.

### 2.2 Detecting discrepancies [PROPOSED]

| Signal | Condition | Meaning |
|---|---|---|
| Σ1 metadata | After `loadedmetadata`, `T_max > D_rep + 2 s` | The media declares less than the map needs. A packaging anomaly (F01) or a wrong map. **Suspect, not proof** |
| Σ2 seekability | Target `t > H` | The seek is unlikely to land |
| Σ3 confirmation | Seek completes with `|currentTime − target| > 0.75 s`, or `ended` fires right after a seek, or playback restarts at 0 | **Clamped or failed seek: a confirmed runtime defect for this session** |
| Σ4 server | P-1 classifies the object `suspect_packaging_anomaly`; FUTURE `D_exp` vs `T_max` mismatch | Library-level evidence; drives B-2 |
| Σ5 growth | `D_rep` increases during continuous playback | Header-trusting engine discovering real length; never treat the earlier value as final |

### 2.3 Handling without misleading the user or corrupting progress [PROPOSED]

1. **Seek protocol.** Every seek gets an operation id. On completion (web `seeked`; native `setPositionAsync` resolution plus status), Σ3 is evaluated. Only a verified seek updates `P_conf`. Completions of superseded operations are ignored [addresses A AR-12].
2. **No silent clamping.** If Σ3 fires: do not write any position; restore the previous `P_conf`; enter the D-6 path for "failed or clamped seek" (§6).
3. **Audio progress bar** spans `H` when no anomaly is detected. When Σ1 is present, the part beyond `H` is shown as *not yet available* rather than drawn at sync scale. Book-level reading progress stays text-based and unaffected.
4. **Never restart at 0.** A seek that ends at 0 when the target was > 0 is a Σ3 failure, not a valid position.
5. **Diagnostics.** Σ1/Σ3 occurrences are logged without user data. FUTURE: telemetry, out of A.1 scope.

The full-book timeline is ultimately correct only when the media itself is playable and navigable to `T_max`. That is a **media fix** (D-7 / B-2), not a client computation. The client rules above make failures visible and harmless in the meantime.

---

## 3. Phrase resolution and navigation (PA-A02)

### 3.1 What a resolver can and cannot do [PROPOSED]

- A resolver that tolerates unsorted or overlapping intervals **prevents structural failures**. Today's early-break scan never highlights 102 Marianela phrases [EVIDENCE: A §5.3].
- It **cannot** make a mis-anchored phrase match the spoken words. In Marianela, 41 of 73 start-time regressions are short phrases whose text is present at the expected place in the transcript but whose stored time points to an earlier occurrence (median 3.6 s early) [EVIDENCE: A §5.3]. A correct resolver will still highlight those phrases at the wrong moment.
- **Resolver improvements do not remove the need to correct proven alignment defects** (aligner fix plus timestamp-only re-alignment under D-5, FUTURE B-4).
- The resolver never reorders displayed text and never changes `index`, position, `type` or `exception`. It builds a private, time-sorted lookup over **references** to canonical positions.

### 3.2 Runtime resolution: time → phrase [PROPOSED]

Let `t' = t − δ`, where `δ` is one constant shared by web and mobile. Today web uses 0.25 s and mobile 0 (F15); **the value is a PO/PA choice**. Candidates are narratable phrases only.

| Situation | Deterministic rule |
|---|---|
| Exactly one candidate interval `[s, e)` contains `t'` | That phrase |
| **Overlap**: several contain `t'` | The one with the **greatest start** (most recently started); tie → lowest canonical position |
| **Gap**: none contains `t'`, and some candidate ended at or before `t'` | **Hold** the candidate with the greatest `end ≤ t'`; tie → greatest start, then lowest position |
| Before the first candidate start | **No active phrase** (−1), on both platforms. Mobile currently returns 0, often a heading [EVIDENCE: A OBS-M1] |
| **Invalid timestamps** (non-numeric, negative, end < start), zero duration, exception | Never a candidate. Never resolved to time 0. Counted by P-2 |
| No candidates at all | Resolution disabled → D-6 "invalid synchronization data" |

Properties to test (shared golden vectors, FUTURE B-1): stateless (same `t` gives the same answer); identical on web and mobile; O(log n) via a sorted start index.

### 3.3 Navigation over canonical order [APPROVED D-1, D-2; boundaries PROPOSED]

Let `N` be the ascending list of canonical positions of narratable phrases.

**Tap / select (D-1).** User selects position `p` in hybrid mode:
1. If `p ∈ N`, the target is `p`.
2. Else, scan **backward** in canonical order, across chapters, for the nearest `q < p` with `q ∈ N`. The target is `q` [APPROVED D-1].
3. Else, no preceding narratable phrase exists: target = `N[0]`, the first available narrated phrase. **PO decision pending** (PA recommendation; not approved).
4. If `N` is empty → D-6.

Seek to the target's start, plus the shared nudge if adopted. The highlight shows the **target**, not `p` [APPROVED D-1]. In text-only mode, selection keeps its normal text behaviour [APPROVED D-1].

**±2 (D-2).** Let `r` be the rank in `N` of the current phrase:
- the active phrase while playing or paused in hybrid;
- if no phrase is active (before the first one), `r = −1`;
- if the current position is a non-narratable phrase, resolve it per D-1 first.

Then:
- **Forward:** target rank `r + 2`. **Back:** `r − 2`. Ranks count only narratable phrases, across chapters, in canonical (not time) order [APPROVED D-2].
- **Beginning of book [PROPOSED, PO]:** if `r − 2 < 0`, go to `N[0]`. If already at `N[0]`, re-seek to its start (a "restart phrase" gesture). The back control stays enabled.
- **End of book [PROPOSED, PO]:** if `r + 2 > |N| − 1`, go to the last narratable phrase. If already there, do nothing, and the control shows as disabled. Never seek past `min(T_max, H)`.
- **Time vs order:** if a regressed (mis-anchored) phrase is the target, the audio may jump *backward* while the text moves forward. That is the visible symptom of an alignment defect (§3.1). It is logged as Σ-data and not "fixed" by reordering.

---

## 4. Reading vs listening position (D-3)

### 4.1 Logical state [APPROVED D-3 concepts; names are not schema]

- **R**, the current reading position: a canonical position.
- **A**, the last confirmed audio position: a narratable canonical position plus a media time `P_conf`. It may be absent.

### 4.2 Transitions [APPROVED D-3 rules; specifics PROPOSED]

| Event | R | A | Notes |
|---|---|---|---|
| Hybrid playback progresses (confirmed, continuous) | := active phrase | := active phrase + time | Positions advance together [APPROVED] |
| Hybrid tap / ±2 → seek **confirmed** | := target | := target + `P_conf` | D-1 resolution applies [APPROVED] |
| Hybrid seek **failed / clamped / pending** | unchanged | unchanged | [APPROVED: no corruption] → D-6 |
| Text-only scroll / page / tap | := new position | **unchanged** | [APPROVED] |
| Return to audio → resume prompt **opened** | unchanged | unchanged | [APPROVED: opening writes nothing] |
| Prompt → "Resume" | := A (after confirmation) | unchanged until confirmation | |
| Prompt → "Choose phrase" `p` | := D-1(p) after confirmation | := D-1(p) after confirmation | |
| Prompt → **cancel** | unchanged | unchanged | [PROPOSED, PO] stay in text-only; nothing written |
| Return to audio with **no A** | — | — | [PROPOSED, PO] the prompt offers "Start from where you are reading" (D-1 applied to R) and "Choose phrase"; no "Resume" option |
| Return to audio when R = A | — | — | [PROPOSED, PO] resume directly without a prompt (less friction; same outcome as "Resume") |
| Pause in hybrid, then user reads elsewhere | := new position | unchanged | [PROPOSED] reading-driven movement while paused makes the session text-only; the next play shows the prompt |

### 4.3 Existing progress and migration [PROPOSED, PO]

- Today one `reading_progress.phraseIndex` per (user, book) is written by audio **and** reading paths [EVIDENCE: A §7].
- Proposal: it becomes **R** unchanged, and **A starts absent** for every existing row (its provenance is unknown). The first return to audio then behaves like today: start from the reading position. This needs no backfill and no change to existing values.

### 4.4 Minimum changes identified — not implemented [FUTURE, each needs authorization]

| Layer | Minimum change | Why it cannot be avoided |
|---|---|---|
| Persistence | Store A beside R per (user, book): a nullable audio phrase + seconds + ordering metadata (§5). **Additive migration** | D-3 and D-4 require A to survive across devices. Client-only storage fails D-4 |
| API | `GET/POST /books/:id/progress` carries R and optional A plus write metadata, with a validated DTO and an atomic upsert. **API contract change** | Today the body is unvalidated and has one field [EVIDENCE: A §7] |
| Web | Seek protocol (§2.3); reading saves never touch A; flush on unmount / `pagehide`; prompt rules (§4.2). The existing start-position prompt (`page.tsx:366-385`) is the base | F04, F09, AR-12 |
| Mobile | Same, plus progress saves during playback (F10), marking local copies synced (F11), an offline queue scoped by user and book, and the presigned URL (F02) | F02, F03, F10, F11 |

---

## 5. Cross-device recovery (D-4) — design options [PROPOSED; no mechanism approved]

Requirements recap [APPROVED D-4]:
- The most recent **legitimate** position wins.
- Delayed or offline writes must not overwrite newer progress.
- Moving backward is legitimate.
- Furthest-position-wins is **excluded**.

| Option | Mechanism | Clock skew | Offline device that really is newest | Concurrency | Cost |
|---|---|---|---|---|---|
| O-1 server revision (optimistic concurrency) | Client sends the revision it last saw. The server rejects stale bases | Immune | **Rejected** even when legitimate; needs a user prompt | Safe | Low |
| O-2 corrected event time | Client stamps the **user-action time**, corrected by a server-time offset learned from each response (HLC-style). The server applies a write only if newer than the stored event time; future times are clamped to receive time + small bound | Bounded by clamp + offset learning | Applied correctly | Last action wins | Medium |
| O-3 O-2 + reconciliation prompt | As O-2. When an incoming write is older than the stored one but from another device, the client offers "continue where you left off on the other device?" | as O-2 | Applied + user choice | as O-2 | Medium + UX |

Common to every option:
- **Idempotency:** a client write id, so retries are no-ops.
- **Per-device sequence**, for ordering inside one device.
- The server **echoes the stored state**, so the client converges.
- Writes are keyed by the JWT user and the path `bookId`; body-supplied ids are rejected.
- The offline queue is **scoped to the signed-in user**, so no cross-account replay after an account switch.
- A **failed write never overwrites** local newer state.

**Engineering recommendation:** O-2. **PO/PA decision needed** before B-3. Each option needs an additive migration and an API change, so separate authorization.

---

## 6. Unrecoverable audio errors (D-6) — recovery design [APPROVED principles; specifics PROPOSED]

| Failure | Detection | Bounded recovery | On exhaustion |
|---|---|---|---|
| Expired URL | `error` / HTTP 403 after the 12 h presign window [EVIDENCE: A §6.3] | Re-fetch the book for a new URL → reload → seek to `P_conf` → verify. Max 2 attempts | Notice + offer text-only; A kept |
| Temporary network failure | `stalled` / `error` with network code; native status error | Back-off 1 s, 3 s, 9 s (3 attempts), keeping position | as above |
| Media loading failure | decode / unsupported-source error | 1 URL refresh | as above |
| Failed or clamped seek | Σ3 (§2.2) | Reload metadata once and re-seek once. **No loop** | "Audio for this part isn't available right now" + offer text-only; A unchanged; R may follow the text |
| Invalid sync data | No narratable phrases, or all timestamps invalid | none (deterministic) | Text-only with notice. Playback without sync only if the PO wants it: **PO decision** |
| Unavailable audio | No URL / 404 / missing object | none | Text-only with notice |

Invariants [APPROVED]:
- Attempts are bounded per session.
- Never a silent restart at 0.
- A is never overwritten by a failed or unconfirmed position.
- A is kept for a later attempt.

User-facing copy follows the Voice & Style Guide: statement + action, no "Error:" prefix. The copy itself is out of A.1 scope.

---

## 7. Sync-map changes (D-5) — gate design [APPROVED rule; tooling PROPOSED, FUTURE]

| Change class | Definition | Rule |
|---|---|---|
| **Timestamp-only** | Same length, same per-position (`type`, normalized-text fingerprint). Only `startTime` / `endTime` / `exception` differ | Allowed **when the data write itself is authorized**. Must not re-split or renumber [APPROVED]. Note: flipping `exception` changes the narratable set, and therefore ±2 targets, but not identity |
| **Identity-changing** | Any difference in length, order, `type` or normalized text at any position | **Prohibited** unless every protected reference is reconciled [APPROVED]: reading progress (R), A, fragments, bookmarks, club anchors, shared content, Escucha Juntos state |

Proposed tooling (FUTURE B-4, no writes):
- an identity-diff gate run **before** any map write. It reuses the A1 split-stability harness approach. It would have flagged Salmos (3,299 positions shifted) and Filipenses [EVIDENCE: A §5.1];
- a reconciliation plan format (old → new position map + per-table impact counts) for PO review.

No reset, re-ingestion, regeneration or migration is authorized.

---

## 8. Boundary proposals needing a PO decision (summary)

| # | Topic | Proposal |
|---|---|---|
| BP-1 | D-1, no preceding narratable phrase | Resolve to the first narrated phrase `N[0]` (PA recommendation) |
| BP-2 | D-2 at beginning | Clamp to `N[0]`; at `N[0]`, restart the phrase |
| BP-3 | D-2 at end | Clamp to the last narratable phrase; at the end, no-op with the control disabled |
| BP-4 | D-3, no previous A | Prompt: "Start from where you're reading" / "Choose phrase" |
| BP-5 | D-3 migration | Existing `phraseIndex` → R; A absent |
| BP-6 | D-3 cancel | Stay in text-only; nothing written |
| BP-7 | D-3, R = A | Resume without a prompt |
| BP-8 | Shared offset δ | One value on both platforms (web 0.25 s today, mobile 0) |
| BP-9 | D-4 mechanism | O-2 corrected event time + idempotency (recommendation) |
| BP-10 | D-6, invalid sync data | Text-only only, or also allow unsynchronized playback |
