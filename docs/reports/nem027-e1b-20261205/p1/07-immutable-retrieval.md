# E-1B-P1 · 7. Immutable audio retrieval specification (PA-E1B-04)

**Scope:** specification only.
- No versioning activated, no bucket permission changed, no object created, no infrastructure requested.

## 7.1 Repository evidence (`main` `8f2f294`, same on this branch)

| Fact | Evidence |
|---|---|
| Storage = self-hosted MinIO, image **`minio/minio:latest`** (unpinned) in dev and server compose | `docker-compose.yml:144`, `docker-compose.server.yml:281` |
| Buckets `books`, `audio`, `images` created with `mc mb`; **no versioning, no object lock, no retention** configured; `audio` private | `infra/minio/buckets.sh` |
| The API uses **one** S3 client with `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY`. These are the same variables compose passes as `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`, so the **API holds the MinIO root credentials**: read, write, presign, and bucket administration | `storage.service.ts`; `docker-compose.server.yml:285-286`, `docker-compose.yml:149-150` |
| Audio is served by **presigned GET** URLs, TTL **12 h** (`AUDIO_PRESIGN_TTL`), signed offline, no HEAD or ETag check | `books.controller.ts:46, 104-113`; `storage.service.ts:48-53` |
| Keys: admin uploads use `uuidv4()` keys (unique); **ingestion uses deterministic keys `books/<slug>-audio.mp3`**, so a re-ingestion **overwrites in place** | `books.controller.ts:165`; `ingestion/audio-source-resolver.ts:60`, `fix-all-m4b-audio.ts:218` |
| No audio version, ETag or digest is stored anywhere | `book.entity.ts` |

**Consequences.**
- Today, the content behind a stored key can change at any time.
- P0's "HEAD + ETag before presign" check is time-of-check only. The browser fetches the object by **Range requests** for up to 12 h after presigning, and any overwrite in between is served.
- Because the image is **unpinned**, no MinIO capability (conditional writes, versioning behaviour) can be asserted from the repository.

## 7.2 Why the ETag is not identity

S3/MinIO ETags are:
- an MD5 of the body for single-part uploads without server-side encryption or compression;
- `md5(concat(part md5s))-N` for multipart uploads;
- different again under SSE or compression.

MD5 is not collision-resistant, and the value depends on the upload method, not only the content. An ETag is therefore at most a **tripwire** for accidental change, never the qualified asset digest.

## 7.3 Options

| Option | Prevents a change between check and GET/Range? | Requires infra change? | Cost | Verdict |
|---|---|---|---|---|
| Version-specific retrieval (presign `GetObject` with `VersionId`) | **yes**, even for Range requests | **yes**: bucket versioning (not authorized) | storage for old versions | strongest; **future infra decision** (PO-S1) |
| Object Lock / WORM retention | yes | yes: versioning + lock at bucket creation | high operational | not proposed |
| **Content-addressed immutable keys** (`audio/<bookId>/sha256-<hex>.<ext>`), write-once publication | only by **discipline**: a changed object under the same key violates the name–content invariant and is detectable, but the root credentials can still overwrite | **no** | negligible | **recommended baseline** |
| Least-privilege credentials (the API can presign and read, publication uses a separate writer key) | reduces who can overwrite | yes (a MinIO IAM policy; infra) | low | future infra decision (PO-S1) |
| Conditional retrieval (`If-Match`) | no for web playback: `HTMLMediaElement` cannot add headers to its Range requests, and a presigned URL cannot force the client to send them. Possible for expo-av with custom headers | no | — | **not enforceable** for the web; optional on mobile |
| Conditional write `If-None-Match: *` (refuse an overwrite on PUT) | prevents accidental **publication** overwrites | no, if the pinned MinIO release supports it (to verify in E-1B-I1 after pinning the image) | none | adopt **if verified**; otherwise HEAD→404 before PUT (racy, discipline) |

## 7.4 Recommended contract `immutable-asset/1` (minimum cost, no infra change)

**Binding.** Each bundle row binds, immutably (`tg_pb_immutable`):
- `assetKey`, content-addressed (`ck_pb_content_addressed_key`);
- `assetSha256`;
- `mapVersionId`, with its `phraseSetId` (composite FK);
- `bookId`;
- `qualificationSha256`.

**Publication:**
1. upload under the content-addressed key, refusing to write over an existing key (conditional write if verified; otherwise HEAD must be 404);
2. **re-read the stored object from MinIO** and stream-hash it (SHA-256); it must equal `assetSha256`, otherwise abort;
3. insert the bundle as `draft`;
4. qualification;
5. activate, together with the books pointers, in one transaction.

**Retrieval authorization:**
- protocol-2 clients request a bundle;
- the server checks `JwtAuthGuard` + `SubscriptionGuard` (unchanged);
- the bundle must belong to the book (composite keys) and be `active` (or held by an existing reference);
- the server presigns **exactly** `bundle.assetKey` (TTL unchanged).
- There is no client-supplied key.

**Tripwires (detection, not prevention):**
- store `assetEtag` at publication;
- a scheduled audit re-hashes active and referenced bundle objects (cost in §12) and alerts on any mismatch;
- a mismatch blocks the bundle from new presigns (status unchanged; the service refuses) and opens an incident.

**Retirement:**
- a status change only, guarded by references;
- **objects are never deleted** by this design;
- legacy keys are never rewritten by protocol-2 publication.

**Legacy pair:**
- `books.audioStreamKey` keeps its existing semantics, including the deterministic-key overwrite risk of ingestion (existing behaviour);
- `books.legacyBundleId` records which bundle the legacy pair corresponds to, for retirement protection.
- A K0/K1 legacy switch changes `audioStreamKey` to a content-addressed key and must never overwrite.

## 7.5 Guarantee statement

| Guarantee | Basis |
|---|---|
| A bundle's identity (key, digest, map, phrase set, book) can never change | DB (immutability trigger + composite FK) |
| Published content matched the digest at publication | service (re-read hash) |
| Content served later equals the digest | **not prevented** without versioning. Detected by the audit, and made unlikely by write-once publication. **Residual risk:** an overwrite of a content-addressed key by root credentials within a presign window. **PO-S1** decides whether to accept it or authorize a future infra mission (versioning + `VersionId` presign + least-privilege keys). |
