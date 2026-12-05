# C/D-5 §4: player seek-controller architecture (DESIGN ONLY; no application change)

**Status:** proposal for a future, separately authorized implementation mission.
- Application code was **read, not modified**, at the branch base `8f2f294`.
- Approved product decisions are preserved: D-1, D-2, Escucha Activa behaviour, and the tap-to-confirm jump.
- Unapproved behaviour is marked **PROPOSAL**.

## 0. Core invariant

> **Canonical synchronization timestamps represent the qualified asset timeline, independently of browser, operating system or playback engine.** Stored phrase timestamps are never modified to compensate for engine behaviour. Any compensation lives in the player, is keyed by a *qualified* engine/asset model, and can be switched off without touching data.

## 1. Current application (read-only findings)

| Concern | Web (`services/web`) | Mobile (`services/mobile`) |
|---|---|---|
| Player | `HTMLAudioElement` (`app/(reader)/reader/[id]/page.tsx:106`) | `expo-av` `Audio.Sound` (`src/hooks/useAudioPlayer.ts:89`) |
| Phrase → time (seek) | `seekToPhrase` = `startTime + min(0.25 s, duration/2)` (`lib/reader-utils.ts:97-102`) | `setPositionAsync(startTime × 1000)` (`useAudioPlayer.ts:151-153`): **no** nudge |
| Time → phrase (highlight) | `phraseAt(currentTime − 0.25)`; linear scan skipping zero-length markers (`reader-utils.ts:49-95`, offset resolver `:93`) | `findActivePhraseIndex(position)`: no offset (`useAudioPlayer.ts:33-41`) |
| Universal offset | `PHRASE_SYNC_OFFSET_SECONDS = 0.25` applied to every book, engine and rate (`reader-utils.ts:85`) | none |
| Text-click seek | `handlePhraseClick` → confirm while playing (`pendingJumpIndex`) → `seekToIndex` → `seekAndMaybePlay` (`page.tsx:504-524`, `341-355`) | `handlePhrasePress` → `seekToPhrase(item)` (`ReaderScreen.tsx:243-250`) |
| Seek confirmation | **none.** `currentTime` is assigned; the `seeked` event is not observed; a seek before metadata is deferred to `loadedmetadata` (`page.tsx:341-350`) | none (`setPositionAsync` promise only) |
| Audio → highlight | `timeupdate` events (≈ 4 Hz in browsers) → `setActivePhraseIndex` (`page.tsx:210-216`) | `setOnPlaybackStatusUpdate` → position (`useAudioPlayer.ts:90-95`) |
| Unmatched phrase selected | phrase has `startTime = endTime = 0` → `seekToPhrase` returns **0** → jumps to the beginning of the book. **Contradicts approved D-1** (seek to the nearest preceding narrated phrase) | `seekToPhrase` seeks to 0 as well |
| ± navigation (D-2) | ±15 s skip buttons; no ±1/±2 narrated-phrase navigation | ±15 s (`useAudioPlayer.ts:138-145`) |
| Saved position | `GET/POST /books/:id/progress` stores `phraseIndex` only (`api/src/books/reading-progress.service.ts:16`); debounced 1.5 s; resume = `seekToPhrase(savedIndex)` after `loadedmetadata` | the same endpoint plus offline `progress-storage`; seek-on-load skipped when the saved phrase's `startTime` is 0 (`ReaderScreen.tsx:151-162`) |
| Playback rate | `playbackRate` from preferences, re-applied on `loadedmetadata` (`page.tsx:123-150`) | `setRateAsync(rate, true)` (pitch-corrected) |
| Duration | `effectiveDuration(audio.duration, phrases)` | the same, because expo-av under-reports concatenated MP3s (`useAudioPlayer.ts:43-56`) |
| Asset / map versions | `GET /books/:id/sync-map` is unversioned; the asset URL comes from the book record; no bundle identity (B.1 `05`) | the same |
| Errors and recovery | expired presigned URL → refetch book → resume at the last `currentTime` (5 s loop guard) (`page.tsx:217-233`, `131-150`) | load error message; no resume |

**Consequences** (inputs to the design, not fixes made here):
1. **Web and mobile resolve phrases differently.** Web applies the 0.25 s offset; mobile applies none.
2. **The 0.25 s offset partly offsets unrelated errors at once.** Early VTT marking, frame snapping, and Chromium landing about 1,105 samples early (C4-F1). Firefox lands about 25 ms late (C4-F2). So the net error differs by engine and sample rate, and nothing in the code can tell them apart.
3. **"Seek done" is assumed, not observed.** A seek issued during an earlier seek, or while buffering, is indistinguishable from a completed one.
4. **D-1 is not implemented.** Selecting an unmatched phrase seeks to 0.

