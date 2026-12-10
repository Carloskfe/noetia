# E-1A-R2: exact qualification-binding contract `qualification-binding/1` (PA-E1A-10)

**Executable form:** `../harness/qualification.py`. **Tests:** `test_r2.py` `PAE1A10`, 13 tests. **Mutants:** 6.

**Supersedes** `ModelRegistry` in `../../r1/harness/seek_controller_v2.py` (historical, unchanged).

**Activation:** none. The approved set is **empty**, and no compensation model is activated. Approving an identity is a separate PA/PO action that needs qualification evidence (C/D-5 FA-1, Q-10E).

## 1. Defect (reproduced: `../evidence/r1-defect-demonstration.txt`)

R1 accepted a model whenever its `evidence_sha256` was in the reviewed set and the environment matched. The function that ran (`fn`) was a separately supplied callable, bound to nothing. In the reproduction, an arbitrary function (`x + 0.19`) ran as `qualified:rogue` under approved evidence.

## 2. Qualification identity (immutable)

| Field | Content |
|---|---|
| `kind` | `command` (seek target mapping) or `observation` (engine time → canonical estimate) |
| `impl_id`, `impl_version` | mapping implementation identity and version |
| `source_sha256` | sha256 of the exact executable source / artifact bytes |
| `params`, `params_sha256` | the parameters, and sha256 of their canonical JSON |
| `engine`, `version_range` | engine family and the supported inclusive version range (integers) |
| `header_class` | asset / header class (e.g. `lame-gapless`) |
| `sample_rate` | Hz |
| `contexts` | playback contexts (`post-seek`, `continuous`, …) |
| `rates` | supported playback rates (exact members of the approved rate set) |
| `max_correction_s` | correction bound: \|output − input\| may not exceed it |
| `evidence_id`, `evidence_sha256` | qualification evidence identity and digest |
| `scope` | reviewed applicability scope (bundles the evidence covers) |

`identity_digest` = sha256 of canonical JSON (sorted keys, normalised sets, no NaN/∞) over **all** fields. **PA approves identity digests.** An evidence digest alone authorizes nothing.

## 3. Invocation boundary (every call, no caching of a verdict)

1. **Implementation identity.** The artifact's `(impl_id, impl_version)` equals the identity's.
2. **Source and parameters.** sha256(source bytes) and sha256(canonical params) are recomputed and must equal the identity. This detects a change made after qualification (`test_changed_implementation_after_qualification`).
3. **Approval.** The recomputed identity digest is in the approved set. This detects any tampering with the identity record, such as a widened bound.
4. **Context.** Engine, header class, sample rate, version, context, rate and scope must all match.
5. **Verify-then-compile.** The function is compiled from the **same bytes** that were just hashed, and the source digest is re-checked immediately before compiling. No separately supplied callable is accepted.
6. **Output validation.** The result must be a real finite number (bool and str are rejected), 0 ≤ y ≤ duration, and \|y − x\| ≤ `max_correction_s`. A raised exception is `execution_error`.

**Fallback.** Any failure gives:
- **command** → the identity command `y = x`, label `unqualified:<reason>` or `unqualified(rejected_output)`;
- **observation** → the raw engine value, labelled as an unqualified estimate.

Accuracy (this label) is reported separately from seek confirmation (`seek_controller_v3.status()`).

## 4. Implementation notes for a future gate (not authorized here)

- The production equivalent of "source bytes" is the shipped bundle chunk or module digest. Use a build-time manifest plus a runtime check, or ship the mapping as data interpreted by fixed code. The binding is then the params digest plus the interpreter version.
- The approved-identity list ships as data with its own digest. The client refuses any list that is not signed or pinned.
- **Engine detection is itself an input.** A wrong engine or version detection must fail closed (identity), never pick a "nearest" model.
