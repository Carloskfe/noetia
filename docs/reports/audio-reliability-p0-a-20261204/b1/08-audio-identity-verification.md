# NEM-027 Checkpoint B.1 — 8. Independent audio identity verification (PA-B06)

**Status: PROPOSED.** It **supersedes** `../b/04-corrective-architecture.md` §3.3 "Identity/language validation" (duration check, text↔transcript containment, first/last anchors) and validators A-1/A-2 in `../b/08` §2. The relationship model of `../b/04` §3.1 is kept and extended. Labels as in `02` §0.

## 1. Why Checkpoint B's checks were not identity proof

| B check | What it actually compares | Why it is not proof that the transcript belongs to the recording |
|---|---|---|
| Decoded duration ≈ transcript end | two numbers | Different recordings of the same text have similar durations. A bundled item can match by coincidence. Duration is **supporting evidence only** |
| Canonical text ↔ existing transcript containment | text vs text | Shows the transcript is of the right work and language. Says nothing about whether **this audio object** produced that transcript |
| First/last phrase anchors in the transcript | text vs text | Same limitation |

None of them listens to the audio. The B.1 model adds evidence that comes **from the audio object itself**: its frame payload (hashes, chapter structure) and bounded samples of its sound.

## 2. Provenance chain

```
Book edition ─► narration source ─► selected source files ─► audio asset ─► transcription artifact ─► sync-map version
 (books.id,      (LibriVox project     (archive.org item id,   (assetId = sha256   (path + git blob sha    (mapVersion,
  language,       URL; catalogue)       ordered file list with  of the object;      of each per-chapter     phraseSetHash,
  textFileKey,                          per-file sha256 + size  per-chapter         VTT and the merged      timedAgainstAssetId,
  source id)                            + frames)               payload sha256)     VTT; producing asset    transcriptShas)
                                                                                    or source-file shas)
```

| Link | Recorded for new assets (prevention, Checkpoint C/G tooling) | Recoverable for historical assets? |
|---|---|---|
| edition → narration source | catalogue entry (`catalogue.ts`: `librivoxAudioUrl`) [SC] | yes (catalogue) |
| narration source → selected files | archive.org item id + ordered file names + per-file sha256 | **partially**: the item id can be re-derived from the LibriVox page, but which files were concatenated was never stored [SC: `migrate-audio-to-minio.ts` writes only the key]. Reconstruct from the asset's chapter table (§3 E2) |
| selected files → asset | per-chapter **payload** sha256 of the asset equals the payload sha256 of each source file (tags excluded) | yes, **if** the source files are fetched (network, archive.org), or by structure (E2) without network |
| asset → transcript | each per-chapter VTT records the payload sha256 (or source-file sha256) of the audio it was produced from | **no** for historical transcripts (Colab runs did not record it) → independent verification (§4) |
| transcript → map version | `transcriptShas` + `timedAgainstAssetId` in the map version | set at D/G for every new map version |

## 3. Evidence hierarchy

