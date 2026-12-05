-- NEM-027 Checkpoint A.1 — sync-map structural statistics (P-2). READ-ONLY.
-- Revision A.1 (supersedes the Checkpoint A version; that version is preserved
-- verbatim at harness/checkpoint-a-original/prod-readonly-syncmap-stats.sql).
--
-- What it returns: one row per sync map, structural counts only. It never returns
-- phrase text, user data, storage keys or URLs. Book title and id are returned so
-- rows can be interpreted.
--
-- Safety:
--   * The whole run is one READ ONLY transaction ending in ROLLBACK. A write of any
--     kind would fail with "cannot execute ... in a read-only transaction".
--   * statement_timeout 60 s, lock_timeout 2 s, idle_in_transaction_session_timeout 120 s.
--   * Takes only ACCESS SHARE locks on books and sync_maps (plain SELECT).
--   * psql: run with -X (no ~/.psqlrc); ON_ERROR_STOP is set below.
--   * Cost (A.1 probe, 1 CPU / 512 MiB postgres:16): ~15-20 µs per phrase element;
--     1.4 M synthetic elements finish inside the 60 s statement_timeout (see evidence/a1).
--
-- Robustness (PA-A03):
--   * No unchecked cast: index/startTime/endTime are cast only after
--     jsonb_typeof(...) = 'number', so malformed JSON values are COUNTED, never
--     converted into valid data, and never abort the query. Numbers are also bounded
--     (abs <= 1e9 s, else malformed; abs < 1e-300 -> 0) before the float8 cast, so
--     out-of-range JSON numbers (1e400, 1e-400) cannot abort it either (PA-A1-01, Checkpoint B).
--   * Non-array or empty `phrases` and non-object elements are reported, not expanded.
--   * Grouped per map (sync_maps.id), not per book; maps_for_book is reported.
--     The schema has UNIQUE ("bookId") (migration 1714000000005), so >1 is unexpected.
--
-- Column semantics (canonical order = JSON array order; ord = 1-based position):
--   phrases               array length (0 for empty / non-array maps)
--   map_structure         array | empty_array | not_array:<jsonb type> | null
--   non_object_elements   elements that are not JSON objects (counted, otherwise ignored)
--   missing_index         objects with no "index" key or "index": null
--   malformed_index       "index" present but not an integral JSON number within int4
--   valid_index           objects with a valid integral index
--   dup_index_occurrences count(valid idx) - count(DISTINCT valid idx): extra occurrences
--   dup_index_values      distinct index values that occur more than once
--   index_out_of_order    adjacent valid-index pairs (array order) where idx <= previous idx
--   index_holes           (max-min+1) - distinct valid indices (values absent from the range)
--   index_min / index_max range of valid indices
--   index_position_mismatch  valid indices where idx <> ord - 1
--   index_equals_position TRUE/FALSE only when every element has a valid index;
--                         NULL when any index is missing/malformed (undefined; see *_index)
--   typ_text/typ_heading/typ_paragraph_break  by "type" (absent => text, as the clients do)
--   unsupported_type      "type" present but not one of the three supported strings
--   malformed_exception   "exception" present but not a JSON boolean/null
--   exception_flagged     "exception": true
--   st_missing / et_missing      key absent or null
--   st_malformed / et_malformed  present but not a JSON number (e.g. the string "12.5"),
--                                or a JSON number with abs > 1e9 s (PA-A1-01)
--   st_negative / et_negative    numeric but < 0
--   timed                 numeric start >= 0 and end > start (a narrated interval;
--                         an interval starting at exactly 0 IS timed)
--   zero_duration         numeric start = end (untimed marker, e.g. 0/0)
--   zero_duration_text    zero_duration with type text (alignment exceptions / unmatched)
--   negative_duration     numeric end < start
--   first_timed_start_s   start of the first timed phrase in array order
--   start_regressions     timed phrases whose start < start of the previous TIMED phrase
--   overlaps              timed phrases whose start < end of the previous TIMED phrase - 1 µs
--                         (includes regressions)
--   overlaps_non_regressive  overlaps whose start >= previous timed start
--   gaps_over_10s         timed phrases whose start - previous timed end > 10 s
--   max_gap_s             largest positive gap between consecutive timed phrases
--   max_timed_end_s       max end over timed phrases (the maximum valid sync timestamp)
--   last_element_end_s    end of the last array element (what the clients use today, F16)
--   last_element_timed    whether the last array element is timed
\set ON_ERROR_STOP on
-- Bounded sample: psql -v map_limit=5 ... examines only the 5 smallest maps (by stored
-- size). Without -v map_limit every map is examined.
\if :{?map_limit}
\else
\set map_limit ALL
\endif
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '60s';
SET LOCAL lock_timeout = '2s';
SET LOCAL idle_in_transaction_session_timeout = '120s';

