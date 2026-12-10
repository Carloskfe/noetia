# E-1B-P2 · 7. Immutable audio retrieval (`immutable-asset/2`, PA-E1B-08)

Supersedes `../p1/07-immutable-retrieval.md` §7.4–7.5. **Design only:** no bucket, credential, object or setting was touched.

## 1. Requirement

A qualified bundle must never silently return other bytes than those published. Detecting a change afterwards is not enough.

## 2. Why P1 was insufficient

Audio is fetched with range requests on one URL for up to 12 hours. With one mutable object per key, an overwrite takes
effect **between two ranges of the same listening session**. A content-addressed key does not stop it: the API holds the
MinIO root credentials. So does every other writer of audio, text and images in the repository (`StorageService`,
`MinioUploaderService`, `AudioDownloaderService`, three `fix-*`/`migrate-*` audio scripts, `image-gen`).

## 3. Options

| Option | Prevents silent substitution? | Against root? | Cost | Verdict |
|---|---|---|---|---|
| Content-addressed key only | no | no | none | naming rule, kept as a secondary measure |
| Create-only writes (`If-None-Match: *`) | only against honest mistakes | no | none | used by the publisher, if qualified |
| **Versioned bucket + version-pinned URL** | **yes**: a version's bytes are never rewritten; an overwrite adds another version | yes, through the S3 API | storage of one copy | **required** |
| **Separate, least-privilege credentials** | stops deletion and reconfiguration by applications | no | configuration | **required** |
| Object lock, GOVERNANCE | also stops deletion, unless bypassed | no | as above | no real gain over the credentials |
| Object lock, COMPLIANCE | also stops deletion by root, until it expires | yes, until expiry | mistakes cannot be deleted either | optional: Q-P2-3 |
| Scheduled re-hash | no, detects only | detects | CPU, disk reads | supplemental |

## 4. Design

**Bucket.** A new bucket `bundles` with versioning on from creation. The existing `audio` bucket is **not** converted:
objects stored before versioning have the version id `null`, and a later write without versioning replaces them in place.

**Identities**

| Identity | `audio` (legacy) | `bundles` |
|---|---|---|
| `api` | read, write | **`GetObjectVersion` only** |
| `ingestion` scripts | read, write | nothing |
| `publisher`: a separate command, never the API process | read | put, get version |
| `auditor` | — | get version |
| root | operator only, outside every application configuration | not used in operation |

No application identity may delete versions, change versioning, policies or locks. The API cannot even read `bundles`
without naming a version.

**Binding.** The bundle row stores `assetBucket`, `assetKey`, `assetVersionId`, `assetSha256`, immutable by trigger. The
version id may not be empty or `null` (CHECK).

**Publication:** put with create-only → take the returned version id → read **that version** back and hash it → insert the
bundle as draft → qualification → activate. An unversioned bucket is refused.

**Retrieval:** authorization as today, then a presigned GET for exactly that version. `versionId` is part of the signed
request, so a client cannot change it, and every range comes from the same version.

**Legacy playback** is unchanged and stays mutable. It is not a qualified bundle.

## 5. What is and is not guaranteed (once qualified)

| Actor | Can make a bundle return other bytes? | Can make it unavailable? |
|---|---|---|
| Client holding a URL | no | no |
| API, ingestion, auditor credentials | no | no |
| Publisher credential | no; it can only add versions nobody references | no |
| Root, through the S3 API | no | **yes**, by deleting the version, unless a COMPLIANCE lock is active |
| **Administrator of the host or disk** | **not excluded**: files and checksums can be rewritten below MinIO | yes |
| Someone controlling the API process or its database role | can serve a URL to a different object, or disable the trigger | yes |

The last two rows are the remaining boundary. No protection against them is claimed. A missing version fails with an error;
it is never replaced by the latest one.

**Backup and rollback**
- `backup-minio.sh` archives the whole volume, so version ids are kept. Restoring it keeps bindings valid.
- Copying objects between servers creates **new** version ids. That needs re-publication as new bundles, not an edit.
- If the database is newer than a restored volume, some versions are missing: playback fails visibly.
- Application rollback is unaffected: old code never reads `bundles`.

## 6. MinIO itself

The repository uses `minio/minio:latest`. The local copy is release `RELEASE.2025-09-07T16-13-09Z`; production was not checked.

Public sources report that MinIO stopped publishing community images in October 2025, put the project in maintenance mode in
December 2025 and archived it in 2026, with no further community security fixes. Dates differ slightly between sources. This
matters beyond this mission, because the storage endpoint is reachable from the internet. See Q-P2-2.

What documentation says, and what still needs a test on the exact release:

| Capability | Documented | Test |
|---|---|---|
| Versioning; reading a chosen version | yes | SQ-1, SQ-2 |
| Object lock requires versioning; COMPLIANCE cannot be shortened, even by root | yes | SQ-7 |
| Conditional writes | yes, in general | SQ-5; **not confirmed for multipart uploads** |

Sources:
[object locking and immutability](https://docs.min.io/community/minio-object-store/administration/object-management/object-retention.html),
[Cohasset assessment](https://www.min.io/cohasset/assessment-of-compliance-with-sec-rule-17a-4f),
[conditional writes](https://www.min.io/blog/leading-the-way-minios-conditional-write-feature-for-modern-data-workloads),
[the archived repository](https://github.com/minio/minio),
[Docker on MinIO's end of life](https://www.docker.com/blog/minio-end-of-life-how-to-stay-patched-and-audit-ready-with-docker-els/),
[TuxCare](https://tuxcare.com/blog/minio-els/) (a vendor of paid support).
