# NEM-027 E-1A-R2: final targeted reader corrections

**Status: REVIEW. STOP for independent PA review. All deliverables are complete.** (Until 2026-12-11 the mutation check was not.)
PR #103, Draft. Built on `f27bab7`. Source: `4872f4b`. Later commits add only reports and four mobile tests.
PR #104 takes in exactly this head by merge; its own note is `docs/reports/nem027-e1a-m1-20261209/r2/README.md` there.

The ID "E-1A-R2" was used before, for the model corrections on PR #99 (`38191ec`). This is the reader mission of 2026-12-10.

## 1. What changed for a reader

| Change | Details |
|---|---|
| Reading positions belong to an established account, or to nobody | [`account-identity.md`](account-identity.md) |
| Going back to the text alone pauses the audio on web | it used to play on. Mobile already stopped |
| Every return from reading to listening asks where to start, and first offers the exact place last heard | [`decisions.md`](decisions.md) |
| The text opened at an old, unconfirmed place says so | [`messages.md`](messages.md) |
| What was claimed about the order of writes is corrected | [`write-order-limits.md`](write-order-limits.md) |

## 2. A defect found on the way

**On WebKit, reading progress stopped being saved after the first pause and resume.** WebKit resumes without announcing it (no `playing`
event), and the web adapter waited for that announcement. Measured at `f27bab7`: after a pause, Chromium went on saving 9, 10, 11; WebKit
stayed at 9. It would probably have affected Safari, which was not tested. Fixed in `web-media-adapter.ts`, and covered by browser scenario D5.

## 3. Verification

| Check | Result |
|---|---|
| Web suite | 1059/1059. Types and production build pass. Coverage of functions 78.49% against the 80% gate (R1: 78.13%) |
| Mobile suite, this PR | 782/782, **simulated**. Global coverage below 80%, as before |
| Reader, production build, real engines | 36/36 scenarios on Chromium 147.0.7727.15, Firefox 148.0.2 and WebKit 26.4 |
| Seek controller alone | 23/23 on each engine |
| Files shared by web and mobile | identical |
| Mutation check | 145 defects: 144 noticed everywhere, 1 not noticed on mobile (§4) |

One WebKit speed check failed once while another heavy program ran beside it. It passed in five runs alone and in two complete runs.

**Not run:** iPhone, Android, Safari, and where decoded audio really lands. WebKit in a container is not Safari.

## 4. Mutation check

The check puts small defects into the code and looks whether the tests notice. All 145 ran, in parts, because the first run was stopped for lack of memory.

- **All 34 defects written for this mission were noticed** (A01–A16, D01–D18 without D04 and D07, E01–E02).
- **R24 was not noticed, and now is.** It removes the mobile check that a position is sent only while its own account is signed in. The check was right and in
  place; its test had been lost in this mission's rewrite. Four tests were added, and the case was run again.
- **I16 is still not noticed, on mobile only:** "audio moves the reading place while only reading". Same as in both earlier rounds. On this branch the
  mobile app has no text-only view beside a player.

## 5. Defects left, limits, decisions

- [`residual-defects.md`](residual-defects.md). Two need an owner soon: **RD-1**, offline fragments can reach another account (security);
  **RD-4**, the privacy switches show "saved" although, from the code, the server refuses (privacy, not measured).
- [`write-order-limits.md`](write-order-limits.md): seven limits, all waiting for protocol 2.
- [`decisions.md`](decisions.md) §3: five interpretations PA may want to check.

## 6. Baseline for user acceptance testing

**Recommended, once PA accepts it:** the head of PR #104 that contains this commit. It holds both readers, and its web source is that of this branch.
Until then it is **not** UAT-ready. The preparation of that demonstration (PR #105) found two reader defects, K-1 and K-2, described there. K-2 is in this PR's
controller: resuming on a slow connection can fall back to the beginning and overwrite the saved place. They should be decided on in this review.

## 7. Scope

Nothing was merged, deployed or activated. No production access, database, storage or dependency change. The harness used the existing browser
image, without a network. PRs #103 and #104 stay Draft with their isolated bases, which start no workflows.
