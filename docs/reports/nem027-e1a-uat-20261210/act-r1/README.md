# UAT-ACT-R1: acceptance record correction. The demonstration is READY for the Product Owner

**Status: READY. STOP.** PR #105 stays Draft. No reader change: `services/` is identical to `0ef9255`.

## 1. What changed

PA works through a read-only GitHub connection and cannot post. The PO approved Option A. So PA's decision is recorded as **relayed by
the Product Owner**, in a committed record: [`demo/acceptance/2026-12-11-pa-acceptance-po-relayed.md`](../demo/acceptance/2026-12-11-pa-acceptance-po-relayed.md)
and [`demo/pa-acceptance.json`](../demo/pa-acceptance.json). The record names PA as decision author, the PO as relay authority and
Claude Code as recording agent, with the decision date, commits, build, digest, scope and exclusions.

`./uat` shows **reviewed** only when every one of these holds; otherwise it shows **preview**:
- the record is version 2, committed and unchanged, and its decision author is Product Architecture;
- the source commit, web tree, build and files digest equal those of the prepared app;
- the app's files still have that digest;
- scope and exclusions are not empty;
- either PA's own GitHub statement, or a PO relay whose committed document under `acceptance/` names this exact build.

There is no flag, argument or environment variable that makes a build reviewed.

## 2. Verified

| | |
|---|---|
| PR #105 before | `0ef925508964f1b49ce022f3a38624663afa597d` (local = remote = PR) |
| App | source `d39a0de`, web tree `0bd5f72d…`, build `wctQVjtWuVZeStBYLFfTV`, digest `c97a97c7…bd12c2`: recomputed, unchanged, **not rebuilt** |
| Status at start | `reviewed` (`/demo/setup`) |
| Self-test | 39/39 (`evidence/selftest.txt`); 23 acceptance cases: valid relay; not committed; relay document changed or not naming the build; wrong commit, short commit, build, web tree or digest; missing or wrong author or relay authority; missing scope, exclusions or date; unknown kind; a bare "reviewed" flag; PA's own statement; a non-statement address; modified app files; a status given from outside |
| Isolation | passed (`evidence/isolation.txt`) |
| Smoke | Chromium 19/19, no requests outside the demonstration; its state was reset afterwards |
| Preview evidence | a record made under another build or status is archived, whole, at the next start (self-test) |
| Start / stop | started, checked, stopped: nothing left running, ports free |

## 3. For the Product Owner

| | Command | You should see |
|---|---|---|
| Check | `~/noetia-uat/uat check` | `PA's acceptance of this version is recorded` and `Ready` |
| Start | `~/noetia-uat/uat start` | `Started` |
| Open | `~/noetia-uat/uat open` | a private Firefox window; the page says **This is the reviewed version** |
| Isolation (optional) | `~/noetia-uat/uat isolation` | `Isolated.` |
| Test | follow [`uat-checklist.md`](../uat-checklist.md) on the page; the runbook is [`runbook.md`](../runbook.md) | |
| Collect evidence | `~/noetia-uat/uat collect` | your record (`~/noetia-uat/evidence/uat-record.md`) and one `.tar.gz`, which includes the acceptance record; screenshots stay in `Pictures/Screenshots` (note their names in the form) |
| Stop | `~/noetia-uat/uat stop` | `nothing of the demonstration is running` |

If the page says **PREVIEW**, stop and report it: the app or the record differs from what PA accepted.

## 4. Scope

Accepted for local web reader functional testing with synthetic books and accounts on the existing isolated demonstration, for PO
evaluation. **Not** for production deployment, native mobile qualification, production synchronisation qualification, security
release acceptance, database or storage changes, or final product acceptance. Passing the checklist is the PO's decision about
behaviour, not a production qualification.
