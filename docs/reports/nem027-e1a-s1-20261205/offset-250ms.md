# Existing 250 ms web offset (UX-4)

**Where it is.** `PHRASE_SYNC_OFFSET_SECONDS = 0.25` in `services/web/lib/reader-utils.ts`. Seeks land at
`start + min(0.25, duration/2)` and the highlight is resolved at `position − 0.25`. Mobile has no offset.

**Isolation.** The controller and both adapters contain no offset: command and observation are the identity. Adapter
tests check this, and the mutant that adds 0.25 s is killed. The reader and `reader-utils.ts` are **unchanged**.

**Comparison** (harness scenario X1; 12 phrases, paused seeks, synthetic 60 s MP3):

| Engine | Identity: reported − commanded | Legacy: reported − commanded | Highlight on the sought phrase |
|---|---|---|---|
| Chromium 147 | 0 ms | 0 ms | 12/12 both ways |
| Firefox 148 | 0 ms | 0 ms | 12/12 both ways |
| WebKit 26.4 (Playwright build) | 0 ms | 0 ms | 12/12 both ways |

**What this shows.** The offset's second stated purpose, "a raw seek resolves to the previous phrase", did not reproduce
for the position these engines **report**.

**What it does not show.** Where the decoded audio really lands, or whether Whisper marks phrases early (the first stated
purpose). C/D-5 measured real landing differences that the reported position hides, and Chromium 22.05 kHz failed Q-10U.

**Conclusion.** Removing the offset is **not** shown to be safe. Activation still depends on measured evidence (FA-1,
Q-10E) and a PA/PO decision (step T-3).
