# E-1B-P1 · 5. Audio-only persistence contract (PA-E1B-02)

**Consumes** E-1A-R2 `position-contract/4` (audio phrase fields both null or both set) at `38191ec`. R2 marked it [COORD D-P1-1/2]; this document is the E-1B side of that coordination.

## 5.1 Defect in P0

P0's T-1 CHECK made `(audioPhraseIndex, audioSeconds, audioBundleId, audioPhraseSetId)` all-or-none, and T-2 had `phraseIndex NOT NULL`. Legitimate audio progress without synchronization therefore had to fabricate a phrase to be stored. Mutant "audio requires a phrase (P0 all-or-none CHECK)" is killed by vector A-1.

## 5.2 States (progress row)

| State | Stored columns | Meaning | Restoration |
|---|---|---|---|
| S-0 no audio position | all `audio*` NULL | never listened (protocol 2) or legacy | nothing to restore |
| S-1 **audio seconds on an identified asset and timeline** | `audioSeconds`, `audioBundleId` set; phrase NULL | audio-only progress (sync unavailable, or no qualified phrase association) | restore seconds on that bundle (`same`), or through an approved `bundle-relation/1` (same_timeline). Otherwise `RECONCILIATION_REQUIRED`, with the row kept unchanged as the historical reference |
| S-2 **audio with established phrase synchronization** | S-1 plus `audioPhraseIndex`, `audioPhraseSetId` = **the bundle's** phrase set (composite FK) | the phrase was resolved from a compatible map | as S-1; a phrase_mapping relation may translate the phrase |
| S-3 legacy reading with unknown phrase set | `phraseIndex`, `readingPhraseSetId = NULL` | every existing row; any legacy write | UX-3 reconciliation when identity cannot be established; never bound automatically |
| S-4 protocol-2 reading | `phraseIndex`, `readingPhraseSetId` ∈ `book_phrase_sets` of the same book | | resolve within the phrase set; mismatch → reconciliation |
| S-5 historical reference requiring reconciliation | any S-1/S-2/S-4 whose bundle or phrase set is no longer current and has no approved relation | **not a stored state**: derived at read time | the stored row is never rewritten; the client receives `RECONCILIATION_REQUIRED` plus the historical reference |

**Valid combinations** (CHECKs `ck_rp_*`):

| Columns | Rule |
|---|---|
| (seconds, bundle) | both or neither |
| (phraseIndex, phraseSetId) | both or neither |
| phrase present | requires seconds |
| seconds | finite and ≥ 0 |

Invalid combinations are vectors A-2…A-5.

## 5.3 Candidates

| Kind | Columns |
|---|---|
| audio, S-1 | `stream = 'audio'`, `seconds` + `bundleId` set, phrase fields NULL (A-6) |
| audio, S-2 | as above + `phraseIndex` + `phraseSetId` matching the bundle (FK `fk_pc_bundle_phrase_set`, X-16) |
| reading | `phraseIndex` + exactly one of `phraseSetId` (a known set of the same book) / `unverifiedPhraseSetDigest` |
| legacy | `phraseIndex` only |

`unverifiedPhraseSetDigest` exists for **phrase-set-mismatch** candidates whose phrase set is unknown to the server, such as a client holding a pre-migration map. Such progress is legitimate and must not be lost (PD-3), but it cannot be FK-verified. It is stored unverified and can never be adopted without a qualified mapping (A-9).

This is a contract refinement owned by E-1A: **E1B-D-3**.

## 5.4 Rules

1. **No invented association.** The server never writes a phrase that the client did not derive from a compatible map. The DB enforces this structurally: the phrase set must equal the referenced bundle's.
2. **PD-5.** An audio-only write changes only `audio*`, `audioRev`, `audioSeq` and `audioLastOp*`. A write that also changes `phraseIndex` without `readingRev` + 1 is **diverted by `tg_rp_protect`, never applied** (A-10). The service additionally refuses `kind = audio` with reading fields (R2 contract).
3. **References.** `audioBundleId` must be a bundle of the same book (`fk_rp_audio_bundle`, X-8). A referenced bundle cannot be retired (`tg_pb_retire_referenced`) or deleted (RESTRICT).
4. **Restoration** follows R2 `bundle-relation/1`: `same` / approved relation / otherwise reconciliation. There is never a guessed seek.
