-- NEM-027 Checkpoint B.1 — G0-2 step 1: audio assignment inventory. READ-ONLY.
-- NOT AUTHORIZED FOR PRODUCTION EXECUTION without a PO instruction naming G0-2.
-- One row per published book with an object-key audioStreamKey: book id (public), title, language, collection,
-- the 12-hex sha256 fingerprint of the key (same function as the P-1 tool, never the key),
-- how many books share that fingerprint, and the map's maximum valid timed end (seconds).
-- Expected ~81 rows [OR P-4]. NO key, URL, user data. statement_timeout 15 s.
\set ON_ERROR_STOP on
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '2s';
SET LOCAL idle_in_transaction_session_timeout = '60s';

WITH a AS (
  SELECT b.id, b.title, b.language, b.collection,
         left(encode(sha256(convert_to(b."audioStreamKey", 'UTF8')), 'hex'), 12) AS key_fp
  FROM books b
  WHERE b."isPublished" AND b."audioStreamKey" IS NOT NULL AND b."audioStreamKey" NOT LIKE 'http%'
), m AS (
  SELECT sm."bookId",
         max(CASE WHEN jsonb_typeof(e) = 'object' AND jsonb_typeof(e->'startTime') = 'number'
                   AND jsonb_typeof(e->'endTime') = 'number'
                   AND abs((e->'startTime')::numeric) <= 1e9 AND abs((e->'endTime')::numeric) <= 1e9
                   AND (e->'startTime')::numeric >= 0 AND (e->'endTime')::numeric > (e->'startTime')::numeric
                  THEN (e->'endTime')::numeric END) AS max_timed_end
  FROM sync_maps sm
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(sm.phrases) = 'array' THEN sm.phrases ELSE '[]'::jsonb END) e
  WHERE sm."bookId" IN (SELECT id FROM a)
  GROUP BY sm."bookId"
)
SELECT a.id AS book_id, a.title, a.language, a.collection, a.key_fp,
       count(*) OVER (PARTITION BY a.key_fp) AS books_sharing_key,
       round(m.max_timed_end, 1) AS map_max_timed_end_s
FROM a LEFT JOIN m ON m."bookId" = a.id
ORDER BY books_sharing_key DESC, a.collection NULLS LAST, a.title
LIMIT 200;

ROLLBACK;
