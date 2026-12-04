-- NEM-027 Checkpoint A.1 — P-2 pre-size check. READ-ONLY. NEW in A.1.
-- Returns 1 row: number of maps, total phrase elements, table size. Used to estimate the
-- cost of prod-readonly-syncmap-stats.sql BEFORE running it (≈ 15–20 µs per element on
-- 1 CPU, A.1 probe). No text, keys or user data.
\set ON_ERROR_STOP on
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '10s';
SET LOCAL lock_timeout = '2s';
SELECT count(*) AS maps,
       coalesce(sum(CASE WHEN jsonb_typeof(phrases) = 'array' THEN jsonb_array_length(phrases) ELSE 0 END), 0) AS elements,
       max(CASE WHEN jsonb_typeof(phrases) = 'array' THEN jsonb_array_length(phrases) ELSE 0 END) AS largest_map_elements,
       pg_size_pretty(pg_total_relation_size('sync_maps')) AS table_size
FROM sync_maps;
ROLLBACK;