## 2. Five positions (kept distinct everywhere)

| # | Name | Meaning | Source | Available at runtime? |
|---|---|---|---|---|
| P1 | **Requested canonical position** `t_req` | the canonical asset time the user's action resolves to (phrase start under D-1/D-2, scrub value, saved position) | sync map (qualified timeline) + navigation rules | yes |
| P2 | **Engine seek command** `t_cmd` | the value written to the engine (`currentTime`, `setPositionAsync`) | `t_req` + engine compensation (§4), if qualified | yes |
| P3 | **Observed engine position** `t_obs` | what the engine reports after the seek and during playback | `currentTime`, `positionMillis`, `seeked` / status events | yes |
| P4 | **Effective content position** `t_eff` | where the decoded audio actually is on the canonical timeline | laboratory only: decoded-content location against an independent reference (C/D-4 instrumentation) | **NO**: no acoustic reference is available in production |
| P5 | **Confirmed canonical position** `t_conf` | the position the controller is willing to assert to the UI (highlight, persistence) | `t_obs` mapped back through the qualified engine model (inverse of P2), only after confirmation | yes (as an estimate with a stated validity) |

**Explicit limitation.** A production seek controller **cannot measure P4.**
- `currentTime` and the `seeked` event report the engine's own clock. They are **not** proof that the decoded content is at the canonical time; C4-F1 is exactly that case.
- Runtime correctness of P5 therefore rests on **laboratory qualification** of the engine model (Q-10E, C/D-4/C/D-5), not on runtime observation.

| Runtime-observable signals | Laboratory-only measurements |
|---|---|
| `seeking` / `seeked` events, `readyState`, `currentTime` progression, stalls (`waiting`), `playbackRate` | decoded-content seek landing (P4), engine offset per rate and header (Q-10E), packaging-induced error (Q-10P) |

## 3. Proposed interface (TypeScript sketch, PROPOSAL)

```ts
type CanonicalSeconds = number & { __brand: 'canonical' };   // P1 / P5: qualified asset timeline
type EngineSeconds = number & { __brand: 'engine' };         // P2 / P3

interface EngineModel {            // produced by laboratory qualification, never inferred at runtime
  id: string;                      // e.g. 'chromium-147/mpeg2-22050/lame-gapless'
  qualified: boolean;              // Q-10E evidence exists for (engine, version range, sample rate, header class)
  toEngine(t: CanonicalSeconds): EngineSeconds;     // P1 -> P2
  toCanonical(t: EngineSeconds): CanonicalSeconds;  // P3 -> P5
  uncertaintyS: number;            // measured, from Q-10E
}

interface SeekRequest { seq: number; target: CanonicalSeconds; reason: 'phrase' | 'nav' | 'scrub' | 'resume' | 'reload'; play: boolean;
                        bundleId: string; phraseIndex?: number; }

interface SeekOutcome { seq: number; status: 'confirmed' | 'superseded' | 'timeout' | 'failed' | 'unverified-model';
                        tObs?: EngineSeconds; tConf?: CanonicalSeconds; residualS?: number; }

interface SeekController {
  request(r: Omit<SeekRequest, 'seq'>): Promise<SeekOutcome>;  // latest request wins
  position(): { tConf: CanonicalSeconds | null; validity: 'confirmed' | 'estimating' | 'unknown' };
  onBundleChange(bundleId: string): void;                     // invalidates in-flight seeks
}
```

The resolution **D-1/D-2 → `t_req`** stays in a pure navigation module. It is the same logic as validator v4/v5 `Navigator`, verified against `navigation_vectors.json`, so web and mobile share it.

## 4. Correction mechanisms (evaluated, NOT selected)

