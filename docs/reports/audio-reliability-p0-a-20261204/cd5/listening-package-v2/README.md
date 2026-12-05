# C/D-5 §7: human listening session, package v2 (Filipenses, 12 excerpts). **OPERATOR SESSION: NOT RUN**

**Nothing here is an observation.** No listening was simulated or invented. The session belongs to the PO/PA (D4-7). Its results are recorded separately from the sealed expected transcript evidence.

## 1. What changed from C/D-4, and why

| | C/D-4 package | v2 (this package) |
|---|---|---|
| Excerpt definitions | 12 × 4.0 s, 3 per segment, one per third | **unchanged** (`cd4/listening-package/excerpts.json`, sha256 in the manifest) |
| Sealed expected reference | `evidence/cd4/listening-expected-reference.sealed.json`, sha256 `6a183a2f…bd97f` | **unchanged, still sealed** |
| Delivery | the form **seeks inside the original concatenated MP3** in the browser | **12 sample-exact WAV excerpts** cut from one full decode on the source-as-served timeline; played from their own start; no MP3 seeking |
| Mark → asset time | element `currentTime` after a seek | `file_starts_at_asset_s + time in file` (exact) |

**Reason (finding C5-F4).** C/D-4 measured the original asset's browser seeks as unusable:
- **Chromium:** boundary shifts of −0.39 / +6.57 / −1.45 s.
- **Firefox:** the reported duration is 713.8 s short.

With the C/D-4 form, every excerpt after chapter 1 would have played the wrong audio. v2 removes engine seeking from the procedure.

## 2. Pre-session verification (done by the agent; `evidence/cd5/listening-package-v2-verification.txt`)

| Check | Result |
|---|---|
| Referenced asset `filipenses-localdev.mp3` | sha256 `c0ddf028…75fc45` = C/D-4 package = immutable input L1 |
| Excerpt files vs the full source-as-served decode at their labelled sample offsets | **12/12 identical** |
| Excerpt time ranges | equal to C/D-4 `excerpts.json`; each excerpt inside its segment |
| Expected words | concealed: sealed file unchanged (`6a183a2f…`); the form never shows them |
| Files available locally | yes: `/home/carloskfe/nem027-cd/work/listening-package-v2-cd5/` (12 WAV + form, ≈ 2.2 MB; local only) |
| Source vs A2 candidate | the excerpts come from the **source**. A2 v2 has identical decoded samples (C/D-4 Q-3 PASS, K0-provisional), so the mapping is the identity (offset 0) under the reference decoder. Browser engine offsets (C4-F1/F2) do not apply to WAV excerpts played from their start |

## 3. Operator instructions

1. **Copy the folder by local means only:** no upload, no internet exposure.
2. **Open `listening-form-v2.html`** in any browser (offline) and select all 12 `listen-E*.wav` files.
   - The page verifies each SHA-256.
   - **If anything other than 12/12 verifies: STOP.**
3. **For each excerpt:**
   - press **Play** (there is a 0.75 s lead-in);
   - press **Space** at the first word of the excerpt;
   - type the words you hear before seeing anything else;
   - tick "unintelligible" if needed.
4. **Download `nem027-listening-responses.json`** and return it to the PR or the agent. Do not open the sealed reference.
5. The operator records name or role, device and date in the form.

## 4. Evaluation and scope (after the session)

**Rules:** the unchanged C/D-3/C/D-4 listening rules (gate v5, which reuses them):
- at least 3 distinct, unambiguous checkpoints per segment, one per third;
- median first-word offset ≤ 0.35 s. That budget includes the ≈ 0.2 s key-press reaction bias.

**Result scope:** at most **VERIFIED_SAMPLED_REGIONS** for these 12 ranges, bound to:
- the asset payload digest;
- the transcript's exact and canonical digests;
- the segment identities.

It never establishes whole-book identity, timestamp accuracy or trusted provenance (PA-CD-26 layer L1 only).

## 5. Known issue the PO must decide on before the session (D5-7)

**Excerpt E11 (segment 4, middle third, 861.863 s) is placed on a transcript cue that is a known hallucination.**
- The committed transcript repeats "Carta del Apóstol Pablo a los Filipenses." from about 13:00 to 15:58, in place of verses 4:2–4:20. FA-0 found this independently (`forced-alignment.md` §5).
- A faithful listener will hear verse narration at E11, which does not match the sealed reference.
- Under the existing rules this checkpoint is **not counted**. It indicates a **transcript defect, not a recording substitution**.
- Segment 4 then has only 2 countable checkpoints, so sampled verification cannot pass for segment 4.
- The transcript offers no non-hallucinated cue anywhere in segment 4's middle third.

**Options:**
- **(a)** Run as is, and accept that segment 4 cannot reach sampled verification.
- **(b)** Add a replacement checkpoint whose expected words come from the canonical book text, located independently, with a new separate sealed commitment.
- **(c)** Treat the transcript as unusable for segment 4 identity until it is corrected; a corrected transcript would require separate authorization, since retranscription is not authorized.

**Recommendation: (a)** for this session, with (b) prepared only if PA accepts canonical-text references for identity checks.