WITH maps AS (
  SELECT sm.id AS map_id, sm."bookId" AS book_id, b.title, sm."syncSource" AS sync_source,
         sm."syncCoverage" AS sync_coverage, sm.phrases,
         count(*) OVER (PARTITION BY sm."bookId") AS maps_for_book,
         CASE WHEN sm.phrases IS NULL THEN 'null'
              WHEN jsonb_typeof(sm.phrases) <> 'array' THEN 'not_array:' || jsonb_typeof(sm.phrases)
              WHEN jsonb_array_length(sm.phrases) = 0 THEN 'empty_array'
              ELSE 'array' END AS map_structure
  FROM sync_maps sm
  LEFT JOIN books b ON b.id = sm."bookId"
  ORDER BY pg_column_size(sm.phrases), sm.id
  LIMIT :map_limit
),
el AS MATERIALIZED (   -- MATERIALIZED: inlining el/ph into cls was ~6x slower (A.1 scale probe)
  SELECT m.map_id, e.ord, e.p,
         jsonb_typeof(e.p)              AS el_type,
         jsonb_typeof(e.p->'index')     AS idx_t,
         jsonb_typeof(e.p->'startTime') AS st_t,
         jsonb_typeof(e.p->'endTime')   AS et_t,
         jsonb_typeof(e.p->'type')      AS typ_t,
         jsonb_typeof(e.p->'exception') AS exc_t,
         -- PA-A1-01: each timestamp is converted to numeric ONCE, and only when it is a JSON number
         CASE WHEN jsonb_typeof(e.p->'startTime') = 'number' THEN (e.p->'startTime')::numeric END AS st_n,
         CASE WHEN jsonb_typeof(e.p->'endTime')   = 'number' THEN (e.p->'endTime')::numeric   END AS et_n
  FROM maps m
  CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN m.map_structure = 'array' THEN m.phrases ELSE '[]'::jsonb END
  ) WITH ORDINALITY AS e(p, ord)
),
ph AS MATERIALIZED (
  SELECT map_id, ord, el_type,
         CASE WHEN el_type <> 'object' THEN 'n/a'
              WHEN idx_t IS NULL OR idx_t = 'null' THEN 'missing'
              WHEN idx_t <> 'number' THEN 'malformed'
              -- nested CASE: the cast runs only for JSON numbers (AND has no evaluation order)
              ELSE CASE WHEN (p->'index')::numeric = trunc((p->'index')::numeric)
                         AND (p->'index')::numeric BETWEEN -2147483648 AND 2147483647
                        THEN 'valid' ELSE 'malformed' END
         END AS idx_class,
         CASE WHEN el_type <> 'object' THEN 'n/a'
              WHEN typ_t IS NULL OR typ_t = 'null' THEN 'text'
              WHEN typ_t = 'string' AND p->>'type' IN ('text', 'heading', 'paragraph-break') THEN p->>'type'
              ELSE 'unsupported' END AS typ,
         CASE WHEN el_type <> 'object' THEN 'n/a'
              WHEN st_t IS NULL OR st_t = 'null' THEN 'missing'
              -- PA-A1-01: a JSON number outside +/-1e9 s is counted as malformed instead of
              -- aborting the float8 conversion
              WHEN st_t = 'number' AND abs(st_n) <= 1e9 THEN 'number'
              ELSE 'malformed' END AS st_class,
         CASE WHEN el_type <> 'object' THEN 'n/a'
              WHEN et_t IS NULL OR et_t = 'null' THEN 'missing'
              WHEN et_t = 'number' AND abs(et_n) <= 1e9 THEN 'number'
              ELSE 'malformed' END AS et_class,
         -- PA-A1-01: bound before converting (overflow: abs > 1e9 -> NULL, counted as malformed);
         -- magnitudes below 1e-300 (e.g. 1e-400, a valid JSON number that float8 rejects as
         -- underflow) become 0. Every other value converts exactly as in A.1.
         -- st_n/et_n are NULL unless the value is a JSON number, so no cast can fail here.
         CASE WHEN el_type <> 'object' OR abs(st_n) > 1e9 THEN NULL
              WHEN abs(st_n) < 1e-300 THEN 0::float8 ELSE st_n::float8 END AS st,
         CASE WHEN el_type <> 'object' OR abs(et_n) > 1e9 THEN NULL
              WHEN abs(et_n) < 1e-300 THEN 0::float8 ELSE et_n::float8 END AS et,
         (el_type = 'object' AND exc_t IS NOT NULL AND exc_t NOT IN ('boolean', 'null')) AS exc_malformed,
         CASE WHEN el_type = 'object' AND exc_t = 'boolean' THEN (p->'exception')::boolean ELSE false END AS exc_true,
         p
  FROM el
),
cls AS MATERIALIZED (
  SELECT map_id, ord, el_type, idx_class, typ, st_class, et_class, st, et, exc_malformed, exc_true,
         CASE WHEN idx_class = 'valid' THEN ((p->'index')::numeric)::int END AS idx,
         (st IS NOT NULL AND et IS NOT NULL AND st >= 0 AND et > st) AS is_timed,
         (st IS NOT NULL AND et IS NOT NULL AND et = st)             AS is_zero,
         (st IS NOT NULL AND et IS NOT NULL AND et < st)             AS is_neg
  FROM ph
),
idx_seq AS (       -- adjacent valid indices, canonical order
  SELECT map_id, idx, lag(idx) OVER (PARTITION BY map_id ORDER BY ord) AS prev_idx
  FROM cls WHERE idx IS NOT NULL
),
idx_stats AS (
  SELECT map_id, count(*) FILTER (WHERE idx <= prev_idx) AS index_out_of_order
  FROM idx_seq GROUP BY map_id
),
dup_vals AS (
  SELECT map_id, count(*) AS dup_index_values
  FROM (SELECT map_id, idx FROM cls WHERE idx IS NOT NULL GROUP BY map_id, idx HAVING count(*) > 1) d
  GROUP BY map_id
),
timed AS (         -- consecutive TIMED phrases, canonical order
  SELECT map_id, st, et,
         lag(st) OVER (PARTITION BY map_id ORDER BY ord) AS prev_st,
         lag(et) OVER (PARTITION BY map_id ORDER BY ord) AS prev_et
  FROM cls WHERE is_timed
),
timed_stats AS (
  SELECT map_id,
         count(*) FILTER (WHERE st < prev_st)                              AS start_regressions,
         count(*) FILTER (WHERE st < prev_et - 0.000001)                   AS overlaps,
         count(*) FILTER (WHERE st < prev_et - 0.000001 AND st >= prev_st) AS overlaps_non_regressive,
         count(*) FILTER (WHERE st - prev_et > 10)                         AS gaps_over_10s,
         max(st - prev_et) FILTER (WHERE st > prev_et)                     AS max_gap_s
  FROM timed GROUP BY map_id
),
agg AS (
  SELECT map_id,
         count(*) FILTER (WHERE el_type <> 'object')                     AS non_object_elements,
         count(*) FILTER (WHERE idx_class = 'missing')                   AS missing_index,
         count(*) FILTER (WHERE idx_class = 'malformed')                 AS malformed_index,
         count(idx)                                                      AS valid_index,
         count(idx) - count(DISTINCT idx)                                AS dup_index_occurrences,
         (max(idx)::bigint - min(idx)::bigint + 1) - count(DISTINCT idx) AS index_holes,
         min(idx) AS index_min, max(idx) AS index_max,
         count(*) FILTER (WHERE idx IS NOT NULL AND idx <> ord - 1)      AS index_position_mismatch,
         count(*) FILTER (WHERE typ = 'text')                            AS typ_text,
         count(*) FILTER (WHERE typ = 'heading')                         AS typ_heading,
         count(*) FILTER (WHERE typ = 'paragraph-break')                 AS typ_paragraph_break,
         count(*) FILTER (WHERE typ = 'unsupported')                     AS unsupported_type,
         count(*) FILTER (WHERE exc_malformed)                           AS malformed_exception,
         count(*) FILTER (WHERE exc_true)                                AS exception_flagged,
         count(*) FILTER (WHERE st_class = 'missing')                    AS st_missing,
         count(*) FILTER (WHERE et_class = 'missing')                    AS et_missing,
         count(*) FILTER (WHERE st_class = 'malformed')                  AS st_malformed,
         count(*) FILTER (WHERE et_class = 'malformed')                  AS et_malformed,
         count(*) FILTER (WHERE st < 0)                                  AS st_negative,
         count(*) FILTER (WHERE et < 0)                                  AS et_negative,
         count(*) FILTER (WHERE is_timed)                                AS timed,
         count(*) FILTER (WHERE is_zero)                                 AS zero_duration,
         count(*) FILTER (WHERE is_zero AND typ = 'text')                AS zero_duration_text,
         count(*) FILTER (WHERE is_neg)                                  AS negative_duration,
         (array_agg(st ORDER BY ord) FILTER (WHERE is_timed))[1]         AS first_timed_start_s,
         max(et) FILTER (WHERE is_timed)                                 AS max_timed_end_s,
         (array_agg(et ORDER BY ord DESC))[1]                            AS last_element_end_s,
         (array_agg(is_timed ORDER BY ord DESC))[1]                      AS last_element_timed
  FROM cls GROUP BY map_id
)
SELECT m.title, m.book_id, m.map_id, m.sync_source,
       round(m.sync_coverage::numeric, 4) AS coverage,
       m.maps_for_book, m.map_structure,
       CASE WHEN m.map_structure = 'array' THEN jsonb_array_length(m.phrases) ELSE 0 END AS phrases,
       coalesce(a.non_object_elements, 0)     AS non_object_elements,
       coalesce(a.missing_index, 0)           AS missing_index,
       coalesce(a.malformed_index, 0)         AS malformed_index,
       coalesce(a.valid_index, 0)             AS valid_index,
       coalesce(a.dup_index_occurrences, 0)   AS dup_index_occurrences,
       coalesce(d.dup_index_values, 0)        AS dup_index_values,
       coalesce(i.index_out_of_order, 0)      AS index_out_of_order,
       a.index_holes, a.index_min, a.index_max,
       coalesce(a.index_position_mismatch, 0) AS index_position_mismatch,
       CASE WHEN a.map_id IS NULL THEN NULL
            WHEN a.missing_index + a.malformed_index + a.non_object_elements > 0 THEN NULL
            ELSE a.index_position_mismatch = 0 END AS index_equals_position,
       coalesce(a.typ_text, 0) AS typ_text, coalesce(a.typ_heading, 0) AS typ_heading,
       coalesce(a.typ_paragraph_break, 0) AS typ_paragraph_break,
       coalesce(a.unsupported_type, 0)    AS unsupported_type,
       coalesce(a.malformed_exception, 0) AS malformed_exception,
       coalesce(a.exception_flagged, 0)   AS exception_flagged,
       coalesce(a.st_missing, 0) AS st_missing, coalesce(a.et_missing, 0) AS et_missing,
       coalesce(a.st_malformed, 0) AS st_malformed, coalesce(a.et_malformed, 0) AS et_malformed,
       coalesce(a.st_negative, 0) AS st_negative, coalesce(a.et_negative, 0) AS et_negative,
       coalesce(a.timed, 0) AS timed, coalesce(a.zero_duration, 0) AS zero_duration,
       coalesce(a.zero_duration_text, 0) AS zero_duration_text,
       coalesce(a.negative_duration, 0)  AS negative_duration,
       round(a.first_timed_start_s::numeric, 3) AS first_timed_start_s,
       coalesce(t.start_regressions, 0)       AS start_regressions,
       coalesce(t.overlaps, 0)                AS overlaps,
       coalesce(t.overlaps_non_regressive, 0) AS overlaps_non_regressive,
       coalesce(t.gaps_over_10s, 0)           AS gaps_over_10s,
       round(t.max_gap_s::numeric, 3)         AS max_gap_s,
       round(a.max_timed_end_s::numeric, 3)   AS max_timed_end_s,
       round(a.last_element_end_s::numeric, 3) AS last_element_end_s,
       a.last_element_timed
FROM maps m
LEFT JOIN agg a         ON a.map_id = m.map_id
LEFT JOIN dup_vals d    ON d.map_id = m.map_id
LEFT JOIN idx_stats i   ON i.map_id = m.map_id
LEFT JOIN timed_stats t ON t.map_id = m.map_id
ORDER BY coalesce(t.start_regressions, 0) DESC, m.title, m.map_id;

ROLLBACK;
