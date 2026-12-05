-- NEM-027 Checkpoint B.1 — G0-1: classify published books whose audioStreamKey is NULL. READ-ONLY.
-- NOT AUTHORIZED FOR PRODUCTION EXECUTION without a PO instruction naming G0-1.
-- Output: one row per such book (expected 3 [OR P-4]). Titles are catalogue data (public-domain
-- books) and book ids are public (reader URLs); NO key, URL, path, user id or e-mail is returned. Key presence is reported as booleans.
-- Safety: one READ ONLY transaction, ROLLBACK, statement_timeout 15 s, lock_timeout 2 s. Run with psql -X.
\set ON_ERROR_STOP on
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '2s';
SET LOCAL idle_in_transaction_session_timeout = '60s';

SELECT b.id AS book_id,
       b.title,
       b.language,
       b.collection,
       b."isFree"                         AS is_free,
       (b."uploadedById" IS NOT NULL)     AS author_upload,
       (b."audioFileKey" IS NOT NULL)     AS has_audio_file_key,
       (b."textFileKey" IS NOT NULL)      AS has_text_file_key,
       (sm.id IS NOT NULL)                AS has_sync_map,
       sm."syncSource"                    AS sync_source,
       round(sm."syncCoverage"::numeric, 3) AS sync_coverage,
       CASE WHEN jsonb_typeof(sm.phrases) = 'array' THEN jsonb_array_length(sm.phrases) END AS phrase_records,
       to_char(b."createdAt", 'YYYY-MM-DD') AS created_on
FROM books b
LEFT JOIN sync_maps sm ON sm."bookId" = b.id
WHERE b."isPublished" AND b."audioStreamKey" IS NULL
ORDER BY b.title
LIMIT 20;

ROLLBACK;