| Level | Evidence | Establishes | Does **not** establish |
|---|---|---|---|
| **E1** | Recorded provenance with hashes at every link (new pipeline) | the full chain | — |
| **E2** | **Audio-frame payload equality**: per-chapter payload sha256 of asset X equals that of asset Y (or of a source file) | identical audio frames, hence identical narration, **regardless of tags**. Different full-object hashes do **not** contradict it (`B-same-audio-other-tags` fixture: different file sha, equal payload [AR]) | anything about which book the narration belongs to |
| **E3** | **Chapter structure match**: the asset's per-chapter frame durations (walker) match, chapter by chapter and in order, the durations of the per-chapter transcript files (last-cue end ± announcement tolerance), with a monotone one-to-one mapping | correct chapter **selection** and **order**; missing or extra chapters (an unmatched asset chapter or transcript file) | that the words match (a different recording with the same chapter split can be close) |
| **E4** | **Offset-locked sample correspondence**: for bounded samples at chapter starts and inside chapters, the words heard (human listening, or sampled ASR if approved) match the transcript's words **at the same asset time** (± 2 s), and the language matches | **audio ↔ transcript correspondence** for this recording, the narration language, and (from LibriVox announcements at chapter starts, "Chapter N of <work>…") the work and chapter number | full-length identity; partial matches never prove byte identity |
| **E5** | Canonical text ↔ transcript containment (B's check) | transcript is of the right work, edition (approximately) and language | audio identity |
| **E6** | Total duration similarity | supporting only | identity |
| **E7** | ID3 titles, file names, key names | weak hints | identity (tags were wrong or shared before, F24/F25) |

**Different recordings of the same text with similar durations** are separated by E2 (different payload) and by E4's offset lock. The words are the same, but at the same asset time a different narrator is at a different word, and the per-chapter durations differ at the second level. Text-only checks (E5) cannot separate them.

### Acceptance rule (per asset ↔ transcript pair)

**Verified** = E3 **and** E4 (≥ 3 samples, including the first chapter start, one middle chapter start and the last chapter, all matching) **and** E5. Or E1. **Same recording** claims between two assets require E2 on every chapter. A partial-window comparison (first/last MiB) can only **disprove** identity, never prove it.

### Escalation

| Condition | Escalation |
|---|---|
| E3 mismatch (count, order, or any chapter duration off by > 2 s + announcement allowance) | asset is **not verified**; sample the mismatching chapters (E4); if confirmed wrong → R-C/R-D recovery class (`../b/09` §3) |
| E4 sample contradicts the transcript (other words, other language, other narrator) | not verified; reviewer listens to 2 more samples to locate the extent; PO informed if the book is published (PP-3 interim policy) |
| E4 inconclusive (noise, music, announcement-only) | move the sample window +30 s once; then human review |
| E2 equal across two books that should differ | shared recording → which book it belongs to is decided by E4 announcements + language; the other book needs its own asset |
| Transcript coverage < asset chapters (e.g. Acts 3 of n files) | partial transcript: verified chapters only; missing chapters need transcription (PO-B7 path) |

## 4. Bounded verification for historical assets (no full retranscription)

Per asset, using the read-only identity walker (`../harness/b1/prod-readonly-audio-identity.js`, qualified: 177 checks pass, leak scan pass [AR]):

1. **Walk** (inside the server, streaming, no audio leaves): per-chapter start byte, frames, duration, payload sha256, parameters → E2 and E3 inputs.
2. **E3** offline (agent, from the walk output and the committed `transcriptions/<Book>/*.vtt` files in the repo). No production access needed.
3. **E4 samples**: the operator emits ≤ 240 KB (≈ 30 s at 64 kb/s) per sample with `--emit` at walker-reported chapter start bytes and mid-chapter offsets. Samples are copied to a non-production host and listened to (H) or transcribed by sampled ASR (S, if approved). Comparison against the committed VTT at the same asset time is offline.

Reuse rule: committed transcripts are reused wherever E3 + E4 verify them. Transcription is needed only where coverage is missing (Acts chapters 4+, The Call of the Wild) or verification fails.

## 5. Sampled listening and ASR — identified separately for approval

| Procedure | What | Resource limits | Approval |
|---|---|---|---|
| **H — human listening** (recommended first) | A reviewer listens to each emitted sample (≤ 30 s) and records: language, announcement text (work, chapter), first 10 words, and whether they match the transcript excerpt shown at the same time | ≤ 12 samples in G0-3 (§6) ≈ 6 min listening; ≤ 2.9 MB transfer | **PO approval as part of G0-3** (PO-B1-02) |
| **S — sampled ASR** (optional, only if H is insufficient or for later scale) | Local CPU Whisper (an already-installed free model, e.g. `small`) on ≤ 30 s samples on a non-production host; outputs words + language id | ≤ 12 samples × 30 s; ≈ 1–3 min CPU each on the dev VM [H]; no GPU, no paid service; never on the server | **Separate PO approval** (this is Whisper execution, even if bounded and not for library recovery). Not requested for G0 by default |

Neither procedure modifies production data, and neither is full transcription.

## 6. The required cases

| Case | Current evidence | Verification plan | Decision enabled |
|---|---|---|---|
| **Genesis / Génesis** (shared key) | same key fingerprint `648a6e3d6929`, one object 108,039,680 B [OR]; size and first-file header fit the Spanish transcript [AR in B] (E6, insufficient) | G0-2 walk of the shared object with `--max-chapters 3` (≈ 4–6 MB); E3 vs **both** transcripts: `transcriptions/Genesis/01…10_genesis.vtt` (English KJV per-chapter files [AR: first cue "CHAPTERS 1-6 from the Holy Bible, King James Version"]) and the Spanish `transcriptions/genesis.merged.vtt` (no Spanish per-chapter files are committed; chapter starts are located by the LibriVox announcement cues inside the merged file); G0-3 H samples at chapter 1, 2, 3 starts (announcements state language, work, chapter) | which record carries the wrong narration (BL-1); R-C plan |
| **Ephesians / Philippians** (distinct keys, identical metadata) | identical size/frames/bytes [OR]; both from the 4-epistles LibriVox item [SC] | G0-2 full walk of both (2 × 40.6 MB, inside the server): E2 per chapter. Equal → same object content (bundled item); then E3 vs each book's transcript chapter files → which chapters belong to which book; 2 H samples per book at its expected chapter start | byte-level identity of audio frames (BL-2); split plan (R-D) without network |
| **Exodus and other bundled-source items** | Genesis-en and Exodus share the item `bible-kjv-01-03-genesis-exodus-and-leviticus` [SC]; Exodus object not yet inspected | G0-2 step 1 inventory lists every book whose catalogue source item is shared (agent cross-reference with `catalogue.ts`). For each, G0-2 walk (bounded by `--max-bytes-per-object`); E3 vs its own transcript; extra chapters reveal the bundle | R-D class membership |
| **Distinct keys, potentially identical content** | Eph/Phil; any others unknown | E2 equality groups from walks (`equalPayloadGroups` in the tool summary) | shared-recording policy (PP-4) |
| **Shared storage keys** | Genesis pair | G0-2 step 1 `books_sharing_key` | R-C |
| **Different recordings of the same text, similar durations** | none observed yet | E2 (different payload) + E3 per-chapter durations + E4 offset lock | prevents a false "verified" |

## 7. Validators (replacing B's A-1/A-2)

| ID | Check | Blocking for |
|---|---|---|
| A-1' | Asset payload sha256 unique across books unless declared shared (PP-4) | `audio = ready` |
| A-2' | Asset ↔ transcript **Verified** per §3 (E3 + E4 + E5, or E1) | `sync = ready` (the map is timed against this transcript) |
| A-2'' | Narration language = book language (from E4) | `audio = ready` |
| T-1 (unchanged) | Text completeness | `text = ready` |
| M-6' | Map version `timedAgainstAssetId` = active asset id; transcript shas recorded | `sync = ready` |
