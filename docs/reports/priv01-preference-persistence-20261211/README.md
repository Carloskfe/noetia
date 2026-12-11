# PRIV-01: privacy preferences, saved truthfully

**Status: REVIEW. STOP for independent PA review and a separate release authorization.** Draft PR, isolated base at `main` `8f2f294`.
Made-up accounts, a made-up server and a throw-away database only. Production was not examined, and no incident is claimed.

## 1. Findings

| ID | Finding | State |
|---|---|---|
| **RD-4** | The privacy switches read the session under `noetia_token`; sign-in stores it under `access_token`. So they never asked for the stored values and showed made-up ones (somebody who had opted out saw "on"); every change was sent as `Bearer null`, refused, and shown as **"Guardado"**. "Guardado" appeared even before any answer, and also without a connection | **confirmed** on `main`, 6 of 6 ([`harness/baseline-reproduction.spec.tsx`](harness/baseline-reproduction.spec.tsx)). **Corrected** |
| E-1 | **`allowInsights` changes nothing that happens.** The nightly reader profile cannot run at all: it names columns the database does not have (`allow_insights`, `user_id`). Nobody's profile is computed, whatever the preference. An administrator's recompute for one person does not look at the preference. A profile that exists is not removed on opting out, although the privacy policy says it is | **confirmed** on a throw-away database with the real migrations ([`evidence/enforcement.txt`](evidence/enforcement.txt)). **Not corrected: STOP, see §4** |
| E-2 | The four sharing preferences are read by nothing. No club or community function consults them | confirmed by reading the code. Not corrected |
| E-3 | Fragment themes and events are recorded for everybody, before any preference is consulted | by reading the code. Not corrected |

**So a switch that now saves correctly is not yet a privacy promise kept.** This mission makes the switch truthful about what is *stored*. Whether
anything *respects* it is a separate question, and today the answer is no, for all five.

## 2. The rule now

A switch shows what the server has confirmed. A change is called:

| Shown | Meaning |
|---|---|
| **Guardando…**, switch faded | asked for, no answer yet |
| **Guardado** | the server answered that it holds exactly this value, for this person |
| **No se guardó. Sigue activado/desactivado.** | the server refused. The switch goes back |
| **No pudimos confirmar el cambio. Lo último que sabemos es…** | no usable answer, and a look-up did not settle it |

Details and the reasoning per case: [`contract.md`](contract.md). Messages: [`messages.md`](messages.md).

**Local processing during a failed opt-out.** None of the web app's own processing depends on `allowInsights`, so there is nothing to suspend. The reading heartbeat
feeds statistics, not the preference, and does not work today anyway (§5). No consent rule was invented.

## 3. Verification

| Check | Result |
|---|---|
| The 15 cases of the brief | all covered: `privacy-preferences.spec.ts`, `PrivacyTab.spec.tsx` |
| Web suite | 492/492 (`main`: 411). Types pass, lint: only earlier warnings |
| Coverage | statements 79.1%, branches 78.9% (`main`: 73.4%, 72.8%). Still under the 80% gate, as on `main` |
| Mutation check | **31 of 31** noticed, including all five kinds the brief names. Four needed new tests first |
| Production build, real profile page, Chromium 147.0.7727.15, Firefox 148.0.2, WebKit 26.4 | 5/5 each: shows the stored opt-out; saves with the app's session; still there after reloading; a refusal is said and the switch returns; no answer means "Guardando…", never "Guardado" |

Case 14, "a confirmed opt-out affects the existing downstream behaviour": **it cannot pass today**, because of E-1. It is a confirmed fault, not a test gap.

## 4. Returned to PA: enforcement (STOP)

Correcting E-1 to E-3 changes what the server records and computes, so it is outside this mission. A bounded follow-up could:

1. make the nightly profile and the administrator's recompute use the real columns, and respect `allowInsights` in both;
2. remove or stop refreshing a stored profile on opting out, as the privacy policy says, **which is a policy question for PA**;
3. decide which sharing preferences must be enforced where, and enforce them.

Until (1) is done, "Disable to opt out of all analytics" describes nothing that is happening, but also nothing that is being violated by the profile job.

## 5. The same key elsewhere

| Place | Same cause? | Effect today | What a correction needs |
|---|---|---|---|
| Statistics tab | yes | never loads; the weekly goals cannot be saved | **the server first**: its statistics endpoints identify the person by a field that does not exist, so it cannot record reading time, and can read a weekly goal from the wrong person. A key change alone would make that visible |
| Reading heartbeat | yes | never sends | the same server correction |
| Language synchronization | yes | the language never follows the account | the key alone, with this mission's client |

Not corrected here. One mission proposal: **"web session key and statistics identity"**, server first, then these three paths through the shared client.

## 6. Changed files

`components/PrivacyTab.tsx`, new `lib/privacy-preferences.ts`, `lib/i18n/{es,en}.ts` (7 new messages each), and two files taken **byte for byte from PR #103**: `lib/api.ts`
(account option, late renewals), `lib/account.ts`, with their tests. Merging with PR #103 will find them identical. No server, database or mobile change.

| Overlaps | |
|---|---|
| PR #103 | `lib/api.ts`, `lib/account.ts`: identical |
| SEC-01 (PR #106) | none: mobile only |
| Mobile app | has no privacy switches |
