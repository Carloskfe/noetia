# E-1A-R2: PO decision register v2

**Successor of** `../r1/decisions-register.md`, which stays unchanged as a historical record.

**Authority:** Product Owner, Option A approved, 2026-12-05; issued by Product Architecture.

Decisions are **recorded, not made here**. R2 introduces no additional UX policy. Technical interpretations that need confirmation are listed in §4.

## 1. Persistence and conflict decisions (UX-5, approved to this extent)

| ID | Decision | Where encoded |
|---|---|---|
| PD-1 | Offer a choice when another device has continued reading. **Never jump automatically.** | contract: claim with a stale view → `CONTENDED`; a superseded write → candidate, never applied (`test_pd1_no_automatic_jump`). The prompt itself is client presentation. |
| PD-2 | Show competing positions with the **authoritative server position as the default**. Device time is informational only. | record position = server truth; candidates listed separately; keys hold only integer server/ordinal/sequence values (`test_pd2_…`) |
| PD-3 | Show unresolved candidates on the next book opening. **Retain the latest legitimate candidate per device and stream until resolved.** | candidate-contract/3: no time-based removal; replacement only by a strictly newer logical key (`test_pd3_…`); supersedes the B.1 30-day default (D-P1-8) |
| PD-4 | Preserve legacy-client updates as candidates. | `legacy_write` after protocol 2 → `CANDIDATE` (`test_pd4_…`) |
| PD-5 | Audio-only listening must not move reading progress. | position model: `audio` writes never touch reading; controller: audio-only mode records name only the audio stream (`test_pd5_…` ×2, plus a cross-model check) |
| PD-6 | No mandatory protocol upgrade until justified by compatibility evidence and adoption, **with separate PO authorization**. | `compatibility_v3.legacy_policy`: `enforce` refused without an authorization reference (`test_pd6_…`) |
| UX-5 extent | The product policies above are approved. **Technical retention periods for reconciliation records remain subject to replay-safety design and review.** | contracts-v4 C-3; D-P1-6 |

R1's `ux5-open-questions.md` UX5-1…7 map onto PD-1…PD-6. The questions those decisions do not settle stay open:
- UX5-3, what reconciliation looks like when no qualified mapping exists;
- UX5-6, whether a silent re-claim after exhaustion is acceptable;
- the date and scope of any enforcement (PD-6 requires a separate authorization).

## 2. Navigation interactions (previously proposals P-A…P-E; now approved)

| ID | Decision | Encoded |
|---|---|---|
| P-A | No preceding narrated phrase → no movement or seek | `navigation_v3` `P-A:no-movement`; E-1A-N (PR #101) |
| P-B | Disable movement beyond the first or last narrated phrase | `P-B:no-movement`; E-1A-N availability |
| P-C | From a heading, resolve to the next narrated phrase, then apply the two-phrase movement | `P-C`, `P-C+U-2` |
| P-D | Without narrated phrases, disable phrase navigation and retain audio-only time skipping | `P-D:unavailable` |
| P-E | A mode change during a pending phrase seek retains the latest valid intent only when compatible; otherwise cancel it | `seek_controller_v3.set_mode` (§5 of `specs/continuous-playback.md`); `test_r2.py` `PE` |

## 3. Unchanged earlier decisions

The following are preserved as recorded in `../r1/decisions-register.md` and E-1A-N `requirements.md`:
- D-1…D-6;
- U-1…U-4;
- UX-1, UX-2, UX-3, UX-4, UX-6, UX-7, UX-8.

DEP-1 (integer representation 0…2,147,483,647) is PO-approved: `contracts-v4.md` X-1.

## 4. Technical interpretations awaiting PA confirmation (no policy introduced)

| ID | Question | R2 behaviour (fail-safe) |
|---|---|---|
| Q-R2-1 | What makes a pending intent "compatible" under P-E? | same epoch and bundle; target within the duration; a phrase intent entering hybrid needs sync available and a narrated phrase |
| Q-R2-2 | After a P-E cancellation, the engine may already have moved | the position is unverified: no persistence or highlight until the next confirmed seek |
| Q-R2-3 | External seeks (MediaSession, lock screen, native controls) | treated as unverified; the implementation must route them through `request()` |
| Q-N1 | P-C when no narrated phrase follows the heading (from E-1A-N) | no movement |
| D-P1-5 | Counter-exhaustion recovery for gen / revision / candidate id | fail closed; re-baseline proposal only |
