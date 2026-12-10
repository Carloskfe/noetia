# E-1B-P2 · 10. Future mission E-1B-S1: storage qualification (NOT executed; needs explicit authorization)

**Goal:** show that the exact MinIO release in use enforces `immutable-asset/2`.

**Bounds:** a throwaway MinIO container from the image already on the machine, pinned by digest; a temporary volume;
synthetic audio under 100 MB; no network access; at most 512 MB of memory. No staging or production access, no change to any
existing bucket, credential or compose file. The container and volume are removed afterwards.

| ID | Test | Pass |
|---|---|---|
| SQ-1 | Overwrite a key; read the old version, whole and by ranges | old bytes every time |
| SQ-2 | Presign version A, overwrite, then GET with ranges, also while downloading | only version A |
| SQ-3 | Change or remove `versionId` in a signed URL | refused |
| SQ-4 | Each identity tries every action outside its row in `07` §4 | refused, all of them |
| SQ-5 | Create-only write on an existing key: single and multipart, and two at once | refused; exactly one succeeds |
| SQ-6 | Suspend versioning as root, write again, read the pinned version | unchanged |
| SQ-7 | Only if Q-P2-3 chooses it: COMPLIANCE lock; delete as root | refused until expiry |
| SQ-8 | Archive the volume with the method of `backup-minio.sh`, restore it, read by version id | same ids, same bytes |
| SQ-9 | Delete a pinned version as root, then GET | an error, never other bytes |
| SQ-10 | Chromium, Firefox and WebKit play and seek from a version-pinned URL | as with a plain URL |

**Also measure, read-only and only if separately authorized:** the production release, total audio size and free disk space.
**Stop** for PA review with the results. Creating the real bucket and credentials is another, later authorization.
