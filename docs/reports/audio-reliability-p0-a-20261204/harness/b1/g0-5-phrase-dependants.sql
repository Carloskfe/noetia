-- NEM-027 Checkpoint B.1 — G0-5: phrase-dependent records per book. READ-ONLY. COUNTS ONLY.
-- NOT AUTHORIZED FOR PRODUCTION EXECUTION without a PO instruction naming G0-5.
-- Per published book with a sync map: how many reading-progress rows, indexed fragments, club
-- discussion anchors and club sessions reference phrase positions, and how many of them point
-- OUTSIDE the current map (index >= phrase records). Books with no dependants are omitted.
-- NO user id, text, note or discussion body is read into the output. statement_timeout 30 s.
\set ON_ERROR_STOP on
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';
SET LOCAL idle_in_transaction_session_timeout = '60s';

WITH bk AS (
  SELECT b.id, b.title,
         CASE WHEN jsonb_typeof(sm.phrases) = 'array' THEN jsonb_array_length(sm.phrases) ELSE 0 END AS n
  FROM books b JOIN sync_maps sm ON sm."bookId" = b.id
  WHERE b."isPublished"
), rp AS (
  SELECT "bookId", count(*) AS c, count(*) FILTER (WHERE "phraseIndex" >= bk.n OR "phraseIndex" < 0) AS out_of_range
  FROM reading_progress JOIN bk ON bk.id = "bookId" GROUP BY "bookId"
), fr AS (
  SELECT "bookId", count(*) AS c,
         count(*) FILTER (WHERE "endPhraseIndex" >= bk.n OR "startPhraseIndex" < 0) AS out_of_range
  FROM fragments JOIN bk ON bk.id = "bookId"
  WHERE "startPhraseIndex" IS NOT NULL GROUP BY "bookId"
), cd AS (
  SELECT "bookId", count(*) AS c, count(*) FILTER (WHERE "phraseIndex" >= bk.n OR "phraseIndex" < 0) AS out_of_range
  FROM club_discussions JOIN bk ON bk.id = "bookId" GROUP BY "bookId"
), cs AS (
  SELECT "bookId", count(*) AS c, count(*) FILTER (WHERE "endPhraseIndex" > bk.n OR "startPhraseIndex" < 0) AS out_of_range
  FROM club_sessions JOIN bk ON bk.id = "bookId" GROUP BY "bookId"
)
SELECT bk.title, bk.n AS phrase_records,
       coalesce(rp.c, 0) AS progress_rows,  coalesce(rp.out_of_range, 0) AS progress_out_of_range,
       coalesce(fr.c, 0) AS fragments_indexed, coalesce(fr.out_of_range, 0) AS fragments_out_of_range,
       coalesce(cd.c, 0) AS club_anchors,   coalesce(cd.out_of_range, 0) AS club_anchors_out_of_range,
       coalesce(cs.c, 0) AS club_sessions,  coalesce(cs.out_of_range, 0) AS club_sessions_out_of_range
FROM bk
LEFT JOIN rp ON rp."bookId" = bk.id LEFT JOIN fr ON fr."bookId" = bk.id
LEFT JOIN cd ON cd."bookId" = bk.id LEFT JOIN cs ON cs."bookId" = bk.id
WHERE coalesce(rp.c, 0) + coalesce(fr.c, 0) + coalesce(cd.c, 0) + coalesce(cs.c, 0) > 0
ORDER BY bk.title
LIMIT 200;

ROLLBACK;
