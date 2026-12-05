-- NEM-027 Checkpoint A.1 — storage-key contract shape (P-4). READ-ONLY. NEW in A.1.
-- Counts how books."audioStreamKey" / "audioFileKey" are shaped (object key vs URL)
-- WITHOUT returning any key, URL, path or title. Output: category counts only.
--
-- Why: the mobile reader passes books."audioStreamKey" straight to the player (F02,
-- ReaderScreen.tsx:125, LiveSessionScreen.tsx:41). An http(s) URL may play; a storage
-- object key (e.g. a "books/<slug>-audio.mp3"-shaped value) cannot be played by a URL
-- player. object_key rows are therefore the books expected to fail on mobile if F02 holds.
--
-- Safety: one READ ONLY transaction, ROLLBACK at the end, statement_timeout 15 s,
-- lock_timeout 2 s. ACCESS SHARE locks only. Run with psql -X.
\set ON_ERROR_STOP on
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '2s';
SET LOCAL idle_in_transaction_session_timeout = '60s';

WITH k AS (
  SELECT b.id, b."isPublished" AS published, v.col, v.val,
         EXISTS (SELECT 1 FROM sync_maps sm WHERE sm."bookId" = b.id) AS has_sync_map
  FROM books b
  CROSS JOIN LATERAL (VALUES ('audioStreamKey', b."audioStreamKey"), ('audioFileKey', b."audioFileKey")) AS v(col, val)
), c AS (
  SELECT col, published, has_sync_map,
         CASE WHEN val IS NULL THEN 'null'
              WHEN btrim(val) = '' THEN 'empty'
              WHEN val ~* '^https?://' THEN 'url'
              WHEN val ~* '^[a-z][a-z0-9+.-]*://' THEN 'other_scheme'
              WHEN val ~ '^/' THEN 'absolute_path'
              ELSE 'object_key' END AS shape,
         CASE WHEN val ~* '^https?://([^/]*\.)?archive\.org(/|:|$)' THEN 'archive.org'
              WHEN val ~* '^https?://storage\.noetia\.app(/|:|$)' THEN 'storage.noetia.app'
              WHEN val ~* '^https?://' THEN 'other_host'
              ELSE '-' END AS url_host_class,
         CASE WHEN val IS NULL OR btrim(val) = '' THEN '-'
              WHEN val ~* '\.mp3($|\?)' THEN 'mp3'
              WHEN val ~* '\.m4b($|\?)' THEN 'm4b'
              WHEN val ~* '\.(m4a|mp4)($|\?)' THEN 'm4a/mp4'
              WHEN val ~* '\.zip($|\?)' THEN 'zip'
              WHEN val ~* '\.(ogg|opus|flac|wav|aac)($|\?)' THEN 'other_audio'
              ELSE 'no_or_unknown_ext' END AS ext_class
  FROM k
)
SELECT col AS column_name, shape, url_host_class, ext_class, published, has_sync_map, count(*) AS books
FROM c
GROUP BY col, shape, url_host_class, ext_class, published, has_sync_map
ORDER BY col DESC, shape, url_host_class, ext_class, published DESC, has_sync_map DESC;

ROLLBACK;
