# DEP-1R: deployment protection rebaseline (shared-administrator model)

**Status:** COMPLETE (documentation and diagnostic only). **Nothing was activated. Waiting for independent Product Architecture review.**
**Date:** 2026-11-29 · **Authorization:** PO mission DEP-1R. It supersedes DEP-1I and cancels DEP-1I-A.
**Branch:** `docs/dep-1r-deployment-protection-rebaseline-20261129`, stacked on #96 (`e3f82f7`) → #95 → #94 → #93 → #92. Never retarget to `main`.
**Labels:** **[M]** measured in this session (read-only) · **[V]** observed in DEP-1V (#94) · **[D]** DEP-1A/1B design (#92/#93) · **[K]** GitHub behaviour known but not re-verified this session · **[P]** proposal.

## 1. Decision recorded

- **Claude Code keeps administrator GitHub access.** No GitHub App and no credential migration.
  - DEP-1I (#95) is **superseded**.
  - DEP-1I-A is **cancelled**. Nothing was created for it [M: scratch repository and App slug both return 404; no key directory].
- **Agent authentication is unchanged [M]:** `Carloskfe` OAuth token, scopes `repo`, `workflow`, `read:org`, `gist`.
- **#96** (the governance note written before this mission) is kept. This report is the **authoritative rebaseline**. It reuses #96's control classes and operating rules and does not repeat them.
- **No completed investigation is reopened.** DEP-1V's results (V-1…V-6, V-8, X-1) remain valid. V-7 is now **not applicable**: it tested a second identity, which this model has dropped.

## 2. Baseline [M]

| Item | Value |
|---|---|
| `main` | `8f2f294`. Last CD run 2026-11-20 succeeded; **none running** |
| Rulesets / classic protection / Environments | none / none / none |
| Secrets | `DEPLOY_SSH_KEY` (repository scope): the production **root** key |
| Remote branches / tags | 98 / 0 |
| `cd.yml` on `main` | push to `main` → SSH as root → `git pull origin main`, build, `up`, migrate. No Environment |
| DEP-1B `cd.yml` (#93) | present on 4 stacked branches (blob `056c1cc`); not on `main` |
| `pull_request_target` / `workflow_run` workflows | **none on any branch** [M] |

## 3. Technical controls vs procedural rules

**Classes:**
- **T-ID:** a technical control that binds **every** actor, whatever the GitHub identity.
- **T-ADM:** a technical control that binds the admin too, **unless a setting is changed first**. The agent's token can make that change. A settings change is itself STOP-gated, but GitHub cannot tell who made it.
- **PROC:** a procedural rule only. An administrator can override it with no settings change.

| Element | Disposition | Class |
|---|---|---|
| **Ruleset 1** (`main-baseline`: PR required; 5 Phase-1 checks pinned to `integration_id` 15368; no push, force push or deletion; **empty bypass list**; `require_extra_approval_for_unattributed_changes: false` explicitly, F-V3) | **Retain**, exactly as DEP-1A §3.1 | **T-ADM**. Proven against the admin, including `--admin` and GraphQL merges with a failing check [V V-1, V-2, V-4, X-1] |
| **Ruleset 2** (`main-po-updates-only`) | **Remove from the activation design.** Its bypass actor is the agent's own identity. REST merges apply the bypass silently [V F-V1], so it adds no friction for the agent, and it makes `mergeable_state` read `blocked` [V F-V2]. Its activation gate (identity separation) can never be met | n/a (would be PROC) |
| **Ruleset 3** (`staging-ref-guard`) [P]: target `refs/heads/staging`; rules `creation`, `update`, `deletion`; **no bypass** | **Add** (§5) | **T-ADM** |
| Environment `production`: required reviewer PO; self-review prevention **off** (with one identity, *on* would deadlock every approval); admin bypass **off**; **Selected branches: `main`** | **Retain** | Branch policy **T-ID**. Wait-for-approval **T-ADM**: a merge alone no longer deploys. **Who approved is PROC**: the agent's token could approve as the PO, so the agent never calls `pending_deployments` (#96 §4) |
| Environment-scoped `DEPLOY_SSH_KEY`, plus `DEPLOY_KEY_FINGERPRINT`/`DEPLOY_HOST_FINGERPRINT` **at Environment scope only**; then delete the repository secret | **Retain** | Against workflows on other branches: **T-ID**. Against the agent writing secrets through the API: **PROC** |
| Exact-SHA deployment (runner: ref = `main`, SHA = tip; server: lock, clean tree, fast-forward only, tip = SHA, `.env.production` guard, recorded log) | **Retain**, DEP-1B unchanged | **T-ID** for every run. Only a merged workflow edit can remove it, which makes `.github/` review PROC |
| Key and host fingerprint checks; `ssh-action` pinned by commit | **Retain** | **T-ID** |
| Rollback safeguards (`production-rollback.md`: check mode by default, recorded-target, migration and compose-diff refusals, lock) | **Retain**, unchanged | **T-ID** on the server. Running it at all is PO-only (PROC) |
| Concurrency group, stale-run refusal | **Retain** | **T-ID** |
| Token lacks `delete_repo` | Observed | **T-ID** (scope) |
| Merge, deploy approval, settings, secrets, bypass only on explicit PO instruction naming the target; Draft/"DO NOT MERGE"; STOP gates; PA review; review of every `.github/` change | **Retain** | **PROC** |

## 4. Routes that can trigger production operations [M]

| # | Route | Today | Closed by |
|---|---|---|---|
| RT-1 | **Any merge or push to `main`** deploys immediately as root | **Open** | DEP-1B workflow plus Environment (window 3). Until then, the PROC rule: no merges except authorized releases |
| RT-2 | **Re-running any past CD run** (UI "Re-run", or `gh run rerun`) re-executes `git pull origin main`, so it **deploys the current `main`** | **Open**; reachable by the agent's token | DEP-1B: an old run is refused (not the tip), and every run waits for approval |
| RT-3 | **`staging` branch push.** `cd-staging.yml` (blob `8e9f408`) exists on **12 branches**. A branch named `staging` created at any of them runs **as root on the production host** with the repository secret: build, migrate and `docker image prune -f` under `/opt/noetia-staging` | **Open** (no `staging` branch exists) | **Ruleset 3** (T-ADM, window 1), then **deleting the repository secret** (T-ID, window 4). Its `workflow_dispatch` needs the file on the default branch [K]; `main` has none |
| RT-4 | **Stale destructive `cd.yml`** (blob `9191545`, with `down` and `docker rm -f`) on 11 old branches | Inert unless a PR brings it to `main` | Ruleset 1 (PR + checks) + PROC `.github/` review |
| RT-5 | **CI E2E on every PR to `main` targets `https://noetia.app`** (`playwright.config.ts`: `BASE_URL ?? 'https://noetia.app'`) | **Open.** Production *traffic*, not a deployment | #64 (CI-1). **Gate G-5** for the activation PR |
| RT-6 | Paths outside Actions: PO root SSH, other `authorized_keys`, Contabo console, offsite-backup key, shared Docker host with staging and AutoGuildX | Out of GitHub's reach | DEP-1C (forced-command key) and server hardening, separately |

## 5. Separating configuration from workflow changes

- **Settings changes trigger no workflow [K].** Rulesets, Environments, Environment secrets and variables, adding a public key on the server, and the baseline log line all run nothing. They can all be done **before any merge**, with zero deployments.
- **Only one step needs a push to `main`:** the DEP-1B workflow itself. A push runs the workflow file **from the pushed commit** [K], so the merge that introduces DEP-1B is **already gated by DEP-1B**, provided the Environment exists first (F-B2).
- **Defense in depth already exists.** If the Environment were missing and GitHub auto-created it unprotected, the job would still refuse before SSH, because the fingerprint variables would be unset [D DEP-1B §7]. **Never create those variables at repository scope.**
- **Minimal trigger: a workflow-only activation PR** [P]. Ship it from `main` with only DEP-1B's `cd.yml`, `infra/tests/dep-1/`, the two runbooks and their DEP-1R corrections, and **no application change**.
  - Approving its run redeploys the same application code that is live now: no image change, no migration.
  - If the gate failed to wait, the worst case is redeploying identical code. That is safer than DEP-1A's "ride on a planned release".
  - #93's stacked documentation (IR-1, IR-3A, DEP-1A/1B reports) does not need to ship in it.
- **Not recommended: committing with `[skip actions]`.** It would let the workflow land without any run [K], but that only postpones the first gated run onto a real release.

## 6. Minimal activation sequence

This is DEP-1A §8 / DEP-1B `production-deployment.md`, rebaselined. **Each window needs its own explicit PO instruction.** S = settings, X = production-affecting.

| Window | Step | Type | Pass condition / STOP |
|---|---|---|---|
| **W0** (read-only) | 0.1 PO: server tree clean, branch `main`, `flock`/`fuser` present, live SHA recorded; root SSH and Contabo console work without GitHub; backup taken; snapshot slot free. 0.2 Agent: no CD run in progress | — | All true |
| **W1** (settings only, no deploy) | 1a **Ruleset 1** (DEP-1A §3.1 JSON plus the F-V3 field). 1b **Ruleset 3** | S | Read-backs exact; `bypass_actors: []`; `rules/branches/main` lists the 4 rules. Negative test **T-R3**: try to create `staging` at `8f2f294`. `main`'s tree has **no** `cd-staging.yml`, so even a wrongly accepted push runs nothing; it must be refused. No live test of Ruleset 1 (it would deploy). **Closes RT-3 (T-ADM) and blocks direct pushes to `main`** |
| **W2** (settings and server, no deploy) | 2 Environment `production` (§3 settings). 3 PO makes a **new** key; public half on the server, old key kept. 4 Environment secret plus both fingerprint variables (**ECDSA** host fingerprint if offered, DEP-1B F-B2); repository secret kept. 5 Baseline log line | S, X | Environment read-back shows reviewer, `main`-only, admin bypass off (UI); variables at Environment scope **only**; PO logs in with the new key |
| **W3** (the one deploying merge) | 6 Workflow-only activation PR merged by explicit PO instruction; run **waits**; PO **rejects**. 7 Re-run, compare SHA, PO approves | X | Server untouched after the rejection; `DEPLOYED <sha>` plus log line plus health probes after approval. **If 6 does not wait: STOP**. Impact is limited to an identical-code redeploy |
| **W4** (settings, cleanup) | 8 Delete the repository secret (no run queued or waiting). 9 Remove the old public key after the next successful deploy | S, X | `gh secret list` without it; `--env production` with it. **Closes RT-3 (T-ID) and RT-2/RT-1 fully** |
| Later | Phase 2 required checks (after #64 and the combined release); DEP-1C | S, X | DEP-1A §3.2 |

**Removed:** DEP-1B steps 10 (identity separation) and 11 (Ruleset 2). **Added:** Ruleset 3 (1b), T-R3, gate G-5.
**Negative tests now N/A:** DEP-1A N-5/N-6 (agent refusals). With one identity they could pass only through procedure.

## 7. Activation gates

| Gate | Condition |
|---|---|
| G-0 | PA accepts DEP-1R; PO instruction names the window |
| G-1 | No CD run running or queued (`gh run list --workflow cd.yml`) before W1, W3 and W4 |
| G-2 | W1 read-backs exact and T-R3 refused, before W2 |
| G-3 | W2 read-backs exact, variables absent at repository scope, new key login works, before W3 |
| G-4 | Activation PR contains **no** application, Dockerfile, compose or migration change; PA reviewed |
| G-5 | **#64 merged first**, or the PO explicitly accepts that the activation PR's CI E2E hits production (RT-5) |
| G-6 | Run waited and was rejected before any approval |
| G-7 | No queued or waiting run at step 8 (repository secrets are read at queue time) |

## 8. Remaining risks

| ID | Risk | Sev. | Status after the sequence |
|---|---|---|---|
| RR-1 | Agent VM compromise exposes the owner's admin token: it can rewrite settings, approve deployments, merge | **High** | Unchanged. All T-ADM controls fall to it; T-ID controls (exact SHA, fingerprints, branch policy) still constrain *how* code deploys |
| RR-2 | Prompt injection through public issues and PRs read by an admin-token agent | **High** | PROC rules only; Claude Code `ask` rules (#96 P-2) as a speed bump |
| RR-3 | RT-1/RT-2 open until W3 | **High** | Closed at W3 |
| RR-4 | RT-3 `staging` route | **High → Low** | T-ADM after W1, T-ID after W4 |
| RR-5 | Approval record not proof of a human | Medium | PROC |
| RR-6 | Deploy key is root until DEP-1C; `drone-ssh` binary unverified | Medium | DEP-1C |
| RR-7 | Commit ≠ artifact (unlocked dependencies and images) | Medium | DEP-1B §9; separate missions |
| RR-8 | Making the repository private removes the Environment gate (Free plan) | Medium | PROC |
| RR-9 | RT-5 production E2E traffic | Medium | #64 |

## 9. Recommended next mission

**DEP-1R-W1: Ruleset 1 + Ruleset 3, settings only.** This is a proposed name; the PO assigns the ID.
- **Why first:**
  - It closes the `staging`-to-production root route and blocks direct pushes to `main`.
  - It triggers **no deployment** and needs no workflow change.
  - It uses configuration already verified in DEP-1V.
- **Scope:**
  - W0.2 and W1 only;
  - exact JSON in the instruction;
  - executor named by the PO: PO in the UI, or the agent through the API under that explicit instruction;
  - read-backs and T-R3;
  - report on a Draft PR.
- **Not in scope:** Environment, secrets, server, workflow, merges.

**In parallel, no settings:** a **DEP-1B revision** that builds the workflow-only activation PR content on a non-`main` base. It would contain DEP-1B's `cd.yml` (unchanged), `infra/tests/dep-1/`, and the runbooks corrected for §6 (steps 10–11 removed, Ruleset 3 and G-5 added). Retargeting to `main` happens only at W3.

## 10. Scope compliance

- **This branch adds only this report.**
- No GitHub settings, credentials, Environments, secrets or variables were changed; no workflow was activated; no merge, deployment, production access or App creation.
- Existing branches and PRs (#92–#96) are untouched.
- Checks run: `gh api` GETs, `gh run list`, and `git ls-tree`/`cat-file` over the 98 fetched remote branches.

**STOP for independent Product Architecture review.**
