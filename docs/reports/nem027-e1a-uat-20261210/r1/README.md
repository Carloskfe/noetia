# NEM-027 E-1A-UAT-R1: reader corrections found while preparing acceptance

**Status: REVIEW. STOP for independent PA review. Not yet UAT-ready: that needs PA acceptance.**
PR #103, Draft, on top of `789d103`. Last source commit: `67403fc`. PR #104 takes in exactly the head of this branch;
its note is `docs/reports/nem027-e1a-m1-20261209/r3/README.md` there.

The demonstration itself is on PR #105 (`docs/reports/nem027-e1a-uat-20261210/` on that branch). This directory holds only the corrections.

## 1. Baselines

All verified live before the work, without divergence: `main` `8f2f294`, #103 `789d103`, #104 `90ba2b8`, #105 `00fa7e4`, #99 `03916a6`, #100 `4e0efd0`.

## 2. Result

| | Before (measured) | Now |
|---|---|---|
| **K-1** A book without audio | 4 pages turned: nothing saved, and it reopened at the beginning. Same when scrolling | the page or phrase reached is saved, forwards and back, and it reopens there |
| **K-2** First jump too slow | Chromium played from 0:00, highlighted phrase 2, and its place replaced the saved one | silence, a notice, nothing saved. Play tries the same place again |
| **I-4** Leaving during a jump | web offered the jump's target (0:50) as the place "last heard" | the place really heard is offered (0:08), as on mobile |
| Found on the way | an unsafe identity was sent to the server as text: `{"phraseIndex":"97"}` | never sent |

Details: [`specification.md`](specification.md), decisions: [`decisions.md`](decisions.md).

## 3. Verification

| Check | Result | Before |
|---|---|---|
| Reader, production build, Chromium 147.0.7727.15, Firefox 148.0.2, WebKit 26.4 | **46/46 scenarios on each** | 36/36. The 36 still pass; 10 are new, 7 of them failed on the old build in Chromium and WebKit |
| Seek controller alone | 23/23 on each | 23/23. Scenario 17 demanded the old K-2 behaviour, so a corrected copy is used; the original is untouched |
| Web suite | 1137/1137 | 1059 |
| Mobile suite, this branch | 832/832, **simulated** | 782 |
| Mobile suite, PR #104 | 1017/1017, **simulated** iOS and Android | 944 |
| Mutation check | 124 cases: every original defect noticed. One, I16, only on PR #104 (§4) | 145; the 57 about files this mission did not change were not run again |
| Types, build | pass. Lint: the earlier warnings only | same |
| Coverage gates | web functions 78.88%, mobile about 67%: below 80% | 78.49%, 66.6% |

Two old tests were changed, because they demanded the return to an untouched start. On PR #104, one expected a heading to be a reading place.

**Reproduction** (`evidence/baseline`, Chromium and WebKit, build of `789d103`'s source, before any change): K-1, K-2 and I-4 failed as reported. Two entries there are
partly my test's fault, which was corrected afterwards: K1d in Chromium (the click missed) and K2b in WebKit (it waits instead of failing). Firefox was not run on the old build.

**Resources:** build 33 s and 620 MB; web suite 39 s and 1.1 GB; each browser about 5 minutes; mutation check about 1.5 hours in groups. Nothing was downloaded.

**Not shown:** any real phone, Safari, and where decoded audio lands.

## 4. I16

*"Audio moves the reading place while the user is only reading."* **Applicable on PR #104, and noticed there: 9 tests fail.**

- It applies to *Audio only*, where a player runs and the text must not follow.
- In *Reading* the mobile app has no player at all. That is tested as well: creating one there (case M01) is noticed.
- The shared hook has its own test for a player that stays while the text is read.
- On PR #103 alone the mobile app has no *Audio only* view, so the case stays unnoticed there. It is not counted as passed.

## 5. What remains

| | Limit | Depends on |
|---|---|---|
| L-1 | **A book that is only a text file saves no reading place.** It has no phrases, so there is no identity to save. No number is invented | ingestion: give such books canonical phrases |
| L-2 | A place can be reopened only where a phrase's identity equals its position in the list. Others are saved correctly, but open at the beginning | protocol 2 (E-1B) |
| L-3 | The server accepts any `phraseIndex` a client sends | API |
| L-4 | WebKit reports an arrival before it has the audio. The reader then waits at the right phrase, without a notice | engine; Safari is untested |
| L-5 | After a late arrival nothing starts by itself. The user presses play | intended |
| L-6 | A page on which no phrase begins saves nothing | minor |

The limits on the order of writes and the residual defects of E-1A-R2 stand. Offline fragments and privacy switches were not touched: they are SEC-01 and PRIV-01.
**No authentication file changed** (`account`, `api`, `client`, `token-storage`), so nothing here competes with them.

## 6. Recommendation for acceptance testing

Prepare the demonstration from the head of PR #104 **once PA accepts it**. K-1 and K-2 no longer block it. Two things must then be updated on PR #105:
tests R-6 and F-3 still say "known problem", and the build is the old one. Until then it stays a preview of `f58a307`.

The new notice needs the Product Owner's opinion: *"El audio no pudo llegar a ese punto. Presiona reproducir para intentarlo de nuevo o elige otro lugar."*

## 7. Scope

Nothing merged, deployed, migrated or activated. No production access and no new dependency. PRs #103 and #104 stay Draft on their isolated bases. The predecessor branches were not touched.
