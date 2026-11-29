# DEP-1R: deployment protection rebaseline (shared-administrator model)

**Status:** REVISION 2 (PA correction pass F-R1…F-R4). Documentation and diagnostic only. **Nothing was activated. Waiting for independent PA re-review.** The activation sequence is **not approved for execution**.
**Date:** 2026-11-29 · **Authorization:** PO mission DEP-1R; PA correction pass on #97. #96 is accepted as the governance record.
**Branch:** `docs/dep-1r-deployment-protection-rebaseline-20261129`, stacked on #96 (`e3f82f7`) → #95 → #94 → #93 → #92. Never retarget to `main`.
**Labels:** **[M]** measured in this session (read-only) · **[V]** observed in DEP-1V (#94) · **[D]** DEP-1A/1B design (#92/#93) · **[R]** reproducible evidence in an existing PR · **[O]** earlier operator observation · **[K]** GitHub/Docker behaviour known but not re-verified this session · **[U]** unverified · **[P]** proposal.

## 0. PA correction pass: what changed

| Finding | Change in this revision |
|---|---|
| **F-R1** Legacy re-runs | Rev 1 wrongly said DEP-1B closes RT-2. It does not: an old run re-runs **its own original workflow**, with no Environment, and reads the **repository** secret. Deleting the repository secret moves to a new window, **W2b**: after the Environment and new key are verified, **before** the activation merge, under a defined freeze with run checks, failure handling and recovery (§6, §7) |
| **F-R2** CI-1 ordering | The "merge #64 first" gate is withdrawn: merging #64 today **is an ungated production deploy** (RT-1). The activation PR now carries a **ci.yml-only, fail-closed E2E guard** (§5.2). CI-1 (#64's content, after PA acceptance) follows as the **first gated release**. The five required checks are unchanged; #64 is not merged |
| **F-R3** Activation impact | The "identical-code redeploy is harmless" claim is removed. §8 covers rebuilt artifacts, floating dependencies, migrations, health checks and interruption, plus STOP and rollback |
| **F-R4** Staging protection | No live `staging` creation on Noetia. Ruleset 3's `creation` behaviour needs **scratch evidence** (V-R3, §9), which DEP-1V does not provide. On Noetia: read-back only. The credential-based protection moves **earlier** (W2b) |

## 1. Decision recorded

- **Claude Code keeps administrator GitHub access.** No App and no credential migration. DEP-1I (#95) is superseded; DEP-1I-A is cancelled, and nothing was created for it.
- Agent authentication is unchanged [M]: the `Carloskfe` OAuth token with scopes `repo`, `workflow`, `read:org`, `gist`.
- #96's control classes and agent operating rules apply unchanged. **Admin access is not authorization.**
- No completed investigation is reopened. DEP-1V V-1…V-6, V-8 and X-1 stand. V-7 is not applicable.

## 2. Baseline [M]

| Item | Value |
|---|---|
| `main` | `8f2f294`. Last CD run 2026-11-20 succeeded. Queued / in progress / waiting / requested runs: **0 / 0 / 0 / 0** |
| Rulesets / classic protection / Environments | none / none / none |
| Secrets | `DEPLOY_SSH_KEY`, repository scope: the production **root** key |
| Registered workflows | `cd.yml` (264368150, active) and `ci.yml` (264368151, active). **`cd-staging.yml` was never registered:** it has never been on the default branch, so it has no runs to re-run and cannot be dispatched (API 404) |
| **CD runs still inside GitHub's 30-day re-run window [K]** | `44804341215` (11-20, `8f2f294`), `44779186519` (11-20), `44211891793` (11-18), `43776297081` (11-15), `41235502879` (10-31). Each new merge before W2b adds one |
| Open PRs with base `main` | **38** (33 Draft, 5 not Draft). Their branches mostly carry today's `ci.yml` |
| DEP-1B change set vs `main` | **No file under `services/`, no Dockerfile, no compose file** [M] |
| Newest migration on `main` | `1748300000067-ReconcilePlanDisplayPrices` |

## 3. Technical controls vs procedural rules

The classes are those of #96:
- **T-ID** binds every actor, whatever the identity.
- **T-ADM** binds the admin too, unless a setting is changed first. The agent's token can make that change, and GitHub cannot tell who made it.
- **PROC** is procedural only; an admin can override it.

| Element | Disposition | Class |
|---|---|---|
| Ruleset 1: PR required; 5 Phase-1 checks pinned to `integration_id` 15368; no push, force push or deletion; empty bypass list; `require_extra_approval_for_unattributed_changes: false` | **Retain** (DEP-1A §3.1) | **T-ADM** [V V-1, V-2, V-4, X-1] |
| Ruleset 2 | **Remove from the design.** Its bypass actor is the agent's own identity; the REST bypass is silent [V F-V1]; it adds `blocked` noise [V F-V2] | n/a |
| Ruleset 3 `staging-ref-guard` [P]: `refs/heads/staging`; `creation`, `update`, `deletion`; no bypass | **Add**, after scratch evidence V-R3 | **T-ADM**. `creation` is **[U]** until V-R3 |
| Environment `production`: reviewer = PO; self-review prevention **off** (*on* would deadlock with one identity); admin bypass **off**; Selected branches `main` | **Retain** | Branch policy **T-ID**. Waiting for approval **T-ADM**. Who approved is **PROC**: the agent never calls `pending_deployments` |
| Key and fingerprint variables at **Environment scope only**; repository secret deleted | **Retain; deletion moved to W2b** | **T-ID** against every workflow without the Environment: legacy re-runs, `cd-staging.yml`, branch workflows. **PROC** against the agent writing secrets |
| Exact SHA, server lock, clean tree, fast-forward only, `.env.production` guard, deployed log | **Retain** (DEP-1B) | **T-ID**. Only a merged `.github/` edit can remove it, so `.github/` review is PROC |
| Key/host fingerprint checks; `ssh-action` pinned by commit | **Retain** | **T-ID** |
| Rollback safeguards (`production-rollback.md`) | **Retain**, plus §8.3 | **T-ID** on the server; running them is PO-only (PROC) |
| Merges, approvals, settings and secrets only on explicit PO instruction; the freeze (§7); no re-runs; STOP gates; PA review | **Retain** | **PROC** |

## 4. Routes that can trigger production operations

| # | Route | Status | Closed by |
|---|---|---|---|
| RT-1 | Any merge or push to `main` deploys as root, ungated | **Open** | W3 (gated workflow). Until then: no merges except authorized releases (PROC) |
| **RT-2** | **Re-running an old CD run.** It executes its original workflow (no Environment) with the **repository** secret, and runs `git pull origin main`: an **ungated deploy of the current `main`**. **DEP-1B does not close this**, because the old workflow never names the Environment | **Open**: 5 runs re-runnable now [M][K] | **W2b** (the repository secret is gone, so a re-run gets an empty key and fails authentication before any server command [K]); then W4 (old public key removed from the server) |
| RT-3 | `staging` branch push: `cd-staging.yml` on 12 branches runs as root on the production host with the repository secret | **Open** (no `staging` exists); no dispatch or re-run path [M] | **W2b** (T-ID: no credential) plus Ruleset 3 (T-ADM: no ref) |
| RT-4 | Stale destructive `cd.yml` (`9191545`) on 11 old branches | Inert unless brought to `main` | Ruleset 1 + `.github/` review |
| RT-5 | `ci.yml` E2E on PRs to `main` targets `https://noetia.app` (production traffic, not a deploy) | **Open** for every push to the 38 PRs based on `main` | §5.2 guard in the activation PR; CI-1 as the first gated release. Freeze advisory (§7) |
| RT-6 | Paths outside Actions (PO SSH, other `authorized_keys`, console, backup key, shared Docker host) | Out of scope | DEP-1C and server hardening |

## 5. Separating configuration from workflow changes

### 5.1 Settings first, one merge
- Settings changes trigger no workflow [K]: rulesets, Environment, Environment secret and variables, repository-secret deletion, a public key on the server, the baseline log line.
- Exactly **one push to `main`** is needed: the activation PR. A push runs the workflow file **from the pushed commit** [K], so that merge is gated by DEP-1B, provided the Environment exists (F-B2). If the Environment were missing, the job would still refuse before SSH: the fingerprint variables would be unset, and **after W2b no repository secret remains to fall back to**.

### 5.2 Local-only E2E protection without production E2E (F-R2)

**Fact:** a `pull_request` run uses the workflow from the PR's merge commit. Evidence [R]: #64's own CI run used #64's `ci.yml` and ran E2E locally (13 passed, 9 skipped; #64 comment 7146338766). So whatever `ci.yml` the activation PR carries governs **its own first CI run**.

| Option | Activation PR contains | Effect on production build | Assessment |
|---|---|---|---|
| E-A | #64's full CI-1 (`ci.yml`, `services/web/playwright.config.ts`, 3 web test files) | Touches the **web build context** (`COPY . .` before `npm run build`), so a new web image, a recreated web container and a new Next.js build ID | Gives local E2E coverage immediately, but adds a rebuild to the activation deploy. CI-1 is still awaiting PA re-review |
| **E-C (recommended)** | A ci.yml-only, fail-closed guard as the **first step of the `e2e` job** [P]: if `services/web/playwright.config.ts` lacks CI-1's marker (`BASE_URL must not be set under CI`), the step fails before installing or running Playwright | **None**: no build-context change | Smallest. **No production E2E traffic from the activation PR or any later PR built on it.** It **unlocks itself** when CI-1 lands. Job names are unchanged, so the five required checks are unchanged. E2E is not a required check |

**Sequence:**
1. The activation PR (E-C) is opened directly with the guard in its first commit, with no earlier push without it.
2. CI-1 (#64's content, after PA acceptance) ships as the **first gated release** after W3. Its web rebuild is then an ordinary, approved release.
3. #64 is not merged in its current form.

**Gate G-5:** the activation PR's E2E job log shows the guard step, and no Playwright step ran.

## 6. Minimal activation sequence (Rev 2)

Each window needs its own explicit PO instruction. **S** = settings, **X** = production-affecting.

| Window | Steps | Type | Pass condition / STOP |
|---|---|---|---|
| **W0** (read-only) | **PO, on the server:**<br>• tracked tree clean; branch `main`; `flock`/`fuser` present; live SHA recorded;<br>• newest applied migration = `…067` (§8.2);<br>• **record running image IDs and container start times per service** (§8.3);<br>• root SSH and Contabo console work without GitHub;<br>• backup taken; snapshot slot free.<br>**Agent:** run inventory (§2) | — | All true; otherwise STOP |
| **V-R3** (scratch only) | Ruleset 3 behaviour on a disposable repository (§9). Separate authorization. **No Noetia operation** | S (scratch) | V-R3-1…6 as expected. If `creation` is not enforced: STOP; Ruleset 3 is not adopted, and the credential protection (W2b) remains the control |
| **W1** (settings, no deploy) | Ruleset 1; Ruleset 3 (only if V-R3 passed) | S | Read-backs exact; `bypass_actors: []`; `GET rules/branches/main` and `GET rules/branches/staging` list the expected rules. **Read-back only; no push, branch creation or merge** |
| **W2** (settings and server, no deploy) | 2 Environment `production` (§3). 3 PO creates a **new** key; public half on the server, old key kept. 4 Environment secret `DEPLOY_SSH_KEY` and both fingerprint variables at Environment scope (ECDSA host fingerprint if offered). 5 Baseline log line | S, X | Environment read-back (reviewer, `main` only, admin bypass off in the UI); variables **absent at repository scope**; PO logs in with the new key; `DEPLOY_KEY_FINGERPRINT` = `ssh-keygen -lf` of the PO's new public key |
| **W2b** (settings, starts the freeze) | Declare the freeze (§7). Pass G-7. **PO deletes the repository secret `DEPLOY_SSH_KEY`** | S | `gh secret list` (repository) no longer lists it; `gh secret list --env production` does; no run created since deletion. **Closes RT-2 and RT-3 (T-ID)**. From here until W3 succeeds, Actions cannot deploy by any path |
| **W3** (the one deploying merge) | 6 Open the workflow-only activation PR (§5.2 E-C); 5 required checks pass; G-4, G-5. PO instruction to merge. The run must **wait**; PO **rejects**. 7 Re-run; compare SHA; PO approves | X | §8 STOP conditions. After the rejection, server unchanged (HEAD, container start times). After approval: `DEPLOYED <sha>`, log line, probes |
| **W4** (cleanup) | 8 Remove the old public key from `authorized_keys` after W3 succeeds. 9 Confirm no repository-scope secret exists. **Lift the freeze.** Next: CI-1 as the first gated release | X, S | PO root path works; repository secret list empty |
| Later | Phase-2 required checks; DEP-1C | S, X | DEP-1A §3.2 |

- **Removed:** DEP-1B steps 10–11, Rev 1's live T-R3 test, Rev 1's #64-first gate.
- **Moved:** repository-secret deletion (from step 8 to W2b).
- **Added:** V-R3, W2b, E-C, the §8 impact controls.

## 7. W2b freeze, checks, failure handling and recovery (F-R1)

**Freeze:** from the start of W2b until W3 is verified, or until recovery R-2 is applied.
- No merges or pushes to `main`. Ruleset 1 already blocks direct pushes.
- **No re-run of any workflow run.**
- No settings changes outside the window steps.
- No new PRs to `main` other than the activation PR. Advisory: no pushes to the existing 38 PRs based on `main` (RT-5).
- No staging operations.
- **Target duration: same day** (W2b → W3 back to back, PO present).

**G-7, before deletion:**
- `gh run list` for statuses `queued`, `in_progress`, `waiting`, `requested`, `action_required` returns 0 for **all** workflows.
- Repeat immediately before clicking delete.
- Reason: repository secrets are read when a run is **queued** [D DEP-1B §7], so a run queued before the deletion would still hold the key.

**After deletion:**
- `gh run list --created ">=<deletion time>"` is empty.
- Secret names at both scopes as in §6.

**Failure handling:**

| Situation | Action |
|---|---|
| A run is queued or waiting at G-7 | Do not delete. Cancel it only if it has **not started** a deploy step. **Never cancel an in-progress deploy** (the `cancel-in-progress: false` rationale). Let it finish, re-check, then delete |
| Wrong secret deleted (Environment instead of repository) | The PO re-enters the Environment secret from their own new-key file; repeat the W2 read-back |
| A legacy run is re-run after deletion (breach of the freeze) | It fails at the SSH action with an empty key; no server command runs [K]. Record it; no recovery needed |
| An emergency deploy is needed during the freeze | **R-1:** PO manual deploy over SSH (`production-rollback.md` manual-deploy path), recorded. Or **R-2** |
| W3 cannot run soon, or its workflow is defective | **R-2:** the PO restores a **repository** secret using the **new** key (already authorized on the server). This re-enables today's `cd.yml`. Freeze lifted; RT-2/RT-3 reopen (Ruleset 3 still guards the ref). Repeat W2b later |
| Activation must be undone after W3 | DEP-1B "Undoing DEP-1": restore the repository secret **first** (R-2), then the revert PR (its push runs the old workflow, ungated), then rulesets, and the Environment last |

## 8. Activation impact, STOP and rollback (F-R3)

**The activation deploy is a real production deploy.** The activation commit changes no build context, but the DEP-1B server script still **builds, runs `up --wait`, migrates and prunes**.

### 8.1 Rebuilt artifacts and floating dependencies
- Docker reuses cached layers only while the cache exists [K].
- If the build cache is gone (pruned, disk pressure, a builder reset), the Node images re-run `npm install` **without a lockfile** and may resolve newer dependencies. Floating base and service tags apply too [D DEP-1B §9].
- **Changed image IDs mean recreated containers running untested artifacts.**
- **Optional W2c [P] (X, PO):** run `docker compose … build` on the server before W3 and compare image IDs with W0. Identical IDs predict no recreate; different IDs reveal drift **before** approval, and the PO decides whether to proceed. It recreates nothing but loads the host, and leaves the new images tagged, so the next deploy would use them.

### 8.2 Migrations
- No migration is expected: the activation commit adds none.
- W0 confirms the database's newest applied migration equals `main`'s newest (`…067`). **A pending migration found at W0 is a STOP**: W3 would apply it.
- Migrations run **after** the new containers are live. A failure leaves the new code on the old schema; recovery is a forward fix, never an automatic revert.

### 8.3 Health checks and interruption
- `up --wait --wait-timeout 300` fails the deploy if a recreated service never becomes healthy.
- A recreated `api` or `web` container causes a short outage. A prior observation is a gap of about 25 s on `/api` per deploy [O: earlier CD monitoring, not re-measured].
- Run W3 in a low-traffic window, with the PO at the console.

### 8.4 STOP conditions (any of them: stop and do not approve or re-run)
1. The run did not wait.
2. A refusal on the runner: ref, tip, key or host fingerprint.
3. A server-side refusal: lock, dirty tree, not a fast-forward, tip mismatch, env-file guard.
4. A W2c drift result the PO has not accepted.
5. Build failure.
6. `up --wait` timeout or an unhealthy service.
7. A migration step that applies or fails anything.
8. Post-deploy probes fail: `/api/health`, home, book list, login, audio stream.
9. Container recreations beyond those predicted by W0/W2c.

### 8.5 Rollback

| Failure point | State | Recovery |
|---|---|---|
| Before SSH (refusals) | Server untouched | Fix the configuration; re-run (freeze holds) |
| Server refusal before fast-forward | Untouched | Investigate; never `reset --hard` or `clean` |
| Build fails | Checkout at the activation SHA; **old containers keep serving**; not recorded | Fix and re-run. Optionally return the checkout to the baseline with `production-rollback.md` in **check** mode, then apply |
| `up` / health fails | Some containers on new images | **SHA rollback does not undo artifact drift**: baseline and activation SHAs have identical build contexts, so a rebuild re-resolves the same way. **Image rollback is the correct path:** re-tag the W0-recorded image IDs and `up --no-build` (PO, manual, X). This is possible because the prune step runs only after success, so the old images remain (dangling). If they are gone, forward-fix |
| Migration fails | New code, old schema | Forward fix; no automatic revert |
| Probes fail after success | Recorded deploy | Image rollback as above, then investigate. A revert PR does not help, because the code is identical |

**Prerequisite added to W0:** the image-ID record (`docker inspect --format '{{.Image}}'` per running container), so image rollback is possible.

## 9. Ruleset 3 evidence (F-R4)

- **What DEP-1V proves [V]:** with an empty bypass list, the admin is refused for `deletion`, `non_fast_forward` and protected-ref updates, including through the API. **It does not cover `creation`.**
- **V-R3 [P]: scratch-only verification.** Separate authorization. A new disposable public repository with Actions disabled and no secrets. Ruleset 3 is created there exactly as proposed. Tests, all expected **refused**, admin included:

| # | Attempt |
|---|---|
| V-R3-1 | `git push origin <sha>:refs/heads/staging` |
| V-R3-2 | REST `POST /git/refs` with `refs/heads/staging` |
| V-R3-3 | GraphQL `createRef` |
| V-R3-4 | **Rename** an existing branch to `staging` (`POST /branches/{b}/rename`) |
| V-R3-5 | Read back `current_user_can_bypass` (expected `never`); `GET rules/branches/staging` lists the rules for a branch that does not exist |
| V-R3-6 | Control: a branch named `staging-x` is **not** blocked (pattern exactness) |

  The PO deletes the scratch repository afterwards, since the token lacks `delete_repo`.
- **On Noetia (W1): read-back only.** No `staging` creation attempt, automatic or manual.
- **Priority kept:** the credential-based protection (W2b) is the primary control and no longer waits for activation. Ruleset 3 is a second layer. Any future staging arming needs its **own** Environment, a non-production, non-root key and a branch policy, and **never** a repository-scope secret (DEP-1A F-C4).

## 10. Activation gates

| Gate | Condition |
|---|---|
| G-0 | PA accepts this revision; PO instruction names the window |
| G-1 | W0 all true, including migration parity and the image-ID record |
| G-2 | V-R3 passed before Ruleset 3 is created; W1 read-backs exact |
| G-3 | W2 read-backs exact; variables absent at repository scope; new-key login works |
| G-4 | Activation PR: **no** file under `services/`, no Dockerfile, compose or migration; job names unchanged; PA reviewed |
| G-5 | Activation PR's E2E job stops at the E-C guard; no Playwright step ran |
| G-6 | Run waited and was rejected; server unchanged; then approved |
| G-7 | Zero queued, in-progress, waiting, requested or action-required runs (all workflows) immediately before W2b; none created after it |
| G-8 | No §8.4 STOP condition |

## 11. Remaining risks

| ID | Risk | Sev. | After the sequence |
|---|---|---|---|
| RR-1 | Agent VM compromise exposes the owner's admin token | **High** | Unchanged. T-ADM controls fall; T-ID controls still constrain how code deploys |
| RR-2 | Prompt injection through public content read by an admin-token agent | **High** | PROC; #96 P-2 speed bump |
| RR-3 | RT-1/RT-2 ungated deploys until W2b/W3 | **High** | RT-2 closed at W2b; RT-1 at W3 |
| RR-4 | RT-3 `staging` route | **High → Low** | T-ID at W2b; T-ADM at W1 if V-R3 passes |
| RR-5 | Activation deploy recreates containers on drifted artifacts | Medium | §8; W2c detects; image rollback |
| RR-6 | Freeze breach during W2b–W3 | Low | Fails closed (no key); R-1/R-2 |
| RR-7 | Approval record not proof of a human | Medium | PROC |
| RR-8 | Root deploy key until DEP-1C; `drone-ssh` binary unverified | Medium | DEP-1C |
| RR-9 | RT-5 production E2E from the 38 PRs based on `main` | Medium | Guard inherited only by PRs built after activation; CI-1 |
| RR-10 | Making the repository private removes the Environment gate (Free plan) | Medium | PROC |

## 12. Recommended next mission

**DEP-1R-V3: scratch-only Ruleset 3 verification** (proposed name; the PO assigns the ID).
- It is the only remaining unverified behaviour W1 depends on.
- It touches no Noetia setting, deploys nothing, and costs $0.
- **Scope:** create a disposable public repository (Actions disabled, no secrets); apply Ruleset 3; run V-R3-1…6; report on a Draft PR; the PO deletes the repository.
- **Not in scope:** any Noetia ruleset, secret, Environment, workflow or branch.

**In parallel, no settings:** a **DEP-1B revision** that prepares the workflow-only activation PR content on a non-`main` base:
- DEP-1B `cd.yml` unchanged;
- `infra/tests/dep-1/`;
- runbooks updated for W2b, §7 and §8;
- the E-C guard in `ci.yml`, with a test.

W0–W4 follow only after PA acceptance, each under its own PO instruction.

## 13. Scope compliance

- **Revision 2 changes only this report.**
- No settings, secret, credential, merge, workflow activation, production access, staging operation or deployment.
- No existing branch or PR modified; #64 untouched.
- Checks run: `gh run list` (statuses and history), `gh api …/actions/workflows`, `gh pr list/diff`, and `git ls-tree`/`diff` on fetched refs.

**STOP for independent PA re-review.**