| Mechanism | What it covers | Risks | Evidence needed before use |
|---|---|---|---|
| A. Qualified engine-specific offset model | constant engine offsets (C4-F1 Chromium ≈ −1,105 samples on MP3) | engine/version drift; a model applied to the wrong engine doubles the error | Q-10E per engine **version range** and sample rate; a re-qualification trigger on engine upgrade |
| B. Sample-rate-dependent model | the same offset in samples is 25–140 ms depending on rate | rate detection must come from the qualified bundle metadata, not from the browser | asset metadata (rate) in the bundle; Q-10E at each supported rate |
| C. Asset-header-dependent behaviour | Firefox's header-dependent ≈ 25 ms (C4-F2); gapless honoured or not | depends on undocumented engine behaviour | header class recorded in the bundle (e.g. `LAME-A2v2`); Q-10E per header class |
| D. Bounded seek verification / correction | stale or lost seeks; engines that report a different `t_obs` than commanded | **cannot detect content offsets (P4)**; a correction loop on `currentTime` alone can oscillate | runtime: compare `t_obs` with `t_cmd` after `seeked`; at most one re-issue; never iterate on P3 alone |
| E. Engine capability detection | choosing a model; refusing an unqualified engine | user-agent sniffing is brittle | a feature-and-version matrix bound to Q-10E evidence |
| F. Explicit unsupported / degraded behaviour | engines without a qualified model | UX cost | PO policy (proposal: highlight continues on raw `t_obs`; a "sync approximate" indicator; no compensation) |

**Not proposed:**
- a universal 1,105-sample compensation;
- treating `currentTime` or `seeked` as proof of content position;
- per-book timestamp edits.

The existing universal 0.25 s offset should become a **measured, engine-model-scoped parameter**, or be removed. This is a PO/PA decision (D5-3).

## 5. State machine (per player instance)

```
IDLE ──request──► RESOLVING ──t_req──► COMMANDING ──engine accepts──► AWAITING_CONFIRMATION
  ▲                                                  │ (new request: seq+1 → superseded)
  │                                                  ├─ seeked && |t_obs − t_cmd| ≤ ε ──► CONFIRMED ──► PLAYING / PAUSED
  │                                                  ├─ seeked && |t_obs − t_cmd| > ε ──► RE-ISSUE (once) ──► AWAITING_CONFIRMATION
  │                                                  ├─ timeout (bounded, e.g. 3 s, longer while buffering) ──► DEGRADED (position = estimating)
  │                                                  └─ error / source reload ──► RECOVERING ──► COMMANDING (same seq, bundle checked)
  └──────────────── bundle change / unload: every in-flight seq → superseded ─────────────────────────────┘
```

**Invariants** (to be enforced by tests):
- **I-1.** Only the highest `seq` may reach CONFIRMED. Events for an older `seq` are ignored (stale-event protection).
- **I-2.** Highlight and persistence use `t_conf` only in CONFIRMED / PLAYING. In AWAITING / DEGRADED they keep the last confirmed phrase, or show "estimating"; they **never** use `t_cmd`.
- **I-3.** `t_req` comes only from the canonical map and navigation rules. Stored timestamps are never written by the player.
- **I-4.** A seek is bound to a `bundleId`. A bundle change invalidates it (PA-B1-02).
- **I-5.** With an unqualified engine model, `t_cmd = t_req` (no compensation), and the outcome is `unverified-model`.
- **I-6.** The playback rate never changes the canonical mapping. The model is applied in canonical seconds, independent of rate; Q-10 1× and 2× evidence is required per engine.

## 6. Mandatory design cases

| Case | Behaviour (approved / PROPOSAL) |
|---|---|
| Initial playback at 0 | `t_req = 0`; no compensation at 0 (the beginning error is ≈ 0 on both engines, C/D-4); highlight resolves the first narrated phrase |
| Selecting a narrated phrase | `t_req = startTime(i)`; confirm-while-playing kept (approved UX); CONFIRMED → highlight i |
| Selecting an unmatched phrase | **D-1 (approved):** nearest preceding narrated phrase; none → no seek (never 0). Fixes the current seek-to-0 |
| Two-phrase navigation | **D-2 (approved):** ±1 / ±2 narrated phrases, skipping headings, separators and unmatched phrases, across chapters; P-NAV-2 (clamp at the ends) and P-NAV-3 (positional from a non-narrated phrase) remain **PROPOSALS** |
| Chapter transitions | seeks across segment boundaries use the same canonical timeline; the engine model must be qualified on concatenated assets (boundary shift 0, C/D-4) |
| Near the beginning / EOF | clamp `t_req` to [0, D − ε_end]; at EOF the `ended` handling stays; a seek to the last phrase must not loop (C/D-4 end checks) |
| Rapid consecutive seeks | `seq` increments; the latest wins; earlier outcomes = superseded; no intermediate highlight flicker (I-1, I-2) |
| Delayed completion / stale events | `seeked` without a matching `seq` is ignored; a bounded timeout leads to DEGRADED, not a silent success |
| Forward / backward seeks | the same path; C/D-4 showed direction-independent errors (forward, backward and forward-again within u) |
| 0.75× / 1× / 1.25× / 1.5× / 2× | the rate is set on the engine only; canonical mapping unchanged (I-6); Q-10 at 2× exists for Chromium/Firefox; **0.75×, 1.25×, 1.5× are NOT qualified** (test vectors below) |
| Pause / resume | resume does not seek; the position stays `t_conf`; after a long pause with a source reload → RECOVERING with the same `t_req` |
| Saved-position restoration | the saved record holds `{phraseIndex, bundleId, tConf?}`; resume resolves `phraseIndex` → `t_req` in the **current** bundle; if the bundle changed, phraseIndex is reinterpreted only when the phrase-set identity matches (PA-B1-01/02); otherwise fall back to D-1 |
| Asset / map version change | in-flight seeks superseded; the highlight is recomputed from the new map; legacy clients follow the B.1 legacy rule (K0/K1 vs K2) |
| Network interruption | `waiting` → keep the last confirmed phrase; `error` → RECOVERING (existing presigned-URL refresh) → re-command the same `t_req` |
| Compensation unavailable or unverified | I-5: raw seek; an "approximate sync" signal (PROPOSAL, PO decision D5-3); never an inferred offset |

