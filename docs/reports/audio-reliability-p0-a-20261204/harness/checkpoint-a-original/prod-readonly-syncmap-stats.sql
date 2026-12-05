-- ARP0-A — READ-ONLY. Per-book structural statistics of sync maps (no book text is returned).
-- Run by the PO on production (psql). Uses only SELECT; writes nothing.
WITH ph AS (
  SELECT sm."bookId", b.title, sm."syncSource", sm."syncCoverage", e.ord,
         (e.p->>'index')::int AS idx, coalesce(e.p->>'type','text') AS typ,
         (e.p->>'startTime')::float AS st, (e.p->>'endTime')::float AS et,
         (e.p->>'exception')::boolean AS exc
  FROM sync_maps sm JOIN books b ON b.id = sm."bookId",
       LATERAL jsonb_array_elements(sm.phrases) WITH ORDINALITY AS e(p, ord)
), timed AS (
  SELECT *, lag(st) OVER (PARTITION BY "bookId" ORDER BY ord) AS prev_st,
            lag(et) OVER (PARTITION BY "bookId" ORDER BY ord) AS prev_et
  FROM ph WHERE et > st
)
SELECT p.title, p."syncSource", round(p."syncCoverage"::numeric, 4) AS coverage,
       count(*)                                              AS phrases,
       count(*) FILTER (WHERE p.idx IS NULL)                  AS missing_index,
       count(*) - count(DISTINCT p.idx)                       AS dup_index,
       bool_and(p.idx = p.ord - 1)                            AS index_equals_position,
       count(*) FILTER (WHERE p.et > p.st)                    AS timed,
       count(*) FILTER (WHERE p.et = p.st AND p.typ = 'text') AS untimed_text,
       count(*) FILTER (WHERE p.et < p.st)                    AS negative_duration,
       (SELECT count(*) FROM timed t WHERE t."bookId" = p."bookId" AND t.st < t.prev_st)          AS start_regressions,
       (SELECT count(*) FROM timed t WHERE t."bookId" = p."bookId" AND t.st < t.prev_et - 0.000001) AS overlaps,
       (SELECT count(*) FROM timed t WHERE t."bookId" = p."bookId" AND t.st - t.prev_et > 10)       AS gaps_over_10s,
       round(max(p.et)::numeric, 1)                           AS max_end_s,
       round((array_agg(p.et ORDER BY p.ord DESC))[1]::numeric, 1) AS last_element_end_s
FROM ph p
GROUP BY p."bookId", p.title, p."syncSource", p."syncCoverage"
ORDER BY start_regressions DESC, p.title;
