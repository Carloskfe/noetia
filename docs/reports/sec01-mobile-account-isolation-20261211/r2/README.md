# SEC-01-R2: persistent session integrity (PA-SEC-R1-01, PA-SEC-R1-02)

**Status: REVIEW. STOP for independent PA review.** Not designated release-ready. Mobile only, **SIMULATED**: no device.
Baselines verified: `main` `8f2f294`, PR #106 `f3a7aca` (continued here), PR #108 `18fdc09` (untouched).

## 1. Resolution register

| Finding | Resolution |
|---|---|
| PA-SEC-R1-01: refresh-token ownership was checked only when carrying over an earlier version's keys | **one rule, `ownerOf`**, applied at sign-in, renewal, the stored record and the carry-over (§2) |
| PA-SEC-R1-02: an invalid or removed record let an earlier version's keys be read again | **the session key is written, never removed**: "nobody" is a stored marker; earlier keys are read only while this key was never written (§3) |

## 2. Session ownership contract

Server format, verified in `services/api/src/auth/auth.controller.ts` and `token.service.ts`: the access token is a JWT whose `sub` is
the user id; the native refresh token is `` `${user.id}:${uuid}` `` (the server itself reads it with `split(':')`); login, register and
refresh answers carry `user` (`id`). Some sign-ins (cookie-only paths) carry no refresh token.

A session exists only if **all** hold, with the account A taken from the access token's `sub` (a UUID):
1. a refresh token is absent, or exactly two non-empty parts `A:<id>`;
2. if the server's answer names a user id, it is A;
3. a stored record also names A as its account.

| Where | If it fails |
|---|---|
| Sign-in | `InconsistentSessionError` **before anything changes**: generation, storage and the session before stay as they were; the screen shows its generic error |
| Renewal | nothing stored; the request fails (401); the refused tokens are revoked at the server; the session stays the one it was |
| Stored record | not used; replaced by "nobody" |
| Carry-over | not carried over; the key is written "nobody" |

Missing account identity is no longer an ownerless session: it is no session (this replaces R1 case 11). A local check of what the
server issued: not authentication or authorization. The server decides.

## 3. Earlier-version (legacy) lifecycle contract

`noetia_session` holds a session, or `{"v":1,"state":"signed-out"}`. The four states:

| State on the phone | Meaning | What happens |
|---|---|---|
| key **absent** | this version never wrote it: first start | the earlier keys are read once; coherent → the session is written, else "nobody" is written; then the earlier keys are removed (best effort) |
| key = a session / "nobody" | migration done | the earlier keys are **never read again**, whatever is left of them |
| key invalid | a damaged or inconsistent record | nobody; replaced by "nobody"; if that write fails it stays, still unused, still not absent |
| a storage step failed | | carry-over write fails → nothing carried over and nothing removed, next start retries; sign-out write fails → earlier keys removed **first**, then the key; if either removal fails, sign-out rejects and the session stays whole (the person is told) |

Nothing here depends on memory across a restart. Fragments and progress are separate keys and are never deleted because of the
session; H-1 entries (`noetia_offline_fragments` and older) are untouched.

## 4. Qualification (`tests/unit/security/session-integrity.spec.ts`, 39 cases, brief §5 numbering)

| §5 | Cases |
|---|---|
| 1 consistent ownership | sign-in with the answer naming A; restart |
| 2 inconsistent at sign-in | refresh of another account, not in server form, extra parts, empty id; answer naming another account or a non-text id; access token naming nobody or unreadable; absent refresh accepted |
| 3 inconsistent at renewal | tokens of B; A's access with B's refresh; answer naming B; unreadable access; absent new refresh keeps A's |
| 4, 5 persistent record, missing identity | refresh of B, wrong form, account null or missing, token naming nobody, "nobody" with extra fields |
| 6 first legitimate migration | carried over once; a phone with nothing gets "nobody" |
| 7 termination during migration | killed at 4 steps; carry-over write failing |
| 8 failed legacy cleanup | never read again, also after sign-out and another person |
| 9 invalid record + legacy keys | 3 variants, also when the replacement write fails |
| 10 failed logout cleanup | fallback removal order; neither way works → told, session whole, never the earlier person |
| 11, 12 restart after confirmed / incomplete logout | nobody; A or nobody, never earlier keys |
| 13 repeated failures | nobody gains a session; first start retried until it succeeds; after sign-out stays nobody |
| 14 work preserved | fragments and progress of A and B intact and theirs; H-1 entry byte-identical |

| Check | Result |
|---|---|
| Mobile suite | **340/340** (301 before + 39). Security suites 147 (108 before + 39) |
| Earlier tests changed | 22, all to the new contract: tokens in the server's form; "removed" → "replaced by nobody"; sign-out failures now fail the write *and* the fallback; R1 case 11 (ownerless session) → refused sign-in |
| Mutation, R2 targeted | **25/25 killed** (12 ownership, 13 lifecycle incl. 3 successors) |
| Mutation, R1 set rerun | 56 applicable: 55 killed, **B04 equivalent** (as in R1). 10 cases no longer apply (their code was replaced); their successors are in the R2 set; B11 has none (the code it mutated is gone) |

## 5. Storage limits (unchanged in kind)

One `setItem` is assumed to leave the old value or the new one: that is how the installed AsyncStorage 1.23.1 behaves (SQLite on
Android, file replace on iOS), not a documented promise. Storage is not encrypted (S-6: needs `expo-secure-store`, not authorised).
A device wipe or app-data clear removes everything, including the marker, which is correct. Not tested on a device.

## 6. Integration readiness (PR #108)

Not merged into #108 (the brief keeps it separate). After PA accepts this head, merging it into #108 is expected to touch only tests:
two integration tests there build sessions from tokens naming nobody (`reader-integration.spec.ts` H-1 case; `progress-sync.spec.ts`
"malformed token" cases), which are now refused sign-ins and must become "nobody signed in" cases. The application merge is expected
to be clean (`token-storage.ts` and `client.ts` are taken from security there). Combined mutation sets would need to run again.

## 7. Real phones still needed

Upgrade from a build that used the three keys; kill during first start; storage full during sign-out; Android and iOS each.