## 7. Integration with PA-B1-01 and PA-B1-02 (both remain OPEN)

- **PA-B1-01 (position persistence).**
  - The controller emits persistence candidates only from CONFIRMED states, tagged with `{bundleId, seq, kind: 'audio'}`.
  - Reading-scroll positions stay a separate kind with independent ordering, as the PA requires.
  - Delayed but valid writes carry the bundle identity, so the server can apply the PA's revision checks.
  - This design does not choose the conflict-resolution UX (PD-1…PD-6).
- **PA-B1-02 (compatibility).**
  - New clients bind seeks to bundles.
  - Legacy clients keep using the unversioned map and URL. Compatibility is enforced by what the server serves them, not by new fields they cannot read.
  - The engine model is client-side and versioned with the client release, so rollback is a client rollback.

## 8. Test vectors (for the implementation mission)

| ID | Vector | Expected |
|---|---|---|
| SV-1 | select a narrated phrase; engine reports `seeked` at `t_cmd` | CONFIRMED; highlight = i |
| SV-2 | select an unmatched phrase (from `navigation_vectors.json` F1/F2) | target = D-1 known answer; F2 start-unmatched → no seek |
| SV-3 | ±1/±2 across a chapter boundary, a heading and a separator | D-2 known answers (validator v4 vectors) |
| SV-4 | three requests within 100 ms; `seeked` arrives for seq 1 and 3 | only seq 3 confirmed; seq 1 ignored; no highlight of seq 1/2 targets |
| SV-5 | `seeked` never arrives (fake engine) | timeout → DEGRADED; persistence not updated |
| SV-6 | fake engine with a −1,105-sample offset, model qualified for it | `t_conf` = `t_req` ± model u; highlight correct |
| SV-7 | the same fake engine, model not qualified | raw seek; outcome `unverified-model`; no compensation |
| SV-8 | bundle change during AWAITING | superseded; recomputed from the new map |
| SV-9 | rate 0.75/1.25/1.5/2 with a model qualified only at 1×/2× | 0.75/1.25/1.5 → `unverified-model` until qualified |
| SV-10 | resume a saved phraseIndex after a K2 map change | phrase-set identity differs → D-1 fallback, never a blind index reuse |
| SV-11 | source error mid-seek (expired URL) | RECOVERING → same `t_req` re-commanded after reload |
| SV-12 | seek near EOF and at D | clamped; no restart loop |

Laboratory acceptance of each engine model uses the C/D-4/C/D-5 instrumentation: Q-10E / Q-10P / Q-10U, with WAV calibration.

## 9. Implementation boundaries (future mission, not this one)

- **In scope later:** a shared navigation module (web + mobile), the seek controller, engine-model registry plumbing, persistence tagging, unit tests with fake engines, and an instrumented end-to-end check per engine.
- **Out of scope here:** any application change, any engine model values, any change to stored timestamps, and any new product tolerance.
- **Prerequisites:**
  - PO decision on D-1/D-2 rollout and on P-NAV proposals;
  - PA acceptance of the Q-10 split (`q10-layers.md`);
  - qualified engine models (Q-10E) for each supported engine, version range and rate;
  - Safari / iOS / Android evidence (device package; NOT RUN).
