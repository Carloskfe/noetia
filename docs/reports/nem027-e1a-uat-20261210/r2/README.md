# NEM-027 E-1A-UAT-R2: the demonstration on the corrected reader

**Status: REVIEW. STOP. This is a PREVIEW build.** PA's acceptance of the reader is not recorded, so it is not ready for formal acceptance testing.
Nobody has accepted anything. The [first report](../README.md) stays as it was, with K-1 and K-2 as they were found.

[Runbook](../runbook.md) · [Tests](../uat-checklist.md) · [Phones](../device-plan.md)

## 1. Baseline and identity

| | |
|---|---|
| Source | `d39a0de05450264b4bf0a1ad6b3ad40243adf6af`: head of PR #104, delivered by E-1A-UAT-R1, containing PR #103 at `ab3b056b972720c1bec1f594a84d9dbe61f1a204` |
| Web source tree | `0bd5f72d9cacab169b389301661a8a29fea7ed20` |
| Build | `wctQVjtWuVZeStBYLFfTV`, 2026-12-11 |
| Files digest | `c97a97c74e45127c3aa6a160f858bce184c2d5f8125282626f601d29e6bd12c2` |
| Status | `preview` |

**"Reviewed" can no longer be typed in.** It follows from `demo/pa-acceptance.json`, and only if that file names exactly the built commit **and** the address of PA's
own statement on GitHub, **and** is committed. The file is empty today. It records a decision; it cannot prove who wrote the statement. If PA accepts `d39a0de`, no new build is needed.

## 2. What changed

| | |
|---|---|
| New books | **T**: only a text file. **R4**: the audio needs 8 seconds before it arrives |
| New tests | R-7 text file, F-6 trying again, F-7 slow audio, M-6 back to reading during a jump. 38 in all, the 34 earlier ones included |
| K-1 and K-2 | tests R-6 and F-3 now demand the correct behaviour. F-3 starts from a saved place |
| Records | belong to one build and status. An earlier record is put away whole in `evidence/archive`, and never continued |
| `stop` | recognizes its programs by a mark of their own. **Corrected:** if the front program died, the app behind it went on running and `stop` did not find it |

## 3. Technical smoke test

**Not acceptance, and no judgement of what is heard.**

| Browser | Result |
|---|---|
| Chromium 147.0.7727.15, Firefox 148.0.2, WebKit 26.4 | 19/19 groups each, **0** requests outside the demonstration |
| Firefox 162.0, installed here | opens, plays, steps; K-1 saves the page; K-2 shows the notice and keeps the place |

| Required | Evidence |
|---|---|
| 1. All earlier groups accessible | 38 tests and 10 books on the page |
| 2. Text-only progress saved and restored | R-6: pages, a page back, scrolling, reopening |
| 3, 4. K-2 | F-3, F-6: silence, notice, place kept, late audio starts nothing, play goes there. WebKit shows no notice: it reports an arrival early and waits at the right phrase |
| 5. Mode changes | M-1 to M-6, A-4 |
| 6. Recovery | F-1, F-2, F-4, F-5, F-7 |
| 7, 8. Local, no credentials | `evidence/isolation.txt`, and the request log of each browser |
| 9, 10. Start, stop, evidence | `evidence/selftest.txt`; `collect` tried with a trial record, since removed |

## 4. Isolation

**What protects, and what does not**

| Layer | Covers | Does not cover |
|---|---|---|
| Listening on `127.0.0.1` | nobody outside this computer gets in | other programs on this computer |
| Guard in both programs | connections, name questions, datagrams and starting other programs, **through Node.js** | code that bypasses Node.js, such as a compiled module |
| Rule given to the browser | everything the pages load or send | a link to another site that a person clicks |
| Empty environment | keys of this computer | files the same user can read |

**This is protection inside the programs. The operating system does not isolate them.**

**The old check could say OK without having seen anything.** It looked at one moment only; a failed query, an unreadable program or a second-level program counted as
"nothing found"; and it did not look for datagrams. Now each check first shows that it can see: it must find its own sockets, its own address in the app and its own mark in
the environment, and it watches for 10 seconds while the app is used. [`demo/selftest.sh`](../demo/selftest.sh) breaks copies of the demonstration on purpose: **21 of 21**
checks do their work.

**Stronger isolation already on this computer, for PA to consider.** Not adopted.

| | Tried, local addresses only | |
|---|---|---|
| `bwrap --unshare-net` | **works**: the program reaches neither this computer's other services nor its network address | costs almost nothing. The app would need a small bridge, a socket file, to the front program. That is a change of design |
| `systemd-run --user -p IPAddressDeny=any` | **accepted, and has no effect** | must not be relied on |
| `unshare -rn` | refused by the system | |
| Docker without a network | used for other tests here, not tried for this | heavier, and needs the same bridge |

No firewall setting, service or installed software was changed.

## 5. Resources

| | Needed | Observed |
|---|---|---|
| Memory | 600 MB free, plus Firefox | 128 MB at the start, 164 MB after 17 minutes of tests |
| Disk | 200 MB free | 69 MB |
| Build | about 1 GB | 41 s, 760 MB |
| Downloads | none | none |

## 6. Limits

- Book T saves no place. A plain text file has no phrase identities; this belongs to ingestion.
- Saved positions live in memory and end with the demonstration. The test record stays on disk.
- "We can't confirm that this is exactly where you left off" still follows every reopening. This is intended until protocol 2.
- Two tabs with the same book are two players.
- `uat open` was not tried, because it opens a window on the screen in use.
- The books are artificial: they prove nothing about the synchronization of real audiobooks. The removed 250 ms offset and where decoded audio lands stay open.
- **No mobile app, real phone or Safari.** See the [device plan](../device-plan.md).

## 7. Recommendation

**Technically ready. Formally blocked until PA records its acceptance.** Then: enter the commit and the address of PA's statement in `pa-acceptance.json`, commit it, and run
`uat check`, which must say that the acceptance is recorded. If PA accepts another commit, build that one first (one minute) and repeat the smoke test.

The wording of the notice in F-3 still needs the Product Owner's opinion.

Nothing was merged, deployed or activated, and no production or staging system was contacted. No reader source was changed on this branch.
