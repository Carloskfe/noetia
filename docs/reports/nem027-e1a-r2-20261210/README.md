# NEM-027 E-1A-R2: final targeted reader corrections

**Status: REVIEW. STOP for independent PA review. One deliverable is incomplete: the mutation check (§4).**
PR #103, Draft. Built on `f27bab7`. Source and tests: `4872f4b`. This report is the only later change on the branch.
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
| Mobile suite, this PR | 778/778, **simulated**. Global coverage below 80%, as before |
| Reader, production build, real engines | 36/36 scenarios on Chromium 147.0.7727.15, Firefox 148.0.2 and WebKit 26.4 |
| Seek controller alone | 23/23 on each engine |
| Files shared by web and mobile | identical |
| Mutation check | **incomplete, §4** |

One WebKit speed check failed once while another heavy program ran beside it. It passed in five runs alone and in two complete runs.

**Not run:** iPhone, Android, Safari, and where decoded audio really lands. WebKit in a container is not Safari.

## 4. Mutation check: incomplete

The check puts small defects into the code and looks whether the tests notice. The run was stopped from outside because the computer was
low on memory. It was not started again without the Product Owner's agreement.

| | |
|---|---|
| Planned | 145 |
| Run | 90 |
| Noticed on every platform they apply to | 89 |
| Not noticed | 1, on mobile only: I16 |
| **Not run** | **55, including all 34 written for this mission** (A01–A16, D01–D18, E01–E02), listed in [`evidence/mutation-check.txt`](evidence/mutation-check.txt) |

So for the new corrections the evidence is the tests and the browsers, not yet the proof that those tests would notice a defect.
I16 ("audio moves the reading place while only reading") was already unnoticed on mobile in both earlier rounds. On this branch the mobile app has no
text-only view beside a player. Its tests do not cover the case.

## 5. Defects left, limits, decisions

- [`residual-defects.md`](residual-defects.md). Two need an owner soon: **RD-1**, offline fragments can reach another account (security);
  **RD-4**, the privacy switches show "saved" although, from the code, the server refuses (privacy, not measured).
- [`write-order-limits.md`](write-order-limits.md): seven limits, all waiting for protocol 2.
- [`decisions.md`](decisions.md) §3: five interpretations PA may want to check.

## 6. Baseline for user acceptance testing

**Recommended, once PA accepts it:** the head of PR #104 that contains this commit. It holds both readers, and its web source is that of this branch.
Until then it is **not** UAT-ready. The mutation gap (§4) does not stop a functional demonstration; it does stop calling this correction fully verified.

## 7. Scope

Nothing was merged, deployed or activated. No production access, database, storage or dependency change. The harness used the existing browser
image, without a network. PRs #103 and #104 stay Draft with their isolated bases, which start no workflows.
